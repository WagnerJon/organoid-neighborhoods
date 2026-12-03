(async function () {
  if (location.protocol === 'file:') return;
  $('comparison').hidden = false;
  const left = $('setLeft'), right = $('setRight'), feature = $('feature');
  const status = $('compareStatus'), results = $('compareResults');
  const format = new Intl.NumberFormat(undefined, {maximumSignificantDigits: 6});
  const fmt = value => format.format(value);
  const metricKey = row => JSON.stringify([row.metric, row.unit]);
  let catalog, sets, serial = 0;

  function table(headers, rows) {
    const t = document.createElement('table');
    const h = t.createTHead().insertRow();
    for (const label of headers) {
      const th = document.createElement('th');
      th.textContent = label;
      h.append(th);
    }
    const body = t.createTBody();
    for (const values of rows) {
      const row = body.insertRow();
      for (const value of values) row.insertCell().append(value);
    }
    results.append(t);
  }
  function chooseMetric() {
    const previous = feature.value;
    const available = new Set(catalog.filter(r => r.id === right.value).map(metricKey));
    const common = catalog.filter(r => r.id === left.value && available.has(metricKey(r)));
    options(feature, common.map(r => [metricKey(r), r.metric.replace(/^sh_degree_(\d+)$/, 'Spherical harmonic · degree $1') + (r.unit === '1' ? ' (unitless)' : ' (' + r.unit + ')')]));
    if (common.some(r => metricKey(r) === previous)) feature.value = previous;
    compare();
  }
  function chooseRight() {
    const previous = right.value;
    options(right, [...sets].filter(([id]) => id !== left.value));
    if (previous && previous !== left.value) right.value = previous;
    chooseMetric();
  }
  function isReviewComparison() {
    return data?.metric==='native_mask_volume' && data.ids.every(id=>
      ['Reference labels','Predicted labels'].includes(JSON.parse(id)[1]) && JSON.parse(id)[0]==='Organoid Explorer');
  }
  function openReview(row) {
    document.dispatchEvent(new CustomEvent('review-object',{detail:row.object}));
  }
  function inspect(row) {
    if(isReviewComparison()) {
      const button=document.createElement('button');
      button.textContent=row.object;button.title='Inspect both segmentation outlines';
      button.onclick=()=>openReview(row);
      return button;
    }
    if (!row.atlas_cell) return row.object;
    const button = document.createElement('button');
    button.textContent = row.object;
    button.title = 'Explore this cell and its spatial neighbors';
    button.onclick = () => {
      applyColors();selectAtlasCell(row.atlas_cell);
      $('view').scrollIntoView({behavior: 'smooth'});
    };
    return button;
  }
  const plot = $('plot');
  let data, mode = 'difference', selected, markers = new Map();
  const short = new Intl.NumberFormat(undefined, {maximumSignificantDigits:3});
  function mark(tag, attrs, label) {
    const el = document.createElementNS(plot.namespaceURI,tag);
    for (const [name,value] of Object.entries(attrs)) el.setAttribute(name,value);
    if (label !== undefined) el.textContent = label;
    plot.append(el);
    return el;
  }
  function extent(values) {
    let low = Infinity, high = -Infinity;
    for (const v of values) {low=Math.min(low,v); high=Math.max(high,v);}
    const pad = (high-low)*.06 || Math.abs(low)*.04 || 1;
    return [low-pad,high+pad];
  }
  function scale([low,high], a, b) {return v => a+(v-low)/(high-low)*(b-a);}
  function line(x1,y1,x2,y2,stroke='#43545c',dash='') {
    return mark('line',{x1,y1,x2,y2,stroke,'stroke-dasharray':dash});
  }
  function label(x,y,text,anchor='middle') {
    return mark('text',{x,y,'text-anchor':anchor},text);
  }
  function axis(domain, horizontal, mapper) {
    for (let i=0;i<=4;i++) {
      const value=domain[0]+(domain[1]-domain[0])*i/4, pos=mapper(value);
      if (horizontal) {
        line(pos,18,pos,250,'#304149');
        label(pos,270,short.format(value));
      } else {
        line(66,pos,450,pos,'#304149');
        label(60,pos+4,short.format(value),'end');
      }
    }
  }
  function dot(x,y,fill,title,onPick) {
    const node=mark('circle',{cx:x,cy:y,r:4.1,fill,opacity:.84,class:'point',tabindex:0,role:'button','aria-label':title});
    const tip=document.createElementNS(plot.namespaceURI,'title');
    tip.textContent=title;node.append(tip);
    node.onclick=onPick;
    node.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onPick();}};
    return node;
  }
  function unitText() {return data.unit==='1'?'':' '+data.unit;}
  function color(delta) {
    const strength=data.maxDelta?Math.min(1,Math.abs(delta)/data.maxDelta):0;
    const end=delta<0?[102,175,255]:[245,160,72];
    return 'rgb('+[229,229,217].map((n,i)=>Math.round(n+(end[i]-n)*strength)).join(',')+')';
  }
  function pick(row, focusAtlas) {
    if(selected && markers.has(selected)){
      const node=markers.get(selected);node.removeAttribute('stroke');node.setAttribute('r',4.1);
    }
    selected=row;
    const node=markers.get(row);
    if(node){node.setAttribute('stroke','white');node.setAttribute('stroke-width',2);node.setAttribute('r',6);plot.append(node);}
    $('selection').textContent=row ? row.sample+' / '+row.object+' · Reference '+fmt(row.left)+unitText()+
      ' · Comparison '+fmt(row.right)+unitText()+' · Difference '+fmt(row.delta)+unitText() :
      'This cell has no paired measurement for the selected feature.';
    if (row && isReviewComparison()) {
      const open=document.createElement('button');
      open.textContent='Review microscopy and outlines';
      open.onclick=()=>openReview(row);
      $('selection').append(' ',open);
    }
    if(focusAtlas && row?.atlas_cell) {applyColors();selectAtlasCell(row.atlas_cell);}
  }
  document.addEventListener('atlas-selection',()=>{
    if(differenceColors) pick(data.byCell.get($('cell').value),false);
  });
  function renderPlot(){
    plot.replaceChildren(); markers.clear();
    const {paired,groups,ids,metric,means}=data;
    const suffix=unitText(), featureName=metric+(suffix?' ('+data.unit+')':'');
    $('modes').hidden=!paired.length;
    if(!paired.length){
      $('plotTitle').textContent='Cohort spread';
      const domain=extent(ids.flatMap(id=>groups[id].map(r=>r.mean)));
      const x=scale(domain,80,447);
      axis(domain,true,x);
      ids.forEach((id,i)=>{
        const y=75+i*110, fill=i?'#edaa6b':'#77bafb';
        label(70,y-27,(i?'Comparison':'Reference')+' · '+groups[id].length+' samples','start');
        line(66,y,450,y);
        groups[id].forEach((r,j)=>{
          const detail=r.sample+' · '+fmt(r.mean)+suffix+' · '+r.n+' measured objects';
          dot(x(r.mean),y+((j%5)-2)*4,fill,detail,()=>{$('selection').textContent=sets.get(id)+' / '+detail;});
        });
        const cx=x(means[i]);
        mark('path',{d:'M '+cx+' '+(y-10)+' l 7 10 -7 10 -7 -10 Z',fill:'#19262d',stroke:fill,'stroke-width':2,'pointer-events':'none'});
      });
      label(258,294,'Sample mean · '+featureName);
      $('plotHelp').textContent='Each dot is one sample. Diamonds mark the equally weighted cohort means.';
      $('selection').textContent='These sets have no shared objects for this feature. Select a sample dot to inspect its value.';
      return;
    }
    const difference=mode==='difference';
    $('diffMode').setAttribute('aria-pressed',difference);
    $('agreeMode').setAttribute('aria-pressed',!difference);
    $('plotTitle').textContent=difference?'Measurement differences':'Measurement agreement';
    const domain=extent(paired.flatMap(r=>difference?[r.left]:[r.left,r.right]));
    const bound=data.maxDelta*1.08 || (domain[1]-domain[0])*.05;
    const vertical=difference?[-bound,bound]:domain;
    const x=scale(domain,66,450), y=scale(vertical,250,20);
    axis(domain,true,x); axis(vertical,false,y);
    if(difference)line(66,y(0),450,y(0),'#aec7c9','5 4');
    else line(66,250,450,20,'#aec7c9','5 4');
    label(258,294,'Reference · '+featureName);
    label(0,0,(difference?'Difference':'Comparison')+suffix).setAttribute('transform','translate(14 135) rotate(-90)');
    for(const row of paired){
      const title=row.sample+' / '+row.object+' · Difference '+fmt(row.delta)+suffix;
      markers.set(row,dot(x(row.left),y(difference?row.delta:row.right),color(row.delta),title,()=>pick(row,true)));
    }
    $('plotHelp').textContent=paired.length+' matched objects. '+(difference?'The dashed line marks zero difference.':'The dashed diagonal marks equal measurements.')+' Select a point to inspect it.';
    pick(selected,false);
  }
  function clearChart(){
    data=null;selected=null;markers.clear();differenceColors=null;draw();
    $('scaleKey').textContent='Mint marks the selected cell. Gold marks its neighbors.';
    $('chartPanel').hidden=true;$('measurementDetails').hidden=true;
    $('workspace').classList.remove('cohorts');
  }
  function applyColors(){
    if(!data?.byCell.size) return;
    differenceColors=new Map([...data.byCell].map(([id,r])=>[id,color(r.delta)]));
    const ramp=document.createElement('span');ramp.className='gradient';
    $('scaleKey').replaceChildren('Lower ',ramp,' Higher · ±'+fmt(data.maxDelta)+unitText()+' · Pale = zero. Dashed circles = unpaired.');
    draw();
  }
  $('comparisonLink').addEventListener('click',applyColors);
  function displayComparison(next){
    data=next;
    data.byCell=new Map(data.paired.filter(r=>r.atlas_cell).map(r=>[r.atlas_cell,r]));
    data.maxDelta=data.paired.reduce((m,r)=>Math.max(m,Math.abs(r.delta)),0);
    selected=isReviewComparison()?data.paired[0]:(data.byCell.get($('cell').value) || data.paired[0]);
    $('chartPanel').hidden=false;$('measurementDetails').hidden=false;
    $('workspace').classList.toggle('cohorts',!data.byCell.size);
    if (location.hash==='#comparison') applyColors();
    renderPlot();

  }
  $('diffMode').onclick=()=>{mode='difference';renderPlot();};
  $('agreeMode').onclick=()=>{mode='agreement';renderPlot();};

  async function compare() {
    const ticket = ++serial;
    clearChart();
    results.replaceChildren(); $('compareQuery').textContent = '';
    if (!feature.value) {
      status.textContent = 'These sets have no shared feature with matching units.';
      return;
    }
    const [metric, unit] = JSON.parse(feature.value);
    const ids = [left.value, right.value];
    status.textContent = 'Querying Relate…';
    try {
      const response = await fetch('/compare?' + new URLSearchParams({left:ids[0], right:ids[1], metric, unit}));
      if (!response.ok) throw Error('Comparison query failed.');
      const {groups, paired, queries, parameters} = await response.json();
      await atlasReady;
      if (ticket !== serial) return;
      $('compareQuery').textContent = JSON.stringify(parameters, null, 2) + '\n\n' + queries.join('\n\n');
      const means = [];
      const rows = ids.map(id => {
        const samples = groups[id];
        const average = samples.reduce((sum,r) => sum + r.mean, 0) / samples.length;
        means.push(average);
        return [sets.get(id), samples.length, samples.reduce((n,r) => n+r.n,0), fmt(average),
          fmt(Math.min(...samples.map(r => r.minimum))), fmt(Math.max(...samples.map(r => r.maximum)))];
      });
      const units = unit === '1' ? '' : ' ' + unit;
      status.textContent = 'Comparison minus reference: ' + fmt(means[1]-means[0]) + units + '. Each sample has equal weight in the cohort mean.';
      displayComparison({groups, paired, ids, metric, unit, means});
      table(['Set','Samples','Objects','Cohort mean','Object minimum','Object maximum'], rows);
      const info = document.createElement('p');
      results.append(info);
      if (!paired.length) {
        info.textContent = 'No shared objects for this feature. Pairing requires the same dataset, sample and object identifiers.';
        return;
      }
      const delta = paired.reduce((sum,r) => sum + r.delta, 0) / paired.length;
      info.textContent = paired.length + ' shared objects · Mean paired difference ' + fmt(delta) + units +
        '. Showing the ' + Math.min(10,paired.length) + ' largest absolute differences.';
      table(['Sample','Object','Reference','Comparison','Difference'], paired.slice(0,10).map(r =>
        [r.sample,inspect(r),fmt(r.left),fmt(r.right),fmt(r.delta)]));
    } catch (error) { if (ticket === serial) status.textContent = error.message; }
  }
  try {
    const response = await fetch('/catalog');
    if (!response.ok) throw Error('Could not load the measurement catalog.');
    catalog = await response.json();
    sets = new Map(catalog.map(r => [r.id, r.dataset + ' / ' + r.name]));
    options(left,[...sets]); options(right,[...sets]);
    left.value = JSON.stringify(['Organoid Explorer','Reference labels']);
    right.value = JSON.stringify(['Organoid Explorer','Predicted labels']);
    chooseRight();
    left.onchange = chooseRight; right.onchange = chooseMetric; feature.onchange = compare;
  } catch (error) { status.textContent = error.message; }
})();
