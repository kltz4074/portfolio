export async function drafts(){
  const db=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('portfolio-cms',1)
    r.onblocked=()=>reject(Error('Draft storage is blocked by another tab.'))
    r.onupgradeneeded=()=>r.result.createObjectStore('draft')
    r.onsuccess=()=>resolve(r.result)
    r.onerror=()=>reject(r.error)
  })
  return {
    load:()=>new Promise((resolve,reject)=>{
      const r=db.transaction('draft').objectStore('draft').get('current')
      r.onsuccess=()=>resolve(r.result)
      r.onerror=()=>reject(r.error)
    }),
    clear:()=>new Promise((resolve,reject)=>{
      const tx=db.transaction('draft','readwrite')
      tx.oncomplete=()=>resolve()
      tx.onabort=()=>reject(Error('Cannot remove local drafts'))
      tx.objectStore('draft').delete('current')
    }),
    save:value=>new Promise((resolve,reject)=>{
      const tx=db.transaction('draft','readwrite')
      tx.oncomplete=()=>resolve()
      tx.onabort=()=>reject(Error('Local save failed. Export your draft.'))
      tx.objectStore('draft').put(value,'current')
    })
  }
}
export function percentage(value,total){
  return total>0?Math.round(10000*value/total)/100:0
}

// Start revocation first. Local persistence can fail synchronously, reject or stall.
export async function endSession(revoke,persist,timeout=4000){
  let timer
  const remote=Promise.resolve().then(revoke).catch(e=>{
    if(e.status!==401)throw e
  })
  const storage=Promise.race([
    Promise.resolve().then(persist),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Storage timeout')),timeout)})
  ])
  try{
    const [server,local]=await Promise.allSettled([remote,storage])
    return {revoked:server.status==='fulfilled',saved:local.status==='fulfilled'}
  }finally{clearTimeout(timer)}
}
