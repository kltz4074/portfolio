import {changes,prunePhotoUploads,upgradeContent,validate,sections,images,usage,upload,same} from './model.js'
import {render,previewHTML} from './render.js'
import {drafts,percentage,endSession,confirmPublication,deploymentRevision} from './drafts.js'
import {commitLink,runLink,deploymentKey} from './github.js'
import {optimize,encode} from './media.js'
import {apiOrigin as api,siteOrigin} from './target.js'

const $=s=>document.querySelector(s)
const local=location.origin==='http://127.0.0.1:4260'
const workspace=$('#workspace'), main=$('article'), dialog=$('dialog'), pane=$('dialog section')
const clone=value=>structuredClone(value)
let session,db,server,state,doc,page='Dashboard',timer,toastTimer,saving=0,dirty=false,busy=false
let undo=[],selected=new Set(),pending=Promise.resolve(),version=0
const urls=new Map()
let confirmedRevision,refreshAfterEdit=false
const receipt=el('section','',{hidden:true})
receipt.setAttribute('role','status')
$('#notice').after(receipt)
const names={Games:'games',Projects:'projects',Photography:'photos','Media Library':'media'}
const label=k=>k.replace(/([A-Z])/g,' $1').replace(/^./,s=>s.toUpperCase())
function el(tag,content='',props={}){
  const node=Object.assign(document.createElement(tag),props)
  node.append(...(Array.isArray(content)?content:[content]))
  return node
}
const button=(t,onclick,className='')=>el('button',t,{onclick,className})
const link=(t,href)=>el('a',t,{href,target:'_blank',rel:'noopener'})
const bar=(...nodes)=>el('div',nodes,{className:'bar'})
const row=(...nodes)=>el('div',nodes,{className:'row'})
const grow=(...nodes)=>el('div',nodes,{className:'grow'})
const option=(values,change)=>el('select',values.map(v=>new Option(v,v)),{onchange:e=>change(e.target.value)})
const size=n=>(n/1048576).toFixed(2)+' MiB'
function toast(msg){
  $('output').textContent=msg
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('output').textContent='',4000)
}
function problem(e){alert(e.message||'Operation failed')}
window.onunhandledrejection=e=>{e.preventDefault();problem(e.reason)}
function modal(title,...nodes){
  $('dialog strong').textContent=title
  pane.replaceChildren(...nodes)
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
$('dialog button').onclick=()=>dialog.close()
dialog.onclose=()=>pane.replaceChildren()
async function call(path,data){
  if(local)throw Error('Service disabled in local preview')
  const r=await fetch(api+path,{credentials:'include',cache:'no-store',redirect:'error',
    ...(data?{method:'POST',headers:{'X-CSRF':session.csrf,'Content-Type':'application/json'},body:JSON.stringify(data)}:{})})
  const result=await r.json()
  if(!r.ok)throw Object.assign(Error(result.error||'Request failed'),{status:r.status})
  return result
}
function source(path){
  const blob=state.files[path]
  if(!blob)return '/'+path
  if(!urls.has(blob))urls.set(blob,URL.createObjectURL(blob))
  return urls.get(blob)
}
function thumb(path){
  if(!path)return ''
  if(path.endsWith('.webm'))return el('video','',{src:source(path),controls:true,preload:'metadata'})
  return el('img','',{src:source(path),loading:'lazy',decoding:'async',alt:doc.media.find(m=>m.path===path)?.alt||''})
}
function count(){
  const n=changes(state.base,doc).length
  $('#review').textContent='Review · '+n
  $('#publish').disabled=local||busy||!n||state.revision!==server.revision
  $('#undo').disabled=!undo.length||busy
}
function save(){
  clearTimeout(timer)
  timer=null
  const v=++version
  dirty=true
  $('#saved').textContent='Saving…'
  saving++
  pending=Promise.resolve().then(()=>db.save(state)).then(()=>{
    if(version===v){dirty=false;$('#saved').textContent='Saved locally'}
  }).catch(e=>{$('#saved').textContent='Save failed';throw e}).finally(()=>saving--)
  return pending
}
function change(fn,redraw=true,typing=false){
  if(busy)return
  if(!typing||!timer){
    undo.push({...state,doc:clone(doc),files:{...state.files}})
    if(undo.length>25)undo.shift()
  }
  const previousPhotos=doc.photos.map(p=>p.image)
  fn()
  prunePhotoUploads(state,previousPhotos)
  dirty=true
  $('#saved').textContent='Saving…'
  clearTimeout(timer)
  timer=setTimeout(()=>{timer=null;save()},300)
  if(dialog.open)refreshAfterEdit=true
  if(redraw&&!dialog.open)draw()
  else count()
}
window.onbeforeunload=e=>{if(dirty||saving||busy){e.preventDefault();e.returnValue=true}}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&dirty&&!busy)save()})
function reset(){
  state={base:server.doc,doc:clone(server.doc),revision:server.revision,files:{}}
  doc=state.doc
  undo=[]
  selected.clear()
}
function go(next){
  dialog.close()
  if(page===next&&!refreshAfterEdit&&names[page])return
  page=next
  selected.clear()
  draw()
  scrollTo(0,0)
}
function draw(){
  refreshAfterEdit=false
  count()
  for(const b of document.querySelectorAll('nav button'))b.setAttribute('aria-current',String(b.textContent===page))
  $('#notice').textContent=state.revision!==server.revision?'Repository changed. Export your draft before reconciling. Publishing blocked.':
    local?'Local preview · Publishing and external integrations disabled.':''
  main.replaceChildren(el('h1',page))
  if(names[page])return catalog(names[page])
  if(page==='Pages')return main.append(el('h2','Home'),...fields(doc.home))
  if(page==='Appearance'){
    main.append(imageField(doc.appearance,'avatar'),button('Reset to saved image',()=>change(()=>doc.appearance.avatar=state.base.appearance.avatar)))
    for(const p of [...doc.games,...doc.projects])if(p.featured)main.append(imageField(p,'scene',p.title+' background'))
    return
  }
  if(page==='Settings')return settings()
  if(page==='History')return historyList(main)
  if(page==='Analytics')return analytics(main)
  const stats=el('div','',{className:'stats'})
  for(const [k,v] of Object.entries({Games:'games',Projects:'projects',Photographs:'photos',Local:null})){
    stats.append(el('div',[el('small',v?(local?'Baseline ':'Published ')+k:'Local changes'),el('strong',v?server.doc[v].filter(p=>p.visible&&(v!=='photos'||server.doc.photography)).length:changes(state.base,doc).length)]))
  }
  main.append(stats,bar(button('+ Add game',()=>add('games')),button('+ Add project',()=>add('projects')),button('Upload photographs',()=>{go('Photography');$('.drop input').click()}),link('Open website ↗','/')))
  if(local)return main.append(el('p','Edits stay in this browser on this device. Export from Settings for recovery.'))
  const a=el('div'),b=el('div'),c=el('div')
  main.append(el('h2','Pages deployment'),a,el('h2','Last 7 days'),b,el('h2','Recent updates'),c)
  deployment(a,deploymentRevision(confirmedRevision,()=>localStorage.getItem(deploymentKey)))
  report(b,7,true)
  historyList(c,true)
}
function input(name,value,set,type='text'){
  const text=type==='textarea',bool=type==='checkbox'
  const field=el(text?'textarea':'input','',text?{}:{type})
  if(bool)field.checked=!!value
  else field.value=value??''
  field.oninput=()=>set(bool?field.checked:field.value)
  return el('label',bool?[field,name]:[name,field])
}
function fields(obj,keys=Object.keys(obj)){
  return keys.map(k=>k==='ogImage'?imageField(obj,k):input(label(k),obj[k],v=>change(()=>obj[k]=v,false,true),
    typeof obj[k]==='boolean'?'checkbox':k==='releaseDate'?'date':/description|experience|intro|inspiration|journal|team|roles|achievements/i.test(k)||obj[k]?.length>80?'textarea':'text'))
}
const library=()=>[...new Set([...server.media.filter(m=>!upload.test(m.path)).map(m=>m.path),...doc.media.map(m=>m.path)])]
function imageField(obj,k,title=label(k),refresh=draw){
  const select=option(['Choose image',...library().filter(p=>!p.endsWith('.webm'))],v=>{
    change(()=>obj[k]=v==='Choose image'?'':v,false)
    refresh()
  })
  select.value=obj[k]||'Choose image'
  return el('label',[title,row(thumb(obj[k]),grow(select))])
}
function add(group,p){
  const item=p?clone(p):{title:'',description:'',category:group==='games'?'games':'apps',tools:'',status:'dev',links:[],screenshots:[],cover:'',scene:'',featured:group==='games',visible:true}
  item.id=crypto.randomUUID()
  if(p)item.title+=' copy'
  go(group==='games'?'Games':'Projects')
  change(()=>doc[group].push(item))
  edit(group,item)
}
function edit(group,p){
  const again=()=>edit(group,p)
  const refresh=again
  if(group==='photos')return modal('Photograph',imageField(p,'image','Image',refresh),input('Capture date',p.date,v=>change(()=>p.date=v),'date'),...fields(p,['city','visible']),button('Done',()=>dialog.close()))
  const game=group==='games'
  modal(game?'Game':'Project',...fields(p,['title','description','fullDescription',...(game?[]:['category']),'tools','status','featured','visible','highlight']),
    imageField(p,'cover','Cover',refresh),imageField(p,'scene','Background',refresh),
    el('h2','Screenshots'))
  p.screenshots.forEach((v,i)=>pane.append(imageField(p.screenshots,i,'Image '+(i+1),refresh),
    bar(button('Remove',()=>{change(()=>p.screenshots.splice(i,1));again()}),i?button('Move up',()=>{change(()=>move(p.screenshots,i,i-1));again()}):'')))
  pane.append(button('Add screenshot',()=>{change(()=>p.screenshots.push(''));again()}),drop(false,again),el('h2','Links'),el('p','The first link opens from the title and cover.'))
  p.links.forEach((l,i)=>pane.append(...fields(l,['label','url']),bar(button('Remove link',()=>{change(()=>p.links.splice(i,1));again()}),i?button('Make primary',()=>{change(()=>move(p.links,i,0));again()}):'')))
  for(const title of game?['Play on itch.io','Additional link']:['Code on GitHub','Live website','Additional link'])
    pane.append(button('+ '+title,()=>{change(()=>p.links.push({label:title,url:''}));again()}))
  const demos=option(['No local demo',...library().filter(path=>path.endsWith('.webm'))],file=>{
    change(()=>{
      if(file==='No local demo')delete p.video
      else p.video={file,poster:p.video?.poster||p.cover||p.screenshots[0]||''}
    })
    again()
  })
  demos.value=p.video?.file||'No local demo'
  pane.append(el('h2','Video'),el('label',['Repository WebM',demos]))
  if(p.video)pane.append(imageField(p.video,'poster','Video poster',refresh),thumb(p.video.file))
  pane.append(input('Trailer link (HTTPS)',p.trailer,v=>change(()=>p.trailer=v,false,true)),...fields(p,[...(game?['releaseDate','genres','tags','roles','team','jam','rankings','achievements']:[])]),button('Done',()=>dialog.close(),'primary'))
}
function move(list,from,to){list.splice(to,0,list.splice(from,1)[0])}
dialog.addEventListener('close',()=>{if(doc&&refreshAfterEdit)draw()})

