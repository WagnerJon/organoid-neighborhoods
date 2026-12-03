let studyRequest = 0;
async function updateStudy() {
  const request = ++studyRequest;
  const radius = $('studyRadius').valueAsNumber;
  const fixed = $('fixedStudy').checked;
  $('summary').replaceChildren();
  $('interpretation').textContent = '';
  $('studyQuery').textContent = '';
  $('studyStack').replaceChildren();
  $('openPair').disabled = true;
  if (!Number.isFinite(radius) || radius < 0) {
    $('coverage').textContent = 'Enter a finite, nonnegative radius.';
    return;
  }
  $('coverage').textContent = 'Loading pairs…';
  try {
    let rows, provenance;
    if (offline) {
      rows = savedExamples[0].rows.map(r => ({...r, near:r.distance <= radius, anchor_near:r.distance <= 10}));
      provenance = 'Saved Relate projection · displayed radius '+radius+' µm · baseline 10 µm\n'+savedExamples[0].query;
    } else {
      const response = await fetch('/study?'+new URLSearchParams({radius}));
      if (!response.ok) throw Error('Relate could not load the eight-cell cohort.');
      const data = await response.json();
      rows = data.rows;
      provenance = JSON.stringify(data.parameters,null,2)+'\n'+data.query;
    }
    if (request !== studyRequest) return;
    $('studyQuery').textContent = provenance;
    const groups = new Map();
    for (const row of rows) {
      if (!groups.has(row.organoid)) groups.set(row.organoid, []);
      groups.get(row.organoid).push(row);
    }
    const groupEntries = [...groups].sort(([a],[b]) => a.localeCompare(b));
    const cohort = fixed ? groupEntries.filter(([,v])=>v.some(r=>r.anchor_near) && v.some(r=>!r.anchor_near)) : groupEntries;
    const contributing = cohort.map(([id,v])=>({id,near:v.filter(r=>r.near),far:v.filter(r=>!r.near)}))
      .filter(s=>s.near.length && s.far.length);
    const counts = ['near','far'].map(side=>contributing.reduce((n,s)=>n+s[side].length,0));
    const complete = contributing.length && (!fixed || contributing.length===cohort.length);
    $('coverage').textContent = (offline?'Saved Relate results':'Live Relate')+' · '+contributing.length+' of '+cohort.length+
      (fixed?' fixed-cohort':' eight-cell')+' stacks have both groups · '+counts[0]+' near / '+counts[1]+' far pairs';
    const mean = values=>values.reduce((a,b)=>a+b,0)/values.length;
    for (const [key,label,digits] of [['sphericity_gap','Sphericity',4],['elongation_gap','Elongation',4],['volume_gap','Volume (µm³)',1]]) {
      const tr = $('summary').insertRow();
      tr.insertCell().textContent = label;
      const means = ['near','far'].map(side=>complete ? mean(contributing.map(s=>mean(s[side].map(r=>r[key])))) : null);
      for (const v of means) tr.insertCell().textContent = v===null?'—':v.toFixed(digits);
      if (key==='sphericity_gap' && complete) {
        const d=means[0]-means[1];
        $('interpretation').textContent='At '+radius+' µm, the mean sphericity gap for nearby pairs is '+
          (d===0?'equal to the far-pair gap.':Math.abs(d).toFixed(4)+(d>0?' higher':' lower')+' than for distant pairs.');
      }
    }
    if (!complete) $('interpretation').textContent = fixed?'A fixed-cohort mean needs both groups in every baseline stack.':'No stack contains both groups at this radius.';
    options($('studyStack'),contributing.map(s=>[s.id,s.id+' · '+s.near.length+' near / '+s.far.length+' far']));
    function chooseStack() {
      const s=contributing.find(s=>s.id===$('studyStack').value);
      if (!s) return;
      const cell=s.near.find(r=>r.cell===s.id+':L1')?.cell || s.near[0].cell;
      $('openPair').disabled=false;
      $('openPair').textContent='Inspect '+cell+' and its neighbors';
      $('openPair').onclick=async()=>{
        await atlasReady;
        // The study highlights neighbors; measurement difference colors belong to the comparison plot.
        differenceColors=null;
        $('scaleKey').textContent='Mint marks the selected cell. Gold marks its neighbors.';
        $('radius').value=radius;
        selectAtlasCell(cell);
        $('spatial').scrollIntoView();
      };
    }
    $('studyStack').onchange=chooseStack;
    chooseStack();
  } catch (error) {
    if(request===studyRequest) $('coverage').textContent=error.message;
  }
}
$('studyRadius').oninput=updateStudy;
$('fixedStudy').onchange=updateStudy;
$('tryRadius').onclick=()=>{$('studyRadius').value=15;updateStudy();};
updateStudy();
