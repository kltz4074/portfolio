const photos=[...document.querySelectorAll('figure img')]
const viewer=document.querySelector('dialog'), frame=viewer.querySelector('img')
const [closePhoto,prev,next]=viewer.querySelectorAll('button')
const caption=viewer.querySelector('span')
let index=0
function show(i){
  index=(i+photos.length)%photos.length
  const image=photos[index]
  caption.textContent='Loading…'
  frame.alt=image.alt
  frame.onload=()=>caption.textContent=image.nextElementSibling.textContent
  frame.onerror=()=>caption.textContent='Image unavailable'
  frame.src=image.src
  if(!viewer.open)viewer.showModal()
}
photos.forEach((image,i)=>{
  image.tabIndex=0
  image.setAttribute('role','button')
  image.onclick=()=>show(i)
  image.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();show(i)}}
})
closePhoto.onclick=()=>viewer.close()
prev.onclick=()=>show(index-1)
next.onclick=()=>show(index+1)
viewer.onkeydown=e=>{
  if(e.key==='ArrowLeft')prev.click()
  if(e.key==='ArrowRight')next.click()
}
