'use client';
import { HistoryButton } from './activity';
import { useEffect, useState } from 'react';
import { ArrowDownToLine, Search, Upload } from 'lucide-react';
import { addButton, choices, field, find, Head, secondary, select, Table, type Context } from './screens';
import { Chip, Empty, Section, TextLink, formatDate, options, type Row } from './ui';

export async function waitJob(c:Context,id:string){
  for(let attempt=0;attempt<90;attempt++){
    const job=await c.api('/jobs/'+id);
    if(job.status==='Complete')return job.result;
    if(job.status==='Failed')throw new Error(job.result?.error||'The processing job failed.');
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  throw new Error('The job is still pending. Check that the research worker is running.');
}
export function Designs(c:Context){
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState<string[]>([]);
  const [viewRevision,setViewRevision]=useState<number|null>(null);
  const [designId,routeRevision]=c.id.split('~r');
  const design=find(c,'designs',designId);
  const spec=c.data.settings.fields as {name:string;unit:string}[];
  const open=(row?:Row)=>c.setDialog({
    basics:['comparison'],moreLabel:'Mix quantities, method and notes',
    hint:'Give your mix a name and a unique short code. You can add the recipe now or later.',
    title:row?'Revise concrete design':'Add concrete design',
    fields:[field('name','Design name','text',true),field('code','Design code','text',true),select('source','Design source',choices('Manual','DOE'),true,'Manual'),field('runId','DOE run ID (optional)'),select('protocolId','Protocol',options(c.data.protocols)),field('comparison','Comparison or control label'),...spec.map(item=>{const unit=row?.fields?.[item.name]?.unit??item.unit;return field('mix_'+item.name,item.name+(unit?' · '+unit:''));}),field('notes','Design notes','textarea'),...(row?[field('_reason','Change note (optional)','textarea')]:[])],
    initial:{...row,...Object.fromEntries(spec.map(item=>['mix_'+item.name,row?.fields?.[item.name]?.value??'']))},submit:row?'Save revision':'Create design',
    save:async values=>{const {_reason,...data}=values;const fields={...(row?.fields||{})};for(const item of spec){fields[item.name]={value:data['mix_'+item.name],unit:row?.fields?.[item.name]?.unit??item.unit};delete data['mix_'+item.name];}const result=await c.save('designs',{...data,fields},row,_reason);c.navigate('designs',result.id);},
  });
  useEffect(()=>{setViewRevision(routeRevision?Number(routeRevision):null);if(c.id==='new'){c.navigate('designs');if(c.editable)open();}},[c.id]);
  if(design){
    const revision=design.history.find((item:Row)=>item.revision===viewRevision)||design;
    const batches=c.data.batches.filter((batch:Row)=>batch.designId===design.id);
    const original=find(c,'files',revision.sourceFile);
    return <><TextLink onClick={()=>c.navigate('designs')}>Concrete designs</TextLink><Head title={revision.name} subtitle={revision.code+' · '+revision.source+(revision.runId?' run '+revision.runId:'')+' · revision '+revision.revision}>{original&&<button className="button secondary" onClick={()=>c.download('/files/'+original.id,original.name)}><ArrowDownToLine size={17}/> Source file</button>}{revision.doePlanId&&secondary('Open DOE plan',()=>c.navigate('doe',revision.doePlanId))}<HistoryButton c={c} kind="designs" row={design}/>{c.editable&&secondary('Revise design',()=>open(design))}</Head><Section title="Design specification" action={design.history.length>0&&<select aria-label="Design revision" value={viewRevision??design.revision} onChange={event=>setViewRevision(Number(event.target.value))}>{[design,...design.history].map((row:Row)=><option key={row.revision} value={row.revision}>Revision {row.revision}</option>)}</select>}><div className="section-body"><div className="detail-fields">{Object.entries(revision.fields||{}).map(([key,value])=>{const item=value as {value:string;unit:string};return <div key={key}><b>{key}</b><p>{item.value!==''?item.value+' '+item.unit:'—'}</p></div>;})}<div><b>Protocol</b><p>{find(c,'protocols',revision.protocolId)?.name||'—'}</p></div><div><b>Comparison</b><p>{revision.comparison||'—'}</p></div><div><b>Entered by</b><p>{revision.actor}</p></div></div>{revision.notes&&<p>{revision.notes}</p>}{revision.reason&&<p>Revision reason · {revision.reason}</p>}</div></Section><Section title="Casting history">{batches.length?<Table columns={['Batch','Session','Casting date','Design revision']} rows={batches} render={row=>[row.label,find(c,'sessions',row.sessionId)?.name,formatDate(find(c,'sessions',row.sessionId)?.date),'r'+row.designRevision]} onClick={row=>c.navigate('casting','batch-'+row.id)}/>:<Empty title="No batches cast" text="Add this design to a casting day when it is ready."/>}</Section></>;
  }
  const rows=(c.data.designs as Row[]).filter(row=>[row.name,row.code,row.runId,row.source].join(' ').toLowerCase().includes(query.toLowerCase()));
  const compare=()=>{
    const designs=c.data.designs.filter((row:Row)=>selected.includes(row.id));
    const keys=[...new Set<string>(designs.flatMap((row:Row)=>Object.keys(row.fields||{})))];
    c.setModal({title:'Compare concrete designs',body:<div className="upload-dialog"><Table columns={['Field',...designs.map((row:Row)=>row.code)]} rows={keys.map(key=>({id:key,revision:1}))} render={row=>[row.id,...designs.map((design:Row)=>{const item=design.fields?.[row.id];return item?.value?item.value+' '+item.unit:'—';})]}/></div>});
  };
  return <><Head title="Concrete designs" subtitle="Browse concrete formulations or import a native Design-Expert project for review.">{c.editable&&<button className="button secondary" onClick={()=>c.navigate('doe','import')}><Upload size={17}/> Import Design-Expert</button>}{c.editable&&addButton('Add design',()=>open())}</Head><Section title="Design register" subtitle={c.data.designs.length+' designs'} action={selected.length>=2&&secondary('Compare '+selected.length,compare)}><div className="filter-bar"><Search size={18}/><input aria-label="Search designs" placeholder="Search by design name, code or DOE run…" value={query} onChange={event=>setQuery(event.target.value)}/></div>{rows.length?<Table columns={['Design','Source','Run ID','Revision','Batches','Compare']} rows={rows} render={row=>[<span key="title">{row.name}<small>{row.code}</small></span>,<Chip key="chip">{row.source}</Chip>,row.runId||'—','r'+row.revision,c.data.batches.filter((batch:Row)=>batch.designId===row.id).length,<input key="check" aria-label={'Select '+row.code+' for comparison'} onClick={event=>event.stopPropagation()} checked={selected.includes(row.id)} type="checkbox" onChange={event=>setSelected(event.target.checked?[...selected,row.id]:selected.filter(id=>id!==row.id))}/>]} onClick={row=>c.navigate('designs',row.id)}/>:<Empty title="No designs found" text="Import a native Design-Expert project or register a concrete design manually."/>}</Section></>;
}
