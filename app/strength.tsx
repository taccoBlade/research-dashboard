'use client';
import {useState} from 'react';
import {Camera,ChevronLeft,ChevronRight} from 'lucide-react';
import {field,select,today,type Context} from './screens';
import {FileImage,formatDate,type Row} from './ui';

const name='Compressive strength';
const serial=(c:Context,t:Row)=>c.data.specimens.find((s:Row)=>s.id===t.specimenId)?.label;
const batchOf=(c:Context,id:string)=>c.data.batches.find((b:Row)=>b.id===id);
const batchName=(b:Row)=>b.doeOrder?'Run '+b.doeOrder+' · '+b.label:b.label;
const cubeTest=(t:Row)=>t.name===name&&t.unit==='MPa'&&t.specimenId;
export function strengthForm(c:Context,plan:boolean,batch?:Row,test?:Row,day=today()){
  const batches=(c.data.batches as Row[]).filter(b=>b.status==='Cast');
  if(!batches.length){c.notify('Mark a design as cast before scheduling a cube test.',true);return}
  const fixed=batch|| (batches.length===1?batches[0]:undefined);
  const code=test&&serial(c,test);
  const fields=fixed?[]:[select('batchId','Cast batch',batches.map(b=>({label:batchName(b),value:b.id})),true)];
  if(!code)fields.push({...field('cubeSerial','Cube serial code','text',true),placeholder:'e.g. C-01'});
  fields.push(field(plan?'plannedDate':'testDate',plan?'Scheduled test date':'Test date','date',true,plan?test?.plannedDate||day:test?.testDate||day),
    field('expectedStrength','Expected strength (MPa)','number',true,test?.expectedStrength??(test?'':fixed?.targetStrength??'')));
  if(!plan)fields.push(field('pace','Loading rate (pace)','number',true,test?.pace),
    select('paceUnit','Rate unit',['kN/s','kN/min','MPa/s','MPa/min','N/s'].map(value=>({value,label:value})),true,test?.paceUnit||'kN/s'),
    field('value','Recorded strength (MPa)','number',true,test?.value));
  c.setDialog({title:(plan?'Schedule cube test':'Record strength')+(code?' · '+code:''),hint:fixed?batchName(fixed):'Use the serial printed on the cube.',fields,submit:plan?'Schedule test':'Save reading',
    save:async v=>{
      const id=fixed?.id||v.batchId;
      const date=v.plannedDate||v.testDate;
      if(date<batchOf(c,id)?.actualDate)throw new Error('Choose a date on or after casting.');
      if(!plan&&date>today())throw new Error('A result cannot be dated in the future.');
      if(!plan&&Number(v.value)<0)throw new Error('Check the strength reading.');
      if(plan&&test?.plannedAge!=null)v.plannedAge=(Date.parse(date)-Date.parse(batchOf(c,id).actualDate))/86400000;
      const result=await c.save('tests',{...v,cubeSerial:code||v.cubeSerial,batchId:id,name,unit:'MPa',status:plan?'Planned':'Recorded'},test);
      c.navigate('strength',result.id);
    }});
}

