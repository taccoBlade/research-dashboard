'use client';
import {useState} from 'react';
import {ArrowUpFromLine, Check, FileSpreadsheet, Plus, Trophy} from 'lucide-react';
import {photos,strengthForm} from './strength';
import {field,select,today,type Context} from './screens';
import {post,formatDate,type Row} from './ui';

type Column={id:string;name:string;unit:string};
type Source={order:number;block:string;factorValues:Record<string,string>;sourceResponses?:Record<string,string>;eligible:boolean};
type Sheet={runs:Source[];factors:Column[];responses:Column[];nativeName:string};
type Preview={sheet:Sheet;file:Row;job:string};
type Line={done:number;run:Source;batch?:Row;tests:Row[];status:string;id:string};
const label=(f:Column)=>f.name+(f.unit?' ('+f.unit+')':'');

export function Tracker(c:Context & {page:string}){
  const plans=(c.data.doePlans as Row[]).filter(p=>p.result.nativeFormat&&!p.archived).slice().reverse();
  const [selected,choose]=useState('');
  const plan=plans.find(p=>p.id===selected)||plans[0];
  const [preview,review]=useState<Preview>();
  const [busy,setBusy]=useState('');
  const [error,fail]=useState('');
  async function attempt(work:()=>Promise<void>){
    fail('');
    try{await work()}catch(e){fail((e as Error).message)}finally{setBusy('')}
  }
  async function upload(file:File){
    setBusy('Reading '+file.name+'…');
    const form=new FormData();
    form.append('purpose','import');form.append('file',file);
    const saved=await c.api('/files',{method:'POST',body:form});
    const existing=plans.find(p=>p.sourceHash===saved.sha256);
    if(existing){choose(existing.id);c.notify('This file is already in your tracker.');return}
    const job=await c.api('/imports/'+saved.id,{method:'POST'});
    for(let n=0;n<60;n++){
      await new Promise(resolve=>setTimeout(resolve,1200));
      const info=await c.api('/jobs/'+job.id);
      if(info.status==='Failed')throw new Error(info.result.error);
      if(info.status==='Complete'){review({sheet:info.result,file:saved,job:job.id});return}
    }
    throw new Error('The file is taking longer than expected. Try opening it again.');
  }
  const rows=preview?.sheet.runs.filter(r=>r.eligible)||[];
  async function commit(form:FormData,p:Preview){
    setBusy('Saving your designs…');
    const units=Object.fromEntries(p.sheet.factors.filter(f=>!f.unit).map(f=>[f.id,form.get(f.id)]));
    const saved=await c.api('/imports/'+p.file.id+'/commit',post({data:{
      job:p.job,included:rows.map(r=>r.order),units,specimens:Number(form.get('count')),name:p.file.name
    }}));
    choose(saved.id);await c.load();review(undefined);c.navigate('tracker')
  }
  const picker=<label className="button primary pick-sheet"><ArrowUpFromLine size={17}/>{plan?'Import another file':'Choose Design-Expert file'}
    <input aria-label="Choose Design-Expert file" type="file" accept=".dpdx,.dxpx" disabled={!!busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';if(file)void attempt(()=>upload(file));
    }}/></label>;
  return <div className="tracker">
    {error&&<p role="alert" className="form-error">{error}</p>}
    {busy&&<p role="status">{busy}</p>}
    {preview?<form onSubmit={e=>{e.preventDefault();void attempt(()=>commit(new FormData(e.currentTarget),preview))}}>
      <h1>Check your designs</h1><p>{preview.file.name} · {rows.length} of {preview.sheet.runs.length} rows ready</p>
      {rows.length!==preview.sheet.runs.length&&<p>Incomplete or ignored rows will be skipped: {preview.sheet.runs.filter(r=>!r.eligible).map(r=>r.order).join(', ')}</p>}
      <div className="track-scroll"><table><thead><tr><th>Run</th>{preview.sheet.factors.map(f=><th key={f.id}>{label(f)}</th>)}</tr></thead>
      <tbody>{rows.map(r=><tr key={r.order}><th>{r.order}</th>{preview.sheet.factors.map(f=><td key={f.id}>{r.factorValues[f.id]}</td>)}</tr>)}</tbody></table></div>
      <div className="track-controls">{preview.sheet.factors.filter(f=>!f.unit).map(f=><label key={f.id}>Unit for {f.name}<input name={f.id} required placeholder="e.g. kg or unitless"/></label>)}
      <label>Planned specimens per row<input type="number" name="count" required min="1" max="200" defaultValue="1"/></label></div>
      <div className="track-controls"><button className="button primary" disabled={!!busy||!rows.length}>Track {rows.length} designs</button>
      <button type="button" disabled={!!busy} className="button secondary" onClick={()=>{review(undefined);fail('')}}>Cancel</button></div>
    </form>:!plan?<section className="track-welcome">
      <FileSpreadsheet size={42}/><h1>Start with your designs</h1>
      <p>Upload your .dpdx or .dxpx file. Each row becomes a design you can mark as cast and add test results to.</p>
      {picker}<small>Design-Expert XML · up to 8 MB</small>
      <div className="track-path"><span>1. Import rows</span><span>2. Mark as cast</span><span>3. Compare results</span></div>
      <button className="track-link" onClick={()=>c.navigate('journal')}>Open existing lab records</button>
    </section>:<>
      <div className="track-top"><h1>{c.page==='compare'?'Compare results':'Design tracker'}</h1>{picker}</div>
      <div className="track-controls"><FileSpreadsheet size={18}/>{plans.length===1?<strong>{plan.name}</strong>:<select aria-label="Design file" value={plan.id} onChange={e=>choose(e.target.value)}>{plans.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>}</div>
      <Board key={plan.id} c={c} plan={plan} compare={c.page==='compare'}/>
    </>}
  </div>
}

