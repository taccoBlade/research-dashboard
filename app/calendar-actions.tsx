'use client';
import {useState} from 'react';
import {CalendarPlus} from 'lucide-react';
import type {Context} from './screens';

export function CalendarActions({c}:{c:Context}){
  const [busy,setBusy]=useState(false);
  async function open(){
    setBusy(true);
    try{
      const {key}=await c.api('/calendar/subscribe',{method:'POST'});
      const url=location.origin+'/lab-api/calendar/'+key+'.ics';
      c.setModal({title:'Add to calendar',body:<CalendarOptions c={c} url={url}/>});
    }catch(e){c.notify((e as Error).message,true)}finally{setBusy(false)}
  }
  return <button disabled={busy} className="button secondary" onClick={open}><CalendarPlus size={17}/>{busy?'Preparing…':'Add to calendar'}</button>;
}

function CalendarOptions({c,url}:{c:Context;url:string}){
  const [message,setMessage]=useState('');
  async function copy(){
    try{await navigator.clipboard.writeText(url);setMessage('Private calendar link copied.')}
    catch{setMessage('Select the link below and copy it manually.')}
  }
  async function stop(){
    if(!confirm('Disable all of your CastLab calendar links? Other teammates keep theirs.'))return;
    try{await c.api('/calendar/subscribe',{method:'DELETE'});c.setModal(null);c.notify('Your calendar links are disabled.')}
    catch(e){setMessage((e as Error).message)}
  }
  return <section className="cube-card">
    <h3>Casting and test reminders</h3>
    <p>Subscribe once per calendar account. Your calendar checks for schedule changes even when CastLab is closed.</p>
    <div className="track-controls">
      <a className="button primary" href={url.replace(/^https?:/,'webcal:')}>Subscribe in calendar app</a>
      <button className="button secondary" onClick={copy}>Copy calendar link</button>
    </div>
    <label>Private calendar link<input value={url} readOnly onFocus={e=>e.target.select()}/></label>
    <p>Google Calendar on desktop: Other calendars → + → From URL. Paste this link and add the calendar.</p>
    <p>Check that notifications are enabled for one day before and at the start. Some apps ignore imported alerts or sync late. Tests and untimed castings start at 9 am IST.</p>
    <p>Keep this URL private. Anyone with it can see the schedule. Guest access ends with the guest session.</p>
    {message&&<p role="status">{message}</p>}
    <div className="track-controls"><a className="track-link" href={url} download="CastLab.ics">Download a one-time copy</a>
    <button className="track-link" onClick={stop}>Disable my calendar links</button></div>
  </section>;
}