export function photos(c:Context,batch:Row,test?:Row){
  c.setModal({title:test?'Test photos · '+(serial(c,test)||batch.label):'Casting photos · '+batchName(batch),
    body:<Photos c={c} batch={batch} test={test}/>});
}
function Photos({c,batch,test}:{c:Context;batch:Row;test?:Row}){
  const [files,setFiles]=useState<Row[]>(c.data.files);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [cube,setCube]=useState('');
  const cubes=(c.data.specimens as Row[]).filter(s=>s.batchId===batch.id);
  const groups=test?['After test','Machine reading']:['Cubes','Materials','Casting'];
  async function upload(list:File[],group:string){
    setBusy(true);setError('');
    try{
      for(const file of list){
        const form=new FormData();
        form.append('file',file);form.append('purpose',test?'equipment':'photo');
        form.append('target',test?.id||batch.sessionId);form.append('batch',batch.id);
        if(group==='Cubes'&&cube)form.append('specimen',cube);
        form.append('photoGroup',group);
        const saved=await c.api('/files',{method:'POST',body:form});
        setFiles(prev=>[saved,...prev.filter(f=>f.id!==saved.id)]);
      }
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false);void c.load().catch(()=>c.notify('Refresh to see new photos.',true))}
  }
  return <div className="cube-photos">
    {test&&<p>{formatDate(test.testDate)} · {test.value} {test.unit} {test.pace&&' · '+test.pace+' '+test.paceUnit}</p>}
    {error&&<p role="alert">{error}</p>}{busy&&<p role="status">Uploading photos…</p>}
    {!test&&cubes.length>0&&<label>Cube photos<select value={cube} onChange={e=>setCube(e.target.value)}>
      <option value="">Whole batch</option>{cubes.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>}
    {groups.map(group=><section key={group}><div className="track-top"><h3>{group}</h3>
      <label className="button secondary photo-picker"><Camera size={16}/> Add photos<input aria-label={'Add '+group+' photos'} type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={busy}
        onChange={e=>{const list=Array.from(e.target.files||[]);e.target.value='';void upload(list,group)}}/></label></div>
      <div className="photo-grid">{files.filter(f=>f.photoGroup===group&&(test?f.target===test.id:f.batch===batch.id)).map(f=><figure key={f.id}><FileImage id={f.id} token={c.token} persona={c.persona} label={group+' '+f.name}/>{!test&&f.specimen&&<figcaption>{serial(c,f)}</figcaption>}</figure>)}</div>
    </section>)}
  </div>
}

