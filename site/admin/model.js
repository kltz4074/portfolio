const pageLabels={
  "home": {
    "navGames": "Games",
    "navProjects": "Projects",
    "navAbout": "About",
    "navContact": "Contact",
    "navPhotography": "Photography",
    "itchLabel": "Play on itch.io",
    "githubLabel": "GitHub",
    "emailLabel": "Email"
  },
  "retro": {
    "navGames": "Games",
    "navProjects": "Projects",
    "navAbout": "About",
    "navContact": "Contact",
    "navPhotography": "Photography",
    "itchLabel": "itch.io",
    "githubLabel": "GitHub",
    "sketchfabLabel": "Sketchfab",
    "telegramLabel": "Telegram",
    "emailLabel": "Email"
  }
}

// Upgrade pre-unification drafts and historical documents without changing the
// owner's primary contact. Never silently discard a custom second address.
export function upgradeContent(d){
  if(d?.settings&&Object.hasOwn(d.settings,'retroEmail')){
    const {email,retroEmail}=d.settings
    if(retroEmail!==email&&retroEmail!=='kltzqu@gmail.com')
      throw Error('This older draft has two custom addresses. Reconcile them in a copy of the export before importing.')
    delete d.settings.retroEmail
    for(const group of ['home','retro'])d[group]={...pageLabels[group],...d[group]}
  }
  return d
}

export const fields = {
  settings: 'language title description ogDescription ogImage ogAlt itch github email telegram sketchfab',
  appearance: 'avatar retroFirst retroSecond retroThird',
  home: 'name role greeting intro interests projectsLink below downloads downloadsLabel years yearsLabel games projects about origin experience inspiration hobbies progress future closing contact contactHeading '+Object.keys(pageLabels.home).join(' '),
  retro: 'title role name intro games projects about experience engine journal skills invitation discord skillList footer description contactHeading '+Object.keys(pageLabels.retro).join(' '),
}
export const legacy = /^(?:assets|retro\/media)\/[a-zA-Z0-9_-]+\.(?:png|jpg|webp|webm)$/
export const upload = /^uploads\/[a-f0-9-]{36}\.webp$/
export const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
export const sections = ['games','projects','photos','media']
export const key = item => item.id ?? item.path
export const images = d => [...Object.values(d.appearance), d.settings.ogImage,
  ...d.photos.map(p=>p.image), ...[...d.games,...d.projects].flatMap(p=>
    [p.cover,p.scene,...p.screenshots,p.video?.poster].filter(Boolean))]
