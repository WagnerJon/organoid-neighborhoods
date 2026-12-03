const $ = id => document.getElementById(id);
const canvas = $('view'), ctx = canvas.getContext('2d');
let all=[], group=[], hits=[], centers=[], yaw=.3, pitch=.18, revision=0, drag;
let differenceColors = null;
function selectAtlasCell(id) {
  const cell = all.find(c => c.id === id);
  if (!cell) return;
  if ($('split').value !== 'All') {
    $('split').value = 'All';
    samples();
  }
  if ($('sample').value !== cell.sample) {
    $('sample').value = cell.sample;
    changeGroup();
  }
  $('cell').value = id;
  refresh();
}
function options(select, pairs) {
  select.replaceChildren(...pairs.map(([id,text])=>new Option(text,id)));
}
function samples() {
  const filtered = all.filter(c=>$('split').value==='All'||c.split===$('split').value);
  const ids = [...new Set(filtered.map(c=>c.sample))];
  options($('sample'),ids.map(id=>[id,id+' · '+all.filter(c=>c.sample===id).length+' cells']));
  changeGroup();
}
function changeGroup() {
  group=all.filter(c=>c.sample===$('sample').value);
  options($('cell'),group.filter(c=>$('split').value==='All'||c.split===$('split').value).map(c=>[c.id,c.id]));
  refresh();
}
async function refresh() {
  const ticket=++revision, id=$('cell').value, radius=$('radius').valueAsNumber;
  document.dispatchEvent(new Event('atlas-selection'));
  renderNetwork(); hits=[]; $('rows').replaceChildren(); draw();
  const c=group.find(c=>c.id===id);
  if(!c)return;
  drawSpectrum(c);
  $('heading').textContent='Neighbors of '+id;
  $('metrics').textContent='Reference volume '+c.volume.toFixed(1)+' µm³ · Sphericity '+c.sphericity.toFixed(3)+' · Elongation '+c.elongation.toFixed(3)+' · '+c.split+' · QC '+(c.qc?'pass':'flagged');
  if(!Number.isFinite(radius)||radius<0){$('status').textContent='Enter a nonnegative radius.';return;}
  $('status').textContent='Querying Relate…';
  try {
    const response=await fetch('/neighbors?'+new URLSearchParams({cell:id,radius}));
    if(!response.ok)throw Error();
    const result=await response.json();
    if(ticket!==revision)return;
    hits=result;
    $('status').textContent=hits.length+' neighbors within '+radius+' µm · Relate · differences relative to '+id;
    for(const h of hits){
      const row=$('rows').insertRow();
      [h.id,h.distance.toFixed(2),h.volume_delta.toFixed(1),h.sphericity_delta.toFixed(3),h.elongation_delta.toFixed(3)].forEach(v=>row.insertCell().textContent=v);
    }
    draw();
  }catch{if(ticket===revision)$('status').textContent='Relate query unavailable. Start the project with Launch.command.';}
}
let harmonicScale;
function drawSpectrum(cell){
  const bands=[1,2,3].map(i=>'sh_degree_'+i);
  const bars=$('spectrumBars');
  bars.replaceChildren();
  $('spectrumTitle').textContent=cell.id+' · '+cell.surface.length+' sampled vertices'+(cell.surface.length<32?' · Sparse surface: interpret amplitudes with care.':'');
  if(!bands.every(key=>Number.isFinite(cell[key]))){
    bars.textContent='No spherical harmonic measurement is available.';return;
  }
  const medians=bands.map(key=>{
    const values=group.map(c=>c[key]).filter(Number.isFinite).sort((a,b)=>a-b);
    return (values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2;
  });
  // A common scale across the atlas keeps successive cell selections comparable.
  harmonicScale ??= all.reduce((limit,c)=>Math.max(limit,...bands.map(key=>c[key]).filter(Number.isFinite)),.001);
  bands.forEach((key,i)=>{
    const row=document.createElement('div');row.className='band';
    const name=document.createElement('span');name.textContent='Degree '+(i+1);
    const track=document.createElement('div');track.className='bandTrack';
    const bar=document.createElement('i');bar.style.width=100*cell[key]/harmonicScale+'%';
    const tick=document.createElement('b');tick.style.left=100*medians[i]/harmonicScale+'%';
    const value=document.createElement('strong');value.textContent=(100*cell[key]).toFixed(1)+'%';
    row.title='Organoid median '+(100*medians[i]).toFixed(2)+'%';
    row.setAttribute('aria-label',name.textContent+', '+value.textContent+', '+row.title);
    track.append(bar,tick);row.append(name,track,value);bars.append(row);
  });
}
function draw(){
  if(!group.length)return;
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2);
  canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr);
  const pts=group.flatMap(c=>c.surface);
  const mid=[0,1,2].map(i=>(Math.max(...pts.map(p=>p[i]))+Math.min(...pts.map(p=>p[i])))/2);
  const scale=.46*Math.min(w,h)/Math.max(...pts.map(p=>Math.hypot(...p.map((v,i)=>v-mid[i]))));
  function project(p){
    const [x,y,z]=p.map((v,i)=>v-mid[i]);
    const depth=z*Math.cos(yaw)-x*Math.sin(yaw);
    return [w/2+scale*(x*Math.cos(yaw)+z*Math.sin(yaw)),h/2-scale*(y*Math.cos(pitch)-depth*Math.sin(pitch)),y*Math.sin(pitch)+depth*Math.cos(pitch)];
  }
  centers=group.map(c=>({id:c.id,p:project(c.center)}));
  const ref=centers.find(c=>c.id===$('cell').value);
  const near=new Set(hits.map(h=>h.id));
  for(const c of centers.filter(c=>near.has(c.id))){
    ctx.strokeStyle='#ceac72';ctx.beginPath();ctx.moveTo(...ref.p.slice(0,2));ctx.lineTo(...c.p.slice(0,2));ctx.stroke();
  }
  const dots=group.flatMap(c=>{
    const color=differenceColors ? differenceColors.get(c.id) || '#52616c' :
      c.id===ref?.id?'#8df2bd':near.has(c.id)?'#f5c480':'#72939b';
    return c.surface.map(p=>({pos:project(p),color}));
  });
  dots.sort((a,b)=>a.pos[2]-b.pos[2]);
  for(const {pos,color} of dots){ctx.fillStyle=color;ctx.fillRect(pos[0],pos[1],2,2);}
  ctx.font='bold 13px system-ui';ctx.textAlign='center';
  for(const c of centers){if(c===ref || (differenceColors && !differenceColors.has(c.id))){
      ctx.beginPath();ctx.setLineDash(c===ref?[]:[2,3]);ctx.strokeStyle=c===ref?'white':'#9aa8b3';
      ctx.lineWidth=1.5;ctx.arc(c.p[0],c.p[1],15,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
    }
    const label=c.id.split(':').pop();ctx.lineWidth=3;ctx.strokeStyle='#112025';ctx.strokeText(label,...c.p.slice(0,2));ctx.fillStyle='white';ctx.fillText(label,...c.p.slice(0,2));}
}
canvas.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,moved:false};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!drag.moved&&Math.hypot(dx,dy)<3)return;drag={x:e.clientX,y:e.clientY,moved:true};yaw+=dx*.01;pitch+=dy*.01;draw();};
canvas.onpointerup=e=>{if(drag&&!drag.moved){const box=canvas.getBoundingClientRect();const candidates=centers.map(c=>({...c,d:Math.hypot(c.p[0]-e.clientX+box.left,c.p[1]-e.clientY+box.top)})).sort((a,b)=>a.d-b.d);const c=candidates[0];if(c?.d<16&&[...$('cell').options].some(o=>o.value===c.id)){$('cell').value=c.id;refresh();}}drag=null;};
canvas.onpointercancel=()=>drag=null;
$('sample').onchange=changeGroup;$('split').onchange=samples;$('cell').onchange=refresh;$('radius').oninput=refresh;
new ResizeObserver(draw).observe(canvas);
const atlasReady = fetch('cells.json').then(r=>r.json()).then(data=>{all=data;for(const s of new Set(all.map(c=>c.split)))$('split').add(new Option(s,s));samples(); if ([...$("sample").options].some(o=>o.value==="X102")) {$("sample").value="X102";changeGroup();}}).catch(()=>{$('status').textContent='Cannot load atlas. Open using Launch.command.';});

