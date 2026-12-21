import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {plan,route,checkLinks,templateNames} from './artifact.mjs'
import {legacy,upload} from '../site/admin/model.js'
import doc from './content.json' with {type:'json'}

const mime={js:'text/javascript',html:'text/html',css:'text/css',json:'application/json',woff2:'font/woff2',svg:'image/svg+xml',jpg:'image/jpeg',png:'image/png',webp:'image/webp',webm:'video/webm',txt:'text/plain'}
export function regularFiles(root){
  const result=new Set()
  function visit(prefix){
    for(const entry of fs.readdirSync(path.join(root,prefix),{withFileTypes:true})){
      const name=prefix+entry.name
      if(entry.isFile())result.add(name)
      if(entry.isDirectory()&&!entry.isSymbolicLink())visit(name+'/')
    }
  }
  if(!fs.lstatSync(root).isDirectory())throw Error('Expected a directory')
  visit('')
  return result
}
export function response(root,manifest,pathname){
  const file=route(pathname,manifest)
  if(!file)return {status:404,headers:{}}
  if(file.endsWith('/'))return {status:308,headers:{Location:'/'+file}}
  return {status:200,headers:{'Content-Type':mime[file.split('.').pop()]},file:path.join(root,file)}
}
export function smoke(root,manifest){
  const actual=regularFiles(root)
  if(actual.size!==manifest.size)throw Error('Unexpected artifact files')
  for(const p of manifest){
    const r=response(root,manifest,'/'+p)
    if(!actual.has(p)||!r.headers['Content-Type']||!fs.statSync(r.file).size)throw Error('Invalid output '+p)
    if(p.endsWith('.html'))checkLinks(p,fs.readFileSync(r.file,'utf8'),manifest)
    if(/\.(js|html|json)$/.test(p)&&!['index.html','photography/index.html'].includes(p)&&
      /static\.cloudflareinsights\.com|data-cf-beacon/i.test(fs.readFileSync(r.file,'utf8')))throw Error('Unexpected beacon in '+p)
  }
  if(response(root,manifest,'/retro/').status!==404)throw Error('Retired Retro page')
  for(const p of ['/','/admin/','/photography/','/robots.txt']){
    if(response(root,manifest,p).status!==200)throw Error('Missing route '+p)
  }
}
export function build(production,content=doc,root='site',output=production?'pages-dist':'dist'){
  const templates=Object.fromEntries(templateNames.map(k=>[k,fs.readFileSync('cms/'+k+'.html','utf8')]))
  const {files,pages,manifest}=plan(content,templates,regularFiles(root),production)
  // Opaque sandbox origins cannot rely on cross-origin font response headers.
  const font=fs.readFileSync(path.join(root,'assets/inter.woff2')).toString('base64')
  pages.set('admin/preview-font.css','@font-face{font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,'+font+') format("woff2")}')
  manifest.add('admin/preview-font.css')
  // Build and verify a fresh sibling before replacing a previous artifact.
  const parent=path.dirname(path.resolve(output)),work=path.join(parent,'.cms-build')
  fs.mkdirSync(work,{recursive:true})
  if(!fs.lstatSync(work).isDirectory())throw Error('Invalid build workspace')
  const fresh=fs.mkdtempSync(path.join(work,'new-'))
  for(const p of manifest){
    const dest=path.join(fresh,p)
    fs.mkdirSync(path.dirname(dest),{recursive:true})
    if(files.has(p))fs.copyFileSync(path.join(root,p),dest)
    else fs.writeFileSync(dest,pages.get(p))
  }
  smoke(fresh,manifest)
  let previous
  if(fs.existsSync(output)){
    if(!fs.lstatSync(output).isDirectory())throw Error('Invalid output directory')
    previous=path.join(fs.mkdtempSync(path.join(work,'previous-')),'artifact')
    fs.renameSync(output,previous)
  }
  try{fs.renameSync(fresh,output)}
  catch(e){if(previous)fs.renameSync(previous,output);throw e}
  return {manifest,files,output}
}
// Each process needs matching templates, module inventory and local content.
// Tests and one-off builds replace dist/ while an editor may still be open.
export function previewBuild(parent='.',content=doc){
  const work=path.join(parent,'.cms-build')
  fs.mkdirSync(work,{recursive:true})
  if(!fs.lstatSync(work).isDirectory())throw Error('Invalid preview workspace')
  const output=path.join(fs.mkdtempSync(path.join(work,'preview-')),'site')
  const artifact=build(false,content,'site',output)
  const media=[...artifact.files].filter(p=>legacy.test(p)||upload.test(p)).map(p=>({path:p,size:fs.statSync(path.join(output,p)).size}))
  return {...artifact,local:JSON.stringify({doc:content,media,revision:'local'})}
}
async function serve({manifest,output,local}){
  const {createServer}=await import('node:http')
  createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store')
    if(req.headers.host!=='127.0.0.1:4260'||req.method!=='GET'||!req.url.startsWith('/')||req.url.startsWith('//'))return res.writeHead(403).end()
    const pathname=req.url.split('?')[0]
    if(pathname==='/local.json')return res.writeHead(200,{'Content-Type':'application/json'}).end(local)
    const r=response(output,manifest,pathname)
    res.writeHead(r.status,r.headers)
    if(!r.file)return res.end()
    fs.createReadStream(r.file).on('error',()=>res.destroy()).pipe(res)
  }).listen(4260,'127.0.0.1',()=>console.log('http://127.0.0.1:4260/admin/'))
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const serving=process.argv.includes('--serve')
  if(process.argv.includes('--preview'))build(true)
  if(serving)await serve(previewBuild())
  else build(process.argv.includes('--production'))
}
