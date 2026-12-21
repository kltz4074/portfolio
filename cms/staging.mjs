import fs from 'node:fs'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build,regularFiles,smoke} from './build.mjs'
import {plan,templateNames} from './artifact.mjs'
import doc from './content.json' with {type:'json'}

// Deliberately no environment, CLI or URL overrides. Live addresses require review.
const target=Object.freeze({
  siteOrigin:'https://admin.cms-stage.invalid',
  apiOrigin:'https://api.cms-stage.invalid',
  repositoryName:'portfolio-cms-staging'
})
const read=p=>fs.readFileSync(p,'utf8')
function write(p,text){
  fs.mkdirSync(dirname(p),{recursive:true})
  fs.writeFileSync(p,text)
}
function isolated(text){
  if(/https?:\/\/(?:api\.)?kltzqu\.com\b|kltz4074\/portfolio(?:[/?#'"]|$)|data-cf-beacon=|static\.cloudflareinsights\.com/i.test(text))
    throw Error('Production reference in staging artifact')
  return text
}
export function staging(){
  fs.mkdirSync('.cms-build',{recursive:true})
  if(!fs.lstatSync('.cms-build').isDirectory())throw Error('Invalid workspace')
  const root=fs.mkdtempSync('.cms-build/staging-')
  const site=join(root,'site'),web=join(root,'web')
  const templates=Object.fromEntries(templateNames.map(k=>[k,isolated(read('cms/'+k+'.html').replaceAll('https://kltzqu.com/',target.siteOrigin+'/'))]))
  const {files}=plan(doc,templates,regularFiles('site'),false)
  // Only allowlisted site files and the publication inputs belong in the seed.
  for(const p of files){
    if(p==='admin/target.js'||p==='admin/index.html')continue
    write(join(site,p),fs.readFileSync(join('site',p)))
  }
  write(join(site,'admin/target.js'),Object.entries(target).map(([k,v])=>'export const '+k+'='+JSON.stringify(v)+'\n').join(''))
  const shell=read('site/admin/index.html').replace('https://api.kltzqu.com',target.apiOrigin)
    .replaceAll(' kltzqu</header>',' STAGING</header>').replace('<title>','<title>STAGING · ')
  if(!shell.includes("connect-src 'self' "+target.apiOrigin+";"))throw Error('Unexpected staging CSP')
  write(join(site,'admin/index.html'),isolated(shell))
  for(const [k,text] of Object.entries(templates))write(join(root,'cms',k+'.html'),text)
  write(join(root,'cms/content.json'),isolated(read('cms/content.json')))
  const {manifest}=build(false,doc,site,web)
  for(const p of ['index.html','retro/index.html','photography/index.html','admin/templates.json']){
    const dest=join(web,p)
    write(dest,read(dest).replaceAll('https://kltzqu.com/',target.siteOrigin+'/'))
  }
  write(join(web,'robots.txt'),'User-agent: *\nDisallow: /\n')
  for(const p of manifest)if(/\.(js|html|json|css)$/.test(p))isolated(read(join(web,p)))
  smoke(web,manifest)
  // Keep the Worker and all imports in the isolated tree. No production config,
  // secret files, analytics adapter or deployment workflow is copied.
  for(const p of ['worker/index.ts','worker/auth.ts','worker/repository.ts','worker/tsconfig.json','cms/artifact.mjs']){
    write(join(root,p),isolated(read(p).replace("'https://kltzqu.com/'","'"+target.siteOrigin+"/'")))
  }
  // Keep the exact release validator, with an empty insertion instead of a beacon.
  const beacon=read('cms/beacon.mjs').replace(/^const snippet = .*/,"const snippet = ''")
  if(!beacon.startsWith("const snippet = ''")||beacon.includes('data-cf-beacon='))throw Error('Unexpected beacon module')
  write(join(root,'cms/beacon.mjs'),beacon)
  write(join(root,'worker/analytics.ts'),'export async function analytics(_env:unknown,_params:URLSearchParams){return {available:false}}\n')
  write(join(root,'worker/stage.ts'),read('cms/staging/entry.ts.in'))
  write(join(root,'worker/wrangler.toml'),read('cms/staging/wrangler.toml.in'))
  return root
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv.length!==2)throw Error('Staging accepts no arguments')
  console.log(staging())
}
