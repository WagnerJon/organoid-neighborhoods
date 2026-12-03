(async function(){
  const kinds=['Matched','Split candidate','Merge candidate','Complex overlap','Reference only','Prediction only','Low overlap'];
  const ctx=$('rawSlice').getContext('2d');
  const files=new Map();
  let selected, version=0;

  async function getRaw(row, source) {
    if (files.has(row.sample)) {
      const planeStart=source.offsets[row.z];
      const stride=source.shape[2]*2;
      const start=planeStart+row.y*stride+row.x*2;
      const bytes=await files.get(row.sample).slice(start,start+(row.height-1)*stride+2*row.width).arrayBuffer();
      return {view:new DataView(bytes),stride};
    }
    if (offline) return null;
    const response=await fetch('/raw-crop/'+encodeURIComponent(row.id));
    if (response.status===404) return null;
    if (!response.ok) throw Error('The local TIFF could not be verified. Select the original release TIFF.');
    return {view:new DataView(await response.arrayBuffer()),stride:2*row.width};
  }

  try {
    const data=typeof savedReview!=='undefined'?savedReview:await fetch('review/cases.json').then(r=>r.json());
    const rows=data.cases.slice().sort((a,b)=>Math.abs(b.prediction-b.reference)-Math.abs(a.prediction-a.reference)||a.id.localeCompare(b.id));
    options($('reviewGroup'),kinds.map(k=>[k,k+' ('+rows.filter(r=>r.kind===k).length+')']));
    function setOutlines() {
      $('refOutline').hidden=!$('showRef').checked;
      $('predOutline').hidden=!$('showPred').checked;
    }
    async function display() {
      const ticket=++version;
      const row=rows.find(r=>r.id===$('reviewCase').value);
      selected=row;
      $('rawFile').value='';
      $('refOutline').removeAttribute('src'); $('predOutline').removeAttribute('src');
      $('rawSlice').width=row?.width || 160;
      $('rawSlice').height=row?.height || 80;
      $('reviewCell').hidden=!row?.cells.length;
      $('rawPicker').hidden=!row;
      if (!row) {
        $('imageStatus').textContent='';
        $('reviewValues').textContent='No cases in this group among the reviewed stacks.';
        $('refOutline').hidden=$('predOutline').hidden=true;
        return;
      }
      const source=data.sources[row.sample];
      for(const [id,channel] of [['refOutline','ref'],['predOutline','pred']]){
        const filename=row.id+'-'+channel+'.png';
        $(id).src=typeof savedOutlines!=='undefined'?savedOutlines[filename]:'review/outlines/'+filename;
      }
      setOutlines();
      const f=v=>v.toFixed(1)+' µm³';
      const volume=(ids,v)=>ids.length?f(v):'absent';
      $('reviewValues').textContent=row.sample+' · XY plane '+(row.z+1)+' of '+source.shape[0]+'\nReference '+(row.refs.join(', ')||'—')+' · '+volume(row.refs,row.reference)+
        '\nPrediction '+(row.preds.join(', ')||'—')+' · '+volume(row.preds,row.prediction)+
        (row.refs.length && row.preds.length?'\nVolume difference '+f(row.prediction-row.reference)+' · 3D IoU '+row.iou.toFixed(3):'');
      $('reviewCell').textContent='Inspect '+(row.cells[0]||'cell')+' in 3D';
      $('reviewCell').onclick=async()=>{await atlasReady;selectAtlasCell(row.cells[0]);$('spatial').scrollIntoView();};
      $('imageStatus').textContent='Loading raw microscopy…';
      try {
        const raw=await getRaw(row,source);
        if (ticket!==version) return;
        if(!raw) {
          $('imageStatus').textContent='Outlines only. Load '+source.file+' from the original dataset to see the microscopy underneath.';
          return;
        }
        const image=ctx.createImageData(row.width,row.height);
        for(let y=0;y<row.height;y++) for(let x=0;x<row.width;x++) {
          const value=255*(raw.view.getUint16(y*raw.stride+x*2,true)-row.low)/(row.high-row.low);
          const i=4*(y*row.width+x);
          image.data[i]=image.data[i+1]=image.data[i+2]=value; image.data[i+3]=255;
        }
        ctx.putImageData(image,0,0);
        $('imageStatus').textContent=source.file+' · verified source microscopy';
        $('rawPicker').hidden=true;
      } catch(error) {if(ticket===version)$('imageStatus').textContent=error.message;}
    }
    function chooseGroup(id) {
      const cases=rows.filter(r=>r.kind===$('reviewGroup').value);
      options($('reviewCase'),cases.map(r=>[r.id,r.sample+' · Ref '+(r.refs.join('+')||'—')+' / Pred '+(r.preds.join('+')||'—')]));
      if (id) $('reviewCase').value=id;
      display();
    }
    $('reviewGroup').onchange=()=>chooseGroup();
    $('reviewCase').onchange=display;
    $('showRef').onchange=$('showPred').onchange=setOutlines;
    $('rawFile').onchange=async()=>{
      const file=$('rawFile').files[0], row=selected, ticket=version;
      if (!file || !row) return;
      try {
        const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
        if (ticket!==version) return;
        if(hash!==data.sources[row.sample].sha256) throw Error('File mismatch. Choose the original '+data.sources[row.sample].file+'.');
        files.set(row.sample,file);display();
      } catch(error) {if (ticket===version)$('imageStatus').textContent=error.message;}
    };
    document.addEventListener('review-object',e=>{
      const row=rows.find(r=>r.kind==='Matched' && r.sample+':L'+r.preds[0]===e.detail);
      if(row){$('reviewGroup').value=row.kind;chooseGroup(row.id);$('review').scrollIntoView();}
    });
    chooseGroup();
  } catch(error) {$('imageStatus').textContent='Could not load review cases. '+error.message;}
})();
