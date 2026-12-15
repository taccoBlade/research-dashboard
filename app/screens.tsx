'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDownToLine, CalendarDays, ChevronLeft, ChevronRight, ClipboardCheck, FlaskConical, PackageSearch, Plus, QrCode, Search, Upload, X } from 'lucide-react';
import { Chip, Empty, FileImage, Label, Scanner, Section, TextLink, formatDate, initials, options, post, short, type Api, type Dialog, type Field, type Navigate, type Row, type Workspace } from './ui';
import { HistoryButton } from './activity';
export { Designs } from './designs';
import { BatchDetails, CastingMaterials, CuringPanel, openBatchAmounts, ResearchChain, specimenFields, StrengthTarget } from './trace';

export type Context = {data:Workspace;editable:boolean;api:Api;load:()=>Promise<void>;navigate:Navigate;id:string;token:string;persona:string;download:(url:string,name:string)=>void;setDialog:(dialog:Dialog|null)=>void;setModal:(modal:{title:string;body:ReactNode}|null)=>void;notify:(message:string,error?:boolean)=>void;save:(kind:string,values:Record<string,any>,row?:Row,reason?:string)=>Promise<Row>};
export const field=(key:string,label:string,type='text',required=false,value?:any):Field=>({key,label,type,required,value});
export const select=(key:string,label:string,choices:{value:string;label:string}[],required=false,value?:any):Field=>({...field(key,label,'select',required,value),options:choices});
export const choices=(...values:string[])=>values.map(value=>({value,label:value}));
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const find=(c:Context,key:string,id:string)=>{
  const records=c.data[key];
  return Array.isArray(records)?(records as Row[]).find(row=>row.id===id):undefined;
};
export const launch=(c:Context,kind:string,title:string,fields:Field[],row?:Row,initial?:Record<string,any>,after?:(result:Row)=>void)=>c.setDialog({
  basics:({
    sessions:['time','location','deviation'],
    batches:['specimenCount','actualDate','deviation'],
    specimens:['geometry','dimensions'],
    tests:['specimenId','name','status']
  } as Record<string,string[]>)[kind],
  hint:kind==='tests'?'Choose Recorded to enter a reading, or Planned to schedule a test.':kind==='sessions'?'Give the day a name and check the date. You can add batches afterwards.':undefined,
  moreLabel:kind==='tests'?'Method, equipment and other details':undefined,
  title,draftKey:['tests','batches','specimens'].includes(kind)?['castlab-draft',c.data.user.email,kind,row?.id||initial?.specimenId||initial?.batchId||initial?.sessionId||'new'].join(':'):undefined,baseRevision:row?.revision,fields:[...fields,...(row?[field('_reason','Change note (optional)','textarea')]:[])],initial:{...row,...initial},submit:row?'Save revision':'Save record',
  save:async values=>{const {_reason,...data}=values;const result=await c.save(kind,data,row,_reason);after?.(result);},
});
export function Head({title,subtitle,badge,children}:{title:string;subtitle?:string;badge?:ReactNode;children?:ReactNode}) {
  return <div className="screen-head"><div>{badge}<h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div>{children&&<div className="head-actions">{children}</div>}</div>;
}
export const addButton=(label:string,fn:()=>void)=><button className="button primary" onClick={fn}><Plus size={17}/>{label}</button>;
export const secondary=(label:string,fn:()=>void)=><button className="button secondary" onClick={fn}>{label}</button>;
export function Table({columns,rows,render,onClick}:{columns:string[];rows:Row[];render:(row:Row)=>ReactNode[];onClick?:(row:Row)=>void}){
  return <div className="table-wrap"><table><thead><tr>{columns.map(column=><th key={column}>{column}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.id} onClick={onClick?()=>onClick(row):undefined} className={onClick?'clickable':''}>{render(row).map((cell,index)=><td key={index}>{index===0&&onClick?<button className="table-link" onClick={event=>{event.stopPropagation();onClick(row);}}>{cell}</button>:cell}</td>)}</tr>)}</tbody></table></div>;
}
export function Metric({icon,label,value,note,tone,onClick}:{icon:ReactNode;label:string;value:number;note:string;tone:string;onClick:()=>void}){
  return <button className="metric paper" onClick={onClick}><span className={'metric-icon '+tone}>{icon}</span><span className="metric-body"><small>{label}</small><strong>{String(value).padStart(2,'0')}</strong><span>{note}</span></span><ChevronRight className="metric-go" size={17}/></button>;
}
const sessionFields=(c:Context)=>[{...field('name','Name for this day','text',true),placeholder:'e.g. First trial mix'},field('date','Casting date','date',true,today()),field('time','Start time','time'),field('location','Location'),select('status','Casting status',choices('Scheduled','Rescheduled','Preparation','Casting','In progress','Complete','Cancelled'),true,'Scheduled'),{...field('assignees','Assigned team','multi'),options:c.data.team.map(member=>({value:member.email,label:member.name}))},field('actualDate','Actual casting date','date'),field('materialReadiness','Materials availability'),field('equipment','Equipment checklist','textarea'),field('ambient','Environmental conditions'),field('deviation','Rescheduling or cancellation reason','textarea'),field('notes','Plan and notes','textarea')];
const batchFields=(c:Context)=>[field('label','Batch label','text',true),select('designId','Concrete design',options(c.data.designs),true),field('specimenCount','Planned specimen count','number'),field('targetStrength','Compressive strength target (MPa)','number'),field('targetStrengthAge','Strength target age (days)','number'),field('targetStrengthBasis','Strength target source or rationale'),select('status','Batch status',choices('Planned','In preparation','Cast','Cancelled'),true,'Planned'),field('actualDate','Actual casting date','date'),field('activatorPreparation','Activator preparation','textarea'),field('workability','Workability'),field('yieldLitres','Measured yield (L)','number'),field('deviation','Deviation or cancellation reason','textarea'),field('planned','Planned quantities','textarea'),field('actual','Actual quantities','textarea'),field('mixing','Mixing details'),field('duration','Mixing duration (min)','number'),field('ambient','Ambient conditions'),field('curing','Curing details'),field('curingStart','Curing start date','date'),field('curingTemperature','Curing temperature (°C)','number'),{...field('lots','Material lots used','multi'),options:options(c.data.lots)},field('notes','Deviations and notes','textarea')];
function Attach({c,purpose,target='',batch='',done}:{c:Context;purpose:string;target?:string;batch?:string;done?:(ids:Row[])=>void}) {
  const [queue,setQueue]=useState<{file:File;state:string;caption:string;altText:string}[]>([]);
  const [tag,setTag]=useState(batch);
  const [specimen,setSpecimen]=useState('');
  const [busy,setBusy]=useState(false);
  async function upload(){
    setBusy(true);const saved:Row[]=[];
    for(const [index,item] of queue.entries()){
      if(item.state==='Uploaded')continue;
      setQueue(list=>list.map((row,i)=>i===index?{...row,state:'Uploading…'}:row));
      const form=new FormData();form.append('file',item.file);form.append('purpose',purpose);form.append('target',target);form.append('batch',tag);form.append('specimen',specimen);form.append('caption',item.caption);form.append('altText',item.altText);
      try{const result=await c.api('/files',{method:'POST',body:form});saved.push(result);setQueue(list=>list.map((row,i)=>i===index?{...row,state:'Uploaded'}:row));}
      catch(error){setQueue(list=>list.map((row,i)=>i===index?{...row,state:(error as Error).message}:row));}
    }
    setBusy(false);
    try{await c.load();}catch(error){c.notify((error as Error).message,true);return;}
    if(saved.length){c.notify(saved.length+' file'+(saved.length!==1?'s':'')+' uploaded.');done?.(saved);}
  }
  return <div className="upload-dialog"><label className="dropzone"><Upload size={26}/><b>Choose files</b><span>{purpose==='photo'?'JPG, PNG or WebP · up to 20 MB each':'Choose a source document or equipment file'}</span><input type="file" multiple disabled={busy} accept={purpose==='photo'?'image/jpeg,image/png,image/webp':'.pdf,.docx,.csv,.xlsx,.txt,.json,.jpg,.png,.webp'} onChange={event=>setQueue(Array.from(event.target.files||[]).map(file=>({file,state:'Ready',caption:'',altText:''})))}/></label>
    {purpose==='photo'&&<div className="form-grid"><label><span>Batch (optional)</span><select value={tag} disabled={busy} onChange={event=>{setTag(event.target.value);setSpecimen('');}}><option value="">Whole casting day</option>{c.data.batches.filter((row:Row)=>row.sessionId===target).map((row:Row)=><option key={row.id} value={row.id}>{row.label}</option>)}</select></label>{tag&&<label><span>Specimen (optional)</span><select value={specimen} disabled={busy} onChange={event=>setSpecimen(event.target.value)}><option value="">Whole batch</option>{c.data.specimens.filter((row:Row)=>row.batchId===tag).map((row:Row)=><option key={row.id} value={row.id}>{row.label}</option>)}</select></label>}</div>}
    {queue.map(({file,state,caption,altText},index)=><div className="section-body" key={index}>
      <div className="upload-file"><b>{file.name}</b><small>{state}</small></div>
      {purpose==='photo'&&<div className="form-grid">
        <label><span>Caption</span><input maxLength={1000} value={caption} placeholder="What this photo documents" disabled={busy||state==='Uploaded'} onChange={event=>setQueue(rows=>rows.map((row,i)=>i===index?{...row,caption:event.target.value}:row))}/></label>
        <label><span>Alt text</span><input maxLength={1000} value={altText} placeholder="Describe what is visible" disabled={busy||state==='Uploaded'} onChange={event=>setQueue(rows=>rows.map((row,i)=>i===index?{...row,altText:event.target.value}:row))}/></label>
      </div>}
    </div>)}<div className="dialog-footer"><button className="button primary" onClick={upload} disabled={busy||!queue.some(row=>row.state!=='Uploaded')}><Upload size={16}/>{busy?'Uploading…':queue.some(row=>!['Ready','Uploaded'].includes(row.state))?'Retry pending files':'Upload files'}</button></div>
  </div>;
}
export const attachment=(c:Context,purpose:string,target='',batch='')=>c.setModal({title:purpose==='photo'?'Add casting photos':'Attach source files',body:<Attach c={c} purpose={purpose} target={target} batch={batch}/>});
export function RecordActions({c,kind,row}:{c:Context;kind:string;row:Row}){
  const addComment=()=>c.setDialog({
    title:'Add a comment',fields:[field('note','Comment','textarea',true)],submit:'Post comment',
    save:async ({note})=>{
      await c.api('/comments/'+kind+'/'+row.id,post({reason:note}));
      await c.load();c.notify('Comment added.');
    },
  });
  return <div className="workspace-actions"><HistoryButton c={c} kind={kind} row={row}/>{secondary('Add comment',addComment)}</div>;
}
export function Comments({c,kind,row}:{c:Context;kind:string;row:Row}){
  const comments=c.data.comments.filter((item:Row)=>item.kind===kind&&item.target===row.id);
  return comments.length?<div className="comments">{comments.map((item:Row)=><div className="activity-row" key={item.id}><span className="avatar">{initials(item.actor)}</span><div><b>{item.actor}</b><small>{formatDate(item.at)}</small><p>{item.text}</p></div></div>)}</div>:null;
}
export function Casting(c:Context){
  const [view,setView]=useState('List');
  const [month,setMonth]=useState(()=>today().slice(0,7));
  const session=find(c,'sessions',c.id);
  const selectedBatch=c.id.startsWith('batch-')?find(c,'batches',c.id.slice(6)):undefined;
  const open=()=>launch(c,'sessions','Schedule casting',sessionFields(c).filter(item=>['name','date','time','location','assignees','notes'].includes(item.key)),undefined,undefined,row=>c.navigate('casting',row.id));
  useEffect(()=>{if(c.id==='new'){c.navigate('casting');if(c.editable)open();}},[c.id]);
  const sessions=[...c.data.sessions].sort((a,b)=>b.date.localeCompare(a.date));
  if(c.id==='batches-cast'){const complete=(c.data.batches as Row[]).filter(row=>row.status==='Cast');return <><Head title='Cast batches'/><Section title='Actual casting records'>{complete.length?<Table columns={['Batch','Actual casting date','Casting day']} rows={complete} render={row=>[row.label,formatDate(row.actualDate),find(c,'sessions',row.sessionId)?.name]} onClick={row=>c.navigate('casting','batch-'+row.id)}/>:<Empty title='No cast batches' text='Record actual quantities and confirm casting from a batch record.'/>}</Section></>;}
  if(selectedBatch)return <BatchDetails c={c} batch={selectedBatch} onEdit={()=>launch(c,'batches','Revise batch',batchFields(c).filter(item=>item.key!=='designId'),selectedBatch)} onAddSpecimen={()=>newSpecimen(c,selectedBatch.id)}/>;
  if(session){
    const editPhoto=(photo:Row)=>c.setDialog({title:'Edit photo description',fields:[field('caption','Caption','textarea'),field('altText','Alt text','textarea')],initial:photo,submit:'Save description',save:async values=>{
      await c.api('/files/'+photo.id+'/description',post({data:{caption:values.caption,altText:values.altText},expected:photo.revision||1},'PATCH'));
      await c.load();c.notify('Photo description saved.');
    }});
    const batches=c.data.batches.filter((batch:Row)=>batch.sessionId===session.id);
    const photos=c.data.files.filter((photo:Row)=>photo.purpose==='photo'&&photo.target===session.id);
    return <><TextLink onClick={()=>c.navigate('casting')}>Back to casting schedule</TextLink><Head title={session.name} subtitle={[formatDate(session.date),session.time,session.location].filter(Boolean).join(' · ')}>{c.editable&&secondary('Edit session',()=>launch(c,'sessions','Edit casting session',sessionFields(c),session))}{c.editable&&addButton('Add photos',()=>attachment(c,'photo',session.id))}</Head>
    <div className="detail-strip paper"><div><b>{session.status}</b><p>{(session.assignees||[]).map((email:string)=>c.data.team.find(member=>member.email===email)?.name||email).join(', ')||'No team members assigned'}</p></div><div><b>Casting notes</b><p>{session.notes||'No notes added.'}</p></div><button className="button secondary" onClick={()=>c.download('/exports?format=photos&session='+session.id,'casting-day.zip')}><ArrowDownToLine size={16}/> Export day</button></div>
    <CastingMaterials c={c} batches={batches}/>
    <div className="overview-grid detail-grid"><Section title="Casting batches" subtitle={batches.filter((row:Row)=>row.status==="Cast").length+" cast · "+batches.length+" scheduled on this day"} action={c.editable&&(!c.data.designs.length?addButton('Create a mix first',()=>c.navigate('designs','new')):addButton('Add batch',()=>launch(c,'batches','Add batch to casting day',batchFields(c).filter(item=>['label','designId','specimenCount','targetStrength','targetStrengthAge','targetStrengthBasis','notes'].includes(item.key)),undefined,{sessionId:session.id})))}>
      {batches.map((batch:Row)=>{const design=find(c,'designs',batch.designId);const revision=design?.revision===batch.designRevision?design:design?.history?.find((item:Row)=>item.revision===batch.designRevision);const specimens=c.data.specimens.filter((row:Row)=>row.batchId===batch.id);
      return <article key={batch.id} className="batch-card"><header><div><h3><button className="table-link" onClick={()=>c.navigate('casting','batch-'+batch.id)}>{batch.label}</button></h3><button className="table-link" onClick={()=>c.navigate('designs',batch.designId+'~r'+batch.designRevision)}>{revision?.code} · {revision?.name} · r{batch.designRevision}</button></div><Chip>{batch.status||'Planned'}</Chip></header><dl><div><dt>Specimens planned</dt><dd>{batch.specimenCount??'—'}</dd></div><div><dt>Actual</dt><dd>{batch.actualAmounts?.length?batch.actualAmounts.length+' weighed quantities':batch.actual||'—'}</dd></div><div><dt>Curing</dt><dd>{batch.curing||'—'}</dd></div><div><dt>Lots</dt><dd>{(batch.lots||[]).map((id:string)=>find(c,'lots',id)?.code).filter(Boolean).join(', ')||'—'}</dd></div></dl>
        <StrengthTarget c={c} batch={batch}/>
        {revision?.fields&&<dl className="detail-fields">{Object.entries(revision.fields).map(([name,item])=>{const setting=item as {value:string;unit:string};return <div key={name}><dt>{name}</dt><dd>{setting.value||'—'} {setting.value&&setting.unit}</dd></div>;})}</dl>}
        {batch.plannedAmounts?.length?<Table columns={['Material','Qty to weigh','Lot']} rows={batch.plannedAmounts.map((item:Row,index:number)=>({...item,id:String(index),revision:1}))} render={item=>[item.material,short(item.value)+' '+item.unit,find(c,'lots',item.lotId)?.code||'—']}/>:<p>{batch.planned||'Planned material quantities pending.'}</p>}
        {batch.notes&&<p>{batch.notes}</p>}
        <div className="workspace-actions">
          {c.editable&&secondary('Plan quantities',()=>openBatchAmounts(c,batch,'plannedAmounts'))}
          {c.editable&&secondary('Record weighed amounts',()=>openBatchAmounts(c,batch,'actualAmounts'))}
          <TextLink onClick={()=>c.navigate('casting','batch-'+batch.id)}>Batch details</TextLink>
        </div>
        {(specimens.length>0||c.editable)&&<details className="batch-more"><summary>Specimens, tests and batch settings</summary>
          <div className="workspace-actions">{specimens.map((row:Row)=><button key={row.id} className="button quiet" onClick={()=>c.navigate('specimens',row.id)}>{row.label}</button>)}
            {c.editable&&secondary('Edit casting details',()=>launch(c,'batches','Revise batch',batchFields(c).filter(item=>item.key!=='designId'),batch))}
            {c.editable&&secondary('Add specimen',()=>newSpecimen(c,batch.id))}
            {c.editable&&secondary('Add batch test',()=>testEditor(c,undefined,{batchId:batch.id}))}
          </div>
        </details>}</article>;})}
      {!batches.length&&<Empty title="No batches on this day" text="Add a concrete design to organise its casting and specimens."/>}
    </Section><Section title="Casting photos" subtitle={photos.length+' uploaded'}>{photos.length?<div className="photo-grid">{photos.map((photo:Row)=><figure key={photo.id}><FileImage id={photo.id} label={photo.altText||photo.caption||photo.name} token={c.token} persona={c.persona}/><figcaption>{photo.caption||photo.name}<small>{photo.batch?find(c,'batches',photo.batch)?.label:'Casting day'}{photo.specimen?' · '+find(c,'specimens',photo.specimen)?.label:''}</small>{photo.altText&&<small>Alt text · {photo.altText}</small>}{c.editable&&<TextLink onClick={()=>editPhoto(photo)}>Edit description</TextLink>}<HistoryButton c={c} kind="files" row={photo}/></figcaption></figure>)}</div>:<Empty title="No photos uploaded" text="Add images from the lab to keep a record of this casting day." action={c.editable?secondary('Choose photos',()=>attachment(c,'photo',session.id)):undefined}/>}</Section></div>
    <Section title="After casting"><div className="section-body inline-actions">
      {secondary('Record or view tests',()=>c.navigate('specimens'))}
      {secondary('Open Design-Expert results',()=>{const plans=[...new Set(batches.map((row:Row)=>row.doePlanId).filter(Boolean))];c.navigate('doe-results',plans.length===1?'plan-'+plans[0]:'');})}
      {secondary('Track crack healing',()=>c.navigate('healing'))}
    </div></Section>
    <details className="other-doe"><summary>Comments and history</summary><div className="section-body"><RecordActions c={c} kind="sessions" row={session}/><Comments c={c} kind="sessions" row={session}/></div></details></>;
  }
  const first=new Date(month+'-01T12:00:00');
  const shift=(offset:number)=>{const value=new Date(first);value.setMonth(value.getMonth()+offset);setMonth(value.getFullYear()+'-'+String(value.getMonth()+1).padStart(2,'0'));};
  return <><Head title="Casting" subtitle="Schedule a day or open its batches, quantities and photos.">{c.editable&&addButton('Schedule casting',open)}</Head><Section title={view==='Calendar'?formatDate(month+'-01',{month:'long',year:'numeric'}):'Casting sessions'} action={<div className="segment">{['List','Calendar'].map(name=><button key={name} className={view===name?'selected':''} onClick={()=>setView(name)}>{name}</button>)}</div>}>
  {view==='List'?sessions.length?<Table columns={['Session','Casting date','Batches','Status']} rows={sessions} render={row=>[row.name,formatDate(row.date),c.data.batches.filter((batch:Row)=>batch.sessionId===row.id).length,<Chip key="s">{row.status}</Chip>]} onClick={row=>c.navigate('casting',row.id)}/>:<Empty title="No casting sessions" text="Plan your first day in the lab."/>:<div className="calendar"><div className="calendar-controls"><button className="icon-btn" aria-label="Previous month" onClick={()=>shift(-1)}><ChevronLeft/></button><button className="icon-btn" aria-label="Next month" onClick={()=>shift(1)}><ChevronRight/></button></div><div className="month-grid">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=><b key={day}>{day}</b>)}{Array.from({length:(first.getDay()+6)%7},(_,index)=><span key={'blank'+index}/>)}{Array.from({length:new Date(first.getFullYear(),first.getMonth()+1,0).getDate()},(_,index)=>{const date=month+'-'+String(index+1).padStart(2,'0');return <div key={date} className="day-cell"><small>{index+1}</small>{sessions.filter(row=>row.date===date).map(row=><button key={row.id} onClick={()=>c.navigate('casting',row.id)}>{row.name}</button>)}</div>;})}</div></div>}</Section></>;
}

