import os from 'node:os'
import {join,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {staging} from './staging.mjs'
import {build} from './build.mjs'
import {staticFiles,templateNames} from './artifact.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import original from './baseline.fixture.json' with {type:'json'}
import {legacy} from '../site/admin/model.js'
import worker,{Auth} from '../worker/index.ts'
import {repository,webp} from '../worker/repository.ts'
import {analytics} from '../worker/analytics.ts'
import {origin,installation,request} from '../worker/auth.ts'
import {commitLink,runLink} from '../site/admin/github.js'

// Operator-confirmed values. Do not derive these expectations from Worker config.
const registeredCallback='https://api.kltzqu.com/auth/github/callback'
const expectedRepo='https://api.github.com/repos/kltz4074/portfolio/'

function setup(t){
  // Fixed, nonfunctional fixture values. No provider traffic or local credentials.
  let sequence=0
  t.mock.method(crypto,'getRandomValues',a=>a.fill(++sequence))
  const db=new Map()
  const env={OWNER_ID:'42',CLIENT_ID:'fixture',CLIENT_SECRET:'fixture'}
  const auth=new Auth({storage:{get:k=>db.get(k),put:(k,v)=>db.set(k,v),delete:k=>db.delete(k),setAlarm:()=>{}}},env)
  env.AUTH={get:()=>auth,idFromName:()=>0}
  const api=(path,cookie='',headers={},method='GET')=>worker.fetch(new Request('https://api.kltzqu.com'+path,{headers:{...(headers===null?{}:{Origin:origin}),Cookie:cookie,...headers},method}),env)
  return {db,api}
}
test('outbound GitHub requests use a supported Workers mode and reject redirects',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.redirect,'manual')
    return Response.redirect('https://example.invalid/',307)
  })
  await assert.rejects(request('https://github.com/login/oauth/access_token','',{code:'fixture'}),{status:502})
  assert.equal(fetch.mock.callCount(),1)
})
test('Durable Object subrequests leave both OAuth redirects to the browser',async()=>{
  const env={AUTH:{idFromName:()=>0,get:()=>({fetch:async request=>{
    if(request.redirect!=='manual')return new Response('Redirect followed internally',{status:403})
    return new Response(null,{status:302,headers:{Location:'https://example.invalid/','Set-Cookie':'fixture=1'}})
  }})}}
  for(const path of ['/auth/login','/auth/github/callback?code=fixture&state=fixture']){
    const r=await worker.fetch(new Request('https://api.kltzqu.com'+path),env)
    assert.equal(r.status,302)
    assert.equal(r.headers.get('Location'),'https://example.invalid/')
    assert.equal(r.headers.get('Set-Cookie'),'fixture=1')
  }
})
test('private routes, CORS, state, single-use callback, numeric owner, CSRF, expiry and logout',async t=>{
  let id=777
  const {api,db}=setup(t)
  const fetch=t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url==='https://github.com/login/oauth/access_token'){
      assert.equal(JSON.parse(options.body).redirect_uri,registeredCallback)
      return Response.json({access_token:'test-only'})
    }
    assert.equal(url,'https://api.github.com/user')
    return Response.json({id})
  })
  for(const p of ['/content','/history','/restore','/deployment','/analytics','/storage','/session'])assert.equal((await api(p)).status,401)
  assert.equal((await api('/publish','',{},'POST')).status,401)
  assert.equal((await api('/session','',{Origin:'https://other.invalid'})).status,403)
  async function login(invalid=false){
    const r=await api('/auth/login')
    const q=new URL(r.headers.get('Location')).searchParams
    assert.equal(q.get('redirect_uri'),registeredCallback)
    assert.equal(q.get('code_challenge_method'),'S256')
    const path='/auth/github/callback?code=test&state='+(invalid?'wrong':q.get('state'))
    const cookie=r.headers.get('Set-Cookie').split(';')[0]
    // OAuth returns via top-level navigation, without the admin Origin header.
    const navigation=null
    assert.equal((await api(path.replace('/auth/github/','/auth/'),cookie,navigation)).status,403)
    const response=await api(path,cookie,navigation)
    assert.equal((await api(path,cookie)).status,403)
    return response
  }
  assert.equal((await login(true)).status,403)
  assert.equal(fetch.mock.callCount(),0)
  assert.equal((await login()).status,403)
  id=42
  const owner=await login()
  assert.equal(owner.status,302)
  assert.equal(owner.headers.get('Location'),'https://kltzqu.com/admin/')
  const header=owner.headers.get('Set-Cookie')
  assert.match(header,/Secure; HttpOnly; Path=\/; SameSite=Lax/)
  const cookie=header.split(';')[0]
  const session=await (await api('/session',cookie)).json()
  assert.deepEqual(Object.keys(session).sort(),['csrf','expires'])
  assert.equal((await api('/publish',cookie,{'X-CSRF':'wrong'},'POST')).status,403)
  assert.equal((await api('/logout',cookie,{'X-CSRF':session.csrf},'POST')).status,200)
  assert.equal((await api('/session',cookie)).status,401)
  const replacement=(await login()).headers.get('Set-Cookie').split(';')[0]
  assert.notEqual(replacement,cookie)
  assert.equal((await api('/session',replacement)).status,200)
  for(const [k,v] of db)if(k.startsWith('session:'))v.exp=1
  assert.equal((await api('/session',replacement)).status,401)
})
test('installation only requests portfolio with the existing permissions',async t=>{
  t.mock.method(crypto.subtle,'importKey',async()=>({}))
  t.mock.method(crypto.subtle,'sign',async()=>new ArrayBuffer(1))
  const mock=t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://api.github.com/app/installations/123/access_tokens')
    assert.equal(options.method,'POST')
    assert.deepEqual(JSON.parse(options.body),{
      repositories:['portfolio'],permissions:{contents:'write',actions:'read'}
    })
    return Response.json({token:'fixture',expires_at:new Date(Date.now()+60000).toISOString()})
  })
  await installation({INSTALLATION_ID:'123',APP_ID:'456',PRIVATE_KEY:''})
  assert.equal(mock.mock.callCount(),1)
})
test('admin links and operator guide use the existing Pages repository and callback',()=>{
  assert.equal(commitLink('abc123'),'https://github.com/kltz4074/portfolio/commit/abc123')
  assert.equal(runLink(123),'https://github.com/kltz4074/portfolio/actions/runs/123')
  const guide=fs.readFileSync('SETUP.md','utf8')
  assert.ok(guide.includes(registeredCallback))
  assert.ok(guide.includes('kltz4074/portfolio'))
  assert.doesNotMatch(guide,/kltz4074\.github\.io|\/auth\/callback/)
})
test('auth bucket limits repeated requests',async t=>{
  const {api}=setup(t)
  for(let i=0;i<24;i++)assert.equal((await api('/auth/login')).status,302)
  assert.equal((await api('/auth/login')).status,429)
})
const rev='a'.repeat(40),tree='b'.repeat(40),blob='c'.repeat(40),next='d'.repeat(40),commit='e'.repeat(40)
const path='uploads/12345678-abcd-1234-abcd-123456789012.webp'
const bytes=fs.readFileSync('site/retro/media/fries-01.webp').toString('base64')
function mockRepo(t,mode,archive,makeRepo=repository,base=expectedRepo){
  const calls=[]
  let head=rev,reads=0
  const entries=['cms/content.json',...staticFiles.filter(p=>mode!=='missing'||p!=='script.js').map(p=>'site/'+p),...fs.readdirSync('site',{recursive:true}).map(p=>p.replaceAll('\\','/')).filter(p=>legacy.test(p)).map(p=>'site/'+p)]
  const templates=Object.fromEntries(templateNames.map((name,i)=>[String(i+1).repeat(40),'cms/'+name+'.html']))
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.ok(url.startsWith(base),'Unexpected GitHub repository')
    const p=url.slice(base.length),body=options.body&&JSON.parse(options.body)
    calls.push({p,body})
    if(p==='git/ref/heads/main')return Response.json({object:{sha:mode==='race'&&reads++?next:head,type:'commit'}})
    if(archive){
      const oldTree='6'.repeat(40),oldBlob='7'.repeat(40)
      if(p==='git/commits/'+historicRev)return Response.json({sha:historicRev,tree:{sha:oldTree}})
      if(p==='git/trees/'+oldTree+'?recursive=1')return Response.json({sha:oldTree,truncated:false,tree:[
        {path:'cms/content.json',type:'blob',mode:'100644',size:123,sha:oldBlob},
        ...archive.entries
      ]})
      if(p==='git/blobs/'+oldBlob)return Response.json({sha:oldBlob,encoding:'base64',content:Buffer.from(JSON.stringify(archive.doc)).toString('base64')})
    }
    if(p==='git/commits/'+rev)return Response.json({sha:rev,tree:{sha:tree}})
    if(p.startsWith('git/trees/'))return Response.json({sha:tree,truncated:mode==='truncated',tree:[...(archive?.currentEntries??[]),...entries.map(path=>({path,mode:'100644',type:'blob',size:123,sha:blob})),...Object.entries(templates).map(([sha,path])=>({sha,path,type:'blob',mode:'100644',size:100}))]})
    if(p.startsWith('git/blobs/')&&templates[p.slice(10)])return Response.json({sha:p.slice(10),encoding:'base64',content:fs.readFileSync(templates[p.slice(10)]).toString('base64')})
    if(p==='git/blobs/'+blob)return Response.json({sha:blob,encoding:'base64',content:Buffer.from(JSON.stringify(archive?.currentDoc??original)).toString('base64')})
    if(p==='git/blobs')return mode==='fail'?new Response('',{status:502}):Response.json({sha:blob})
    if(p==='git/trees')return Response.json({sha:next})
    if(p==='git/commits')return Response.json({sha:commit,tree:{sha:next},parents:[{sha:rev}]})
    if(p==='git/refs/heads/main'){
      assert.equal(options.method,'PATCH')
      assert.deepEqual(body,{force:false,sha:commit})
      head=commit
      return Response.json({ref:'refs/heads/main',object:{sha:commit}})
    }
    if(p.startsWith('commits?'))return Response.json([{sha:archive?historicRev:rev,commit:{message:'Original',committer:{date:'2026-01-01'}}}])
    if(p.startsWith('actions/'))return Response.json({workflow_runs:[{event:'push',id:1,head_sha:commit,status:'completed',conclusion:'failure'}]})
    throw Error('Unexpected path')
  })
  const doc=structuredClone(original)
  doc.home.intro='Edited'
  doc.projects.reverse()
  doc.media.push({path,alt:''})
  doc.appearance.avatar=path
  doc.photos.push({id:'one',city:'Test',date:'2026-01-01',image:path,visible:false})
  return {repo:makeRepo('fixture'),calls,input:{revision:rev,doc,files:{[path]:bytes}}}
}
test('Worker revision, history and deployment lookups match the main Pages workflow',async t=>{
  const {repo,calls}=mockRepo(t)
  await repo.current()
  await repo.history()
  await repo.deployment(commit)
  assert.ok(calls.some(c=>c.p==='git/ref/heads/main'))
  assert.ok(calls.some(c=>c.p==='commits?sha=main&path=cms/content.json&per_page=30'))
  assert.ok(calls.some(c=>c.p==='actions/workflows/pages.yml/runs?branch=main&per_page=30&head_sha='+commit))
  const workflow=fs.readFileSync('.github/workflows/pages.yml','utf8')
  assert.equal(workflow.match(/branches: \[main\]/g)?.length,2)
  assert.equal(workflow.match(/github.ref == 'refs\/heads\/main'/g)?.length,2)
})
test('one validated batch and commit, duplicate rejected, deployment failure remains separate',async t=>{
  const {repo,input,calls}=mockRepo(t)
  assert.equal((await repo.publish(input)).revision,commit)
  await assert.rejects(repo.publish(input),{status:409})
  assert.equal(calls.filter(c=>c.p==='git/commits').length,1)
  assert.equal(calls.filter(c=>c.p==='git/refs/heads/main').length,1)
  assert.deepEqual(calls.find(c=>c.p==='git/trees').body.tree.map(e=>e.path),['site/'+path,'cms/content.json'])
  assert.equal((await repo.deployment(commit)).state,'Deployment failure')
  assert.equal((await repo.deployment(rev)).state,'Awaiting workflow')
})
for(const mode of ['race','fail','truncated','unsafe','missing','beacon','asset'])test(mode+' cannot update branch',async t=>{
  const {repo,input,calls}=mockRepo(t,mode)
  if(mode==='unsafe')input.files['.github/workflows/pages.yml']=bytes
  if(mode==='beacon')input.doc.home.intro='data-cf-beacon'
  if(mode==='asset')input.doc.games[0].scene='assets/missing.jpg'
  const saved=structuredClone(input)
  await assert.rejects(repo.publish(input))
  if(['asset','missing','beacon'].includes(mode))assert.ok(!calls.some(c=>c.body))
  assert.deepEqual(input,saved)
  assert.ok(!calls.some(c=>c.p==='git/refs/heads/main'))
})
test('history restore reads only content snapshots without writing',async t=>{
  const {repo,calls}=mockRepo(t)
  assert.deepEqual((await repo.historical(rev)).doc,original)
  await assert.rejects(repo.historical(next))
  assert.ok(calls.every(c=>!c.body))
})
test('WebP rejects foreign formats and appended metadata',()=>{
  webp(bytes)
  assert.throws(()=>webp(btoa('not a WebP')))
  assert.throws(()=>webp(btoa(atob(bytes)+'EXIF')))
})
test('analytics disabled, empty, date range and failure states',async t=>{
  const q=new URLSearchParams({start:new Date(Date.now()-86400000).toISOString(),end:new Date().toISOString()})
  assert.deepEqual(await analytics({},q),{available:false})
  const env={ANALYTICS_TOKEN:'fixture',ACCOUNT_TAG:'fixture',SITE_TAG:'fixture'}
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({data:{viewer:{accounts:[{rows:[]}]}}}))
  assert.equal((await analytics(env,q)).total.views,0)
  fetch.mock.mockImplementation(async()=>{throw Error('offline')})
  await assert.rejects(analytics(env,q))
  await assert.rejects(analytics(env,new URLSearchParams()),{status:400})
})
test('the exact proposed Git tree produces a valid release including staged media',async t=>{
  const {repo,input,calls}=mockRepo(t)
  input.doc.photography=true
  input.doc.photos[0].visible=true
  await repo.publish(input)
  const parent=fs.realpathSync(os.tmpdir()),dir=fs.mkdtempSync(join(parent,'portfolio-proposal-'))
  t.after(()=>{
    if(dirname(fs.realpathSync(dir))===parent&&dir.startsWith(join(parent,'portfolio-proposal-')))
      fs.rmSync(dir,{recursive:true})
  })
  fs.cpSync('site',join(dir,'site'),{recursive:true})
  const proposed=calls.find(c=>c.p==='git/trees').body.tree
  for(const file of proposed){
    const dest=join(dir,file.path)
    fs.mkdirSync(dirname(dest),{recursive:true})
    fs.writeFileSync(dest,file.content??Buffer.from(calls.find(c=>c.p==='git/blobs').body.content,'base64'))
  }
  const doc=JSON.parse(fs.readFileSync(join(dir,'cms/content.json'),'utf8'))
  const output=join(dir,'out')
  const {manifest}=build(true,doc,join(dir,'site'),output)
  assert.ok(manifest.has(path))
  assert.ok(fs.readFileSync(join(output,'photography/index.html'),'utf8').includes(path))
  assert.equal(fs.readFileSync(join(output,path)).toString('base64'),bytes)
})
test('overlapping OAuth flows issue independent sessions with selective logout and expiry',async t=>{
  const {api,db}=setup(t)
  t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('/user')?{id:42}:{access_token:'test-only'}))
  const cookie=r=>r.headers.get('Set-Cookie').split(';')[0]
  const begin=async()=>{
    const r=await api('/auth/login')
    const state=new URL(r.headers.get('Location')).searchParams.get('state')
    return {cookie:cookie(r),state}
  }
  const finish=async flow=>{
    const r=await api('/auth/github/callback?code=test&state='+flow.state,flow.cookie)
    assert.equal(r.status,302)
    return cookie(r)
  }
  const [left,right]=await Promise.all([begin(),begin()])
  assert.notEqual(left.state,right.state)
  assert.notEqual(left.cookie,right.cookie)
  const [a,b]=await Promise.all([finish(right),finish(left)])
  assert.notEqual(a,b)
  const session=async id=>(await api('/session',id)).json()
  const first=await session(a),second=await session(b)
  assert.notEqual(first.csrf,second.csrf)
  assert.equal((await api('/logout',a,{'X-CSRF':second.csrf},'POST')).status,403)
  assert.equal((await api('/logout',a,{'X-CSRF':first.csrf},'POST')).status,200)
  assert.equal((await api('/session',a)).status,401)
  assert.deepEqual(await session(b),second)
  const c=await finish(await begin())
  for(const entry of db.values())if(entry.csrf===second.csrf)entry.exp=1
  assert.equal((await api('/session',b)).status,401)
  assert.equal((await api('/session',c)).status,200)
})

