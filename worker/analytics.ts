import {request,requireThat as check,type Env} from './auth.ts'
const dimensions=['date','countryName','requestPath','refererHost','deviceType','userAgentBrowser','userAgentOS']
export async function analytics(env:Env,q:URLSearchParams){
  if(!env.ANALYTICS_TOKEN||!env.ACCOUNT_TAG||!env.SITE_TAG)return {available:false}
  const token=env.ANALYTICS_TOKEN
  const day=86400000,now=Date.now()
  let start=new Date(q.get('start')||'')
  const end=new Date(q.get('end')||'')
  const history=q.get('period')==='all'
  // The public beacon first went live on 21 December 2026 (UTC).
  if(history)start=new Date(Date.UTC(2026,11,21))
  check(+end>+start&&+end<=now+60000&&(history||(+start>=now-91*day&&+end-+start<=90*day)))
  let truncated=false,earlier=false
  if(history||(+end-+start>7*day&&q.has('paged'))){
    const query='query($account:String!){viewer{accounts(filter:{accountTag:$account}){settings{rumPageloadEventsAdaptiveGroups{notOlderThan maxDuration}}}}}'
    const info=await request('https://api.cloudflare.com/client/v4/graphql',token,{query,variables:{account:env.ACCOUNT_TAG}}).catch(()=>null)
    const limits=info?.data?.viewer?.accounts?.[0]?.settings?.rumPageloadEventsAdaptiveGroups
    const age=Number(limits?.notOlderThan),duration=Number(limits?.maxDuration)
    const floor=now-(age>0?age*1000:90*day)+60000
    if(+start<floor){start=new Date(floor);truncated=true}
    check(+end>+start,400,'Outside available analytics history')
    const window=Math.min(90*day,duration>=86400?duration*1000:30*day)
    if(+end-+start>window){start=new Date(+end-window);earlier=true}
  }
  async function query(dim:string,visits:boolean){
    const query='query($account:String!, $filter:AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!){viewer{accounts(filter:{accountTag:$account}){rows:rumPageloadEventsAdaptiveGroups(limit:100,filter:$filter,orderBy:[count_DESC]){count '+(visits?'sum{visits} ':'')+(dim?'dimensions{'+dim+'}':'')+'}}}}'
    const variables={account:env.ACCOUNT_TAG,filter:{siteTag:env.SITE_TAG,datetime_geq:start.toISOString(),datetime_lt:end.toISOString(),requestPath_notlike:'/admin%'}}
    const data=await request('https://api.cloudflare.com/client/v4/graphql',token,{query,variables})
    const rows=data.data?.viewer?.accounts?.[0]?.rows
    check(!data.errors?.length&&Array.isArray(rows),502,'Analytics dataset unavailable')
    return rows.map(r=>{
      const name=dim?r.dimensions?.[dim]:'Total'
      check((name==null||typeof name==='string')&&Number.isFinite(r.count)&&r.count>=0&&(!visits||Number.isFinite(r.sum?.visits)),502)
      return {name:name||'Unknown',views:r.count,visits:visits?r.sum.visits:null}
    })
  }
  let visits=true
  const totals=await query('',true).catch(()=>{visits=false;return query('',false)})
  const groups=await Promise.all(dimensions.map(async dim=>[dim,await query(dim,visits).catch(()=>null)]))
  return {available:true,start:start.toISOString(),end:end.toISOString(),earlier,truncated,total:totals[0]||{views:0,visits:visits?0:null},groups:Object.fromEntries(groups)}
}
