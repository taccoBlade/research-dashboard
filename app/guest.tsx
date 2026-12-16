'use client';
import {useState} from 'react';
import type {Context} from './screens';

let access='',until=0;
let pending:Promise<string>|undefined;
export async function guestSession(action:string,data:Record<string,string>={}){
  const response=await fetch('/lab-api/guest/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-CastLab':'guest'},body:JSON.stringify({data}),cache:'no-store'});
  const body=await response.json().catch(()=>({}));
  if(!response.ok){
    if(action==='resume'&&response.status===401){localStorage.removeItem('castlab-guest');location.reload()}
    throw new Error(typeof body.detail==='string'?body.detail:'Could not connect to CastLab. Please try again.');
  }
  access=body.token||'';until=Date.now()+12*60*1000;
  if(access)localStorage.setItem('castlab-guest','yes');
  else localStorage.removeItem('castlab-guest');
  return access;
}
export function guestToken(){
  if(access&&Date.now()<until)return Promise.resolve(access);
  return pending??=guestSession('resume').finally(()=>{pending=undefined});
}
export function JoinTeam({link,joined}:{link:string;joined:()=>void}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  return <main className="login-shell"><b>CastLab · Chitosan × Geopolymer</b>
    <h1>Join the research team</h1><p>Your name will appear next to your lab entries. Use a personal device to stay signed in.</p>
    <form onSubmit={async e=>{
      e.preventDefault();if(busy)return;
      const form=new FormData(e.currentTarget);
      const name=String(form.get('name')).trim();
      const code=link==='missing'?String(form.get('invite')).trim().replace(/^.*(?:invite=|#join\/)/,'').split('&')[0]:link;
      setBusy(true);setError('');
      try{await guestSession('join',{link:code,name});joined()}catch(err){setError((err as Error).message);setBusy(false)}
    }}>
      {link==='missing'&&<label>Paste your private invitation<input name="invite" required type="password" autoComplete="off" placeholder="Full link from your group"/></label>}
      <label>Your name<input name="name" autoComplete="name" maxLength={80} required/></label>
      {error&&<p role="alert">{error}</p>}
      <button disabled={busy} className="button primary">{busy?'Joining…':'Join team'}</button>
      <a href="/">Sign in with an existing account</a>
    </form></main>;
}
export function GroupLink({c}:{c:Context}){
  const [url,setUrl]=useState('');
  const [busy,setBusy]=useState(false);
  async function change(create:boolean){
    if(!confirm(create?'Create a new 7-day invitation? Any previous link stops working.':'Disable the team invitation? Members who already joined keep access.'))return;
    setBusy(true);
    try{
      const result=await c.api('/group-link',{method:create?'POST':'DELETE'});
      setUrl(create?location.origin+'/join?invite='+result.link:'');
      if(!create)c.notify('Invitation disabled.');
    }catch(e){c.notify((e as Error).message,true)}finally{setBusy(false)}
  }
  return <section className="cube-card"><h3>Private group link</h3>
    <p>Anyone with this link can join by name, edit records and download files. Share only with your team. Each new link replaces the previous one and expires in 7 days.</p>
    {url&&<label>Invitation<input aria-label="Private invitation" readOnly value={url} onFocus={e=>e.target.select()}/></label>}
    <div className="track-controls">
      {url&&typeof navigator.share==='function'&&<button className="button primary" onClick={async()=>{try{await navigator.share({url,title:'Join CastLab'})}catch(e){if((e as Error).name!=='AbortError')c.notify('Use Copy link instead.')}}}>Share</button>}
      {url&&<button className="button primary" onClick={async()=>{try{await navigator.clipboard.writeText(url);c.notify('Link copied.')}catch{c.notify('Select the invitation and copy it manually.')}}}>Copy link</button>}
      <button disabled={busy} className="button secondary" onClick={()=>change(true)}>Create invite link</button>
      <button disabled={busy} className="track-link" onClick={()=>change(false)}>Disable link</button>
    </div></section>
}