const historicRev='f'.repeat(40)
test('staging CORS trusts only the exact HTTPS frontend, even among sibling hosts',async()=>{
  const root=staging()
  const stage=(await import(pathToFileURL(join(root,'worker/stage.ts')).href)).default
  const preflight=from=>stage.fetch(new Request('https://api-staging.kltzqu.com/publish',{
    method:'OPTIONS',headers:{Origin:from,'Access-Control-Request-Method':'POST'}
  }),{})
  const allowed=await preflight('https://staging.kltzqu.com')
  assert.equal(allowed.status,204)
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'),'https://staging.kltzqu.com')
  assert.equal(allowed.headers.get('Access-Control-Allow-Credentials'),'true')
  for(const from of ['https://kltzqu.com','https://api.kltzqu.com','https://other.kltzqu.com',
    'http://staging.kltzqu.com','https://staging.kltzqu.com:8443','https://staging.kltzqu.com.example.invalid','null']){
    const denied=await preflight(from)
    assert.equal(denied.status,403)
    assert.equal(denied.headers.has('Access-Control-Allow-Origin'),false)
  }
})
test('separate staging artifact pins both origins, App scope, publish and restore',async t=>{
  const root=staging()
  const load=p=>import(pathToFileURL(join(root,p)).href)
  const read=p=>fs.readFileSync(join(root,p),'utf8')
  const front='https://staging.kltzqu.com',api='https://api-staging.kltzqu.com'
  const slug='kltz4074/portfolio-cms-staging'
  const stage=(await load('worker/stage.ts')).default
  const {Auth:StageAuth,installation:stageInstall}=await load('worker/auth.ts')
  const browser=await load('web/admin/target.js')
  assert.deepEqual({...browser},{siteOrigin:front,apiOrigin:api,repositoryName:'portfolio-cms-staging'})
  assert.equal((await load('web/admin/github.js')).repositorySlug,slug)
  assert.ok(read('web/admin/index.html').includes("connect-src 'self' "+api+";"))
  assert.ok(read('web/admin/templates.json').includes(front+'/'))
  assert.ok(read('web/index.html').includes(front+'/'))
  assert.ok(!fs.existsSync(join(root,'.github')))
  assert.ok(!fs.existsSync(join(root,'web/local.json')))
  const config=read('worker/wrangler.toml')
  for(const line of ['name = "kltzqu-cms-staging"','main = "stage.ts"','routes = []','workers_dev = false','preview_urls = false','name = "AUTH"'])
    assert.ok(config.includes(line))
  assert.doesNotMatch(config,/kltzqu\.com|\[\[routes\]\]|script_name/)
  assert.equal(origin,'https://kltzqu.com')
  assert.equal((await import('../site/admin/target.js')).apiOrigin,'https://api.kltzqu.com')
  assert.equal((await import('../site/admin/github.js')).repositorySlug,'kltz4074/portfolio')
  const db=new Map()
  const env={OWNER_ID:'42',CLIENT_ID:'fixture',CLIENT_SECRET:'fixture',APP_ID:'1',INSTALLATION_ID:'2',PRIVATE_KEY:'',
    API_ORIGIN:'https://api.kltzqu.com',REPOSITORY:'kltz4074/portfolio'}
  const auth=new StageAuth({storage:{get:k=>db.get(k),put:(k,v)=>db.set(k,v),delete:k=>db.delete(k),setAlarm:()=>{}}},env)
  env.AUTH={get:()=>auth,idFromName:()=>0}
  const upstream=t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url==='https://github.com/login/oauth/access_token'){
      assert.equal(JSON.parse(options.body).redirect_uri,api+'/auth/github/callback')
      return Response.json({access_token:'fixture'})
    }
    if(url==='https://api.github.com/user')return Response.json({id:42})
    assert.equal(url,'https://api.github.com/app/installations/2/access_tokens')
    assert.deepEqual(JSON.parse(options.body).repositories,['portfolio-cms-staging'])
    return Response.json({token:'fixture',expires_at:new Date(Date.now()+60000).toISOString()})
  })
  for(const [handler,url,from] of [[stage,'https://api.kltzqu.com',front],[stage,api,origin],[worker,api,front],[worker,'https://api.kltzqu.com',front]]){
    const denied=await handler.fetch(new Request(url+'/publish',{method:'POST',headers:{Origin:from}}),env)
    assert.equal(denied.status,403)
    assert.notEqual(denied.headers.get('Access-Control-Allow-Origin'),from)
  }
  assert.equal(upstream.mock.callCount(),0)
  const login=await stage.fetch(new Request(api+'/auth/login'),env)
  const q=new URL(login.headers.get('Location')).searchParams
  assert.equal(q.get('redirect_uri'),api+'/auth/github/callback')
  const done=await stage.fetch(new Request(q.get('redirect_uri')+'?code=test&state='+q.get('state'),
    {headers:{Cookie:login.headers.get('Set-Cookie').split(';')[0]}}),env)
  assert.equal(done.headers.get('Location'),front+'/admin/')
  for(const response of [login,done]){
    assert.match(response.headers.get('Set-Cookie'),/^__Host-.*; Secure; HttpOnly; Path=\/; SameSite=Lax/)
    assert.doesNotMatch(response.headers.get('Set-Cookie'),/Domain=/i)
  }
  t.mock.method(crypto.subtle,'importKey',async()=>({}))
  t.mock.method(crypto.subtle,'sign',async()=>new ArrayBuffer(1))
  assert.equal(await stageInstall(env),'fixture')
  upstream.mock.restore()
  const {repo,calls}=mockRepo(t,'restore',archiveFixture(1),(await load('worker/repository.ts')).repository,
    'https://api.github.com/repos/kltz4074/portfolio-cms-staging/')
  const restored=await repo.restore(historicRev,rev)
  assert.equal(restored.restored,1)
  assert.equal((await repo.publish({revision:rev,restore:historicRev,files:{},doc:restored.doc})).revision,commit)
  assert.equal(calls.filter(c=>c.p==='git/refs/heads/main').length,1)
})
for(const field of ['repositoryName','siteOrigin','apiOrigin'])test('staging rejects production '+field+' alone',async t=>{
  const root=staging()
  t.after(()=>fs.copyFileSync(join(root,'web/admin/target.js'),join(root,'site/admin/target.js')))
  const file=join(root,'site/admin/target.js')
  const prod=await import('../site/admin/target.js')
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(new RegExp(field+'=.*'),field+'='+JSON.stringify(prod[field])))
  await assert.rejects(import(pathToFileURL(join(root,'worker/stage.ts')).href),/Wrong staging target/)
})
const mediaName=i=>'uploads/'+String(i).padStart(36,'0')+'.webp'
function archiveFixture(count){
  const doc=structuredClone(original),currentDoc=structuredClone(original)
  const entry=i=>({path:'site/'+mediaName(i),type:'blob',mode:'100644',size:321,sha:String(i).padStart(40,'0')})
  const entries=[]
  for(let i=1;i<=count;i++){
    doc.media.push({path:mediaName(i),alt:''})
    doc.photos.push({id:'photo-'+i,image:mediaName(i),visible:true,date:'2026-01-01',city:'Test'})
    entries.push(entry(i))
  }
  currentDoc.media.push({path:mediaName(999),alt:''})
  return {doc,entries,currentDoc,currentEntries:[entry(999)]}
}
for(const [historic,fresh] of [[20,0],[21,0],[42,20],[21,21]]){
  test('restore '+historic+' Git blobs plus '+fresh+' new uploads atomically',async t=>{
    const archive=archiveFixture(historic)
    const {repo,calls}=mockRepo(t,'restore',archive)
    const staged=await repo.restore(historicRev,rev)
    assert.equal(staged.restored,historic)
    assert.equal(staged.removed,1)
    assert.ok(calls.every(c=>!c.body))
    const files={}
    for(let i=0;i<fresh;i++){
      const path=mediaName(100+i)
      files[path]=bytes
      staged.doc.media.push({path,alt:''})
    }
    const input={revision:rev,restore:historicRev,doc:staged.doc,files}
    if(fresh>20){
      await assert.rejects(repo.publish(input),{status:400})
      assert.ok(calls.every(c=>!c.body))
      return
    }
    const result=await repo.publish(input)
    assert.equal(result.revision,commit)
    assert.equal(result.media.filter(m=>m.path.startsWith('uploads/')).length,historic+fresh)
    const writes=p=>calls.filter(c=>c.p===p)
    assert.equal(writes('git/blobs').length,fresh)
    for(const p of ['git/trees','git/commits','git/refs/heads/main'])assert.equal(writes(p).length,1)
    const tree=writes('git/trees')[0].body.tree
    for(const {path,sha} of archive.entries)assert.equal(tree.find(v=>v.path===path).sha,sha)
    assert.equal(tree.find(v=>v.path==='site/'+mediaName(999)).sha,null)
    assert.deepEqual(JSON.parse(tree.find(v=>v.path==='cms/content.json').content),input.doc)
  })
}
for(const issue of ['missing','collision','stale']){
  test('restore preflight and publish reject '+issue+' without writes',async t=>{
    const archive=archiveFixture(21)
    if(issue==='missing')archive.entries.pop()
    if(issue==='collision')archive.currentEntries.push({...archive.entries[0],sha:blob})
    const {repo,calls}=mockRepo(t,'restore',archive)
    const base=issue==='stale'?next:rev
    await assert.rejects(repo.restore(historicRev,base))
    await assert.rejects(repo.publish({revision:base,restore:historicRev,doc:archive.doc,files:{}}))
    assert.ok(calls.every(c=>!c.body))
  })
}