function renderNetwork(){
  const svg=$('network'), radius=$('radius').valueAsNumber;
  svg.replaceChildren();
  function shape(tag,attrs,text){
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
    if(text)node.textContent=text;
    svg.append(node);
    return node;
  }
  const points=group.map((c,i)=>({c,x:300+225*Math.cos(i*2*Math.PI/group.length),y:170+139*Math.sin(i*2*Math.PI/group.length)}));
  let edges=0;
  for(const [i,a] of points.entries()){
    shape('line',{x1:300,y1:170,x2:a.x,y2:a.y,stroke:'#526971','stroke-dasharray':'3 5'});
    for(const b of points.slice(i+1)){
      const distance=Math.hypot(...a.c.center.map((v,k)=>v-b.c.center[k]));
      if(distance>radius||!Number.isFinite(radius))continue;
      edges++;
      const edge=shape('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#f4ca89','stroke-width':2});
      const title=document.createElementNS(svg.namespaceURI,'title');title.textContent=distance.toFixed(2)+' µm';edge.append(title);
    }
  }
  for(const {x,y,c} of points){
    const node=shape('circle',{cx:x,cy:y,r:17,fill:c.id===$('cell').value?'#93edbe':'#a6c5cb',style:'cursor:pointer'});
    node.onclick=()=>{if(![...$('cell').options].some(o=>o.value===c.id)){$('split').value='All';const sample=c.sample;samples();$('sample').value=sample;changeGroup();}$('cell').value=c.id;refresh();};
    shape('text',{x,y:y+4,'text-anchor':'middle',fill:'#142329','font-size':12,'pointer-events':'none'},'L'+c.label);
  }
  shape('rect',{x:270,y:157,width:60,height:26,rx:6,fill:'#243840'});
  shape('text',{x:300,y:175,'text-anchor':'middle',fill:'white'},$('sample').value);
  $('graphinfo').textContent=group.length+' cells · '+edges+' spatial edges within the selected radius';
}