export function usage(d,path){
  return [...Object.entries(d.appearance).filter(([,v])=>v===path).map(([k])=>k),
    ...(d.settings.ogImage===path?['Open Graph']:[]),
    ...[...d.games,...d.projects].filter(p=>[p.scene,p.cover,p.video?.poster,p.video?.file,...p.screenshots].includes(path)).map(p=>p.title),
    ...d.photos.filter(p=>p.image===path).map(p=>p.city||'Photograph')]
}
export function validate(d){
  const check=(ok,msg='Invalid content')=>{if(!ok)throw Error(msg)}
  const str=(s,n=5000)=>typeof s==='string'&&s.length<=n&&!s.includes('\0')
  const required=s=>str(s,200)&&s.trim()
  const url=s=>str(s,2048)&&/^https:\/\/[^\s\\]+$/.test(s)&&new URL(s).hostname&&!new URL(s).username&&!new URL(s).password
  const date=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&new Date(s).toISOString().slice(0,10)===s
  const shape=(obj,names)=>check(obj && Object.getPrototypeOf(obj)===Object.prototype &&
    Object.keys(obj).every(k=>names.split(' ').includes(k)))
  const bool=b=>typeof b==='boolean'
  shape(d,'settings appearance home retro games projects photography photos media')
  check(bool(d.photography)&&new TextEncoder().encode(JSON.stringify(d)).length<650000)
  for(const [group,names] of Object.entries(fields)){
    shape(d[group],names)
    for(const k of names.split(' '))check(str(d[group][k]),group+' / '+k)
  }
  for(const k of ['itch','github','telegram','sketchfab'])check(url(d.settings[k]),'Use HTTPS for '+k)
  check(/^[\w.+-]+@[\w.-]+\.[a-z]+$/i.test(d.settings.email),'Invalid email')
  for(const group of ['home','retro'])for(const name of Object.keys(pageLabels[group]))
    check(required(d[group][name]),group+' / '+name+' needs a label')
  check(required(d.settings.title)&&/^[a-z]{2}(-[A-Z]{2})?$/.test(d.settings.language))
  const ids=new Set('top work archive about contact games list back forward close screen screenshot-viewer viewer-title scene-name previous-scene next-scene project-filters search type status count'.split(' '))
  for(const group of sections){
    check(Array.isArray(d[group])&&d[group].length<=1500)
    for(const p of d[group]){
      if(group==='media'){
        shape(p,'path alt')
        check(typeof p.path==='string'&&(legacy.test(p.path)||upload.test(p.path))&&str(p.alt,300)&&!ids.has(p.path))
        ids.add(p.path)
        continue
      }
      check(typeof p.id==='string'&&/^[a-z0-9-]{1,80}$/.test(p.id)&&!ids.has(p.id)&&bool(p.visible),'Check unique IDs and visibility')
      ids.add(p.id)
      if(group==='photos'){
        shape(p,'id image date city visible')
        check(required(p.city)&&typeof p.date==='string'&&date(p.date),'Every photograph needs a city and capture date')
        continue
      }
      shape(p,'title id cover scene splitScene highlight accent category tools status description shortDescription featured links screenshots video visible fullDescription trailer releaseDate genres tags roles team jam rankings achievements')
      check(required(p.title)&&required(p.category)&&required(p.status)&&str(p.description)&&str(p.tools)&&
        (p.category==='games')===(group==='games')&&!(p.category in Object.prototype)&&!(p.status in Object.prototype),'Check title, category and status')
      check(bool(p.featured)&&bool(p.splitScene??false)&&str(p.cover)&&str(p.scene))
      for(const k of ['highlight','shortDescription','fullDescription','genres','tags','roles','team','jam','rankings','achievements'])check(str(p[k]??''))
      if(p.accent!==undefined)check(typeof p.accent==='string'&&/^#[a-f\d]{6}$/i.test(p.accent))
      if(p.releaseDate!==undefined)check(typeof p.releaseDate==='string'&&(!p.releaseDate||date(p.releaseDate)))
      if(p.trailer!==undefined)check(p.trailer===''||url(p.trailer))
      check(Array.isArray(p.links)&&p.links.length<=24)
      for(const link of p.links){
        shape(link,'url label')
        check(required(link.label)&&url(link.url),'Links need a label and HTTPS URL')
      }
      check(Array.isArray(p.screenshots)&&p.screenshots.length<=64&&p.screenshots.every(required)&&(!p.featured||p.screenshots.length||(group==='projects'&&(p.cover||p.video?.poster))),'Featured games need a screenshot. Featured projects need a cover, screenshot or poster.')
      if(p.video!==undefined){
        shape(p.video,'file poster')
        check(typeof p.video.file==='string'&&legacy.test(p.video.file)&&p.video.file.endsWith('.webm')&&required(p.video.poster),'Select a repository WebM and poster')
      }
    }
  }
  for(const path of images(d))check(typeof path==='string'&&((legacy.test(path)&&!path.endsWith('.webm'))||(upload.test(path)&&ids.has(path))),'Invalid or missing image')
  return d
}
export function changes(base,d){
  const result=[]
  for(const group of [...Object.keys(fields),'photography']){
    if(group==='photography'){
      if(base[group]!==d[group])result.push({label:'Photography visibility',undo:x=>x[group]=base[group]})
      continue
    }
    for(const k in base[group])if(base[group][k]!==d[group][k])
      result.push({label:group+' / '+k,before:base[group][k],after:d[group][k],undo:x=>x[group][k]=base[group][k]})
  }
  for(const group of sections){
    const old=base[group], now=d[group]
    const a=new Map(old.map(p=>[key(p),p])),b=new Map(now.map(p=>[key(p),p]))
    for(const id of new Set([...a.keys(),...b.keys()])){
      const before=a.get(id),after=b.get(id)
      if(same(before,after))continue
      const p=after||before
      result.push({label:(!before?'Add ':!after?'Remove ':'Edit ')+group+' / '+(p.title||p.city||id),before,after,undo:x=>{
        x[group]=x[group].filter(v=>key(v)!==id)
        if(before)x[group].splice(after?now.indexOf(after):old.indexOf(before),0,structuredClone(before))
      }})
    }
    const order=[...a.keys()].filter(id=>b.has(id))
    if(!same(order,[...b.keys()].filter(id=>a.has(id))))result.push({label:'Reorder '+group,undo:x=>{
      const queue=order.map(id=>x[group].find(p=>key(p)===id))
      x[group]=x[group].map(p=>a.has(key(p))?queue.shift():p)
    }})
  }
  return result
}

export function prunePhotoUploads({doc,base,files},previousPhotos){
  const retained=new Set([...images(doc),...base.media.map(m=>m.path)])
  const orphaned=new Set(previousPhotos.filter(p=>files[p]&&upload.test(p)&&!retained.has(p)))
  if(!orphaned.size)return
  doc.media=doc.media.filter(m=>!orphaned.has(m.path))
  for(const path of orphaned)delete files[path]
}
