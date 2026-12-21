import {publicPage} from './beacon.mjs'
import {images,legacy} from '../site/admin/model.js'
import {render} from '../site/admin/render.js'

export const templateNames=['home','retro','photography']
export const staticFiles=[
  'assets/Inter-OFL.txt','assets/inter.woff2','assets/github.svg','assets/grain.svg','assets/itchdotio.svg',
  'script.js','game-details.js','styles.css','retro/app.js','retro/mark.svg','retro/style.css',
  'photography/gallery.css','photography/gallery.js',
  ...['index.html','admin.css','app.js','drafts.js','github.js','target.js','media.js','model.js','preview.js','render.js'].map(p=>'admin/'+p)
]

export function route(path,manifest){
  const p=path.replace(/^\//,'')
  if(!p||p.endsWith('/'))return manifest.has(p+'index.html')?p+'index.html':null
  if(manifest.has(p))return p
  return manifest.has(p+'/index.html')?p+'/':null
}

// Identical release preflight in the Worker and the Pages builder. The inventory
// contains regular repository files relative to site/, after proposed changes.
export function plan(doc,templates,inventory,production=true){
  const result=render(doc,templates)
  const files=new Set([...staticFiles,...[...inventory].filter(p=>legacy.test(p))])
  for(const m of doc.media)files.add(m.path)
  const refs=[...images(doc),...[...doc.games,...doc.projects].flatMap(p=>p.video?[p.video.file]:[])]
  for(const p of [...files,...refs]){
    if(!inventory.has(p)||!files.has(p))throw Error('Missing or non-regular asset '+p)
  }
  const pages=new Map([
    ['index.html',publicPage(result.home,production)],
    ['retro/index.html',publicPage(result.retro,production)],
    ['retro/projects.js',result.data],
    ['photography/index.html',doc.photography?publicPage(result.photography,production):'<!doctype html><meta name="robots" content="noindex"><title>Unavailable</title><a href="/">Return home</a>'],
    ['admin/templates.json',JSON.stringify(templates)],
    ['robots.txt','User-agent: *\nDisallow: /admin/\n']
  ])
  for(const [path,text] of pages)if(!path.endsWith('.html')&&/static\.cloudflareinsights\.com|data-cf-beacon/i.test(text))throw Error('Unexpected analytics marker')
  const manifest=new Set([...files,...pages.keys(),'admin/preview-font.css'])
  for(const [path,text] of pages)if(path.endsWith('.html'))checkLinks(path,text,manifest)
  return {files,pages,manifest}
}
export function checkLinks(path,text,manifest){
  for(const [,value] of text.matchAll(/\b(?:href|src)=["']([^"']+)["']/g)){
    if(/^(?:https:|mailto:|#)/.test(value))continue
    const url=new URL(value,'https://kltzqu.com/'+path)
    if(!route(url.pathname,manifest))throw Error('Missing route in '+path+' for '+value)
  }
}
