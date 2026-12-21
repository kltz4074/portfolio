import {request,requireThat as check,type Env} from './auth.ts'
const dimensions=['date','countryName','requestPath','refererHost','deviceType','userAgentBrowser','userAgentOS']
export async function analytics(env:Env,q:URLSearchParams){
  if(!env.ANALYTICS_TOKEN||!env.ACCOUNT_TAG||!env.SITE_TAG)return {available:false}
  const token=env.ANALYTICS_TOKEN
  const start=new Date(q.get('start')||''),end=new Date(q.get('end')||'')
  check(+end>+start&&+end<=Date.now()+60000&&+start>=Date.now()-91*86400000&&+end-+start<=90*86400000)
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
  return {available:true,total:totals[0]||{views:0,visits:visits?0:null},groups:Object.fromEntries(groups)}
}
