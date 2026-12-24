import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {runInNewContext} from 'node:vm'
import {build,previewBuild,regularFiles,response,smoke} from './build.mjs'
import {plan,templateNames} from './artifact.mjs'
import {endSession} from '../site/admin/drafts.js'
import {previewHTML,render} from '../site/admin/render.js'
import fixture from './baseline.fixture.json' with {type:'json'}
const read=p=>fs.readFileSync(p,'utf8')
const templates=Object.fromEntries(templateNames.map(k=>[k,read('cms/'+k+'.html')]))
function temp(t){
  const parent=fs.realpathSync(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(parent,'portfolio-tests-'))
  t.after(()=>{
    if(path.dirname(fs.realpathSync(dir))===parent&&path.basename(dir).startsWith('portfolio-tests-'))
      fs.rmSync(dir,{recursive:true})
  })
  return dir
}
test('logout is independent of quota, blocked storage, aborted writes and expired sessions',async()=>{
  for(const persist of [
    ()=>{throw Error('IndexedDB unavailable')},
    ()=>Promise.reject(new DOMException('Full','QuotaExceededError')),
    ()=>Promise.reject(new DOMException('aborted','AbortError')),
    ()=>new Promise(()=>{})
  ]){
    let calls=0
    assert.deepEqual(await endSession(()=>{calls++},persist,10),{revoked:true,saved:false})
    assert.equal(calls,1)
  }
  assert.deepEqual(await endSession(()=>{throw {status:401}},()=>{}),{revoked:true,saved:true})
  assert.deepEqual(await endSession(()=>{throw {status:502}},()=>{}),{revoked:false,saved:true})
})
test('HTTP admin upgrades to the pinned origin before requesting Web Locks',()=>{
  const app=read('site/admin/app.js')
  const startup=app.slice(app.lastIndexOf('if(location.origin===siteOrigin.replace'))
  for(const origin of ['http://kltzqu.com','http://127.0.0.1:4260','https://kltzqu.com','http://kltzqu.com.invalid']){
    const calls=[]
    runInNewContext(startup,{siteOrigin:'https://kltzqu.com',location:{origin,replace:url=>calls.push(url)},
      navigator:origin==='http://kltzqu.com'?{}:{locks:{request:()=>calls.push('lock')}}})
    assert.deepEqual(calls,[origin==='http://kltzqu.com'?'https://kltzqu.com/admin/':'lock'])
  }
})
test('preview capability policy, navigation interception and inert serialization',()=>{
  const app=read('site/admin/app.js')
  assert.match(app,/frame\.setAttribute\('sandbox','allow-scripts'\)/)
  assert.doesNotMatch(app,/allow-same-origin|allow-top-navigation|allow-popups/)
  const doc=structuredClone(fixture)
  doc.projects[0].title='Text </script> <sample>'
  const asset=doc.games[0].screenshots[0]
  doc.appearance.retroFirst=asset
  doc.photos.push({id:'test',city:'Test',image:asset,date:'2026-04-20',visible:true})
  const rendered=render(doc,templates,p=>p===asset?'data:image/webp;base64,AA==':p)
  for(const name of templateNames){
    const html=previewHTML(rendered,name,'https://kltzqu.com')
    assert.match(html,/connect-src &apos;none&apos;/)
    assert.match(html,/\/admin\/preview.js/)
    assert.doesNotMatch(html,/Text <\/script>|\.\.\/data:image|cloudflareinsights/)
    assert.match(html,/data:image\/webp/)
  }
  assert.match(read('site/admin/preview.js'),/event.preventDefault\(\)/)
})
test('production preflight and builder agree on missing assets and beacon markers',t=>{
  const root=temp(t),output=path.join(root,'out')
  for(const mutate of [d=>d.home.role='data-cf-beacon',d=>d.appearance.avatar='assets/absent.jpg',
      d=>d.media.push({path:'uploads/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.webp',alt:''})]){
    const d=structuredClone(fixture)
    mutate(d)
    assert.throws(()=>plan(d,templates,regularFiles('site'),true))
    assert.throws(()=>build(true,d,'site',output))
    assert.ok(!fs.existsSync(output))
  }
})
test('clean release, removed media and disabled gallery, all routes and exact manifest',t=>{
  const root=temp(t),source=path.join(root,'site'),output=path.join(root,'artifact')
  fs.cpSync('site',source,{recursive:true})
  const asset='uploads/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.webp'
  fs.mkdirSync(path.join(source,'uploads'),{recursive:true})
  fs.copyFileSync('site/retro/media/fries-01.webp',path.join(source,asset))
  const d=structuredClone(fixture)
  d.photography=true
  d.photos.push({image:asset,date:'2026-01-02',city:'Test',visible:true,id:'one'})
  d.media.push({path:asset,alt:'Test'})
  const expected=plan(d,templates,regularFiles(source),true)
  const first=build(true,d,source,output)
  assert.deepEqual(first.manifest,expected.manifest)
  for(const [file,text] of expected.pages)assert.equal(read(path.join(output,file)),text)
  assert.match(read(path.join(output,'photography/index.html')),/data-cf-beacon/)
  fs.writeFileSync(path.join(output,'obsolete.html'),'obsolete')
  assert.throws(()=>smoke(output,first.manifest))
  const {manifest}=build(true,fixture,source,output)
  assert.ok(!fs.existsSync(path.join(output,asset)))
  assert.ok(!fs.existsSync(path.join(output,'obsolete.html')))
  assert.doesNotMatch(read(path.join(output,'photography/index.html')),/data-cf-beacon|Test/)
  for(const p of manifest){
    const result=response(output,manifest,'/'+p)
    assert.equal(result.status,200)
    assert.ok(result.headers['Content-Type'])
    assert.ok(fs.statSync(result.file).isFile())
  }
  for(const p of ['admin','photography']){
    assert.equal(response(output,manifest,'/'+p).headers.Location,'/'+p+'/')
    assert.equal(response(output,manifest,'/'+p+'/').status,200)
  }
  assert.deepEqual(Object.keys(JSON.parse(read(path.join(output,'admin/templates.json')))),['home','photography'])
  assert.doesNotMatch(read(path.join(output,'admin/app.js')),/['"]retro['"]/i)
  for(const p of ['/retro','/retro/','/retro/index.html','/retro/app.js','/retro/style.css','/worker/index.ts','/cms/content.json','/../site/script.js','/obsolete.html','/local.json'])
    assert.equal(response(output,manifest,p).status,404)
  const invalid=structuredClone(fixture)
  invalid.home.name='data-cf-beacon'
  assert.throws(()=>build(true,invalid,source,output))
  smoke(output,manifest)
})
test('Pages upload and deploy are gated on pinned Node, typecheck, tests and smoke checks',()=>{
  const yaml=read('.github/workflows/pages.yml')
  assert.equal(yaml.split('      - worker/**').length,3)
  const compiler=JSON.parse(read('worker/tooling/package-lock.json')).packages['node_modules/typescript']
  assert.equal(compiler.version,'6.0.3')
  assert.equal(compiler.resolved,'https://registry.npmjs.org/typescript/-/typescript-6.0.3.tgz')
  assert.match(compiler.integrity,/^sha512-/)
  const steps=['node-version: \'24.22.3\'','working-directory: worker/tooling','npm ci --ignore-scripts --no-audit --no-fund',
    'node worker/tooling/node_modules/typescript/bin/tsc -p worker/tsconfig.json','node --test scripts/*.test.mjs cms/*.test.mjs',
    'node cms/build.mjs --production','actions/upload-pages-artifact','needs: build','actions/deploy-pages']
  let prev=-1
  for(const step of steps){
    const i=yaml.indexOf(step)
    assert.ok(i>prev,step)
    prev=i
  }
  assert.doesNotMatch(yaml,/continue-on-error|always\(\)|\|\| true/)
})

import {confirmPublication,deploymentRevision} from '../site/admin/drafts.js'
test('confirmed publication survives blocked localStorage, aborted or stalled IndexedDB',async()=>{
  const revision='a'.repeat(40)
  for(const failure of ['none','shortcut','quota','stall','both']){
    const events=[]
    const warnings=await confirmPublication({revision},{
      show:id=>events.push(id),
      remember:()=>{events.push('remember');if(['shortcut','both'].includes(failure))throw Error('blocked')},
      persist:()=>{
        events.push('persist')
        if(failure==='stall')return new Promise(()=>{})
        if(['quota','both'].includes(failure))return Promise.reject(Error('quota'))
      }
    },10)
    assert.deepEqual(events,[revision,'remember','persist'])
    assert.equal(warnings.length,failure==='none'?0:failure==='both'?2:1)
    if(['quota','stall','both'].includes(failure))assert.match(warnings.join(' '),/Do not publish it again/)
  }
  const blocked=()=>{throw Error('blocked')}
  assert.equal(deploymentRevision(revision,blocked),revision)
  assert.equal(deploymentRevision(undefined,blocked),undefined)
  let changed=false
  const effect=()=>{changed=true}
  await assert.rejects(confirmPublication({revision:'bad'},{show:effect,remember:effect,persist:effect}),/unconfirmed/)
  assert.equal(changed,false)
})

test('running dev snapshot keeps its own modules, templates and labels through rebuilds',t=>{
  const parent=temp(t),dist=path.join(parent,'dist')
  const server=previewBuild(parent,fixture)
  const served=p=>read(response(server.output,server.manifest,p).file)
  const changed=structuredClone(fixture)
  changed.home.navGames='Different build'
  build(true,changed,'site',path.join(parent,'pages-dist'))
  build(false,changed,'site',dist)
  fs.writeFileSync(path.join(dist,'admin/templates.json'),'{}')
  fs.writeFileSync(path.join(dist,'admin/github.js'),'stale')
  assert.equal(served('/admin/github.js'),read('site/admin/github.js'))
  assert.equal(response(server.output,server.manifest,'/game-details.js').status,404)
  const {doc}=JSON.parse(server.local)
  const preview=render(doc,JSON.parse(served('/admin/templates.json')))
  const html=previewHTML(preview,'home','http://127.0.0.1:4260')
  for(const label of ['Games','Projects','About','Contact','Play on itch.io','GitHub','Email'])
    assert.ok(html.includes(label))
  assert.doesNotMatch(html,/undefined|Different build|cloudflareinsights/)
  assert.equal(served('/index.html'),preview.home)
})
