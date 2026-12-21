import {origin,callbackPath,guard,installation,requireThat as check,failure,type Env} from './auth.ts'
import {repository} from './repository.ts'
import {apiOrigin} from '../site/admin/target.js'
import {analytics} from './analytics.ts'
export {Auth} from './auth.ts'

async function handle(r:Request,env:Env){
  const url=new URL(r.url),path=url.pathname
  check(url.origin===apiOrigin,403)
  if(r.method==='OPTIONS'){
    check(r.headers.get('Origin')===origin,403)
    return new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET, POST','Access-Control-Allow-Headers':'X-CSRF, Content-Type'}})
  }
  guard(r)
  const stub=env.AUTH.get(env.AUTH.idFromName('owner'))
  // Return OAuth redirects and Set-Cookie to the browser. Following redirects
  // inside the Durable Object stub sends the next URL back through guard().
  const auth=await stub.fetch(new Request(r.url,{method:r.method,redirect:'manual',headers:{
    Cookie:r.headers.get('Cookie')||'',...(r.headers.has('Origin')?{Origin:r.headers.get('Origin')!}:{}),'X-CSRF':r.headers.get('X-CSRF')||''
  }}))
  if(!auth.ok||['/auth/login',callbackPath,'/session','/logout'].includes(path))return auth
  if(path==='/analytics')return Response.json(await analytics(env,url.searchParams))
  check(['/content','/publish','/history','/deployment','/restore','/storage'].includes(path),404)
  const repo=repository(await installation(env))
  const id=url.searchParams.get('revision')
  if(path==='/content')return Response.json(await repo.current())
  if(path==='/storage')return Response.json({bytes:(await repo.current()).size})
  if(path==='/restore')return Response.json(await repo.restore(id||'',url.searchParams.get('base')||''))
  if(path==='/history')return Response.json(await repo.history())
  if(path==='/deployment')return Response.json(await repo.deployment(id))
  const length=Number(r.headers.get('Content-Length'))
  check(r.headers.get('Content-Type')==='application/json'&&length>0&&length<=14000000,413,'Batch exceeds 14 MB')
  return Response.json(await repo.publish(await r.json() as any))
}
export default {
  async fetch(r:Request,env:Env){
    const response=await handle(r,env).catch(failure)
    const headers=new Headers(response.headers)
    headers.set('Cache-Control','private, no-store')
    headers.set('Referrer-Policy','no-referrer')
    headers.set('X-Content-Type-Options','nosniff')
    headers.set('Vary','Origin')
    if(r.headers.get('Origin')===origin){
      headers.set('Access-Control-Allow-Origin',origin)
      headers.set('Access-Control-Allow-Credentials','true')
    }
    return new Response(response.body,{status:response.status,headers})
  }
}
