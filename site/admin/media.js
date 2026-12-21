// Look only for DateTimeOriginal in the JPEG Exif IFD. Never copy metadata.
export function captureDate(buffer){
  try{
    const v=new DataView(buffer)
    if(v.getUint16(0)!==0xffd8)return ''
    for(let i=2;i+10<v.byteLength;){
      const tag=v.getUint16(i),size=v.getUint16(i+2)
      if(size<2||tag===0xffda)break
      if(tag===0xffe1&&v.getUint32(i+4)===0x45786966){
        const start=i+10,le=v.getUint16(start)===0x4949
        const u16=n=>v.getUint16(start+n,le),u32=n=>v.getUint32(start+n,le)
        const find=(offset,id)=>{
          for(let j=0;j<Math.min(1024,u16(offset));j++){
            const at=offset+2+j*12
            if(u16(at)===id)return u32(at+8)
          }
          throw Error()
        }
        const at=start+find(find(u32(4),0x8769),0x9003)
        const date=new TextDecoder().decode(new Uint8Array(buffer,at,10))
        if(/^\d{4}:\d\d:\d\d$/.test(date))return date.replaceAll(':','-')
      }
      i+=2+size
    }
  }catch{}
  return ''
}
export async function optimize(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>40000000)throw Error('Choose JPEG, PNG or WebP up to 40 MB')
  const date=captureDate(await file.slice(0,262144).arrayBuffer())
  const image=await createImageBitmap(file,{imageOrientation:'from-image'})
  const canvas=document.createElement('canvas')
  const scale=Math.min(1,2560/Math.max(image.width,image.height))
  canvas.width=Math.max(1,Math.round(image.width*scale))
  canvas.height=Math.max(1,Math.round(image.height*scale))
  const ctx=canvas.getContext('2d',{alpha:false,colorSpace:'srgb'})
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  image.close()
  for(const quality of [.9,.82,.72]){
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality))
    if(blob?.type==='image/webp'&&blob.size<2999000)return {date,blob}
  }
  throw Error('WebP conversion failed or exceeds 3 MB')
}
export function encode(blob){
  return new Promise((resolve,reject)=>{
    const r=new FileReader()
    r.onload=()=>resolve(r.result.split(',')[1])
    r.onerror=()=>reject(Error('File read failed'))
    r.readAsDataURL(blob)
  })
}
