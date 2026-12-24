const $=id=>document.getElementById(id), write=(id,v)=>$(id).textContent=v, pressed=(el,b)=>el.setAttribute('aria-pressed',b),options=(id,arr)=>$(id).replaceChildren(...arr.map((v,i)=>new Option(v,i))), range=n=>Array.from({length:n},(_,i)=>i)
let mode=2,m,stage=0,chosen,sc=0,phase=2,angle=.61,tilt=.42,grid=false,points=[],hover=-1,down=null,anim=0
const pretty=i=>'L'+Math.floor(i/m.cols)+'H'+i%m.cols, num=n=>n.toLocaleString('en-US'), matches=r=>Math.max(r[0],r[1])<=100, passes=r=>matches(r)&&r[2]>=.5&&r[3]>=0&&r[3]<=.8
function setup(){
 m=models[+$('model').value]
 m.counts=[m.stats.length,m.stats.filter(matches).length,m.stats.filter(passes).length,3]
 m.fallback=!m.counts[2]
 m.group=m.stats.map((s,i)=>m.top.includes(i)?3:passes(s)?2:matches(s)?1:0)
 chosen=m.top[0]
 options('head',range(m.cols));options('layer',range(m.rows))
 const near=m.stats.map((s,i)=>i).filter(i=>m.group[i]===1).sort((i,j)=>m.stats[j][2]-m.stats[i][2])[0]
 const ids=[...m.top,near].filter(i=>i!=null)
 $('picks').replaceChildren(...ids.map((i,j)=>{
  let b=document.createElement('button');b.className='tab';b.dataset.i=i;b.textContent=(j===3?'Rejected':(m.fallback?'Fallback ':'#')+(j+1))+' · '+pretty(i);b.onclick=()=>pick(i);return b
 }))
 write('inspectTitle','Head inspection  /  '+m.name)
 write('probe',m===models[0]?'Compare L28H0 with L29H12. Both respond strongly, but only one clears the location test. The two views below track the same before image as it changes slots.':'Choose a head to see how it ranked across the selection pairs. Switch to Qwen3-VL-8B for image-level attention maps.')
 $('inspector').classList.toggle('nogallery',m!==models[0])
 $('steps').replaceChildren(...m.counts.map((count,i)=>{
 let b=document.createElement('button');b.className='stage';b.innerHTML='<b>'+num(count)+'</b><span>'+['All heads','Response','Location',m.fallback?'Fallback':'Selected'][i]+'</span>';b.onclick=()=>jump(i);return b
 }))
 go(stage,false);pick(chosen)
}
function groupAt(i,s){return s===2&&m.fallback?false:m.group[i]>=s}
function go(s,transition=true){
 const from=stage;stage=s;
 $('progress').style.width=(s+1)*25+'%'

 hover=-1;$('tip').hidden=true
 const desc=[
 ['What does the model see?',m.rows+' layers × '+m.cols+' heads. '+(m.used?m.used+' of '+m.total+' VL-CMU-CD pairs passed the caption check. Both orders report change, and the identical pair reports none.':'No pair passed the caption check. The fallback uses all '+m.total+' pairs.')+' Height shows positive spatial agreement across input orders.'],
 ['Does it respond to change?','Subtract attention on an identical pair from attention on a changed pair, matching the image slot. Rank the mean summed differences for each order. Keep heads in the top 100 of both lists.'],
 ['Does it point to the same place?','Keep heads whose difference maps agree across orders (mean cosine ≥ 0.5). Reject heads that repeat a pattern across slots on identical pairs (mean cosine > 0.8).'+(m.fallback?' No head passed both tests.':'')],
 [m.fallback?'Fallback selection':'Which three remain?',(m.fallback?'No head cleared the location test. Rank the response shortlist by agreement instead. ':'Rank surviving heads by spatial agreement. ')+m.top.map(pretty).join(', ')+'. '+(m===models[0]?'All three are in layer 28.':'Reuse this set across datasets.')]
 ][s]
 write('question',desc[0]);write('answer',desc[1]);write('advance',['Test response →','Test location →',m.fallback?'See fallback →':'Select top 3 →','Inspect heads ↓'][s])
 Array.from($('steps').children).forEach((el,i)=>pressed(el,i===s))
 cancelAnimationFrame(anim)
 const start=performance.now()
 function frame(now){const t=Math.min(1,(now-start)/550);draw(from,1-(1-t)**3);if(t<1)anim=requestAnimationFrame(frame)}
 if(transition&&from!==stage&&!matchMedia('(prefers-reduced-motion:reduce)').matches)anim=requestAnimationFrame(frame);else draw()
}
$('advance').onclick=()=>stage<3?jump(stage+1):$('inspect').scrollIntoView()
const canvas=$('chart'),ctx=canvas.getContext('2d')
function draw(from=stage,t=1){
 if(!m)return
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,devicePixelRatio||1)
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h)
 const co=Math.cos(angle),si=Math.sin(angle),depth=Math.abs(co)+Math.abs(si),height=grid?0:h*.365
 const width=grid?Math.min(w*.81,h*1.42):(w*(w<520?.80:.88))/depth,deep=grid?h*.81:(h*.52)*tilt/.42/depth
 const project=(l,k,z=0)=>{
 const x=l/(m.rows-1)-.5,y=.5-k/(m.cols-1)
 return grid?[w*.5+x*width,h*.48+y*deep]:[w*.51+width*(co*x+si*y),h*.62+deep*(-si*x+co*y)-height*z]
 }
 function line(a,b,color,th=1){ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=th;ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke()}
 function label(p,txt,dx,dy,align='center'){ctx.font='11px monospace';ctx.fillStyle='#515e7c';ctx.textAlign=align;ctx.fillText(txt,p[0]+dx,p[1]+dy)}
 const X=m.rows-1,Y=m.cols-1
 const zoom=grid?0:(from===3?1-t:0)+(stage===3?t:0)
 const selected=m.top.map(i=>project(Math.floor(i/m.cols),i%m.cols))
 const xs=selected.map(p=>p[0]),ys=selected.map(p=>p[1])
 const midX=(Math.min(...xs)+Math.max(...xs))/2,midY=(Math.min(...ys)+Math.max(...ys))/2
 const mag=1+(Math.min(4.6,w*.58/Math.max(1,Math.max(...xs)-Math.min(...xs)),h*.27/Math.max(1,Math.max(...ys)-Math.min(...ys)))-1)*zoom
 function camera(p){return [(p[0]-midX)*mag+midX*(1-zoom)+w*.5*zoom,(p[1]-midY)*mag+midY*(1-zoom)+h*.72*zoom]}
 ctx.globalAlpha=1-zoom
 for(let j=0;j<=5;j++){
 const l=Math.round(j*X/5),k=Math.round(j*Y/5)
 line(project(l,0),project(l,Y),'#d6def0');line(project(0,k),project(X,k),'#d6def0')
 if(grid||angle>=0&&angle<=1.58){label(project(l,0),l,grid?0:5,18);label(project(0,k),k,-12,4,'right')}
 }
 if(grid||angle>=0&&angle<=1.58){label(project(X*.5,0),'LAYER',0,grid?33:36);label(project(0,Y*.5),'HEAD',grid?-14:-26,grid?-16:17,'right')}
 ctx.globalAlpha=1
 const r=zoom*3+Math.max(1.25,Math.min(5.3,width/m.rows*.29,grid?deep/m.cols*.35:6))
 points=m.stats.map((s,i)=>{
  const l=Math.floor(i/m.cols),k=i%m.cols,z=Math.max(0,s[2]),base=project(l,k),v=(groupAt(i,from)?1-t:0)+(groupAt(i,stage)?t:0),p=project(l,k,z*v)
  const [x,bottom]=camera(base)
  return {i,x,y:bottom+(p[1]-base[1])*(1+zoom*.4),bottom,v,z,hot:m.group[i]===3}
 }).sort((a,b)=>a.bottom-b.bottom)
 const dot=(p,size,fill)=>{ctx.fillStyle=fill;ctx.beginPath();ctx.arc(p.x,p.y,size,0,7);ctx.fill()}
 for(const p of points){
 if(p.hot&&p.v>0)continue
 if(p.v<.02){ctx.globalAlpha=1-zoom*.57;dot(p,Math.max(1,r*.48),'#c6d0e6');continue}
 ctx.globalAlpha=p.v
 if(!grid&&p.bottom>p.y+1)line([p.x,p.bottom],[p.x,p.y],'rgba(53,86,221,'+(.17+p.z*.55)+')',r*.68)
 dot(p,r*(.72+.54*p.z),p.z>.48?'#1735cb':p.z>.24?'#476af5':p.z>.08?'#778fff':'#9caef7')
 }
 ctx.globalAlpha=1
 for(const p of points.filter(p=>p.hot&&p.v>.01)){
 if(!grid)line([p.x,p.bottom],[p.x,p.y],'#ff6637',Math.max(2,r*.95))
 dot(p,r+5,'#ff683032');dot(p,r+2,'white');dot(p,r+1,'#ff5022')
 }
 if(zoom>.8){
  ctx.globalAlpha=(zoom-.8)*5
  const active=points.filter(p=>p.hot).sort((a,b)=>a.x-b.x)
  active.forEach((p,j)=>{
   const x=w*(j+1)/4, y=h<320?25:36
   line([x,y+17],[p.x,p.y-r-6],'#7b88a6',1)
   ctx.fillStyle='#17203b';ctx.font='bold '+(w>480?17:13)+'px monospace';ctx.textAlign='center'
   ctx.fillText(pretty(p.i),x,y-5)
   ctx.fillStyle='#4259c9';ctx.font='12px monospace';ctx.fillText(m.stats[p.i][2].toFixed(4),x,y+11)
  })
  ctx.globalAlpha=1
 }
 const focus=points.find(p=>p.i===(hover>=0?hover:chosen))
 if(!focus||!focus.v)return
 ctx.strokeStyle='#131c39';ctx.lineWidth=1.4;ctx.beginPath();ctx.arc(focus.x,focus.y,r+4,0,7);ctx.stroke()
 if(zoom<.1&&hover<0&&!grid&&focus.v>.95&&t===1){
 const x=Math.max(50,Math.min(w-48,focus.x+32)),y=Math.max(16,focus.y-46)
 line([focus.x,focus.y-r-5],[x,y+10],'#48516d')
 ctx.fillStyle='#17203b';ctx.beginPath();ctx.roundRect(x-37,y-12,74,24,5);ctx.fill()
 ctx.font='bold 12px monospace';ctx.textAlign='center';ctx.fillStyle='white';ctx.fillText(pretty(chosen),x,y+4)
 }
}
function locate(e){
 const b=canvas.getBoundingClientRect(),x=e.clientX-b.left,y=e.clientY-b.top
 let dist=144,index=-1
 for(const p of points){if(p.v<.01)continue;const d=(p.x-x)**2+(p.y-y)**2+(p.v?0:65);if(d<dist){dist=d;index=p.i}}
 hover=index;$('tip').hidden=index<0
 if(index>=0){write('tip',pretty(index)+' · '+(m.stats[index][2]===-1?'n/a':m.stats[index][2].toFixed(4)));$('tip').style.left=Math.min(b.width-135,Math.max(0,x+12))+'px';$('tip').style.top=Math.max(0,y-38)+'px'}
 draw();return index
}
canvas.onpointerdown=e=>{down={x:e.clientX,y:e.clientY,a:angle,v:tilt,moved:false};canvas.setPointerCapture(e.pointerId)}
canvas.onpointermove=e=>{
 if(!down){locate(e);return}
 const dx=e.clientX-down.x,dy=e.clientY-down.y
 if(Math.abs(dx)+Math.abs(dy)>4)down.moved=true
 if(!grid&&down.moved){hover=-1;$('tip').hidden=true;angle=down.a+dx*.008;tilt=Math.min(.48,Math.max(.1,down.v+dy*.002));draw()}
}
canvas.onpointerup=e=>{if(down&&!down.moved){let i=locate(e);if(i>=0){pick(i);$('inspect').scrollIntoView()}}down=null}
canvas.onpointercancel=()=>down=null
canvas.onpointerleave=()=>{hover=-1;$('tip').hidden=true;draw()}
canvas.onkeydown=e=>{let dx={ArrowUp:1,ArrowDown:-1,ArrowRight:m.cols,ArrowLeft:-m.cols}[e.key];if(dx){e.preventDefault();pick(Math.min(m.stats.length-1,Math.max(0,chosen+dx)))}if(e.key==='Enter')$('inspect').scrollIntoView()}
function view(flat){grid=flat;pressed($('flat'),grid);pressed($('three'),!grid);write('hint',grid?'Select a head to inspect':'Drag to rotate · Select a head to inspect');draw()}
$('three').onclick=()=>view(false);$('flat').onclick=()=>view(true);$('reset').onclick=()=>{angle=.61;tilt=.42;view(false);pick(m.top[0])}
new ResizeObserver(()=>draw()).observe(canvas)
function heat(id,bytes){
 const c=$(id);c.width=c.height=16
 const ct=c.getContext('2d'),data=ct.createImageData(16,16)
 for(let i=0;i<256;i++){
 const v=bytes.charCodeAt(i)/255
 data.data.set([255,Math.max(35,275*v*v),v**6*140,Math.min(235,v*275)],4*i)
 }
 ct.putImageData(data,0,0)
}
function mask(id,bytes,truth=false){
 const c=$(id);c.width=c.height=512
 const ct=c.getContext('2d'),data=ct.createImageData(512,512),b=new Uint8Array(32768),pairs=atob(bytes)
 let pos=0
 for(let i=0;i<pairs.length;i+=2){const n=pairs.charCodeAt(i);b.fill(pairs.charCodeAt(i+1),pos,pos+n);pos+=n}
 if(pos!==b.length)throw Error('Invalid mask length')
 const get=i=>(b[i>>3]>>(7-(i&7)))&1
 for(let i=0;i<262144;i++)if(get(i)){
 const edge=i%512===0||i%512===511||!get(i-1)||!get(i+1)||!get(i-512)||!get(i+512)
 if(id==='truthEdge'){
  if(edge)for(let off of [-512,-1,0,1,512])if(i+off>=0&&i+off<262144)data.data.set([42,255,222,255],4*(i+off))
  continue
 }
 data.data.set(truth?[63,234,219,edge?255:157]:[255,210,33,edge?255:178],4*i)
 }
 ct.putImageData(data,0,0)
}
Array.from($('inputs').children).forEach((button,k)=>button.onclick=()=>{mode=k;pick(chosen)})
function pick(i){
 chosen=i;hover=-1;$('tip').hidden=true
 $('layer').value=Math.floor(i/m.cols);$('head').value=i%m.cols
 Array.from($('picks').children).forEach(el=>pressed(el,+el.dataset.i===i))
 write('headName',pretty(i))
 const s=m.stats[i],rank=m.top.indexOf(i)+1,location=passes(s),pass=matches(s)
 write('status',rank?(m.fallback?'Fallback #':'Selected #')+rank:location?'Shortlisted':'Rejected')
 const fields=[['Response rank · first','≤ 100',0,s[0]<=100],['Response rank · second','≤ 100',1,s[1]<=100],['Agreement','≥ 0.5',2,s[2]>=.5],['Same-pair similarity','≤ 0.8',3,s[3]>=0&&s[3]<=.8]]
 $('metrics').innerHTML=fields.map(([title,rule,k,ok])=>'<div class="metric"><span>'+title+' &nbsp; '+rule+'</span><strong class="'+(ok?'':'fail')+'">'+(k<2?'#'+s[k]:s[k]===-1?'n/a':s[k].toFixed(4))+'</strong></div>').join('')
 write('reason',rank&&m.fallback?'No head passed both tests. This head ranks in the top three by agreement among response candidates.':!pass?'The response must rank in the top 100 in both orders. This head misses at least one list.':s[2]<.5?'Strong response, weak agreement. The two difference maps do not align consistently across the image pairs.':!location?'The identical pair shows too much overlap between slots, suggesting a fixed positional pattern.':!rank?'Both tests passed. Three other heads have higher agreement.':'This head passes both tests and ranks #'+rank+' by spatial agreement among the survivors.')
 $('inputs').hidden=$('mapNote').hidden=$('pair').hidden=m!==models[0]
 $('loadstatus').hidden=true
 if(m===models[0]){
 Array.from($('inputs').children).forEach((el,k)=>pressed(el,k===mode))
 const labels=[['A first · (A, B)','A second · (B, A)','A is the before image. Reverse the input order and read attention from the last prompt token to A in both runs.'],['A first · (A, A)','A second · (A, A)','Show A twice. These two maps capture attention in the absence of a change, one for each image slot.'],['A first · difference','A second · difference','Subtract the identical-pair map for each slot. Do the two maps still highlight the same part of A?']][mode]
 write('capA',labels[0]);write('capB',labels[1]);write('mapNote',labels[2])
 if(!scenes[sc].raw){
  loadMaps(sc)
  for(const id of ['mapA','mapB'])$(id).width=16
 }else{
 const size=mode===2?512:256,raw=scenes[sc][['raw','same','diff'][mode]]
 let a=atob(raw.slice(Math.floor(i*size/3)*4,Math.ceil((i+1)*size/3)*4)).slice(i*size%3,i*size%3+size)
 if(mode!==2)a=Array.from(a,c=>String.fromCharCode((c.charCodeAt(0)>>4)*17,(c.charCodeAt(0)&15)*17)).join('')
 heat('mapA',a);heat('mapB',a.slice(256))
 }
 }
 write('guide',(m===models[0]?('Maps show '+(mode===2?'positive differences':'attention')+' for one pair, scaled separately for visibility. Response and agreement use signed differences across '+m.used+' pairs. '):'Scores summarize '+(m.used||m.total)+' image pairs. ')+(m.fallback?'Fallback selection was used. ':'')+'Layer and head IDs start at 0. Ranks start at 1.')
 draw()
}
$('layer').onchange=$('head').onchange=()=>pick(+$('layer').value*m.cols+(+$('head').value))
const phases=[
 ['Head consensus','Subtract the identical-pair baseline, mix the two orders and normalize each positive map. Take their geometric mean to keep shared responses.'],
 ['Feature diffusion','Start with above-mean cells. Spread scores between similar visual features, then keep the same number of cells.'],
 ['SAM 2 prediction','Keep segments with at least 65% of their area inside the coarse mask. Their union is the prediction.'],
 ['Ground truth','Compare with the human annotation on the before image. This mask is held out during head selection.']
]
$('process').replaceChildren(...phases.map(([title,copy],i)=>{
 const b=document.createElement('button');b.className='process';b.innerHTML='<b><span class="mono">0'+(i+1)+'</span>'+title+'</b><p>'+copy+'</p>';b.onclick=()=>{phase=i;show()};return b
}))
$('views').innerHTML=models[0].top.map((i,j)=>'<button data-index="'+i+'" aria-label="Inspect head '+i+'"><div class="photo"><img class="base" alt=""><canvas id="individual'+j+'"></canvas></div><figcaption>L28H'+i%32+' →</figcaption></button>').join('')
Array.from($('views').children).forEach(el=>el.onclick=()=>{$('model').value=0;setup();pick(+el.dataset.index);$('inspect').scrollIntoView()})
function show(){
 const a=scenes[sc],data=a.stages[$('alpha').selectedIndex]
 $('mix').selectedIndex=$('alpha').selectedIndex
 compare()
 const maps=atob(data[0])
 for(let j=0;j<3;j++)heat('individual'+j,maps.slice(j*256))
 mask('mini',data[3]);write('heroF1','F1 '+data[4].toFixed(1)+'%')
 if(phase===0)heat('output',atob(data[1]));else mask('output',phase===3?a.gt:data[phase+1],phase===3)
 write('outputTitle',phases[phase][0]);write('sampleName',a.key);write('score','Final F1  '+data[4].toFixed(1)+'%')
 Array.from($('process').children).forEach((el,i)=>pressed(el,i===phase))
}
function scene(i){
 sc=(i+scenes.length)%scenes.length;$('scene').value=$('pair').value=$('compareScene').value=sc
 const a=scenes[sc];$('before').src=a.imgs[0];$('after').src=a.imgs[1]
 document.querySelectorAll('.base').forEach(el=>el.src=a.imgs[0])
 write('sample','0'+(sc+1)+' / 03  ·  '+a.title+'  ·  Qwen3-VL-8B')
 show();pick(chosen)
}
$('prev').onclick=()=>scene(sc-1);$('next').onclick=()=>scene(sc+1);$('scene').onchange=()=>scene(+$('scene').value);$('alpha').onchange=show
function results(best){
 pressed($('fixed'),!best);pressed($('best'),best)
 const rows=best?[[67.8,67.8,41.6,35.6,75.8,57.7],[69.7,71.6,43.3,34.2,68.0,57.3]]:[[67.1,67.6,41.6,35.6,75.2,57.4],[69.7,69.8,40.4,34.2,67.1,56.2]]
 $('scores').innerHTML='<div class="tbl"><table><thead><tr>'+['Model','SF-XL','StLucia','Nordland','MVTec AD','Brain MRI','Mean'].map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+rows.map((r,i)=>'<tr><td>'+models[i].name+'</td>'+r.map(v=>'<td>'+v.toFixed(1)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
 write('evaluation',best?'Each dataset’s ground truth is used to pick its best α from 0.3, 0.5, 0.7, 0.9 and 1.0. This is a tuned comparison.':'One fixed mixing weight (α = 0.7) is used across all five datasets. The demo control above only changes the example images.')
}
$('fixed').onclick=()=>results(false);$('best').onclick=()=>results(true)
options('model',models.map(a=>a.name));options('scene',scenes.map(a=>a.title));$('model').onchange=setup

// Load only the image pair currently under inspection.
const pending=new Set()
function setMaps(i,fields){
 Object.assign(scenes[i],fields)
 pending.delete(i)
 if(sc===i)pick(chosen)
}
function loadMaps(i){
 $('loadstatus').hidden=false
 write('loadstatus','Loading the attention maps…')
 if(pending.has(i))return
 pending.add(i)
 const script=document.createElement('script')
 script.src='assets/maps-'+i+'.js'
 script.onerror=()=>{
  pending.delete(i)
  if(sc===i)write('loadstatus','The maps did not load. Choose the pair again to retry.')
 }
 document.head.append(script)
}
function compare(){
 const a=scenes[sc], idx=$('mix').selectedIndex, variants=a.ablate[idx]
 const random=$('subset').selectedIndex===0
 const which=(random?4:0)+($('diffuse').checked?0:2)+($('refine').checked?0:1)
 const [ref,full]=variants[0],[trial,current]=variants[which]
 mask('refMask',ref);mask('trialMask',trial);mask('truthEdge',a.gt,true)
 write('refScore',full.toFixed(1)+'%')
 write('tryScore',current.toFixed(1)+'%')
 write('usedHeads',(random?randomIds:models[0].top).map(i=>'L'+Math.floor(i/32)+'H'+i%32).join(' · '))
 const delta=full-current
 write('observation',which===0?'Both views now use the full method.':delta===0?'The two settings give the same F1 on this pair.':'On this pair, the full method scores '+Math.abs(delta).toFixed(1)+' F1 points '+(delta>0?'higher.':'lower.'))
}
function wipe(){ $('wipe').style.setProperty('--split',$('divider').value+'%') }
$('divider').oninput=wipe
$('outline').onchange=()=>$('truthEdge').hidden=!$('outline').checked
$('restore').onclick=()=>{
 $('diffuse').checked=true;$('refine').checked=false
 $('subset').selectedIndex=1;$('alpha').selectedIndex=2
 $('divider').value=42;$('outline').checked=false;$('outline').onchange();wipe();show()
}
for(const id of ['subset','diffuse','refine'])$(id).onchange=compare
$('mix').onchange=()=>{$('alpha').selectedIndex=$('mix').selectedIndex;show()}
for(const id of ['compareScene','pair']){
 options(id,scenes.map(a=>a.title));$(id).onchange=()=>scene(+$(id).value)
}
function gallery(state){
 const ref=state===-1
 const street=scenes[1]
 const examples=[{heat:street.stages[2][1],mask:street.stages[2][3],gt:street.gt},...transfer]
 $('leaf').src=street.imgs[ref?1:0];$('bottle').src=transfer[0].imgs[ref?0:1]
 $('scanLabel').hidden=!ref
 $('leaf').alt=ref?'Sidewalk without the bags':'Paper bags on a sidewalk'
 $('bottle').alt=ref?'Intact bottle rim':'Damaged bottle rim'
 for(let i=0;i<3;i++)$('domain'+i).hidden=ref
 if(!ref)examples.forEach((a,i)=>{if(!state)heat('domain'+i,atob(a.heat));else mask('domain'+i,state===1?a.mask:a.gt,state===2)})
 Array.from($('galleryOptions').children).forEach((b,i)=>pressed(b,i-1===state))
}
Array.from($('galleryOptions').children).forEach((b,i)=>b.onclick=()=>gallery(i-1))

// Native scrolling with a sticky panel. Reduced motion and short screens use the step buttons.
const tour=$('explore'),panel=$('sticky')
let useScroll=!matchMedia('(prefers-reduced-motion:reduce)').matches,span=0,startY=0,lastScroll=-1
function measure(){
 const hh=panel.offsetHeight
 span=useScroll&&innerHeight>=560?Math.round(Math.max(920,innerHeight*1.6)):0
 startY=tour.offsetTop+Math.max(0,hh-innerHeight)
 tour.style.setProperty('--journey',span+'px')
 tour.style.setProperty('--panel',hh+'px')
 tour.style.setProperty('--offset',Math.min(0,innerHeight-hh)+'px')
 tour.classList.toggle('guided',span>0)
 $('tourmode').hidden=innerHeight<560
 pressed($('tourmode'),!!span)
 write('tourmode',span?'Scroll mode on':'Scroll mode off')
 write('tourtext',span?'Scroll to filter the heads ↓':'Select a step to filter the heads')
}
function jump(i){
 if(span){
  const target=startY+span*i/3
  window.scrollTo({top:target,behavior:'instant'})
  lastScroll=i
 }
 go(i)
}
function syncScroll(){
 if(!span)return
 const v=(scrollY-startY)/span
 const step=Math.min(3,Math.max(0,Math.round(v*3)))
 if(lastScroll!==step){lastScroll=step;if(stage!==step)go(step)}
}
window.addEventListener('resize',measure)
const layoutObserver=new ResizeObserver(measure)
layoutObserver.observe(panel)
layoutObserver.observe(document.querySelector('.paper-intro'))
window.addEventListener('scroll',syncScroll,{passive:true})
$('tourmode').onclick=()=>{
 const align=panel.getBoundingClientRect().top+scrollY
 useScroll=!useScroll
 measure()
 if(span)jump(stage)
 else window.scrollTo({top:Math.max(0,scrollY-align+tour.offsetTop),behavior:'instant'})
}
// Export experiment statistics only. Head IDs are zero-based and response ranks are one-based.
$('csv').onclick=()=>{
 const lines=['model,layer,head,rank_first,rank_second,agreement,same_pair_similarity,selected_rank,fallback']
 for(const model of models){const fallback=!model.stats.some(passes)
  model.stats.forEach((s,i)=>lines.push([model.name,Math.floor(i/model.cols),i%model.cols,s[0],s[1],s[2]===-1?'':s[2],s[3]===-1?'':s[3],model.top.indexOf(i)+1||'',fallback].join(',')))
 }
 const tmp=document.createElement('a')
 tmp.href=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/csv'}));tmp.download='head-scores.csv';tmp.click()
 setTimeout(()=>URL.revokeObjectURL(tmp.href),2000)
}
async function copy(id,value){
 const btn=$(id),old=btn.textContent
 try{await navigator.clipboard.writeText(value);btn.textContent='Copied';setTimeout(()=>btn.textContent=old,1700)}
 catch{window.prompt('Copy this text',value)}
}
$('copybib').onclick=()=>copy('copybib',$('bib').textContent)
$('permalink').hidden=location.protocol==='file:'
$('permalink').onclick=()=>{
 const u=new URL(location.href)
 u.hash='inspect'
 u.search=new URLSearchParams({model:$('model').value,i:chosen,pair:sc,map:mode,alpha:$('alpha').selectedIndex})
 copy('permalink',u.href)
}
const params=new URLSearchParams(location.search)
function param(key,max,fallback){
 const n=Number(params.get(key))
 return params.has(key)&&Number.isInteger(n)&&n>=0&&n<max?n:fallback
}
$('model').value=param('model',models.length,0)
$('alpha').selectedIndex=param('alpha',5,2)
mode=param('map',3,2)
setup();scene(param('pair',scenes.length,0));results(false);gallery(1)
pick(param('i',m.stats.length,m.top[0]))
measure()
