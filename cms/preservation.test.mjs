import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {createHash} from 'node:crypto'
import published from './published-a21492b.json' with {type:'json'}
import fixture from './baseline.fixture.json' with {type:'json'}
import {plan,templateNames} from './artifact.mjs'
import {regularFiles} from './build.mjs'
import {changes,prunePhotoUploads,upgradeContent,validate} from '../site/admin/model.js'
import {deploymentKey} from '../site/admin/github.js'
import {deploymentRevision} from '../site/admin/drafts.js'

const read=p=>fs.readFileSync(p,'utf8').replaceAll('\r\n','\n')
const templates=Object.fromEntries(templateNames.map(k=>[k,read('cms/'+k+'.html')]))
const release=d=>plan(d,templates,regularFiles('site'),true)
const data=artifact=>JSON.parse(vm.runInNewContext(artifact.pages.get('retro/projects.js')+';JSON.stringify(projects)'))
const baseline=release(fixture)
const home=baseline.pages.get('index.html')

test('published homepage markup, metadata, all 13 IDs and destinations survive the migration',()=>{
  // Only the approved mailbox and envelope and production beacon differ.
  function normalize(html){
    return html.replaceAll('\r\n','\n').trim()
      .replace(/<!-- Cloudflare Web Analytics -->.*<!-- End Cloudflare Web Analytics -->\n/,'')
      .replaceAll('kltzqu@gmail.com','contact@kltzqu.com')
      .replace(/              <svg[^\n]+\n              (?:Gmail|Email)\n/,'              Email\n')
  }
  assert.equal(normalize(home),normalize(published.html))
  assert.equal(normalize(read('site/index.html')),normalize(published.html))
  const ids=[...home.matchAll(/ id="([^"]+)"/g)].map(m=>m[1])
  assert.equal(ids.length,13)
  for(const [,fragment] of home.matchAll(/href="#([^"]+)"/g))assert.ok(ids.includes(fragment))
  assert.match(home,/stroke-linejoin="round".*<rect.*<path.*\n +Email/)
})
test('all 32 original paths, media bytes, font and original CSS rules survive',()=>{
  assert.equal(published.paths.length,32)
  for(const path of published.paths)assert.ok(baseline.manifest.has(path),path)
  for(const [path,expected] of Object.entries(published.hashes)){
    const bytes=path==='styles.css'?read('site/styles.css').split('\n\n/* Scale the profile')[0]:
      /\.(txt|svg)$/.test(path)?read('site/'+path):fs.readFileSync('site/'+path)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,path)
  }
})
test('nine original records retain order, IDs, text, links, artwork, galleries and video',()=>{
  const current=data(baseline)
  assert.equal(current.length,9)
  assert.deepEqual(current.map(p=>p.title),published.projects.map(p=>p.title))
  published.projects.forEach((old,i)=>{
    const p=current[i]
    for(const [key,value] of Object.entries(old)){
      let expected=value
      if(key==='cover')expected='assets/'+value
      if(key==='scene')expected='retro/media/'+value
      if(key==='screenshots')expected=value.map(s=>'retro/media/'+s)
      if(key==='video')expected={file:'retro/media/'+value.file,poster:'retro/media/'+value.poster}
      assert.deepEqual(p[key],expected,p.title+' / '+key)
    }
  })
})
test('home contact and editable labels survive removal of the Retro page',()=>{
  const d=structuredClone(fixture)
  for(const key of Object.keys(d.home).filter(k=>k.startsWith('nav')||k.endsWith('Label')&&!['downloadsLabel','yearsLabel'].includes(k))){
    d.home[key]='home'+key+' <&"'
  }
  d.photography=true
  d.settings.email='example@example.org'
  const edited=release(d)
  const html=edited.pages.get('index.html')
  for(const key in d.home)if(d.home[key].endsWith('<&"'))assert.ok(html.includes('home'+key+' &lt;&amp;&quot;'),key)
  for(const [artifact,address] of [[baseline,'contact@kltzqu.com'],[edited,d.settings.email]]){
    assert.ok(!artifact.manifest.has('retro/index.html'))
    const page=artifact.pages.get('index.html')
    assert.deepEqual([...page.matchAll(/mailto:([^"]+)"/g)].map(m=>m[1]),[address,address])
    assert.ok(page.includes('>'+address+'</a>'))
    assert.doesNotMatch(page,/gmail\.com/)
  }
  const legacy=structuredClone(fixture)
  legacy.settings.retroEmail='kltzqu@gmail.com'
  delete legacy.home.navGames
  assert.deepEqual(validate(upgradeContent(legacy)),fixture)
  d.home.navGames=' '
  assert.throws(()=>validate(d))
})

// Minimal DOM adapter executes the shipped scripts offline. No layout or codecs.
class Element {
  constructor(tag){
    this.tag=tag
    this.children=[]
    this.classList={toggle(){},add(){}}
  }
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  setAttribute(key,value){this[key]=value}
  querySelector(selector){return lookup(selector)}
  querySelectorAll(tag){return this.children.filter(n=>n.tag===tag)}
  cloneNode(){return new Element(this.tag)}
  showModal(){this.open=true}
  close(){this.open=false;this.onclose()}
}
let nodes
function lookup(id){return nodes[id]??=new Element(id)}
function run(d,events={},motion=false){
  nodes={}
  const artifact=release(d)
  const context=vm.createContext({
    document:{createElement:t=>new Element(t),querySelector:lookup,addEventListener:(type,fn)=>events[type]=fn},
    Image:class extends Element{constructor(){super('img')}},
    matchMedia:()=>({matches:motion})
  })
  const scripts=[...artifact.pages.get('index.html').matchAll(/<script defer src="([^"]+)"/g)]
  for(const [,path] of scripts)vm.runInContext(artifact.pages.get(path)??read('site/'+path),context)
}
test('wallpaper only changes on a new game, never on continuous mouse movement',()=>{
  const events={}
  run(fixture,events,true)
  assert.equal(events.pointermove,undefined)
  const updates=[]
  lookup('.scenes').children.forEach((node,index)=>node.classList.toggle=(name,on)=>updates.push([index,name,on]))
  const card=lookup('#games').children[1]
  card.onpointerenter({pointerType:'touch'})
  assert.equal(updates.length,0)
  for(let i=0;i<100;i++)card.onpointerenter({pointerType:'mouse'})
  assert.deepEqual(updates,[[0,'active',false],[1,'active',true]])
  lookup('#games').onpointerleave()
  assert.deepEqual(updates.at(-1),[0,'active',true])
  assert.match(read('site/styles.css'),/prefers-reduced-motion: no-preference/)
})
test('game covers and links, wraparound arrows, keyboard, project anchors and video controls',()=>{
  run(fixture)
  const cards=lookup('#games').children,rows=lookup('#list').children
  assert.equal(cards.length,3)
  assert.equal(rows.length,6)
  cards.forEach((card,i)=>{
    const original=published.projects[i], [cover,preview]=card.children
    assert.equal(cover.href,original.links[0].url)
    assert.equal(cover.children[0].children[0].src,'assets/'+original.cover)
    preview.onclick()
    const viewer=lookup('#screenshot-viewer')
    const src=()=>lookup('#screen').children[0].src
    assert.ok(viewer.open)
    assert.equal(src(),'retro/media/'+original.screenshots[0])
    lookup('#back').onclick()
    assert.equal(src(),'retro/media/'+original.screenshots.at(-1))
    viewer.onkeydown({key:'ArrowRight'})
    assert.equal(src(),'retro/media/'+original.screenshots[0])
    lookup('#forward').onclick()
    assert.equal(src(),'retro/media/'+original.screenshots[1])
    lookup('#close').onclick()
    assert.equal(lookup('#screen').children.length,0)
  })
  rows.forEach((row,i)=>{
    const original=published.projects[i+3]
    if(original.id)assert.equal(row.id,original.id)
    assert.deepEqual(row.children[1].children[0].children.map(a=>a.href),original.links.map(a=>a.url))
    row.children[0].onclick()
    const item=lookup('#screen').children[0]
    if(original.video){
      assert.equal(item.tag,'video')
      assert.ok(item.controls&&item.playsInline&&item.muted&&item.autoplay)
      assert.equal(item.poster,'retro/media/'+original.video.poster)
      assert.equal(item.src,'retro/media/'+original.video.file)
    }else assert.equal(item.src,'retro/media/'+original.screenshots[0])
    lookup('#close').onclick()
  })
})
test('featured and catalog games keep direct links without a details panel',()=>{
  const d=structuredClone(fixture),game=d.games[0]
  game.fullDescription='Retained long copy'
  const fields=['genres','tags','roles','team','jam','rankings','achievements']
  for(const key of fields)game[key]='<'+key+'>'
  game.releaseDate='2026-12-01'
  game.links.push({label:'More',url:'https://example.org/'})
  game.trailer='https://example.org/trailer'
  for(const featured of [true,false]){
    game.featured=featured
    run(d)
    const card=lookup(featured?'#games':'#list').children[0]
    const root=featured?card:card.children[1]
    assert.ok(!root.children.some(n=>n.tag==='details'))
    if(!featured)assert.deepEqual(root.children[0].children.map(n=>n.href),[...game.links.map(l=>l.url),game.trailer])
    const visible=node=>[node.textContent,...node.children.map(visible)].join(' ')
    assert.ok(!visible(card).includes(game.description))
    assert.ok(!visible(card).includes(game.fullDescription))
    assert.ok(visible(lookup('#list')).includes(d.projects[0].description))
    if(featured){
      assert.equal(card.children[0].href,game.links[0].url)
    }
  }
})
test('game captions remain visible without legacy summaries',()=>{
  const d=structuredClone(fixture), game=d.games[0]
  game.shortDescription='  Stay quiet.  '
  d.games[1].shortDescription='   '
  run(d)
  const [card,blank]=lookup('#games').children
  assert.equal(card.querySelectorAll('p').length,0)
  assert.equal(card.querySelectorAll('small')[0].textContent,game.highlight || game.tools)
  assert.equal(blank.querySelectorAll('p').length,0)
  game.featured=false
  run(d)
  assert.equal(lookup('#list').children[0].children[1].querySelectorAll('p').length,0)
})
test('deleted and discarded photos prune only newly unreferenced staged files',()=>{
  const path='uploads/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.webp'
  for(const keep of ['none','duplicate','avatar','cover','published','discard']){
    const doc=structuredClone(fixture),base=structuredClone(fixture),files={[path]:new Blob(['local'])}
    const media={path,alt:''}
    doc.media.push(media)
    doc.photos.push({image:path,id:'one',visible:true,city:'Test',date:'2026-01-01'})
    if(keep==='duplicate')doc.photos.push({...doc.photos[0],id:'two',visible:false})
    if(keep==='avatar')doc.appearance.avatar=path
    if(keep==='cover')doc.games[0].cover=path
    if(keep==='published')base.media.push(media)
    const previous=doc.photos.map(p=>p.image)
    if(keep==='discard')changes(base,doc).find(c=>c.after?.id==='one').undo(doc)
    else doc.photos.shift()
    prunePhotoUploads({base,doc,files},previous)
    const retained=!['none','discard'].includes(keep)
    assert.equal(!!files[path],retained,keep)
    assert.equal(doc.media.includes(media),retained,keep)
    if(!retained)assert.ok(!release(doc).manifest.has(path))
  }
})
test('active guide rejects legacy PAT instructions and scopes the deployment shortcut',()=>{
  const text=read('README.md')
  assert.match(text,/\[SETUP.md\]\(SETUP.md\)/)
  assert.match(text,/Legacy editorial/)
  assert.doesNotMatch(text,/personal access token|fine-grained|kltz4074\.github\.io/i)
  assert.equal(deploymentKey,'cms:lastCommit:kltz4074/portfolio:main')
  assert.equal(deploymentRevision(undefined,()=>null),undefined)
  assert.equal(deploymentRevision(undefined,()=>'a'.repeat(40)),'a'.repeat(40))
  assert.doesNotMatch(read('site/admin/app.js'),/localStorage\.lastCommit/)
})

test('project covers work alone or with galleries in both shelf and archive',()=>{
  const d=structuredClone(fixture),p=d.projects[0]
  p.cover=d.games[0].cover
  d.media.push({path:p.cover,alt:'Cover artwork'})
  for(const featured of [false,true])for(const shots of [fixture.projects[0].screenshots,[]]){
    p.featured=featured
    p.screenshots=shots
    run(d)
    const card=featured?lookup('#games').children.at(-1):lookup('#list').children[0]
    const image=featured?card.children[0].children[0].children[0]:card.children[0].children[0]
    assert.equal(image.src,p.cover)
    assert.equal(image.alt,'Cover artwork')
    card.children[featured?1:0].onclick()
    const full=lookup('#screen').children[0]
    assert.equal(full.src,shots[0]||p.cover)
    if(!shots.length)assert.equal(full.alt,'Cover artwork')
  }
})
test('demo, poster and screenshot coexist with playable controls and independent alt text',()=>{
  const d=structuredClone(fixture),p=d.projects[1]
  p.cover=d.games[1].cover
  p.screenshots=[d.projects[0].screenshots[0]]
  d.media.push({path:p.video.file,alt:'Training demo'},{path:p.screenshots[0],alt:'Engine screenshot'})
  run(d)
  const button=lookup('#list').children[1].children[0]
  assert.equal(button.children[0].src,p.cover)
  button.onclick()
  const current=()=>lookup('#screen').children[0]
  assert.equal(current().tag,'video')
  assert.equal(current().poster,p.video.poster)
  assert.equal(current()['aria-label'],'Training demo')
  assert.equal(lookup('.switch').hidden,false)
  lookup('#forward').onclick()
  assert.equal(current().src,p.screenshots[0])
  assert.equal(current().alt,'Engine screenshot')
  lookup('#back').onclick()
  assert.equal(current().src,p.video.file)
  const video=p.video
  delete p.video
  run(d)
  lookup('#list').children[1].children[0].onclick()
  assert.equal(current().tag,'img')
  for(const file of ['../other.webm','https://example.org/demo.webm','assets/unknown.webm']){
    p.video={...video,file}
    assert.throws(()=>release(d))
  }
})
test('custom media text is escaped in static images and retained in gallery data',()=>{
  const d=structuredClone(fixture),path=d.appearance.avatar
  d.photography=true
  d.photos.push({id:'sample',image:path,date:'2026-01-02',city:'Test',visible:true})
  d.media.push({path,alt:'A "portrait" <test>'})
  d.games[0].cover=path
  const artifact=release(d)
  for(const page of ['index.html','photography/index.html'])
    assert.match(artifact.pages.get(page),/alt="A &quot;portrait&quot; &lt;test&gt;"/)
  assert.equal(data(artifact)[0].coverAlt,d.media[0].alt)
})