let examples=[];
const offline=typeof savedExamples!=='undefined' || location.protocol==='file:';
function showRows(rows){
  const table=$('output');table.replaceChildren();
  $('feedback').textContent=rows.length+' rows returned · displaying up to 100';
  if(!rows.length)return;
  const keys=Object.keys(rows[0]),header=table.createTHead().insertRow();
  for(const k of keys){const th=document.createElement('th');th.textContent=k;header.append(th);}
  const body=table.createTBody();
  for(const r of rows.slice(0,100)){const tr=body.insertRow();for(const k of keys)tr.insertCell().textContent=typeof r[k]==='object'?JSON.stringify(r[k]):r[k];}
}
async function runPlayground(){
  try{
    if(offline){showRows(examples[$('example').selectedIndex].rows);return;}
    const response=await fetch('/cypher',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:$('editor').value})});
    const result=await response.json();
    if(!response.ok)throw Error(result.error);
    showRows(result);
  }catch(e){$('output').replaceChildren();$('feedback').textContent=e.message;}
}
function chooseExample(){
  $('editor').value=examples[$('example').selectedIndex].query;
  showRows(examples[$('example').selectedIndex].rows);
  $('feedback').textContent+=' · saved example';
}
async function loadStudy(){
  examples=typeof savedExamples==='undefined'?await fetch('study.json').then(r=>r.json()):savedExamples;
  options($('example'),examples.map((e,i)=>[i,e.title]));
  $('editor').readOnly=offline;
  $('mode').textContent=offline?'Saved query results · open Launch.command to edit and execute Cypher.':'Read-only queries against the local atlas graph.';
  $('example').onchange=chooseExample;$('run').onclick=runPlayground;
  chooseExample();
}
loadStudy().catch(e=>{$('feedback').textContent='Playground unavailable: '+e.message;});
