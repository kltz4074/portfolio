import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {execFileSync} from 'node:child_process'
import original from './baseline.fixture.json' with {type:'json'}
import {render,previewHTML} from '../site/admin/render.js'
import {changes,validate,images,usage} from '../site/admin/model.js'
import {percentage} from '../site/admin/drafts.js'
import {publicPage} from './beacon.mjs'
import {captureDate} from '../site/admin/media.js'

const read=p=>fs.readFileSync(p,'utf8')
const templates=Object.fromEntries(['home','retro','photography'].map(k=>[k,read('cms/'+k+'.html')]))
const draft=()=>structuredClone(original)
test('baseline and edited draft previews load identical project data before layout scripts',()=>{
  const d=draft()
  for(const edit of [false,true]){
    if(edit){
      d.projects[0].title='Edited </script><script> text $&'
      d.games.reverse()
      d.games[1].visible=false
      d.projects.push({...d.projects[1],id:'another',title:'Duplicate'})
      d.home.intro='<b>markup</b>'
    }
    const result=render(d,templates)
    const built=vm.runInNewContext(result.data+'; JSON.stringify(projects)')
    assert.equal(result.projects.filter(p=>p.featured).length,edit?2:3)
    assert.equal(result.projects.filter(p=>!p.featured).length,edit?7:6)
    if(edit)assert.match(result.home,/&lt;b&gt;markup/)
    for(const k of ['home','retro']){
      const html=previewHTML(result,k,'http://localhost')
      assert.doesNotMatch(html,/beacon|src="blob:|src="(?:retro\/)?projects.js"|{{/)
      const json=html.split('id="draft-projects">')[1].split('</script>')[0]
      assert.equal(vm.runInNewContext(read('site/admin/preview.js')+';JSON.stringify(projects)',{
        document:{getElementById:()=>({textContent:json}),addEventListener:()=>{}}
      }),built)
      assert.ok(html.indexOf('/admin/preview.js')<html.indexOf(k==='home'?'src="script.js"':'src="app.js"'))
    }
  }
})
test('all baseline images exist and staged images resolve in all three layouts',()=>{
  const d=draft()
  for(const p of images(d))assert.ok(fs.existsSync('site/'+p))
  const path='uploads/12345678-abcd-1234-abcd-123456789012.webp'
  d.media.push({path,alt:'test'})
  d.games[0].cover=d.games[0].scene=d.games[0].screenshots[0]=d.appearance.avatar=d.appearance.retroFirst=path
  d.photos.push({id:'test',date:'2026-02-01',city:'Test',visible:true,image:path})
  const x=render(d,templates,p=>p===path?'blob:local':p)
  for(const k of ['home','retro','photography'])assert.match(x[k],/src="blob:local"/)
  assert.equal(x.projects[0].screenshots[0],'blob:local')
  assert.equal(x.projects[0].cover,'blob:local')
  assert.equal(usage(d,path).length,4)
  d.media=[]
  assert.throws(()=>validate(d))
})
test('production-only beacon occurs exactly once, excluded from local, admin, inactive gallery and templates',()=>{
  for(const prod of [false,true]){
    execFileSync(process.execPath,['cms/build.mjs',...(prod?['--production']:[])])
    const dir=prod?'pages-dist/':'dist/'
    for(const path of fs.readdirSync(dir,{recursive:true}).map(s=>s.replaceAll('\\','/')).filter(s=>/\.(html|js|json)$/.test(s))){
      const text=read(dir+path)
      const count=prod&&['index.html','retro/index.html',...(JSON.parse(read('cms/content.json')).photography?['photography/index.html']:[])].includes(path)?1:0
      for(const marker of ['static.cloudflareinsights.com/beacon.min.js','data-cf-beacon','2bde2da2dbf447dbac186bc0b1a2a1c3'])
        assert.equal(text.split(marker).length-1,count,path)
    }
    assert.equal(read(dir+'index.html').includes('href="/photography/'),JSON.parse(read('cms/content.json')).photography)
    assert.match(read(dir+'admin/index.html'),/noindex/)
  }
  const gallery=publicPage(render({...original,photography:true},templates).photography,true)
  assert.equal(gallery.split('data-cf-beacon').length,2)
  assert.throws(()=>publicPage(gallery,true))
})
test('unsafe schemas, links, paths, dates and duplicate IDs fail closed',()=>{
  for(const mutate of [
    d=>d.settings.github='javascript:alert(1)',d=>d.games[0].cover='../index.html',
    d=>d.projects[0].id='list',d=>d.games[0].id=d.games[1].id,
    d=>d.games[0].releaseDate='2026-02-30',d=>d.games[0].icon='bad',
    d=>d.media.push({path:'site/script.js',alt:''}),d=>d.games[0].links[0].url='data:text/html,bad',
    d=>d.appearance.avatar='assets/other.svg',d=>d.games[0].screenshots=[]
  ]){const d=draft();mutate(d);assert.throws(()=>validate(d))}
})
test('review and individual discard cover create, edit, reorder, delete and shared fields',()=>{
  const d=draft()
  d.projects.reverse()
  d.games.pop()
  d.projects[0].title='New title'
  d.games.push({...d.games[0],id:'copy'})
  d.home.role='Test'
  d.photography=true
  assert.equal(changes(original,d).length,6)
  for(let i=0;i<6;i++)changes(original,d)[0].undo(d)
  assert.deepEqual(d,original)
})
test('EXIF date only, malformed buffers and country denominators',()=>{
  const a=new Uint8Array(110),v=new DataView(a.buffer)
  a.set([255,216,255,225,0,100,69,120,105,102,0,0,73,73,42,0])
  v.setUint32(16,8,true);v.setUint16(20,1,true);v.setUint16(22,0x8769,true)
  v.setUint32(30,30,true);v.setUint16(42,1,true);v.setUint16(44,0x9003,true)
  v.setUint32(52,60,true);a.set(new TextEncoder().encode('2026:12:21'),72)
  assert.equal(captureDate(a.buffer),'2026-12-21')
  assert.equal(captureDate(a.slice(0,50).buffer),'')
  assert.equal(percentage(1,3),33.33)
  assert.equal(percentage(0,0),0)
})