function newSpecimen(c:Context,batchId=''){
  launch(c,'specimens','Register specimen',[select('batchId','Casting batch',options(c.data.batches,'label'),true,batchId),field('label','Specimen label','text',true),...specimenFields()],undefined,undefined,row=>c.navigate('specimens',row.id));
}
function testEditor(c:Context,row?:Row,initial:Record<string,any>={},templateChosen=false){
  if(!row&&!templateChosen&&c.data.testTemplates.length){
    c.setDialog({title:'Choose test template',hint:'Start from a configured method or enter a custom response.',fields:[select('template','Template',[{value:'manual',label:'Custom test'},...options(c.data.testTemplates)],true,'manual')],submit:'Continue',save:async ({template})=>{const selected=find(c,'testTemplates',template);window.setTimeout(()=>testEditor(c,undefined,{...initial,...(selected?{templateId:selected.id,name:selected.name,unit:selected.unit,protocolId:selected.protocolId}: {})},true),0);}});
    return;
  }
  launch(c,'tests',row?'Record or revise test':'Add test',[...(!row&&!initial.batchId?[select('batchId','Batch',options(c.data.batches,'label'),true)]:[]),...(!row&&!initial.specimenId&&!initial.batchId?[select('specimenId','Specimen (optional)',options(c.data.specimens,'label'))]:[]),field('name','Test name','text',true),select('status','Test status',choices('Planned','Recorded','Missed'),true,'Planned'),field('plannedAge','Planned age (days)','number'),field('plannedDate','Planned date','date'),field('testDate','Actual test date','date'),field('value','Reading','number'),field('unit','Unit'),select('protocolId','Test method',options(c.data.protocols)),field('instrument','Instrument notes'),select('instrumentId','Registered instrument',options(c.data.instruments)),select('templateId','Test template',options(c.data.testTemplates)),field('readings','Additional original readings with units','textarea'),field('uncertainty','Measurement uncertainty and unit'),field('load','Failure load (N, optional)','number'),field('area','Loaded area (mm², optional)','number'),field('notes','Deviations, outcome and notes','textarea')],row,initial,result=>c.navigate('specimens','test-'+result.id));
}
export function Specimens(c:Context){
  const [query,setQuery]=useState('');
  const [tab,setTab]=useState('Specimens');
  const selected=find(c,'specimens',c.id);
  const test=c.id.startsWith('test-')?find(c,'tests',c.id.slice(5)):undefined;
  const scan=()=>c.setModal({title:'Find specimen',body:<Scanner choose={label=>{const row=c.data.specimens.find((item:Row)=>item.label.toLowerCase()===label.trim().toLowerCase());if(row){c.setModal(null);c.navigate('specimens',row.id);}else c.notify('Specimen label not found.',true);}}/>});
  useEffect(()=>{if(c.id==='new'){c.navigate('specimens');if(c.editable)testEditor(c,undefined,{status:'Recorded',testDate:today()});}if(c.id==='register'&&c.editable){c.navigate('specimens');newSpecimen(c);}if(c.id==='scan'){c.navigate('specimens');scan();}if(['tests-due','tests-complete'].includes(c.id))setTab('Tests');},[c.id]);
  if(test){
    const batch=find(c,'batches',test.batchId);
    const attachments=c.data.files.filter((file:Row)=>file.purpose==='equipment'&&file.target===test.id);
    return <><TextLink onClick={()=>c.navigate('specimens')}>Specimens & tests</TextLink><Head title={test.name} subtitle={(find(c,'specimens',test.specimenId)?.label||batch?.label||'Batch test')+' · '+(test.actualAge??test.plannedAge??'—')+' days'}>{c.editable&&secondary('Attach equipment file',()=>attachment(c,'equipment',test.id))}{c.editable&&secondary('Record or edit',()=>testEditor(c,test))}</Head>{batch&&<ResearchChain c={c} batch={batch} specimen={find(c,"specimens",test.specimenId)} test={test}/>}<Section title="Test record"><div className="section-body"><div className="detail-fields"><div><b>Status</b><Chip>{test.status}</Chip></div><div><b>Reading</b><p>{test.value==null?'—':short(test.value)+' '+test.unit}</p></div><div><b>Planned date</b><p>{formatDate(test.plannedDate)}</p></div><div><b>Test date</b><p>{formatDate(test.testDate)}</p></div><div><b>Entered by</b><p>{test.actor}</p></div><div><b>Instrument &amp; uncertainty</b><p>{find(c,'instruments',test.instrumentId)?.name||test.instrument||'—'} {test.uncertainty||''}</p></div>{test.readings&&<div><b>Additional original readings</b><p>{test.readings}</p></div>}<div><b>Method</b><p>{find(c,'protocols',test.protocolId)?.name||'—'} {test.formula||''}</p></div>{test.load!=null&&<div><b>Raw failure load and area</b><p>{test.load} N · {test.area} mm²</p></div>}</div>{test.notes&&<p>{test.notes}</p>}{batch&&<TextLink onClick={()=>c.navigate('casting',batch.sessionId)}>Open casting day</TextLink>}{attachments.map((file:Row)=><button key={file.id} className="button secondary" onClick={()=>c.download('/files/'+file.id,file.name)}>{file.name}</button>)}</div></Section><Section title="Comments and history"><div className="section-body"><RecordActions c={c} kind="tests" row={test}/><Comments c={c} kind="tests" row={test}/></div></Section></>;
  }
  if(selected){
    const batch=find(c,'batches',selected.batchId);
    const tests=c.data.tests.filter((test:Row)=>test.specimenId===selected.id);
    return <><TextLink onClick={()=>c.navigate('specimens')}>Specimens & tests</TextLink><Head title={selected.label} subtitle={[selected.geometry,batch?.label,selected.status||"Planned",selected.dimensions].filter(Boolean).join(" · ")}>{secondary('Print QR label',()=>c.setModal({title:'Specimen label',body:<Label row={selected}/>}))}{c.editable&&secondary('Edit specimen',()=>launch(c,'specimens','Revise specimen',[...specimenFields()],selected))}{c.editable&&addButton('Add test',()=>testEditor(c,undefined,{batchId:selected.batchId,specimenId:selected.id}))}</Head>{batch&&<ResearchChain c={c} specimen={selected} batch={batch}/>}<CuringPanel c={c} specimen={selected}/><Section title="Specimen tests">{tests.length?<Table columns={['Test','Planned age','Result','Status']} rows={tests} render={row=>[row.name,row.plannedAge??'—',row.value==null?'—':short(row.value)+' '+row.unit,<Chip key="status">{row.status}</Chip>]} onClick={row=>c.navigate('specimens','test-'+row.id)}/>:<Empty title="No tests planned" text="Schedule a test or record a result for this specimen."/>}</Section>{batch&&<TextLink onClick={()=>c.navigate('casting',batch.sessionId)}>Open source casting day</TextLink>}</>;
  }
  const specimens=c.data.specimens.filter((row:Row)=>(c.id!=='curing'||row.status==='Curing')&&[row.label,row.geometry,find(c,'batches',row.batchId)?.label,find(c,'sessions',find(c,'batches',row.batchId)?.sessionId)?.date,find(c,'designs',find(c,'batches',row.batchId)?.designId)?.code].some(value=>String(value||'').toLowerCase().includes(query.toLowerCase())));
  const tests=c.data.tests.filter((row:Row)=>(c.id!=='tests-due'||(row.status==='Planned'&&row.plannedDate&&row.plannedDate<=today()))&&(c.id!=='tests-complete'||row.status==='Recorded')&&[row.name,row.status,row.plannedDate,row.plannedAge,find(c,'specimens',row.specimenId)?.label,find(c,'batches',row.batchId)?.label].some(value=>String(value||'').toLowerCase().includes(query.toLowerCase())));
  return <><Head title="Specimens & tests" subtitle="Track curing, scheduled tests and original readings."><button className="button secondary" onClick={scan}><QrCode size={18}/> Scan specimen</button>{c.editable&&addButton('Register specimen',()=>newSpecimen(c))}</Head><Section title={tab} action={<div className="segment">{['Specimens','Tests'].map(name=><button key={name} className={tab===name?'selected':''} onClick={()=>setTab(name)}>{name}</button>)}</div>}><div className="filter-bar"><Search size={18}/><input aria-label="Filter specimens and tests" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Filter by label, batch, or test…"/>{query&&<button className="icon-btn" aria-label="Clear filter" onClick={()=>setQuery('')}><X size={17}/></button>}{tab==='Tests'&&c.editable&&secondary('Add test',()=>testEditor(c))}</div>
  {tab==='Specimens'?specimens.length?<Table columns={['Specimen','Batch','Geometry','Status']} rows={specimens} render={row=>[row.label,find(c,'batches',row.batchId)?.label||'—',row.geometry||'—',<Chip key="s">{row.status||'Planned'}</Chip>]} onClick={row=>c.navigate('specimens',row.id)}/>:<Empty title="No matching specimens" text="Register specimens from a casting batch."/>:tests.length?<Table columns={['Test','Specimen / batch','Planned date','Result','Status']} rows={tests} render={row=>[row.name,find(c,'specimens',row.specimenId)?.label||find(c,'batches',row.batchId)?.label,formatDate(row.plannedDate),row.value==null?'—':short(row.value)+' '+row.unit,<Chip key="status">{row.status}</Chip>]} onClick={row=>c.navigate('specimens','test-'+row.id)}/>:<Empty title="No matching tests" text="Add a test or change the filter."/>}</Section></>;
}
export function Materials(c:Context){
  const lotFields=[field('name','Material','text',true),field('code','Lot ID','text',true),field('supplier','Supplier'),select('category','Material group',choices('Binder precursor','Alkaline activator','Chitosan','Fine aggregate','Coarse aggregate','Admixture','Other')),field('properties','Characterisation, reported values and units','textarea'),select('fileId','Datasheet',options(c.data.files)),field('notes','Properties and notes','textarea')];
  const methodFields=[field('name','Protocol name','text',true),field('objective','Objectives and planned responses','textarea'),field('ages','Planned testing ages'),field('method','Method or standard revision'),select('fileId','Reference file',options(c.data.files)),field('verified','Use this method for automatic strength calculation','checkbox')];
  const add=()=>launch(c,'lots','Register material lot',lotFields);
  useEffect(()=>{if(c.id==='new'){c.navigate('plan');if(c.editable)add();}},[c.id]);
  return <><Head title="Research & materials" subtitle="Keep methods, evidence and the material lots used in your experiments.">{c.editable&&secondary('Attach source',()=>attachment(c,'reference'))}{c.editable&&addButton('Register lot',add)}</Head><Section title="Research plan & protocols" action={c.editable&&addButton('Add protocol',()=>launch(c,'protocols','Add protocol',methodFields))}>{c.data.protocols.length?<Table columns={['Protocol','Objective','Ages','Method','Revision']} rows={c.data.protocols} render={row=>[row.name,row.objective||'—',row.ages||'—',row.method||'—','r'+row.revision]} onClick={c.editable?row=>launch(c,'protocols','Revise protocol',methodFields,row):undefined}/>:<Empty title="No research protocols" text="Capture the method and intended responses before collecting data."/>}</Section><Section title="Material lots">{c.data.lots.length?<Table columns={['Material','Lot ID','Supplier','Revision']} rows={c.data.lots} render={row=>[row.name,row.code,row.supplier||'—','r'+row.revision]} onClick={c.editable?row=>launch(c,'lots','Revise material lot',lotFields,row):undefined}/>:<Empty title="No material lots" text="Register the batches of materials used in your mixes."/>}</Section><Section title="Source documents">{c.data.files.filter((row:Row)=>['reference','method','material','import'].includes(row.purpose)).length?<Table columns={['File','Type','Uploaded by']} rows={c.data.files.filter((row:Row)=>['reference','method','material','import'].includes(row.purpose))} render={row=>[row.name,row.purpose,row.actor]} onClick={row=>c.download('/files/'+row.id,row.name)}/>:<Empty title="No source documents" text="Attach datasheets, protocols and DOE files for the team."/>}</Section></>;
}
