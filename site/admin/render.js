import {validate} from './model.js'
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export function render(d,templates,resolve=p=>p){
  validate(d)
  const labels=new Map(d.media.map(m=>[m.path,m.alt.trim()]))
  const alt=path=>labels.get(path)||''
  const projects=[...d.games,...d.projects].filter(p=>p.visible).map(p=>{
    const links=[...p.links]
    if(p.trailer)links.push({url:p.trailer,label:'Trailer'})
    return {...p,links,coverAlt:alt(p.cover),screenshotAlts:p.screenshots.map(alt),
      videoAlt:alt(p.video?.file),posterAlt:alt(p.video?.poster),cover:p.cover&&resolve(p.cover),scene:p.scene&&resolve(p.scene),screenshots:p.screenshots.map(resolve),
      video:p.video&&{...p.video,poster:resolve(p.video.poster)}}
  })
  const background=projects.find(p=>p.featured)
  const special={
    avatarAlt:escape(alt(d.appearance.avatar)),
    background:escape(background?.scene||background?.screenshots[0]||background?.cover||background?.video?.poster||resolve(d.settings.ogImage)),
    skills:d.retro.skillList.split(',').map(s=>'<li>'+escape(s.trim())+'</li>').join('')
  }
  function page(template,labels){
    return template.replace(/{{(\w+)(?:\.(\w+))?}}/g,(_,group,k)=>{
      if(group==='photoLink')return d.photography?'<a href="/photography/">'+escape(labels.navPhotography)+'</a>':''
      if(!k)return special[group]
      const v=d[group][k]
      return escape(group==='appearance'?resolve(v):v)
    }).replaceAll('../blob:','blob:').replaceAll('../data:image/','data:image/')
  }
  const photos=d.photos.filter(p=>p.visible).map(p=>'<figure><img loading="lazy" src="'+escape(resolve(p.image)).replace(/^(?!blob:|data:image\/)/,'../')+'" alt="'+escape(alt(p.image)||p.city)+'"><figcaption>'+escape(p.date)+' · '+escape(p.city)+'</figcaption></figure>').join('')
  return {home:page(templates.home,d.home),retro:page(templates.retro,d.retro),
    photography:templates.photography.replace('{{photos}}',()=>photos),
    projects, data:'const projects = '+JSON.stringify(projects).replaceAll('<','\\u003c')+';\n'}
}

// Only trusted templates and fixed same-origin scripts run in the preview.
// Keep draft data inert. Escaping '<' prevents HTML script end tags in JSON.
export function previewHTML(result,k,origin){
  const base=origin+(k==='home'?'/':'/'+k+'/')
  const json=JSON.stringify(result.projects).replaceAll('<','\\u003c')
  const policy='<meta http-equiv="Content-Security-Policy" content="connect-src &apos;none&apos;; frame-src &apos;none&apos;; form-action &apos;none&apos;; object-src &apos;none&apos;">'
  const html=result[k].replace('<head>',()=>'<head>'+policy+'<base href="'+base+'">')
    .replace('</head>','<link rel="stylesheet" href="/admin/preview-font.css"></head>')
  if(k==='photography')return html.replace('</head>','<script defer src="/admin/preview.js"></script></head>')
  return html
    .replace(/<script defer src="(?:retro\/)?projects\.js"><\/script>/,()=>
      '<script type="application/json" id="draft-projects">'+json+'</script><script defer src="/admin/preview.js"></script>')
}