function drop(photos,done=()=>{}){
  const status=el('small')
  const file=el('input','',{type:'file',multiple:true,accept:'image/png,image/jpeg,image/webp'})
  const area=el('div',['Drop images here or choose files',file,status],{className:'drop'})
  async function load(files){
    if(busy)return
    const batch=[...files]
    busy=true
    workspace.inert=true
    const results=[]
    try{
      for(const f of batch){
        status.textContent='Optimizing '+(results.length+1)+' / '+batch.length
        results.push(await optimize(f))
      }
    }finally{busy=false;workspace.inert=false;status.textContent='';file.value=''}
    change(()=>{
      for(const {blob,date} of results){
        const path='uploads/'+crypto.randomUUID()+'.webp'
        state.files[path]=blob
        doc.media.push({path,alt:''})
        if(photos)doc.photos.push({id:crypto.randomUUID(),image:path,date,city:'',visible:true})
      }
    })
    done()
    toast(results.length+' staged')
  }
  file.onchange=()=>load(file.files)
  area.ondragover=e=>e.preventDefault()
  area.ondrop=e=>{e.preventDefault();load(e.dataTransfer.files)}
  return area
}
function remove(group,items){
  if(group==='media'){
    for(const {path} of items){
      if(!upload.test(path))return alert('Original site files are protected.')
      if(usage(doc,path).length||usage(server.doc,path).length)return alert('Remove references and publish that change first.')
    }
  }
  if(!confirm('Remove '+items.length+' item(s) from the draft?'))return
  change(()=>{
    doc[group]=doc[group].filter(p=>!items.some(x=>(x.path||x.id)===(p.path||p.id)))
    if(group==='media')for(const m of items)delete state.files[m.path]
    selected.clear()
  })
}
function catalog(group){
  const photos=group==='photos',media=group==='media',entries=media?library().map(path=>({path})):doc[group]
  const id=p=>p.id||p.path
  if(photos)main.append(input('Enable public photography page and navigation',doc.photography,v=>change(()=>doc.photography=v),'checkbox'))
  if(media||photos)main.append(drop(photos))
  const toolbar=bar(),list=el('div')
  let queued=false
  const search=el('input','',{type:'search',placeholder:'Filter '+page.toLowerCase(),oninput:()=>{
    if(queued)return
    queued=true
    requestAnimationFrame(()=>{queued=false;if(list.isConnected)refresh()})
  }})
  const filter=option(media?['All','Staged','Referenced','Unused']:['All','Visible','Hidden'],refresh)
  const sort=option(['Manual order','A to Z','Z to A'],refresh)
  for(const [node,name] of [[search,'Search'],[filter,'Filter'],[sort,'Order']])node.setAttribute('aria-label',name)
  main.append(bar(search,filter,sort,button('Preview',()=>preview(photos?'photography':'home'))),toolbar,list)
  function refresh(){
    const title=p=>p.title||p.city||p.path||'Untitled'
    const match=p=>media?(filter.value==='Staged'?!!state.files[p.path]:!!usage(doc,p.path).length===(filter.value==='Referenced')):p.visible===(filter.value==='Visible')
    const query=search.value.toLowerCase()
    const visible=entries.filter(p=>(filter.value==='All'||match(p))&&(!query||JSON.stringify(p).toLowerCase().includes(query)))
    if(sort.selectedIndex)visible.sort((a,b)=>title(a).localeCompare(title(b))*(sort.selectedIndex===1?1:-1))
    updateToolbar(visible)
    renderRows(visible,title)
  }
  function updateToolbar(visible){
    const picked=entries.filter(p=>selected.has(id(p)))
    function sync(){
      const boxes=list.querySelectorAll('input[type=checkbox]')
      visible.forEach((p,i)=>boxes[i].checked=selected.has(id(p)))
      updateToolbar(visible)
    }
    toolbar.replaceChildren(button('Select shown',()=>{visible.forEach(p=>selected.add(id(p)));sync()}))
    if(!media&&!photos)toolbar.append(button('+ Add '+(group==='games'?'game':'project'),()=>add(group),'primary'))
    if(picked.length){
      toolbar.append(button('Clear '+picked.length,()=>{selected.clear();sync()}),button('Delete',()=>remove(group,picked),'danger'))
      if(photos)for(const k of ['date','city'])toolbar.append(button('Set '+k,()=>{
        const field=el('input','',{type:k==='date'?'date':'text',required:true})
        modal('Update '+picked.length+' photographs',el('label',[label(k),field]),button('Apply',()=>{
          if(!field.reportValidity()||!field.value.trim())return
          change(()=>picked.forEach(p=>p[k]=field.value.trim()))
          dialog.close()
        },'primary'))
      }))
      if(!media)for(const v of [true,false])toolbar.append(button(v?'Show':'Hide',()=>change(()=>picked.forEach(p=>p.visible=v))))
    }
  }
  function renderRows(visible,title){
    list.replaceChildren()
    if(!visible.length)list.append(el('p','No matching items.'))
    for(const p of visible){
      const i=entries.indexOf(p),path=p.path||p.image||p.cover||p.screenshots?.[0]||p.video?.poster
      const img=thumb(path)
      const info=el('p',photos?p.date:p.status||'')
      const box=el('input','',{type:'checkbox',checked:selected.has(id(p)),onchange:()=>{
        if(box.checked)selected.add(id(p));else selected.delete(id(p))
        updateToolbar(visible)
      }})
      box.setAttribute('aria-label','Select '+title(p))
      const line=row(box,img,grow(el('strong',title(p)),info))
      if(media){
        const bytes=state.files[path]?.size??server.media.find(m=>m.path===path)?.size
        info.textContent=[state.files[path]?'Local':'Repository',bytes?size(bytes):'',usage(doc,path).join(', ')||'Unused'].join(' · ')
        img.onload=()=>info.textContent+=' · '+img.naturalWidth+' × '+img.naturalHeight
        line.append(button('Details',()=>{
          const m=doc.media.find(v=>v.path===path)
          modal('Media',thumb(path),el('p',path),input(path.endsWith('.webm')?'Video accessibility label':'Alt text',m?.alt||'',v=>change(()=>{
            let entry=doc.media.find(x=>x.path===path)
            if(!entry){entry={path,alt:''};doc.media.push(entry)}
            entry.alt=v
          },false,true)))
          pane.firstChild.className='preview'
        }))
      }else{
        if(!p.visible)info.textContent+=' · Hidden'
        line.append(button('Edit',()=>edit(group,p)))
        if(!photos)line.append(button('Duplicate',()=>add(group,p)))
        if(!sort.selectedIndex){
          line.draggable=true
          line.ondragstart=e=>e.dataTransfer.setData('application/x-position',String(i))
          line.ondragover=e=>e.preventDefault()
          line.ondrop=e=>{
            e.preventDefault()
            const n=e.dataTransfer.getData('application/x-position')
            if(/^\d+$/.test(n)&&entries[n])change(()=>move(entries,+n,i))
          }
          for(const step of [-1,1])if(entries[i+step]){
            const b=button(step===1?'↓':'↑',()=>change(()=>move(entries,i,i+step)))
            b.setAttribute('aria-label',step===1?'Move down':'Move up')
            line.append(b)
          }
        }
      }
      list.append(line)
    }
  }
  refresh()
}
let templateRequest
async function preview(k='home'){
  templateRequest??=fetch('templates.json').then(r=>{
    if(!r.ok)throw Error('Preview templates unavailable')
    return r.json()
  }).catch(e=>{templateRequest=null;throw e})
  const templates=await templateRequest
  validate(doc)
  const inline=new Map()
  for(const path of new Set(images(doc)))if(state.files[path])inline.set(path,'data:image/webp;base64,'+await encode(state.files[path]))
  const result=render(doc,templates,p=>inline.get(p)||p)
  const frame=el('iframe','',{title:'Local preview'})
  frame.setAttribute('sandbox','allow-scripts')
  frame.referrerPolicy='no-referrer'
  frame.setAttribute('allow',"camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'")
  frame.srcdoc=previewHTML(result,k,location.origin)
  modal('Draft preview',bar(...['home','photography'].map(v=>button(label(v),()=>preview(v)))),frame)
}
function review(publish=false){
  const items=changes(state.base,doc)
  modal('Review local changes',el('p','Drafts stay in this browser. Published files, including hidden entries, can be read in Git history.'))
  for(const item of items){
    const details=el('details',[el('summary',item.label),el('pre',JSON.stringify({before:item.before,after:item.after},null,2))],{className:'grow'})
    pane.append(row(details,button('Discard',()=>{
      const next=clone(doc)
      item.undo(next)
      if(images(next).some(p=>upload.test(p)&&!next.media.some(m=>m.path===p)))return alert('Discard dependent changes first.')
      change(()=>{doc=state.doc=next})
      review()
    })))
  }
  pane.append(bar(button('Preview',()=>preview()),button('Discard all',()=>{
    if(confirm('Discard all drafts and use the latest loaded content?')){reset();save();dialog.close();draw()}
  },'danger')))
  if(publish&&!$('#publish').disabled)pane.append(button('Publish '+items.length+' changes',publishAll,'primary'))
}
async function publishAll(){
  if(busy||local||state.revision!==server.revision)return
  validate(doc)
  const files={}
  busy=true
  dialog.close()
  workspace.inert=true
  try{
    await save()
    const additions=doc.media.filter(m=>state.files[m.path]&&!server.media.some(s=>s.path===m.path))
    for(const [i,m] of additions.entries()){
      $('#saved').textContent='Preparing '+(i+1)+' / '+additions.length
      files[m.path]=await encode(state.files[m.path])
    }
    const data={doc,revision:state.revision,files,restore:state.restore}
    if(additions.length>20||new Blob([JSON.stringify(data)]).size>14000000)throw Error('Publish up to 20 new uploads and 14 MB per request. Your draft is retained.')
    $('#saved').textContent='Publishing…'
    const result=await call('/publish',data)
    const warnings=await confirmPublication(result,{
      show(revision){
        confirmedRevision=revision
        receipt.hidden=false
        receipt.replaceChildren(link('Commit confirmed · '+revision,commitLink(revision)),
          el('p','Deployment is tracked separately below. Checking local draft cleanup…'))
        $('#saved').textContent='Commit confirmed'
        server={doc,revision,media:result.media??[...server.media,...additions]}
        reset()
        go('Dashboard')
      },
      remember:revision=>{localStorage.setItem(deploymentKey,revision)},
      persist:()=>db.save(state)
    })
    receipt.querySelector('p').textContent=warnings.join(' ')||'Draft cleared locally. Check the dashboard for deployment status.'
  }finally{busy=false;workspace.inert=false;count();if($('#saved').textContent==='Publishing…')$('#saved').textContent='Check history'}
}
async function deployment(target,id){
  target.textContent='Checking…'
  try{
    const run=await call('/deployment'+(id?'?revision='+id:''))
    target.replaceChildren(bar(run.state,run.id?link('Workflow ↗',runLink(run.id)):'',button('Refresh',()=>deployment(target,id))))
    if(run.state.startsWith('Deployment '))target.append(el('p','Inspect and rerun the failed job in Actions. The content is already committed.'))
  }catch(e){target.textContent=e.message}
}
async function historyList(target,short=false){
  if(local)return target.append(el('p','GitHub history is unavailable in local preview.'))
  try{
    const list=await call('/history')
    if(!list.length)target.append(el('p','No content commits yet.'))
    for(const c of list.slice(0,short?4:30)){
      const status=el('div')
      const line=row(grow(link(c.message,commitLink(c.revision)),el('p',new Date(c.date).toLocaleString()),status))
      if(!short)line.append(button('Status',()=>deployment(status,c.revision)),button('Stage restore',async()=>{
        if(state.revision!==server.revision)throw Error('Reconcile the existing draft before restoring.')
        const base=server.revision
        const old=await call('/restore?revision='+c.revision+'&base='+base)
        if(old.revision!==c.revision||old.base!==server.revision||state.revision!==base||busy)
          throw Error('Restore could not be verified. Your draft was kept.')
        validate(old.doc)
        const message='Replace your draft for review? Publishing would restore '+old.restored+
          ' historical uploads and remove '+old.removed+' current uploads. Restored images may be unavailable in preview until deployment.'
        if(confirm(message)){
          change(()=>{state.restore=c.revision;state.doc=doc=old.doc;state.files={}})
          review()
        }
      }))
      target.append(line)
    }
  }catch(e){target.append(el('p',e.message))}
}
function analytics(target){
  const output=el('div')
  const start=el('input','',{type:'date'}),end=el('input','',{type:'date'})
  start.setAttribute('aria-label','Start date UTC')
  end.setAttribute('aria-label','End date UTC')
  target.append(bar(...[1,7,30,90].map(n=>button(n===1?'24 hours':n+' days',()=>report(output,n)))),
    el('p','Custom dates in UTC'),bar(start,end,button('Apply',()=>report(output,0,false,start.value,end.value))),output)
  report(output,7)
}
async function report(out,days,short=false,from,to){
  out.textContent='Loading…'
  if(local){out.textContent='Analytics is disabled in local preview.';return}
  try{
    const end=days?new Date():new Date(Math.min(Date.now(),Date.parse(to)+86400000))
    const start=days?new Date(+end-days*86400000):new Date(from)
    if(!(end>start))throw Error('Choose a valid date range')
    const result=await call('/analytics?'+new URLSearchParams({start:start.toISOString(),end:end.toISOString()}))
    if(!result.available){out.textContent='Web Analytics is not configured.';return}
    const {total,groups}=result
    out.textContent=total.views?total.views+' page views'+(total.visits==null?'':' · '+total.visits+' recorded visits'):'No recorded views for this period.'
    if(short||!total.views)return
    for(const [k,items] of Object.entries(groups)){
      if(!items?.length)continue
      const country=k==='countryName',metric=country&&total.visits!=null?'visits':'views'
      out.append(el('h2',label(k)+' · '+(metric==='views'?'page views':'recorded visits')))
      if(k==='date')items.sort((a,b)=>a.name.localeCompare(b.name))
      if(country){
        const other=total[metric]-items.reduce((n,p)=>n+p[metric],0)
        if(other>0)items.push({name:'Other', [metric]:other})
      }
      for(const item of items){
        let name=item.name
        if(country&&/^[A-Z]{2}$/.test(name))name=String.fromCodePoint(...[...name].map(c=>127397+c.charCodeAt(0)))+' '+new Intl.DisplayNames(['en'],{type:'region'}).of(name)
        const percent=percentage(item[metric],total[metric])
        out.append(row(grow(name),String(item[metric]),country?el('progress','',{value:percent,max:100}):'',country?percent+'%':''))
      }
    }
  }catch(e){out.textContent=e.message}
}
async function logout(clear=false){
  if(clear&&!confirm('Delete the draft and all staged files from this browser and log out?'))return
  busy=true
  clearTimeout(timer)
  workspace.inert=true
  const result=await endSession(()=>call('/logout',{}),()=>{
    if(!db||!state)throw Error('Storage unavailable')
    return clear?db.clear():save()
  })
  const status=result.saved?(clear?'Local draft removed.':'Drafts are retained in this browser on this device.'):
    'Local storage failed. Earlier drafts may remain. Recent changes might not have been saved.'
  if(!result.revoked){
    busy=false
    workspace.inert=false
    if(clear&&result.saved){reset();dirty=false;draw()}
    alert('Server logout was not confirmed. Retry logout. '+status)
    return
  }
  dirty=false
  saving=0
  busy=false
  workspace.hidden=true
  workspace.replaceChildren()
  dialog.close()
  pane.replaceChildren()
  doc=state=session=server=null
  undo=[]
  for(const u of urls.values())URL.revokeObjectURL(u)
  urls.clear()
  const gate=$('#gate')
  gate.hidden=false
  gate.replaceChildren(el('h1','Signed out'),el('p',status),button('Return to sign in',()=>location.reload()))
  if(!clear||!result.saved)gate.append(button('Remove local draft',async()=>{
    if(!confirm('Remove the local draft and staged media from this browser?'))return
    try{await (db||await drafts()).clear();gate.querySelector('p').textContent='Local draft removed.'}
    catch{alert('Removal failed. Clear site data in this browser to remove drafts.')}
  }))
}
function settings(){
  const bytes=server.size??server.media.reduce((s,m)=>s+(m.size||0),0)
  main.append(el('p',local?'Local preview · No authentication or GitHub connection':'GitHub connected · Owner session expires '+new Date(session.expires).toLocaleTimeString()),
    el('p',(server.size?'Current Git tree':'Media')+' · '+size(bytes)+(bytes>800*1048576?' · Approaching 1 GiB. Review storage.':'')),
    el('h2','Recovery'),el('p','Local changes are specific to this browser and device. Export before clearing site data or resolving conflicts.'))
  const file=el('input','',{type:'file',accept:'.json',hidden:true,onchange:async()=>{
    const data=JSON.parse(await file.files[0].text())
    validate(upgradeContent(data.doc))
    const files={}
    for(const m of data.doc.media){
      if(!upload.test(m.path)||!data.files?.[m.path])continue
      const raw=atob(data.files[m.path])
      files[m.path]=new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'image/webp'})
    }
    if(confirm('Replace your local draft? Compare all differences against the current revision before publishing.')){
      change(()=>{state={base:server.doc,revision:server.revision,doc:data.doc,files,restore:data.restore};doc=state.doc})
      review()
    }
  }})
  main.append(file,bar(button('Export draft',async()=>{
    const files={}
    for(const m of doc.media)if(state.files[m.path])files[m.path]=await encode(state.files[m.path])
    const href=URL.createObjectURL(new Blob([JSON.stringify({doc,files,restore:state.restore,revision:state.revision})],{type:'application/json'}))
    el('a','',{href,download:'portfolio-draft.json'}).click()
    setTimeout(()=>URL.revokeObjectURL(href),3000)
  }),button('Import',()=>file.click())))
  if(!local)main.append(el('p','Logout keeps drafts on this device unless you choose to remove them.'),bar(button('Log out',()=>logout()),button('Remove draft and log out',()=>logout(true))))
  main.append(el('h2','Site and sharing'),...fields(doc.settings))
}
function palette(){
  const results=el('div')
  const search=el('input','',{placeholder:'Search pages, items and commands',type:'search',autofocus:true})
  const commands=[...document.querySelectorAll('nav button')].map(b=>[b.textContent,()=>go(b.textContent)])
  commands.push(['Add game',()=>add('games')],['Add project',()=>add('projects')],['Review changes',()=>review()])
  for(const group of sections.slice(0,3))for(const p of doc[group])commands.push([p.title||p.city||p.id,()=>edit(group,p)])
  search.oninput=()=>results.replaceChildren(...commands.filter(([t])=>t.toLowerCase().includes(search.value.toLowerCase())).map(([t,f])=>row(button(t,f))))
  search.onkeydown=e=>{if(e.key==='Enter')results.querySelector('button')?.click()}
  search.oninput()
  modal('Search',search,results)
  search.focus()
}
$('#search').onclick=palette
$('#undo').onclick=()=>{
  if(!undo.length)return
  state=undo.pop()
  doc=state.doc
  save()
  draw()
}
$('#review').onclick=()=>review()
$('#publish').onclick=()=>review(true)
document.onkeydown=e=>{
  if(!doc||busy||!(e.ctrlKey||e.metaKey))return
  const k=e.key.toLowerCase()
  if(['s','k'].includes(k)){
    e.preventDefault()
    if(k==='s')save().then(()=>toast('Saved locally'))
    else palette()
  }
}
async function start(){
  const gate=$('#gate')
  try{
    if(!local){
      if(location.origin!==siteOrigin)throw Error('Use the local preview server.')
      session=await call('/session')
    }
    const content=local?fetch('/local.json').then(r=>r.json()):call('/content')
    const stored=Promise.race([
      drafts().then(store=>{db=store;return db.load()}),
      new Promise((_,reject)=>setTimeout(()=>reject(Error('Draft storage unavailable.')),8000))
    ])
    const [snapshot,saved]=await Promise.all([content,stored])
    server=snapshot
    if(saved){
      upgradeContent(saved.base)
      upgradeContent(saved.doc)
    }
    if(saved&&saved.revision!==server.revision&&same(saved.doc,server.doc)){
      reset()
      $('#saved').textContent='Stored draft matches repository'
    }else if(saved&&(!same(saved.base,saved.doc)||saved.revision===server.revision)){
      state=saved;doc=state.doc
    }else reset()
    for(const [title,pages] of Object.entries({Overview:['Dashboard'],Content:['Games','Projects','Photography','Pages','Media Library'],Website:['Appearance','Analytics','History','Settings']})){
      $('nav').append(el('small',title),...pages.map(p=>button(p,()=>go(p))))
    }
    gate.hidden=true
    workspace.hidden=false
    draw()
    if(!local)setTimeout(()=>location.reload(),Math.max(0,session.expires-Date.now()))
    await new Promise(()=>{})
  }catch(e){
    gate.replaceChildren(el('h1','kltzqu · Administration'),el('p',e.message))
    if(session)gate.append(button('Log out',()=>logout()))
    else if(!local&&location.origin===siteOrigin)gate.append(el('a','Sign in with GitHub',{href:api+'/auth/login',className:'primary'}))
  }
}
if(location.origin===siteOrigin.replace(/^https:/,'http:')){
  location.replace(siteOrigin+'/admin/')
}else if(navigator.locks)navigator.locks.request('portfolio-editor',{ifAvailable:true},lock=>{
  if(lock)return start()
  $('#gate').textContent='This workspace is already open. Close the other tab and reload.'
})
else $('#gate').textContent='Use a browser with Web Locks and IndexedDB support.'
