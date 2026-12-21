import {repositorySlug} from '../site/admin/github.js'
import {plan,templateNames} from '../cms/artifact.mjs'
import {request,requireThat as check,Failure} from './auth.ts'
import {validate,upgradeContent,legacy,upload,usage,changes} from '../site/admin/model.js'
export type Entry={path:string,sha:string,size:number,type:string,mode:string}
type Publish={revision:string,doc:any,files:Record<string,string>,restore?:string}
export const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v)
const file='cms/content.json'
const base='https://api.github.com/repos/'+repositorySlug+'/'
const mediaPath=(p:string)=>p.startsWith('site/')&&(legacy.test(p.slice(5))||upload.test(p.slice(5)))
export function webp(s:string){
  check(typeof s==='string'&&s.length<4000000&&/^[a-zA-Z0-9+/]+=*$/.test(s))
  const raw=atob(s)
  const n=(i:number)=>raw.charCodeAt(i)+256*raw.charCodeAt(i+1)
  const len=(i:number)=>n(i)+65536*n(i+2)
  check(raw.slice(0,4)==='RIFF'&&len(4)===raw.length-8&&raw.slice(8,16)==='WEBPVP8 '&&
    len(16)>10&&20+len(16)+(len(16)%2)===raw.length&&raw.slice(23,26)==='\x9d\x01\x2a'&&
    n(26)>0&&n(26)<=2560&&n(28)>0&&n(28)<=2560,400,'Expected optimized WebP without metadata')
}
export function repository(token:string){
  const api=(path:string,body?:unknown,method?:string)=>request(base+path,token,body,method)
  async function head(){
    const ref=await api('git/ref/heads/main')
    check(sha(ref.object?.sha)&&ref.object.type==='commit',502)
    return ref.object.sha
  }
  async function history(){
    const list=await api('commits?sha=main&path='+file+'&per_page=30')
    check(Array.isArray(list),502)
    return list.map(c=>{
      check(sha(c.sha)&&typeof c.commit?.message==='string'&&Number.isFinite(Date.parse(c.commit.committer.date)),502)
      return {revision:c.sha,message:c.commit.message.slice(0,260),date:c.commit.committer.date}
    })
  }
  async function snapshot(revision:string,verify=false){
    check(sha(revision))
    const info=await api('git/commits/'+revision)
    check(info.sha===revision&&sha(info.tree?.sha),502)
    const tree=await api('git/trees/'+info.tree.sha+'?recursive=1')
    check(tree.truncated===false&&Array.isArray(tree.tree)&&tree.sha===info.tree.sha,502,'Incomplete repository tree')
    const entries:Entry[]=tree.tree.filter((v:Entry)=>v.path===file||mediaPath(v.path))
    for(const v of entries)check(v.mode==='100644'&&v.type==='blob'&&sha(v.sha)&&Number.isSafeInteger(v.size),502)
    const content=entries.find(v=>v.path===file)
    check(content&&content.size<1000000,502,'CMS content missing or oversized')
    const blob=await api('git/blobs/'+content.sha)
    check(blob.sha===content.sha&&blob.encoding==='base64'&&typeof blob.content==='string',502)
    const doc=validate(upgradeContent(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(blob.content),c=>c.charCodeAt(0))))))
    const media=entries.filter(v=>v.path!==file).map(v=>({path:v.path.slice(5),size:v.size,sha:v.sha}))
    const size=tree.tree.reduce((sum:number,v:Entry)=>sum+(v.size||0),0)
    let release
    if(verify){
      const regular:Entry[]=tree.tree.filter((v:Entry)=>v.type==='blob'&&v.mode==='100644'&&sha(v.sha)&&v.size>0)
      const inventory=new Set(regular.filter(v=>v.path.startsWith('site/')).map(v=>v.path.slice(5)))
      const templates=Object.fromEntries(await Promise.all(templateNames.map(async (name:string)=>{
        const entry=regular.find(v=>v.path==='cms/'+name+'.html')
        check(entry&&entry.size<100000,502,'Release template missing')
        const source=await api('git/blobs/'+entry.sha)
        check(source.sha===entry.sha&&source.encoding==='base64'&&typeof source.content==='string',502)
        return [name,new TextDecoder().decode(Uint8Array.from(atob(source.content),c=>c.charCodeAt(0)))]
      })))
      release={templates,inventory}
    }
    return {revision,media,doc,size,tree:info.tree.sha,release}
  }
  async function historical(rev:string){
    check(sha(rev)&&(await history()).some(c=>c.revision===rev))
    return snapshot(rev)
  }
  // Read-only preflight, used both before replacing a draft and immediately
  // before creating Git objects. Historical files stay in Git, never in the payload.
  function prepare(old:Awaited<ReturnType<typeof snapshot>>,doc:any,files:Publish['files'],
                   historic?:Awaited<ReturnType<typeof snapshot>>){
    const current=new Map(old.media.map(m=>[m.path,m]))
    const wanted=new Set<string>(doc.media.map((m:{path:string})=>m.path))
    const archived=new Map(historic?.media.map(m=>[m.path,m]))
    const listed=new Set<string>(historic?.doc.media.map((m:{path:string})=>m.path))
    const uploads=Object.keys(files)
    check(uploads.length<=20,400,'At most 20 new uploads per publish. Historical blobs do not count.')
    check(uploads.every(p=>upload.test(p)&&wanted.has(p)&&!current.has(p)&&!listed.has(p)),400,'Unexpected upload or historical path collision')
    const tree:Array<{path:string,mode:string,type:string,sha?:string|null,content?:string}>=[]
    const proposed=old.release!
    let removed=0,restored=0
    for(const {path} of old.doc.media){
      if(!wanted.has(path)&&upload.test(path)){
        check(current.has(path)&&!usage(doc,path).length,400,'Cannot remove missing or referenced media')
        tree.push({path:'site/'+path,mode:'100644',type:'blob',sha:null})
        proposed.inventory.delete(path)
        current.delete(path)
        removed++
      }
    }
    for(const p of wanted){
      if(listed.has(p)&&upload.test(p)){
        const entry=archived.get(p)
        check(entry&&entry.size>0,400,'Historical media is missing. Restore blocked.')
        check(!current.has(p)||current.get(p)?.sha===entry.sha,409,'Historical media differs at the same path. Restore blocked.')
        if(!current.has(p)){
          tree.push({path:'site/'+p,mode:'100644',type:'blob',sha:entry.sha})
          current.set(p,entry)
          restored++
        }
      }else if(!current.has(p)){
        check(uploads.includes(p),400,'Missing file. No changes published.')
        webp(files[p])
      }
      proposed.inventory.add(p)
    }
    try{plan(doc,proposed.templates,proposed.inventory,true)}
    catch{throw new Failure(400,'Production validation failed. Check media, page templates and analytics markers.')}
    const content=JSON.stringify(doc,null,2)+'\n'
    check(new TextEncoder().encode(content).length<950000)
    return {tree,current,uploads,content,restored,removed}
  }
  async function restore(rev:string,base:string){
    check(sha(base)&&await head()===base,409,'Repository changed. Reload and reconcile before restoring.')
    const old=await snapshot(base,true)
    const historic=await historical(rev)
    const {restored,removed}=prepare(old,historic.doc,{},historic)
    return {revision:rev,base,doc:historic.doc,restored,removed}
  }
  async function publish(input:Publish){
    check(input&&sha(input.revision)&&input.files&&Object.getPrototypeOf(input.files)===Object.prototype)
    const {revision,doc,files}=input
    try{validate(doc)}catch{throw new Failure(400,'Invalid portfolio content')}
    check(await head()===revision,409,'Repository changed. Export drafts and reconcile before publishing.')
    const old=await snapshot(revision,true)
    const diff=changes(old.doc,doc)
    check(diff.length,409,'No changes')
    const historic=input.restore?await historical(input.restore):undefined
    const {tree,current,uploads,content}=prepare(old,doc,files,historic)
    for(const p of uploads){
      const id=(await api('git/blobs',{content:files[p],encoding:'base64'})).sha
      check(sha(id),502)
      tree.push({path:'site/'+p,mode:'100644',type:'blob',sha:id})
      current.set(p,{path:p,sha:id,size:Math.floor(files[p].replace(/=+$/,'').length*3/4)})
    }
    tree.push({path:file,mode:'100644',type:'blob',content})
    const next=await api('git/trees',{base_tree:old.tree,tree})
    check(sha(next.sha)&&next.sha!==old.tree,502)
    const message='Portfolio: '+diff.slice(0,5).map(v=>v.label.replace(/[^\p{L}\p{N} ./_-]/gu,' ').slice(0,44)).join(', ')+(diff.length>5?' +'+(diff.length-5):'')
    const commit=await api('git/commits',{message,tree:next.sha,parents:[revision]})
    check(sha(commit.sha)&&commit.tree?.sha===next.sha&&commit.parents?.[0]?.sha===revision,502)
    check(await head()===revision,409,'Repository changed during upload')
    const ref=await api('git/refs/heads/main',{sha:commit.sha,force:false},'PATCH')
    check(ref.object?.sha===commit.sha&&ref.ref==='refs/heads/main',502,'Unconfirmed update. Check history.')
    return {revision:commit.sha,media:[...current.values()]}
  }
  async function deployment(id:string|null){
    if(id)check(sha(id))
    const result=await api('actions/workflows/pages.yml/runs?branch=main&per_page=30'+(id?'&head_sha='+id:''))
    check(Array.isArray(result.workflow_runs),502)
    const run=result.workflow_runs.find((v:any)=>['push','workflow_dispatch'].includes(v.event)&&(!id||v.head_sha===id))
    if(!run)return {state:'Awaiting workflow'}
    check(sha(run.head_sha)&&Number.isSafeInteger(run.id)&&typeof run.status==='string',502)
    return {revision:run.head_sha,id:run.id,state:run.status==='completed'?(run.conclusion==='success'?'Deployed':'Deployment '+run.conclusion):'Building · '+run.status}
  }
  return {publish,history,deployment,historical,restore,current:async()=>snapshot(await head())}
}
