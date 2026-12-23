const day=86400000
const iso=t=>new Date(t).toISOString()
const date=t=>iso(t).slice(0,10)
const fmt=n=>n==null?'—':n.toLocaleString('en-US')
const colors=['#efbd80','#b59af9','#74d6bf','#fb908d','#8cbcff','#949195']
const presets={'24 hours':1,'7 days':7,'30 days':30,'Last month':'month','90 days':90,'All time':'all'}
export function range(period,now,from,to){
  let start=now-period*day,end=now
  if(period==='all')return {period,end:iso(end)}
  if(period==='month'){
    const d=new Date(now),y=d.getUTCFullYear(),m=d.getUTCMonth()
    start=Date.UTC(y,m-1,1)
    end=Date.UTC(y,m,1)
  }
  if(period==='custom'){
    start=Date.parse(from)
    end=Math.min(now,Date.parse(to)+day)
  }
  if(!(start<end&&start>=now-91*day&&end-start<=90*day))throw Error('Choose up to 90 days within the last 91 days.')
  return {start:iso(start),end:iso(end)}
}
export function combine(a,b){
  const sum=(x,y)=>({name:x.name,views:x.views+y.views,visits:x.visits==null||y.visits==null?null:x.visits+y.visits})
  const groups={}
  for(const [key,rows] of Object.entries(a.groups)){
    if(!rows||!b.groups[key]){groups[key]=null;continue}
    const map=new Map()
    for(const r of rows.concat(b.groups[key]))map.set(r.name,map.has(r.name)?sum(map.get(r.name),r):r)
    groups[key]=[...map.values()]
  }
  return {...b,end:a.end,total:sum(a.total,b.total),groups,truncated:a.truncated||b.truncated}
}
export function daily(data,key){
  const map=new Map(data.groups.date.map(r=>[r.name,r[key]])),points=[]
  for(let t=Date.parse(date(data.start));t<Date.parse(data.end);t+=day)
    points.push({name:date(t),value:map.get(date(t))??0})
  return points
}
const el=(tag,cls='',...children)=>{
  const n=document.createElement(tag)
  n.className=cls
  n.append(...children)
  return n
}
const box=(cls,...args)=>el('div',cls,...args)
function button(text,action){
  const b=el('button','',text)
  b.type='button'
  b.onclick=action
  return b
}
function trend(data,key,color){
  const points=daily(data,key),last=points.length-1
  const max=Math.max(1,...points.map(p=>p.value))
  const scale=max<=3?max:Math.ceil(max/4)*4
  const wrap=box('an-plot'),read=el('span','an-reading'),axis=box('an-axis')
  const svg=(tag,attrs)=>{
    const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v)
    return n
  }
  const canvas=svg('svg',{viewBox:'0 0 800 180',preserveAspectRatio:'none','aria-hidden':true})
  const fill=svg('linearGradient',{id:'an-fill',x2:0,y2:1})
  for(const [offset,opacity] of [[0,.34],[1,.01]])fill.append(svg('stop',{offset,'stop-color':color,'stop-opacity':opacity}))
  canvas.append(fill)
  for(let i=0,n=Math.min(scale,4);i<=n;i++){
    const y=180*i/n
    canvas.append(svg('line',{x1:0,x2:800,y1:y,y2:y,stroke:'#383535','stroke-dasharray':'4 5'}))
    axis.append(el('span','',fmt(scale-i*scale/n)))
  }
  const x=i=>last?i/last*800:400,y=i=>180*(1-points[i].value/scale)
  const line=points.map((_,i)=>x(i)+','+y(i)).join(' ')
  if(last)canvas.append(svg('polygon',{points:'0,180 '+line+' 800,180',fill:'url(#an-fill)'}),
    svg('polyline',{points:line,fill:'none',stroke:color,'stroke-width':2.5,'stroke-linejoin':'round','vector-effect':'non-scaling-stroke'}))
  const cursor=box('an-cursor'),dot=box('an-dot'),slider=el('input')
  Object.assign(slider,{type:'range',min:0,max:last,value:last})
  slider.setAttribute('aria-label','Inspect daily '+key)
  function show(i){
    read.textContent=points[i].name+'   ·   '+fmt(points[i].value)+' '+key
    slider.setAttribute('aria-valuetext',read.textContent)
    cursor.style.left=x(i)/8+'%'
    dot.style.top=y(i)/1.8+'%'
    slider.value=i
  }
  slider.oninput=()=>show(+slider.value)
  slider.onpointermove=e=>{if(e.pointerType==='mouse')show(Math.round(last*Math.max(0,Math.min(1,e.offsetX/slider.clientWidth))))}
  show(last)
  cursor.append(dot)
  wrap.style.color=color
  wrap.append(canvas,cursor,slider)
  const ticks=box('an-ticks')
  for(const i of new Set([0,Math.round(last/2),last]))ticks.append(el('span','',points[i].name.slice(5)))
  return box('an-card an-trend',box('an-flex',el('strong','','Daily '+key),read),box('an-grid',axis,wrap,box(''),ticks))
}
function breakdown(title,rows,total,ring){
  const card=box('an-card',el('strong','',title))
  if(!rows?.length||!total){card.append(el('p','',rows?'No records':'Breakdown unavailable'));return card}
  const items=rows.filter(r=>r.value>0).sort((a,b)=>b.value-a.value)
  const rest=total-items.reduce((a,r)=>a+r.value,0)
  if(rest>0)items.push({name:'Other / unlisted',value:rest})
  const limit=ring?5:6,list=box('an-list'),more=el('details','',el('summary','','Show remaining '+(items.length-limit)))
  let offset=0
  const stops=[]
  items.forEach(({name,value},i)=>{
    if(title==='Countries'&&/^[A-Z]{2}$/.test(name))name=new Intl.DisplayNames(['en'],{type:'region'}).of(name)
    const pct=value/total*100,c=colors[Math.min(i,5)]
    if(i<5)stops.push(c+' '+offset+'% '+(offset+=pct)+'%')
    const mark=box('an-mark'),label=el('span','an-label',name)
    label.title=name
    mark.style.background=ring?c:colors[0]
    if(!ring)mark.style.width=Math.min(100,pct)+'%'
    const row=box('an-row',mark,label,el('b','',fmt(value)),el('span','an-pct',pct<.1?'<0.1%':+pct.toFixed(1)+'%'))
    ;(i<limit?list:more).append(row)
  })
  if(ring){
    if(offset<100)stops.push(colors[5]+' '+offset+'% 100%')
    const donut=box('an-ring',box('',el('b','',fmt(total)),el('small','','Total')))
    donut.style.background='conic-gradient('+stops.join(',')+')'
    card.append(donut)
  }else list.classList.add('an-bars')
  if(items.length>limit)list.append(more)
  card.append(list)
  return card
}
function render(out,data){
  const {total,groups}=data
  out.replaceChildren(el('p','',date(data.start)+' — '+date(Date.parse(data.end)-1)+' UTC'+(data.truncated?' · Limited to available history':'')))
  if(!total.views){out.append(box('an-card','No recorded views for this period.'));return}
  const tabs=box('an-metrics'),content=box('an-content')
  const buttons={}
  for(const [key,title] of Object.entries({views:'Page views',visits:'Visits'})){
    const b=buttons[key]=button(title,()=>draw(key))
    b.append(el('b','',fmt(total[key])))
    b.disabled=total[key]==null
    tabs.append(b)
  }
  tabs.append(box('an-ratio','Views / visit',el('b','',total.visits?(total.views/total.visits).toFixed(2):'—')))
  out.append(tabs,content)
  function draw(key){
    for(const [k,b] of Object.entries(buttons))b.setAttribute('aria-pressed',k===key)
    content.replaceChildren(groups.date?.length?trend(data,key,colors[key==='views'?0:1]):box('an-card','Daily breakdown unavailable'))
    const rings=box('an-cards'),bars=box('an-cards')
    for(const [k,title] of Object.entries({deviceType:'Devices',userAgentBrowser:'Browsers',userAgentOS:'Operating systems',requestPath:'Pages',refererHost:'Referrers',countryName:'Countries'})){
      const ring=['deviceType','userAgentBrowser','userAgentOS'].includes(k)
      const rows=groups[k]?.map(r=>({name:r.name,value:r[key]}))
      ;(ring?rings:bars).append(breakdown(title,rows,total[key],ring))
    }
    content.append(rings,bars)
  }
  draw('views')
}
export function mountAnalytics(target,fetchReport,short=false){
  const out=box('an-result'),wrap=box('an'),tabs=box('an-tabs'),custom=el('details','',el('summary','','Custom dates · UTC'))
  const inputs=['From','Through'].map(label=>{
    const input=el('input')
    input.type='date'
    input.max=date(Date.now())
    input.setAttribute('aria-label',label+' UTC')
    return input
  })
  let version=0
  async function load(period){
    const current=++version
    for(const b of tabs.children)b.setAttribute('aria-pressed',presets[b.textContent]===period)
    if(!fetchReport){out.textContent='Analytics is disabled in local preview.';return}
    out.textContent='Loading…'
    try{
      const params=range(period,Date.now(),...inputs.map(i=>i.value))
      let data
      do{
        const part=await fetchReport(new URLSearchParams({...params,paged:'1'}))
        if(version!==current||!wrap.isConnected)return
        if(!part.available){out.textContent='Web Analytics is not configured.';return}
        if(period==='all'&&!part.start)throw Error('Full history is unavailable.')
        if(!part.start)Object.assign(part,params)
        if(!(Date.parse(part.start)<Date.parse(params.end)))throw Error('Invalid report interval.')
        data=data?combine(data,part):part
        params.end=part.start
      }while(data.earlier)
      if(short)out.textContent=fmt(data.total.views)+' page views'+(data.total.visits==null?'':' · '+fmt(data.total.visits)+' recorded visits')
      else render(out,data)
    }catch(e){if(version===current)out.textContent=e.message}
  }
  if(!short){
    for(const [label,p] of Object.entries(presets))tabs.append(button(label,()=>load(p)))
    custom.append(box('an-tabs',...inputs,button('Apply',()=>load('custom'))))
    wrap.append(tabs,custom)
  }
  wrap.append(out)
  target.append(wrap)
  load(7)
}