function Board({c,plan,compare}:{c:Context;plan:Row;compare:boolean}){
  const sheet:Sheet=plan.result;
  const [filter,setFilter]=useState('All');
  const [metric,pick]=useState('');
  const [low,lower]=useState(false);
  const batches=new Map<number,Row>();
  const tests=new Map<string,Row[]>();
  const runs=new Map<number,Row>();
  for(const r of c.data.runs)if(r.planId===plan.id)runs.set(r.order,r);
  for(const b of c.data.batches)if(b.doePlanId===plan.id)batches.set(b.doeOrder,b);
  for(const t of c.data.tests)if(t.status==='Recorded'){
    const group=tests.get(t.batchId)||[];group.push(t);tests.set(t.batchId,group);
  }
  const lines:Line[]=sheet.runs.map(run=>{
    const batch=batches.get(run.order),item=runs.get(run.order);
    const readings=tests.get(batch?.id||'')||[];
    const done=new Set(readings.filter(t=>t.name==='Compressive strength'&&t.specimenId).map(t=>t.specimenId)).size;
    const complete=batch?.castCubeCount?done>=batch.castCubeCount:readings.length>0;
    const status=item?.disposition|| (batch?.status==='Cancelled'?'Cancelled':batch?.status==='Cast'?(complete?'Tested':'Cast'):'Remaining');
    return {run,batch,tests:readings,status,done,id:item?.id||''};
  });
  const cast=lines.filter(l=>['Cast','Tested'].includes(l.status)).length;
  function mark({run,batch}:Line){
    const days=(c.data.sessions as Row[]).filter(s=>!['Complete','Cancelled'].includes(s.status)&&s.date<=today());
    const session=!batch&&days.length?[select('sessionId','Existing casting day (optional)',days.map(s=>({value:s.id,label:formatDate(s.date)+' · '+s.name})))]:[];
    c.setDialog({title:'Mark run '+run.order+' as cast',hint:sheet.factors.map(f=>f.name+' '+run.factorValues[f.name]+' '+f.unit).join(' · '),
      fields:[field('cubeCount','How many cubes did you cast?','number',true),...session,field('date','Actual casting date','date',true,today()),{...field('actual','What did you weigh?','textarea',true,batch?.actual),placeholder:'Enter the actual amounts and units'}],
      submit:'Mark as cast',save:async ({date,actual,sessionId,cubeCount})=>{
        const count=Number(cubeCount);
        if(date>today())throw new Error('Choose today or an earlier date.');
        if(batch)await c.save('batches',{status:'Cast',actualDate:date,actual,cubeCount:count},batch,'Cast from the design tracker');
        else{
          const [created]=await c.api('/doe/'+plan.id+'/schedule',post({data:{orders:[run.order],block:run.block,cast:{date,actual,sessionId,cubeCount:count}}}));
          await c.load();
          c.navigate('strength','batch-'+created.id);
        }
        if(batch)c.navigate('strength','batch-'+batch.id);
      }});
  }
  function record({run,batch}:Line){
    if(!batch)return;
    const choices=sheet.responses.filter(f=>!/crack|healing/i.test(f.name));
    const options=choices.map(f=>({label:label(f),value:f.id}));
    const fields=choices.length?[select('response','Test',options,true,choices.length===1?choices[0].id:'')]:[field('name','Test name','text',true)];
    const specimens=(c.data.specimens as Row[]).filter(s=>s.batchId===batch.id);
    if(specimens.length)fields.push(select('specimenId','Specimen (optional)',specimens.map(s=>({value:s.id,label:s.label}))));
    fields.push(field('value','Result','number',true));
    if(!choices.length||choices.some(f=>!f.unit))fields.push(field('unit','Unit if missing from file'));
    fields.push(field('testDate','Test date','date',true,today()));
    c.setDialog({title:'Add result for run '+run.order,fields,submit:'Save result',save:async v=>{
      const response=choices.find(f=>f.id===v.response);
      const unit=response?.unit||v.unit?.trim();
      if(!unit)throw new Error('Enter the unit for this test.');
      if(v.testDate>today())throw new Error('Choose today or an earlier date.');
      await c.save('tests',{batchId:batch.id,specimenId:v.specimenId||'',name:response?.name||v.name,value:v.value,unit,testDate:v.testDate,status:'Recorded'});
    }});
  }
  const metrics=new Map<string,string>();
  const values=new Map<string,Map<number,number[]>>();
  function add(key:string,title:string,order:number,v:number){
    if(!Number.isFinite(v))return;
    metrics.set(key,title);
    if(!values.has(key))values.set(key,new Map());
    const group=values.get(key)!;
    group.set(order,[...(group.get(order)||[]),v]);
  }
  for(const l of lines)if(l.status==='Tested'||l.status==='Cast')for(const t of l.tests){
    if(t.actualAge==null)continue;
    const method=t.protocolId?c.data.protocols.find((p:Row)=>p.id===t.protocolId)?.name:'';
    add(JSON.stringify([t.name,t.unit,t.actualAge,t.protocolId||'',t.protocolRevision||0]),
      [t.name,t.unit,'Day '+t.actualAge,method&&method+' v'+t.protocolRevision].filter(Boolean).join(' · '),l.run.order,t.value);
  }
  for(const r of sheet.responses.filter(f=>!/crack|healing/i.test(f.name)))for(const l of lines){
    const raw=l.run.sourceResponses?.[r.id];
    if(raw?.trim())add('file-'+r.id,'From file · '+label(r),l.run.order,Number(raw));
  }
  const key=metrics.has(metric)?metric:[...metrics.keys()][0];
  const rankings=lines.flatMap(l=>{
    const readings=values.get(key)?.get(l.run.order);
    return readings?[{...l,mean:readings.reduce((a,b)=>a+b,0)/readings.length,count:readings.length}]:[];
  }).sort((a,b)=>low?a.mean-b.mean:b.mean-a.mean);
  const filters=['All','Remaining','Cast','Tested'];
  if(lines.some(l=>!filters.includes(l.status)))filters.push('On hold');
  const matches=(l:Line,f:string)=>f==='All'||(f==='Cast'?['Cast','Tested'].includes(l.status):f==='On hold'?!['Cast','Tested','Remaining'].includes(l.status):l.status===f);
  const visible=lines.filter(l=>matches(l,filter));
  return <>
    <div className="track-top"><p><b>{cast} of {lines.length} cast</b> · {lines.filter(l=>l.status==='Remaining').length} remaining · {lines.filter(l=>l.status==='Tested').length} tested</p>
    <button className="track-link" onClick={()=>c.navigate(compare?'tracker':'compare')}>{compare?'Back to designs':'Compare results →'}</button></div>
    <progress aria-label="Casting progress" value={cast} max={lines.length||1}/>
    {compare?<><div className="track-controls">{metrics.size>0&&<>
      <label>Compare<select value={key} onChange={e=>{pick(e.target.value);lower(false)}}>{[...metrics].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <label>Best result<select value={low?'low':'high'} onChange={e=>lower(e.target.value==='low')}><option value="high">Higher is better</option><option value="low">Lower is better</option></select></label>
    </>}</div>
    {!rankings.length?<p>Mark a row as cast and add a test result to start comparing designs.</p>:<>
    {rankings.length>1&&<h2><Trophy size={21}/> {rankings.filter(l=>l.mean===rankings[0].mean).map(l=>'Run '+l.run.order).join(', ')} · {Number(rankings[0].mean.toPrecision(6))} {low?'(lowest)':'(highest)'}</h2>}
    <p>{key.startsWith('file-')?'Reference values from the imported file. These do not count as lab tests.':'Each row shows the average of its readings for the selected test, unit and age.'} {rankings.length===1?'Add another result to compare.':''}</p></>}</>:<div className="track-controls">{filters.map(f=><button key={f} className={'button '+(filter===f?'primary':'secondary')} onClick={()=>setFilter(f)}>{f} ({lines.filter(l=>matches(l,f)).length})</button>)}</div>}
    {(!compare||rankings.length>0)&&<div className="track-scroll"><table><thead><tr><th>Run</th>{compare?<><th>Result</th><th>Readings</th></>:<><th>Status</th><th>Next step</th></>}{sheet.factors.map(f=><th key={f.id}>{label(f)}</th>)}<th>Block</th></tr></thead>
      <tbody>{(compare?rankings:visible).map((l,i)=><tr key={l.run.order}>
        <th><button className="track-link" onClick={()=>c.navigate('doe','run-'+l.id)}>#{l.run.order}</button></th>
        {compare?<><td><b>{Number(rankings[i].mean.toPrecision(6))}</b></td><td>{rankings[i].count}</td></>:<>
          <td><b>{l.status}</b>{l.batch?.castCubeCount&&<small>{l.done} of {l.batch.castCubeCount} cubes tested</small>}{l.tests.map(t=><small key={t.id} className="track-reading">{t.name} · {t.value} {t.unit}</small>)}{l.batch?.actualDate&&<small>{formatDate(l.batch.actualDate)}</small>}</td>
          <td>{['Cast','Tested'].includes(l.status)&&l.batch&&<div className="cube-actions">
          <button className="track-link" onClick={()=>photos(c,l.batch!)}>Photos</button>
          {l.batch.castCubeCount?<button className="track-link" onClick={()=>c.navigate('strength','batch-'+l.batch!.id)}>{l.batch.castCubeCount} cubes · View tests</button>:<>
          <button className="track-link" onClick={()=>strengthForm(c,true,l.batch)}>Schedule test</button>
          <button className="track-link" onClick={()=>strengthForm(c,false,l.batch)}>Record strength</button>
          </>}
        </div>}{l.status==='Remaining'&&!plan.result.splitPlot?<button className="track-link" onClick={()=>mark(l)}><Check size={15}/> Mark cast</button>:['Cast','Tested'].includes(l.status)?<button className="track-link" onClick={()=>record(l)}>Other test</button>:<button className="track-link" onClick={()=>c.navigate('doe','run-'+l.id)}>Review run</button>}</td>
        </>}
        {sheet.factors.map(f=><td key={f.id}>{l.run.factorValues[f.name]}</td>)}<td>{l.run.block}</td>
      </tr>)}</tbody></table>{!compare&&!visible.length&&<p>No rows in this view.</p>}</div>}
    <div className="track-controls"><button className="track-link" onClick={()=>c.navigate('specimens','tests-complete')}>All test records</button><button className="track-link" onClick={()=>c.navigate('analysis')}>Detailed analysis</button></div>
  </>
}
