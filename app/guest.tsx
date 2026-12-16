'use client';
import {useEffect,useState} from 'react';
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
    <h1>What’s your name?</h1><p>We’ll use it on your lab records.</p>
    <form onSubmit={async e=>{
      e.preventDefault();if(busy)return;
      const form=new FormData(e.currentTarget);
      const name=String(form.get('name')).trim();
      const code=link==='missing'?String(form.get('invite')).trim().replace(/^.*(?:invite=|#(?:join|project)\/)/,'').split('&')[0]:link;
      setBusy(true);setError('');
      try{await guestSession('join',{link:code,name});joined()}catch(err){setError((err as Error).message);setBusy(false)}
    }}>
      {link==='missing'&&<label>Paste your private project link<input name="invite" required type="password" autoComplete="off" placeholder="Full link from your group"/></label>}
      <label>Your name<input name="name" autoComplete="name" maxLength={80} required/></label>
      {error&&<p role="alert">{error}</p>}
      <button disabled={busy} className="button primary">{busy?'Opening…':'Open calendar'}</button>

    </form></main>;
}
export function GroupLink({c}:{c:Context}){
  const [url,setUrl]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(true);
  async function getLink(replace=false){
    if(replace&&!confirm('Replace the private project link? The old address will stop working.'))return;
    setBusy(true);setMessage('');
    try{
      const result=await c.api('/group-link'+(replace?'?replace=true':''),{method:'POST'});
      setUrl(location.origin+'/#project/'+result.link);
    }catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
  }
  useEffect(()=>{void getLink()},[]);
  async function disable(){
    if(!confirm('Disable this link? People already using the project keep their access.'))return;
    try{await c.api('/group-link',{method:'DELETE'});setUrl('');setMessage('Link disabled.')}catch(e){setMessage((e as Error).message)}
  }
  return <section className="cube-card"><h3>Private project link</h3>
    <p>Share this address with your group. Anyone with it can enter a name, edit records and download files. It has no expiry date.</p>
    {url&&<label>Project address<input readOnly value={url} onFocus={e=>e.target.select()}/></label>}
    <div className="track-controls">
      {url&&<button disabled={busy} className="button primary" onClick={async()=>{try{await navigator.clipboard.writeText(url);setMessage('Copied.')}catch{setMessage('Select the address and copy it manually.')}}}>Copy project link</button>}
      {url&&typeof navigator.share==='function'&&<button className="button secondary" onClick={async()=>{try{await navigator.share({url,title:'CastLab'})}catch{}}}>Share</button>}
      {!busy&&<button className="track-link" onClick={()=>getLink(!!url)}>{url?'Replace link':'Get project link'}</button>}
      {url&&<button disabled={busy} className="track-link" onClick={disable}>Disable link</button>}
    </div><p role="status">{busy?'Loading project link...':message}</p></section>
}
