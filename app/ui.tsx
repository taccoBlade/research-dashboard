'use client';
import {guestToken} from './guest';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Box, CheckCircle2, ChevronDown, CircleAlert, FlaskConical, X } from 'lucide-react';



// Records have a shared immutable identity and domain-specific properties.
export type Row = {id:string; revision:number; [field:string]:any};
export type Member = {name:string;email:string};
export type Workspace = Record<string,any> & {user:Member;team:Member[];demo:boolean};
export type Field = {key:string; label:string; type?:string; options?:{value:string;label:string}[]; required?:boolean; placeholder?:string; value?:any};
export type Dialog = {castBatch?:boolean;basics?:string[]; moreLabel?:string; title:string; hint?:string; fields:Field[]; initial?:Record<string,any>; submit:string; save:(values:Record<string,any>)=>Promise<void>; extra?:ReactNode; draftKey?:string; baseRevision?:number};
export type Navigate = (page:string,id?:string)=>void;
export type Api = (path:string,init?:RequestInit)=>Promise<any>;
export const post = (body:unknown,method='POST'):RequestInit => ({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
export class ApiError extends Error {
  constructor(message:string,readonly status:number){super(message);}
}
export async function request(path:string,init:RequestInit={},token='',persona='') {
  const headers=new Headers(init.headers);
  if(token==='guest')token=await guestToken();
  if(token) headers.set('Authorization','Bearer '+token);
  if(persona) headers.set('X-Demo-User',persona);
  const response=await fetch((process.env.NEXT_PUBLIC_LAB_API_URL || '/lab-api').replace(/\/$/,'')+path,{...init,headers,cache:'no-store'});
  if(!response.ok) {
    const info=await response.json().catch(()=>null);
    throw new ApiError(typeof info?.detail==='string'?info.detail:'Could not complete this action.',response.status);
  }
  return response;
}
export const formatDate=(iso:string, options:Intl.DateTimeFormatOptions={day:'numeric',month:'short',year:'numeric'})=>iso ? new Date(iso.slice(0,10)+'T12:00:00').toLocaleDateString('en-GB',options):'—';
export const initials=(name:string)=>name.split(/\s+/).slice(0,2).map((word)=>word.charAt(0)).join('');
export const options=(rows:Row[], label='name')=>rows.map(row=>({value:row.id,label:row[label]}));
export const short=(value:unknown)=>typeof value==='number'? new Intl.NumberFormat('en',{maximumFractionDigits:3}).format(value):String(value??'—');

export function Chip({children}:{children:ReactNode}) {
  const tone=['Complete','Recorded','Verified'].includes(String(children))?'green':['In progress','DOE','Scheduled'].includes(String(children))?'blue':['Missed','Overdue'].includes(String(children))?'amber':'neutral';
  return <span className={'chip '+tone}><span/>{children}</span>;
}
export function Empty({title,text,action}:{title:string;text:string;action?:ReactNode}) {
  return <div className="empty"><div className="empty-icon"><Box size={23}/></div><h3>{title}</h3><p>{text}</p>{action}</div>;
}
export function Section({title,subtitle,action,children,className=''}:{title:string;subtitle?:string;action?:ReactNode;children:ReactNode;className?:string}) {
  return <section className={'paper '+className}><header className="section-head"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{action}</header>{children}</section>;
}
export function TextLink({children,onClick}:{children:ReactNode;onClick:()=>void}) {
  return <button className="text-link" onClick={onClick}>{children}<ArrowRight size={15}/></button>;
}
export function Notifications({message,clear}:{message:{text:string;error?:boolean}|null;clear:()=>void}) {
  useEffect(()=>{if(message&&!message.error){const timer=setTimeout(clear,4500);return ()=>clearTimeout(timer);}},[message,clear]);
  if(!message) return null;
  return <div className={'toast'+(message.error?' error':'')} role={message.error?'alert':'status'}>{message.error?<CircleAlert size={19}/>:<CheckCircle2 size={19}/>}<span>{message.text}</span><button className="icon-btn" onClick={clear} aria-label="Dismiss message"><X size={16}/></button></div>;
}
export function Modal({title,hint,onClose,children}:{title:string;hint?:string;onClose:()=>void;children:ReactNode}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const label=useId();
  useEffect(()=>{dialog.current?.showModal();},[]);
  return <dialog ref={dialog} aria-labelledby={label} onCancel={event=>{event.preventDefault();onClose();}} onClick={event=>{if(event.target===event.currentTarget) onClose();}}>
    <div className="dialog-inner"><header className="dialog-header"><div><h2 id={label}>{title}</h2>{hint&&<p>{hint}</p>}</div><button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog"><X size={21}/></button></header>{children}</div>
  </dialog>;
}
function CubePreview({day,count}:{day:string;count:number}){
  if(!day||!Number.isInteger(count)||count<1||count>200)return <p>Enter 1 to 200 cubes to preview the test schedule.</p>;
  const base=Math.floor(count/3);
  const counts=[base+Number(count%3===2),base,base+Number(count%3>0)];
  return <section className="cube-card" aria-live="polite">
    <b>Automatic strength tests</b>
    {[7,14,28].map((age,i)=>{
      const date=new Date(day+'T12:00:00Z');
      date.setUTCDate(date.getUTCDate()+age);
      return <div className="track-top" key={age}><span>Day {age} · {formatDate(date.toISOString())}</span>
        <strong>{counts[i]} {counts[i]===1?'cube':'cubes'}</strong></div>
    })}
    <small>{count<3?'At least 3 cubes are needed for all three dates. ':''}Each cube gets a serial code and one test.</small>
  </section>;
}

export function Editor({dialog,onClose}:{dialog:Dialog;onClose:()=>void}) {
  const [values,setValues]=useState<Record<string,any>>(()=>({...Object.fromEntries(dialog.fields.map(field=>[field.key,field.value??(field.type==='multi'?[]:'')])),...dialog.initial}));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [localDraft,setLocalDraft]=useState<{values:Record<string,any>;revision?:number}|null>(null);
  const [draftNote,setDraftNote]=useState('');
  useEffect(()=>{if(!dialog.draftKey)return;try{const stored=localStorage.getItem(dialog.draftKey);if(stored)setLocalDraft(JSON.parse(stored));}catch{/* Browser storage is optional. */}},[dialog.draftKey]);
  const stash=()=>{try{const draft={values:Object.fromEntries(dialog.fields.map(field=>[field.key,values[field.key]])),revision:dialog.baseRevision};localStorage.setItem(dialog.draftKey!,JSON.stringify(draft));setLocalDraft(draft);setDraftNote('Draft kept in this browser. Use the normal save button when connected.');}catch{setDraftNote('Browser storage is unavailable. Keep this form open until you can save.');}};
  const set=(key:string,value:unknown)=>setValues(previous=>({...previous,[key]:value}));
  const casting=dialog.castBatch&&values.status==='Cast';
  const basic=new Set(dialog.basics);
  if(casting)basic.add('actual');
  const test=dialog.basics&&dialog.fields.some(f=>f.key==='testDate');
  const recorded=test&&values.status==='Recorded';
  const formula=recorded&&[values.load,values.area].some(v=>v!==''&&v!=null);
  if(test){
    if(formula) ['load','area','protocolId'].forEach(key=>basic.add(key));
    const keys=values.status==='Recorded'?['testDate','value','unit']:values.status==='Missed'?['notes']:['plannedDate','plannedAge'];
    keys.forEach(key=>basic.add(key));
  }
  if(values.source==='DOE')basic.add('runId');
  const fields=dialog.fields.filter(f=>!casting||f.key!=='specimenCount').filter(f=>!test||recorded||!['load','area','value','testDate'].includes(f.key)).map(f=>{
    if(!test)return f;
    const required=recorded?f.key==='testDate'||(formula?['load','area','protocolId']:['unit','value']).includes(f.key):values.status==='Missed'&&f.key==='notes';
    return required?{...f,required:true}:f;
  });
  if(casting)fields.unshift({key:'cubeCount',type:'number',label:'How many cubes did you cast?',required:true});
  const main=fields.filter(f=>!dialog.basics||f.required||basic.has(f.key));
  const more=fields.filter(f=>!main.includes(f));
  const renderField=(field:Field)=>{const Wrapper=field.type==='multi'?'fieldset':'label';return <Wrapper key={field.key} className={['textarea','multi','file'].includes(field.type||'')?'wide':''}>
    {field.type==='multi'?<legend>{field.label}</legend>:<span>{field.label}{field.required&&<b> *</b>}</span>}
    {field.type==='textarea'?<textarea required={field.required} placeholder={field.placeholder} value={values[field.key]??''} onChange={event=>set(field.key,event.target.value)}/>:
    field.type==='select'?<div className="select-wrap"><select required={field.required} value={values[field.key]??''} onChange={event=>set(field.key,event.target.value)}><option value="">Select</option>{field.options?.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select><ChevronDown size={15}/></div>:
    field.type==='multi'?<div className="checkboxes">{field.options?.map(option=><label key={option.value}><input type="checkbox" checked={(values[field.key]||[]).includes(option.value)} onChange={event=>set(field.key,event.target.checked?[...(values[field.key]||[]),option.value]:(values[field.key]||[]).filter((value:string)=>value!==option.value))}/>{option.label}</label>)}</div>:
    field.type==='checkbox'?<input type="checkbox" checked={!!values[field.key]} onChange={event=>set(field.key,event.target.checked)}/>:
    <input type={field.type||'text'} min={field.key==='cubeCount'?1:undefined} max={field.key==='cubeCount'?200:undefined} step={field.key==='cubeCount'?1:field.type==='number'?'any':undefined} required={field.required} value={values[field.key]??''} placeholder={field.placeholder} onChange={event=>set(field.key,event.target.value)}/>}
  </Wrapper>;};
  return <Modal title={dialog.title} hint={dialog.hint} onClose={()=>{if(!busy)onClose();}}><form onSubmit={async event=>{
    event.preventDefault();setBusy(true);setError('');
    if(test&&!recorded&&[values.value,values.area,values.load].some(v=>v!==''&&v!=null)&&!window.confirm('Only recorded tests keep readings. Save without the reading?')){
      setBusy(false);return;
    }
    try{await dialog.save(values);if(dialog.draftKey){try{localStorage.removeItem(dialog.draftKey);}catch{/* The server save succeeded. */}}onClose();}catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }}><div className="form-grid">{main.map(renderField)}</div>
  {more.length>0&&<details className="form-more"><summary>{dialog.moreLabel||'More details'} ({more.length})</summary>
    <div className="form-grid">{more.map(renderField)}</div></details>}
  {(casting||dialog.fields.some(f=>f.key==='cubeCount'))&&<CubePreview count={Number(values.cubeCount)} day={values.date||values.actualDate}/>}
  {dialog.extra}{dialog.draftKey&&<div className="draft-actions"><button type="button" className="button quiet" disabled={busy} onClick={stash}>Keep draft on this device</button>{localDraft&&<><button type="button" className="button secondary" onClick={()=>{setValues(current=>({...current,...localDraft.values}));setDraftNote(localDraft.revision!==dialog.baseRevision?'This draft came from an earlier record revision. Check the restored fields against the current record before saving.':'Draft restored. Review the readings before saving.');}}>Restore draft</button><button type="button" className="button quiet" onClick={()=>{localStorage.removeItem(dialog.draftKey!);setLocalDraft(null);setDraftNote('Local draft cleared.');}}>Clear local draft</button></>}{draftNote&&<p role="status">{draftNote}</p>}</div>}{error&&<p className="form-error" role="alert">{error}</p>}<footer className="dialog-footer"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="button primary" disabled={busy}>{busy?'Saving…':dialog.submit}</button></footer></form></Modal>;
}

export function FileImage({id,label,token,persona,onClick}:{id:string;label:string;token:string;persona:string;onClick?:()=>void}) {
  const [url,setUrl]=useState('');
  useEffect(()=>{
    let active=true;let objectUrl='';
    request('/files/'+id,{},token,persona).then(response=>response.blob()).then(blob=>{if(active){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}}).catch(()=>{});
    return ()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[id,token,persona]);
  return <button type="button" className="file-image" onClick={onClick||(()=>window.open(url,'_blank','noopener'))}>{url?<img src={url} alt={label}/>:<span>Photo preview</span>}</button>;
}
export function Label({row}:{row:Row}) {
  const [image,setImage]=useState('');
  useEffect(()=>{import('qrcode').then(({default:qr})=>qr.toDataURL(row.label,{width:230,margin:2})).then(setImage);},[row]);
  return <div className="print-label"><FlaskConical size={20}/><b>CASTLAB</b>{image&&<img src={image} alt={'QR code for '+row.label}/>}<strong>{row.label}</strong><p>{row.geometry||'Specimen'}</p><button className="button primary" onClick={()=>window.print()}>Print label</button></div>;
}
export function Scanner({choose}:{choose:(label:string)=>void}) {
  const video=useRef<HTMLVideoElement>(null);
  const [error,setError]=useState('');
  const [text,setText]=useState('');
  const [on,setOn]=useState(false);
  useEffect(()=>{
    if(!on)return;
    let stream:MediaStream|undefined;
    let frame:number;
    let active=true;
    async function start(){
      try{
        if(!navigator.mediaDevices) throw new Error();
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});
        if(!active){stream.getTracks().forEach(track=>track.stop());return;}
        const camera=video.current;
        if(!camera)return;
        camera.srcObject=stream;await camera.play();
        const {default:jsQR}=await import('jsqr');
        const canvas=document.createElement('canvas');
        const context=canvas.getContext('2d',{willReadFrequently:true});
        const read=()=>{
          if(!active||!context)return;
          if(camera.videoWidth){
            canvas.width=480;canvas.height=Math.round(camera.videoHeight*480/camera.videoWidth);
            context.drawImage(camera,0,0,canvas.width,canvas.height);
            const image=context.getImageData(0,0,canvas.width,canvas.height);
            const code=jsQR(image.data,image.width,image.height);
            if(code){choose(code.data);setOn(false);return;}
          }
          frame=requestAnimationFrame(read);
        };
        frame=requestAnimationFrame(read);
      }catch{if(active)setError('Camera unavailable. Enter the label printed on the specimen.');}
    }
    start();
    return ()=>{active=false;cancelAnimationFrame(frame);stream?.getTracks().forEach(track=>track.stop());};
  },[on,choose]);
  return <div className="scanner"><form onSubmit={event=>{event.preventDefault();choose(text);}}><label><span>Specimen label</span><input autoFocus value={text} onChange={event=>setText(event.target.value)} required/></label><button className="button primary">Find specimen</button></form><button className="button secondary" onClick={()=>setOn(!on)}>{on?'Stop camera':'Use camera'}</button>{on&&<video ref={video} playsInline muted/>}{error&&<p className="form-error">{error}</p>}</div>;
}
