// The analysis accepts specimen IDs, member measurements and undirected weighted edges.
const tissueFeatures = [
  ['Median cell volume','µm³'], ['Median sphericity',''], ['Median elongation',''],
  ['Edge density',''], ['Largest component fraction',''], ['Mean clustering',''],
  ...[1,2,3].map(i=>['Median harmonic amplitude · degree '+i,''])
];
function tissueProfile(sample, radius) {
  const neighbors = new Map(sample.cells.map(c=>[c.id,new Set()]));
  const near = sample.edges.filter(e=>e.distance <= radius);
  for (const e of near) {
    neighbors.get(e.source).add(e.target);
    neighbors.get(e.target).add(e.source);
  }
  const visited=new Set();
  let largest=0, clustering=0;
  for(const [id,adjacent] of neighbors){
    if(!visited.has(id)){
      const stack=[id]; visited.add(id);
      let size=0;
      while(stack.length){
        const next=stack.pop(); size++;
        for(const other of neighbors.get(next)) if(!visited.has(other)){
          visited.add(other);stack.push(other);
        }
      }
      largest=Math.max(largest,size);
    }
    let links=0;
    const local=[...adjacent];
    for(let i=0;i<local.length;i++) for(let j=0;j<i;j++)
      if(neighbors.get(local[i]).has(local[j])) links++;
    if(local.length>1) clustering+=2*links/(local.length*(local.length-1));
  }
  const n=sample.cells.length;
  function median(key){
    const v=sample.cells.map(c=>c[key]).sort((a,b)=>a-b);
    return (v[Math.floor((n-1)/2)]+v[Math.floor(n/2)])/2;
  }
  return {near, values:[median('volume'),median('sphericity'),median('elongation'),
    n<2?0:2*near.length/(n*(n-1)),largest/n,clustering/n,...[1,2,3].map(i=>median('sh_degree_'+i))]};
}

