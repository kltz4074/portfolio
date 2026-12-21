import {repositoryName} from '../site/admin/github.js'

import {siteOrigin as origin,apiOrigin} from '../site/admin/target.js'
export {origin}
export const callbackPath='/auth/github/callback'
const callback=apiOrigin+callbackPath
type Storage = {get:(k:string)=>Promise<any>,put:(k:string,v:unknown)=>Promise<void>,delete:(k:string)=>Promise<unknown>,setAlarm:(t:number)=>Promise<void>,list:()=>Promise<Map<string,any>>}
export type Env = {
  APP_ID:string, CLIENT_ID:string, CLIENT_SECRET:string, OWNER_ID:string, INSTALLATION_ID:string, PRIVATE_KEY:string,
  AUTH:{idFromName:(s:string)=>unknown,get:(id:unknown)=>{fetch:(r:Request)=>Promise<Response>}},
  ANALYTICS_TOKEN?:string, ACCOUNT_TAG?:string, SITE_TAG?:string
}
export class Failure extends Error {
  status:number
  constructor(status:number,msg:string){super(msg);this.status=status}
}
export function requireThat(ok:unknown,status=400,msg='Invalid request'):asserts ok{
  if(!ok)throw new Failure(status,msg)
}
const encode=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
const random=()=>encode(crypto.getRandomValues(new Uint8Array(32)))
const bytes=(s:string)=>new TextEncoder().encode(s)
const digest=async(s:string)=>encode(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(s))))
export async function request(url:string,token:string,body?:unknown,method=body?'POST':'GET'){
  // Workers at compatibility date 2025-06-01 reject redirect: 'error'.
  // Never forward credentials to a redirect target. The ok check rejects 3xx.
  const result=await fetch(url,{method,redirect:'manual',signal:AbortSignal.timeout(12000),
    headers:{Accept:'application/json','User-Agent':'kltzqu-cms','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:body?JSON.stringify(body):undefined})
  if(result.status===429||result.headers.get('x-ratelimit-remaining')==='0'&&!result.ok)throw new Failure(429,'Upstream rate limit. Try again later.')
  if(result.status===409||result.status===422)throw new Failure(409,'Repository update rejected. Check history and branch rules.')
  requireThat(result.ok,502,'Service unavailable or insufficient permissions')
  return await result.json() as any
}
export async function installation(env:Env){
  const part=(v:unknown)=>encode(bytes(JSON.stringify(v)))
  const now=Math.floor(Date.now()/1000)
  const data=part({alg:'RS256',typ:'JWT'})+'.'+part({iat:now-60,exp:now+480,iss:env.APP_ID})
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(env.PRIVATE_KEY.replace(/-----[^-]+-----|\s/g,'')),c=>c.charCodeAt(0)),
    {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign'])
  const jwt=data+'.'+encode(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,bytes(data))))
  requireThat(/^\d+$/.test(env.INSTALLATION_ID),503)
  const result=await request('https://api.github.com/app/installations/'+env.INSTALLATION_ID+'/access_tokens',jwt,
    {repositories:[repositoryName],permissions:{contents:'write',actions:'read'}})
  requireThat(typeof result.token==='string'&&result.token.length>0&&Date.parse(result.expires_at)>Date.now(),502)
  return result.token
}
const cookie=(name:string,value:string,age:number)=>'__Host-'+name+'='+value+'; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age='+age
function readCookie(r:Request,name:string){
  return (r.headers.get('Cookie')||'').split(/;\s*/).find(s=>s.startsWith('__Host-'+name+'='))?.split('=')[1]||''
}
export function guard(r:Request){
  const path=new URL(r.url).pathname
  if(['/auth/login',callbackPath].includes(path))return requireThat(r.method==='GET',405)
  requireThat(r.headers.get('Origin')===origin,403,'Origin denied')
  requireThat(r.method===(['/publish','/logout'].includes(path)?'POST':'GET'),405)
}
export function failure(e:unknown){
  return Response.json({error:e instanceof Failure?e.message:'Service request failed. Check history before retrying.'},{status:e instanceof Failure?e.status:502})
}
// One SQLite-backed object serializes nonce consumption and session revocation.
export class Auth {
  db:Storage
  env:Env
  constructor(state:{storage:Storage},env:Env){this.db=state.storage;this.env=env}
  async alarm(){
    const entries=await this.db.list()
    for(const [k,v] of entries)if(v.exp<=Date.now())await this.db.delete(k)
    if(entries.size)await this.db.setAlarm(Date.now()+600000)
  }
  async fetch(r:Request){
    try{
      guard(r)
      const env=this.env, url=new URL(r.url),path=url.pathname
      const now=Date.now(), auth=path.startsWith('/auth/')
      const bucket=auth?'login':path==='/publish'?'publish':'api'
      const rate=await this.db.get(bucket)
      const count=rate?.exp>now?rate.count+1:1
      requireThat(count<=(auth?24:bucket==='publish'?6:120),429,'Too many requests')
      await this.db.put(bucket,{count,exp:count===1?now+60000:rate.exp})
      if(path==='/auth/login'){
        const nonce=random(),state=random(),verifier=random()
        await this.db.put('flow:'+await digest(nonce),{state,verifier,exp:now+300000})
        await this.db.setAlarm(now+600000)
        const query=new URLSearchParams({client_id:env.CLIENT_ID,redirect_uri:callback,state,code_challenge:await digest(verifier),code_challenge_method:'S256'})
        return new Response(null,{status:302,headers:{Location:'https://github.com/login/oauth/authorize?'+query,'Set-Cookie':cookie('flow',nonce,300)}})
      }
      if(path===callbackPath){
        const k='flow:'+await digest(readCookie(r,'flow'))
        const flow=await this.db.get(k)
        await this.db.delete(k)
        const q=url.searchParams,code=q.get('code')
        requireThat(flow?.exp>now&&q.getAll('state').length===1&&flow.state===q.get('state')&&code&&q.getAll('code').length===1,403,'Invalid or expired login')
        const token=await request('https://github.com/login/oauth/access_token','',{client_id:env.CLIENT_ID,client_secret:env.CLIENT_SECRET,code,redirect_uri:callback,code_verifier:flow.verifier})
        requireThat(typeof token.access_token==='string'&&token.access_token,403)
        const user=await request('https://api.github.com/user',token.access_token)
        requireThat(Number.isSafeInteger(user.id)&&String(user.id)===env.OWNER_ID,403,'Owner only')
        const id=random()
        await this.db.put('session:'+await digest(id),{owner:env.OWNER_ID,csrf:random(),exp:now+1800000})
        return new Response(null,{status:302,headers:{Location:origin+'/admin/','Set-Cookie':cookie('cms',id,1800)}})
      }
      const k='session:'+await digest(readCookie(r,'cms')),session=await this.db.get(k)
      requireThat(session?.exp>now&&session.owner===env.OWNER_ID,401,'Sign in again')
      if(r.method==='POST')requireThat(session.csrf===r.headers.get('X-CSRF'),403,'CSRF denied')
      if(path==='/logout'){
        await this.db.delete(k)
        return Response.json({ok:true},{headers:{'Set-Cookie':cookie('cms','',0)}})
      }
      return Response.json({csrf:session.csrf,expires:session.exp})
    }catch(e){return failure(e)}
  }
}