export function LabCalendar({c,casting,home=false}:{c:Context;casting:(day:string)=>void;home?:boolean}){
  function task(date:string,row?:Row){
    c.setDialog({title:row?'Edit task':'Add task',fields:[
      field('name','Task','text',true),field('due','Date','date',true,date),
      select('assignee','Assigned to',c.data.team.map(m=>({value:m.email,label:m.name}))),
      select('status','Status',['Proposed','Ongoing','Completed'].map(value=>({value,label:value})),true,'Proposed'),
      field('notes','Notes','textarea')],initial:row,submit:'Save task',save:async v=>{
        await c.save('research',{...v,category:'Lab task'},row);
        pick(v.due);
      }});
  }
  const [day,pick]=useState(()=>{const test=c.data.tests.find((t:Row)=>t.id===c.id)||c.data.tests.find((t:Row)=>'batch-'+t.batchId===c.id&&t.status==='Planned');return String(test?.testDate||test?.plannedDate||today())});
  const month=day.slice(0,7);
  const first=new Date(month+'-01T12:00:00');
  function move(n:number){const d=new Date(first);d.setMonth(d.getMonth()+n);pick(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-01')}
  const events=[
    ...(c.data.sessions as Row[]).filter(s=>s.status!=='Cancelled').map(s=>({date:s.actualDate||s.date,title:s.name,kind:'Casting',detail:[s.time,s.location].filter(Boolean).join(' · '),done:s.status==='Complete',open:()=>c.navigate('casting',s.id)})),
    ...(c.data.tests as Row[]).map(t=>({date:t.testDate||t.plannedDate,title:(serial(c,t)||batchOf(c,t.batchId)?.label||'')+' · '+t.name,kind:'Test',detail:[t.plannedAge?'Day '+t.plannedAge:'',t.status].filter(Boolean).join(' · '),done:t.status!=='Planned',open:()=>c.navigate(cubeTest(t)?'strength':'specimens',cubeTest(t)?t.id:'test-'+t.id)})),
    ...(c.data.research as Row[]).filter(r=>r.category==='Lab task').map(r=>({date:r.due,title:r.name,kind:'Task',detail:[r.observedAt,c.data.team.find(m=>m.email===r.assignee)?.name,r.status].filter(Boolean).join(' · '),done:r.status==='Completed',open:()=>task(day,r)}))
  ].filter(e=>e.date).sort((a,b)=>a.date.localeCompare(b.date)||Number(a.done)-Number(b.done)||a.detail.localeCompare(b.detail));
  const onDay=events.filter(e=>e.date===day);
  const overdue=events.filter(e=>e.date<today()&&!e.done&&e.kind!=='Casting');
  const next=events.find(e=>e.date>day&&!e.done);
  const entry=(e:typeof events[number],i:number)=><button key={i} className="agenda-entry" onClick={e.open}>
    <i className={e.kind==='Task'?'task-dot':e.kind==='Test'?'test-dot':''}/>
    <span><strong>{e.title}</strong><small>{[e.date!==day?formatDate(e.date):'',e.kind,e.detail].filter(Boolean).join(' · ')}</small></span><ChevronRight size={16}/>
  </button>;
  return <section className={'cube-calendar'+(home?' home-calendar':'')}><div className="month-panel"><div className="track-top"><button className="icon-btn" aria-label="Previous month" onClick={()=>move(-1)}><ChevronLeft/></button>
    <b>{formatDate(month+'-01',{month:'long',year:'numeric'})}</b>
    <button className="icon-btn" aria-label="Next month" onClick={()=>move(1)}><ChevronRight/></button></div>
    <div className="cube-dates">{['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=><small key={d}>{d}</small>)}
    {Array.from({length:(first.getDay()+6)%7},(_,i)=><span key={i}/>)}
    {Array.from({length:new Date(first.getFullYear(),first.getMonth()+1,0).getDate()},(_,i)=>{
      const date=month+'-'+String(i+1).padStart(2,'0');
      const entries=events.filter(e=>e.date===date);
      return <button key={date} aria-current={date===today()?"date":undefined} aria-label={date+' '+entries.map(e=>e.title).join(', ')} aria-pressed={date===day} onClick={()=>pick(date)}>{i+1}
        <span>{entries.some(e=>e.kind==='Casting')&&<i/>}{entries.some(e=>e.kind==='Test')&&<i className="test-dot"/>}{entries.some(e=>e.kind==='Task')&&<i className="task-dot"/>}</span></button>
    })}</div>
    <div className="track-controls"><span><i/> Casting</span><span><i className="test-dot"/> Testing</span><span><i className="task-dot"/> Tasks</span><button className="track-link" onClick={()=>pick(today())}>Today</button></div>
    </div>
    <div className="agenda-panel">
      <div className="track-top"><h2>{day===today()?'Today':formatDate(day,{weekday:'long'})} · {formatDate(day,{day:'numeric',month:'short'})}</h2>
        <button className="track-link" onClick={()=>task(day)}>+ Add task</button></div>
      <div className="agenda-items">
        {onDay.map(entry)}
        {!onDay.length&&<p>Nothing scheduled for this day.</p>}
        {next&&<button className="track-link" onClick={()=>pick(next.date)}>Next up · {formatDate(next.date)} · {next.title}</button>}
        {day===today()&&overdue.length>0&&<details><summary>Overdue tests and tasks ({overdue.length})</summary>{overdue.map(entry)}</details>}
      </div>
      <div className="track-controls"><button className="button secondary" onClick={()=>casting(day)}>Schedule casting</button>
      <button className="button primary" onClick={()=>strengthForm(c,true,undefined,undefined,day)}>Schedule test</button></div>
    </div>
  </section>
}

export function Strength(c:Context){
  const [query,search]=useState('');
  const batch=c.id.startsWith('batch-')?batchOf(c,c.id.slice(6)):undefined;
  const tests=(c.data.tests as Row[]).filter(cubeTest).filter(t=>!batch||t.batchId===batch.id).filter(t=>[serial(c,t),batchOf(c,t.batchId)?.label].join(' ').toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>{
    if(a.id===c.id)return -1;
    if(b.id===c.id)return 1;
    if(a.status!==b.status)return a.status==='Planned'?-1:b.status==='Planned'?1:0;
    return a.status==='Planned'?String(a.plannedDate).localeCompare(String(b.plannedDate)):String(b.testDate).localeCompare(String(a.testDate));
  });
  return <div className="tracker"><div className="track-top"><h1>Cube strength</h1>{!batch&&<button className="button primary" onClick={()=>strengthForm(c,false)}>Record strength</button>}</div>
    <div className="track-controls"><button className="track-link" onClick={()=>c.navigate('compare')}>Compare designs →</button>
    <button className="track-link" onClick={()=>c.navigate('specimens','tests-complete')}>All test records</button></div>
    {batch&&<section className="cube-card"><b>{batchName(batch)} · {batch.castCubeCount} cubes</b>
      <div className="track-controls"><button className="track-link" onClick={()=>photos(c,batch)}>Add casting photos</button><button className="track-link" onClick={()=>c.navigate('tracker')}>Back to designs</button>
      <button className="track-link" onClick={()=>c.navigate('strength')}>Show all batches</button></div>
      <div className="track-scroll"><table><thead><tr><th>Cube serial</th><th>Age</th><th>Test date</th></tr></thead><tbody>
        {tests.map(t=><tr key={t.id}><th><button className="track-link" onClick={()=>c.navigate('strength',t.id)}>{serial(c,t)}</button></th><td>{t.actualAge??t.plannedAge} days</td><td>{formatDate(t.testDate||t.plannedDate)}</td></tr>)}
      </tbody></table></div></section>}
    <div className="strength-layout"><LabCalendar c={c} casting={day=>scheduleDay(c,day)}/>
    <section><input aria-label="Find cube" placeholder="Find a serial code or batch" value={query} onChange={e=>search(e.target.value)}/>
    {!tests.length&&<p>{query?'No matching cubes.':'Schedule a cube on the calendar or record its strength directly.'}</p>}
    {tests.map(t=>{
      const b=batchOf(c,t.batchId);
      const recorded=t.status==='Recorded';
      const count=c.data.files.filter((f:Row)=>f.target===t.id&&f.photoGroup).length;
      return <article className="cube-card" key={t.id}><div className="track-top"><h3>{serial(c,t)}</h3><b>{t.status} · {formatDate(t.testDate||t.plannedDate)}</b></div>
      <small>{batchName(b)} {t.actualAge!=null&&' · Day '+t.actualAge}</small>
      <div className="track-controls">{recorded&&<b>{t.value} MPa recorded</b>}{t.expectedStrength!=null&&t.expectedStrength!==''&&<span>{t.expectedStrength} MPa expected</span>}
      {t.pace&&<span>Pace {t.pace} {t.paceUnit}</span>}</div>
      {recorded&&t.expectedStrength>0&&<strong>{t.value>=t.expectedStrength?'At or above expected':'Below expected'} · {Number((t.value-t.expectedStrength).toFixed(3))} MPa difference</strong>}
      <div className="track-controls">{t.status==='Planned'&&<><button className="button primary" onClick={()=>strengthForm(c,false,b,t)}>Enter reading</button><button className="track-link" onClick={()=>strengthForm(c,true,b,t)}>Reschedule</button></>}
      {recorded&&t.pace&&!t.formula&&<button className="track-link" onClick={()=>strengthForm(c,false,b,t)}>Edit reading</button>}
      {recorded&&<button className="track-link" onClick={()=>photos(c,b,t)}><Camera size={16}/> Test photos ({count})</button>}
      <button className="track-link" onClick={()=>photos(c,b)}>Casting photos</button>
      <button className="track-link" onClick={()=>c.navigate('specimens','test-'+t.id)}>Details</button></div></article>
    })}</section></div></div>
}
export function scheduleDay(c:Context,day:string){
  c.setDialog({title:'Schedule casting',fields:[field('date','Casting date','date',true,day),field('name','Name','text',true,'Casting '+day),field('time','Start time','time'),field('location','Location')],
    submit:'Schedule casting',save:async v=>{const row=await c.save('sessions',v);c.navigate('casting',row.id)}});
}