(async function(){
  let atlas, profiles, deviations, ranking, displayedEdges;
  const map=$('tissueMap'), reference=$('specimen'), match=$('match');
  const fmt=v=>Number(v.toPrecision(4)).toString();
  const svg=(tag,attrs,parent)=>{
    const node=document.createElementNS(map.namespaceURI,tag);
    for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    parent.append(node);return node;
  };
  function title(node,text){svg('title',{},node).textContent=text;}
  function activeFeatures(){
    const lenses={both:[0,1,2,3,4,5],shape:[0,1,2],network:[3,4,5],harmonics:[6,7,8]};
    return lenses[$('lens').value].filter(i=>deviations[i]>0);
  }
  function updateRanks(){
    const selected=profiles.get(reference.value), axes=activeFeatures();
    ranking=atlas.filter(s=>s.id!==reference.value).map(s=>{
      const v=profiles.get(s.id).values;
      const sum=axes.reduce((acc,i)=>acc+((v[i]-selected.values[i])/deviations[i])**2,0);
      return {id:s.id,score:axes.length?Math.sqrt(sum/axes.length):0};
    }).sort((a,b)=>a.score-b.score||a.id.localeCompare(b.id));
    options(match,ranking.map(r=>[r.id,r.id+' · '+fmt(r.score)]));
    const rank=$('rank');rank.replaceChildren();
    for(const [i,r] of ranking.slice(0,5).entries()){
      const button=document.createElement('button');
      button.textContent=(i+1)+'. '+r.id+'　'+fmt(r.score);
      button.onclick=()=>{match.value=r.id;showMatch();};rank.append(button);
    }
    showMatch();
  }
  function showMatch(){
    const r=reference.value,m=match.value, box=$('profile');
    box.replaceChildren();
    for(const button of $('rank').children)
      button.setAttribute('aria-pressed',button.textContent.includes(' '+m+'　'));
    if(m){
      const a=atlas.find(s=>s.id===r), b=atlas.find(s=>s.id===m);
      const heading=document.createElement('p');
      heading.textContent=r+' ('+a.cells.length+' cells) → '+m+' ('+b.cells.length+' cells)';
      box.append(heading);
      for(const i of activeFeatures()){
        const p=document.createElement('p'),[name,unit]=tissueFeatures[i];
        p.textContent=name+'　'+fmt(profiles.get(r).values[i])+' → '+fmt(profiles.get(m).values[i])+' '+unit;
        box.append(p);
      }
      if(!activeFeatures().length)box.append('All selected features are constant. Every organoid ties.');
    }
    renderMap();
  }
  function renderMap(){
    map.replaceChildren();
    const cols=Math.min(12,atlas.length),width=cols*70,height=Math.ceil(atlas.length/cols)*76;
    map.setAttribute('viewBox','0 0 '+width+' '+height);
    displayedEdges=0;
    let members=0;
    for(const [i,s] of atlas.entries()){
      members+=s.cells.length;
      const g=svg('g',{transform:'translate('+((i%cols+.5)*70)+' '+(Math.floor(i/cols)*76+33)+')'},map);
      const pos=new Map(s.cells.map((c,j)=>{
        const angle=2*Math.PI*j/s.cells.length-Math.PI/2;
        return [c.id,[24*Math.cos(angle),24*Math.sin(angle)]];
      }));
      for(const [x,y] of pos.values())svg('line',{x1:0,y1:0,x2:x,y2:y,stroke:'#48616c','stroke-width':.7},g);
      const mode=$('edgeMode').value;
      const edges=mode==='near'?profiles.get(s.id).near:mode==='all'?s.edges:[];
      displayedEdges+=edges.length;
      for(const e of edges){
        const [x,y]=pos.get(e.source),[u,v]=pos.get(e.target);
        svg('line',{x1:x,y1:y,x2:u,y2:v,stroke:'#dca55f','stroke-opacity':.67,'stroke-width':.8},g);
      }
      const focus=s.id===reference.value, other=s.id===match.value;
      for(const c of s.cells){
        const [cx,cy]=pos.get(c.id),point=svg('circle',{cx,cy,r:2.8,fill:'#b5ced4'},g);
        title(point,c.id+' · open cell');
        point.onclick=async event=>{
          event.stopPropagation();await atlasReady;selectAtlasCell(c.id);$('spatial').scrollIntoView({behavior:'smooth'});
        };
      }
      g.dataset.specimen=s.id;
      const hub=svg('circle',{r:focus||other?7:4.6,fill:focus?'#a1efc6':other?'#f2bc7a':'#608b87'},g);
      title(hub,s.id+' · '+s.cells.length+' cells');
      const label=svg('text',{y:38,'text-anchor':'middle'},g);label.textContent=s.id;
      g.onclick=()=>{reference.value=s.id;updateRanks();};
    }
    $('tissueStatus').textContent=atlas.length+' organoids · '+members+' member cells · '+displayedEdges+
      ' spatial edges shown · Mint hub = reference, amber = comparison.';
  }
  function rebuild(){
    const radius=$('tissueRadius').valueAsNumber;
    if(!Number.isFinite(radius)||radius<0){
      $('tissueStatus').textContent='Enter a finite, nonnegative radius to update the graph.';
      return;
    }
    profiles=new Map(atlas.map(s=>[s.id,tissueProfile(s,radius)]));
    deviations=tissueFeatures.map((_,i)=>{
      const values=[...profiles.values()].map(p=>p.values[i]);
      if(values.every(v=>v===values[0]))return 0;
      const avg=values.reduce((a,b)=>a+b,0)/values.length;
      return Math.sqrt(values.reduce((acc,v)=>acc+(v-avg)**2,0)/values.length);
    });
    updateRanks();
  }
  try{
    if(typeof savedTissue!=='undefined')atlas=savedTissue;
    else{
      const specs=await fetch('tissue-queries.json').then(r=>r.json());
      async function query(statement){
        const response=await fetch('/cypher',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:statement})});
        if(!response.ok)throw Error('Relate could not load the tissue graph.');
        return response.json();
      }
      const [members,edges]=await Promise.all([query(specs.members),query(specs.edges)]);
      const groups=new Map();
      for(const cell of members){
        if(!groups.has(cell.sample))groups.set(cell.sample,{id:cell.sample,cells:[],edges:[]});
        groups.get(cell.sample).cells.push(cell);
      }
      for(const edge of edges)groups.get(edge.sample).edges.push(edge);
      atlas=[...groups.values()];
    }
    if(!atlas.length)throw Error('No organoids with member cells were found.');
    options(reference,atlas.map(s=>[s.id,s.id]));
    reference.value=atlas.find(s=>s.id==='X102')?.id || atlas[0].id;
    reference.onchange=updateRanks;match.onchange=showMatch;
    $('lens').onchange=updateRanks;$('tissueRadius').oninput=rebuild;
    $('edgeMode').onchange=renderMap;
    $('mapScale').onchange=()=>{map.style.width=Number($('mapScale').value)*100+'%';};
    rebuild();
  }catch(e){$('tissueStatus').textContent='Atlas graph unavailable. '+e.message;}
})();
