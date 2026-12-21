const projects = JSON.parse(document.getElementById('draft-projects')?.textContent||'[]')
function intercept(event){
  const link=event.target.closest('a')
  if(!link)return
  event.preventDefault()
  if(link.hash&&link.getAttribute('href').startsWith('#'))document.getElementById(link.hash.slice(1))?.scrollIntoView()
}
document.addEventListener('click',intercept,true)
document.addEventListener('auxclick',intercept,true)

// Opaque frame lazy-loading thresholds are much smaller than the public page.
document.addEventListener('DOMContentLoaded',()=>{
  for(const img of document.querySelectorAll('img[loading]'))img.loading='eager'
})
