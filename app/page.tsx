'use client';
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Activity, ArrowDownToLine, History, Cuboid, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, FlaskConical, FolderOpen, LayoutGrid, Menu, Moon, PackageSearch, PanelLeft, Search, Settings, Sun, X, Beaker, BookOpen, ScanLine, ShieldCheck, SlidersHorizontal, DraftingCompass, FileUp, Sprout } from 'lucide-react';
import { Casting, Designs, Materials, Specimens, type Context } from './screens';
import {Strength} from './strength';
import {GeoTools} from './geo-tools';
import {JoinTeam,guestSession} from './guest';
import {Tracker} from './tracker';
import {LabHome} from './lab-home';
import { Today } from './today';
import { ProjectActivity } from './activity';
import { ProjectSearch, type SearchItem } from './project-search';
import dynamic from 'next/dynamic';



import { type Dialog, type Row, type Workspace, ApiError, Editor, Empty, Modal, Notifications, initials, post, request } from './ui';

const Analysis=dynamic(()=>import('./research').then(m=>m.Analysis),{loading:()=> <p role="status">Opening page...</p>});
const Team=dynamic(()=>import('./research').then(m=>m.Team),{loading:()=> <p role="status">Opening page...</p>});
const ScienceTools=dynamic(()=>import('./science-tools').then(m=>m.ScienceTools),{loading:()=> <p role="status">Opening page...</p>});
const ResearchLibrary=dynamic(()=>import('./library').then(m=>m.ResearchLibrary),{loading:()=> <p role="status">Opening page...</p>});
const DoeResults=dynamic(()=>import('./doe-results').then(m=>m.DoeResults),{loading:()=> <p role="status">Opening page...</p>});
const publicUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const auth=publicUrl&&publicKey?createClient(publicUrl,publicKey):null;
const nav=[
  {label:'Plan', home:'hub-plan', icon:DraftingCompass, links:[
    {id:'plan',title:'Materials & protocols',icon:FolderOpen,search:'materials lots binder chitosan aggregates methods'},
    {id:'designs',title:'Concrete designs',icon:FlaskConical,search:'mix formulations recipes comparisons'},
    {id:'mix',title:'Mix calculator',icon:Beaker,search:'batch scaling absolute volume moisture chemistry sodium hydroxide'},
    {id:'activator',title:'Activator chemistry',icon:Beaker,search:'sodium silicate trisilicate molarity substitution'},
    {id:'doe',title:'Experiment design (DOE)',icon:DraftingCompass,search:'Design-Expert dxpx dpdx chitosan dose pilot run matrix factorial response surface mixture blocks'}]},
  {label:'Run lab', home:'hub-lab', icon:CalendarDays, links:[
    {id:'casting',title:'Casting days',icon:CalendarDays,search:'calendar batches photos schedule dates'},
    {id:'specimens',title:'Specimens & tests',icon:PackageSearch,search:'qr scan curing raw readings'},
    {id:'lab-records',title:'Lab records',icon:ClipboardCheck,search:'instruments calibration observations notebook bulk entry test templates tasks'}]},
  {label:'Analyse', home:'hub-analysis', icon:Activity, links:[
    {id:'analysis',title:'Results & statistics',icon:Activity,search:'plots results anova regression readiness datasets response surface'},
    {id:'doe-results',title:'Design-Expert results',icon:FileUp,search:'processed DPDX DXPX graphs and response plots'},
    {id:'optimise',title:'Optimisation',icon:SlidersHorizontal,search:'pareto candidate constraints prediction'},
    {id:'validation',title:'Confirmation tests',icon:ClipboardCheck,search:'validation model prediction independent'},
    {id:'sustainability',title:'Cost & sustainability',icon:Sprout,search:'cost carbon emissions water energy lifecycle'}]},
  {label:'Evidence', home:'hub-evidence', icon:BookOpen, links:[
    {id:'documents',title:'Documents & imports',icon:FileUp,search:'upload review PDF DOCX OCR scan spreadsheet'},
    {id:'library',title:'Literature & evidence',icon:BookOpen,search:'literature papers hypothesis objectives bibliography timeline milestones'},
    {id:'activity',title:'Project activity',icon:History,search:'history revisions changes comments collaborators'},
    {id:'integrity',title:'Data quality',icon:ShieldCheck,search:'scientific integrity warnings provenance exclusions'},
    {id:'publish',title:'Publication exports',icon:ArrowDownToLine,search:'research papers csv xlsx svg png report reproducibility'}]},
];
const destinations=nav.flatMap(group=>group.links);
const primaryNavigation=[
  {id:'today',title:'Today',icon:CalendarDays,pages:['today']},
  {id:'tracker',title:'Designs',icon:LayoutGrid,pages:['tracker']},
  {id:'casting',title:'Casting',icon:CalendarDays,pages:['casting','specimens','lab-records','hub-lab']},
  {id:'strength',title:'Results',icon:Activity,pages:['strength','compare','analysis','doe-results','validation','hub-analysis']},
  {id:'documents',title:'Files',icon:FolderOpen,pages:['documents','library','publish','hub-evidence']},
];
const tools=['designs','mix','plan','activator','doe','specimens','lab-records','validation','optimise','sustainability','integrity'];

function StageHome({page,navigate}:{page:string;navigate:(page:string)=>void}){
  const group=nav.find(item=>item.home===page);
  if(page==='tools') return <div className="stage-home"><h1>Lab tools</h1><GeoTools navigate={navigate}/><button className="track-link" onClick={()=>navigate('journal')}>Lab journal and schedule</button>
    <div className="task-groups">{nav.map(section=><section key={section.home}><h2>{section.label}</h2>
      <div className="destination-list">{section.links.map(({id,title,icon:Icon})=>
        <button key={id} onClick={()=>navigate(id)}><span className="destination-icon"><Icon size={20}/></span><span><b>{title}</b><small>{destinationDetails[id]}</small></span><ChevronRight size={17}/></button>
      )}</div></section>)}</div></div>;
  const links=group?.links||[];
  const title=page==='tools'?'Lab tools':group?.label;
  return <div className="stage-home"><h1>{title}</h1><div className="destination-list">{links.map(({id,title,icon:Icon})=>
    <button key={id} onClick={()=>navigate(id)}><span className="destination-icon"><Icon size={20}/></span><span><b>{title}</b><small>{destinationDetails[id]}</small></span><ChevronRight size={17}/></button>
  )}</div></div>;
}
const destinationDetails:Record<string,string>={
  plan:'Material lots, composition and research methods.',designs:'Save a mix recipe or compare two mixes.',mix:'Scale a reference mix to the specimens and batches you need.',activator:'Compare activator products and calculate NaOH quantities.',doe:'Generate a run matrix and send saved runs to casting.',
  'doe-results':'Open a processed Design-Expert file and graph its responses.',casting:'Schedule the lab and open the journal for each casting day.',specimens:'Find specimen labels, curing records and original test readings.', 'lab-records':'Record instrument calibration, test templates, tasks and bulk readings.',
  analysis:'Plot test readings and compare batches.',healing:'Compare calibrated crack measurements and recovery observations.',optimise:'Rank feasible candidates across competing responses.',validation:'Compare frozen predictions with independent results.',sustainability:'Compare sourced batch costs and carbon inventories.',
  documents:'Upload a file and check what was read from it.',library:'Connect objectives, reference papers and findings.',activity:'Find recent changes and record history.',integrity:'Resolve missing inputs and inspect research warnings.',publish:'Export data, figures and evidence together.',
};
const titles=Object.fromEntries([...destinations,...nav.map(group=>({id:group.home,title:group.label})),{id:'today',title:'Today'},{id:'tracker',title:'Designs'},{id:'strength',title:'Cube strength'},{id:'compare',title:'Compare results'},{id:'journal',title:'Lab journal'},{id:'settings',title:'Project settings'},{id:'tools',title:'Lab tools'}].map(link=>[link.id,link.title]));

export default function Home() {
  const [path,setPath]=useState({page:'today',id:''});
  const [data,setData]=useState<Workspace|null>(null);
  const [token,setToken]=useState('');
  const [persona,setPersona]=useState('');
  const [authLoaded,setAuthLoaded]=useState(!auth);
  const [dialog,setDialog]=useState<Dialog|null>(null);
  const [modal,setModal]=useState<{title:string;body:React.ReactNode}|null>(null);
  const [notice,setNotice]=useState<{text:string;error?:boolean}|null>(null);
  const [failure,setFailure]=useState('');
  const [menu,setMenu]=useState('');
  const [mobile,setMobile]=useState(false);
  const [dark,setDark]=useState(true);
  const [invitation,setInvitation]=useState('');
  const [searchOpen,setSearchOpen]=useState(false);

  useEffect(()=>{
    const code=new URLSearchParams(location.search).get('invite');
    if(location.pathname==='/join'){
      history.replaceState(null,'',code&&/^[a-zA-Z0-9_-]{43}$/.test(code)?'/#join/'+code:'/#join/missing');
    }
    const fn=()=>{const [page,id='']=location.hash.slice(1).split('/');setInvitation(page==='join'||page==='project'?id:'');setPath({page:page==='review'?'activity':Object.prototype.hasOwnProperty.call(titles,page)?page:'today',id});setMenu('');setMobile(false);};
    fn();window.addEventListener('hashchange',fn);
    const theme=localStorage.getItem('castlab-theme')!=='light';setDark(theme);
    return ()=>window.removeEventListener('hashchange',fn);
  },[]);
  useEffect(()=>{
    if(!auth)return;
    const {data:subscription}=auth.auth.onAuthStateChange((_event,session)=>{setToken(session?.access_token||(localStorage.getItem('castlab-guest')?'guest':''));setAuthLoaded(true);});
    return ()=>subscription.subscription.unsubscribe();
  },[]);
  useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light';},[dark]);

  const navigate=useCallback((page:string,id='')=>{const hash='#'+page+(id?'/'+id:'');if(location.hash!==hash)location.hash=hash;setPath({page,id});setMenu('');setMobile(false);window.scrollTo(0,0);},[]);
  useEffect(()=>{
    const onSearch=(event:KeyboardEvent)=>{if(!dialog&&!modal&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();setSearchOpen(true);}};
    document.addEventListener('keydown',onSearch);return ()=>document.removeEventListener('keydown',onSearch);
  },[dialog,modal]);
  const api=useCallback(async (path:string,init:RequestInit={})=>{
    try{return await (await request(path,init,token,persona)).json();}
    catch(error){
      if(error instanceof ApiError&&error.status===409&&path!=='/workspace'){
        await request('/workspace',{},token,persona).then(response=>response.json()).then(setData).catch(()=>{});
      }
      throw error;
    }
  },[token,persona]);
  const load=useCallback(async()=>{const state=await api('/workspace');setData(state);setFailure('');},[api]);
  useEffect(()=>{
    let active=true;
    if(authLoaded&&(!auth||token))load().catch((error)=>{if(active){setFailure(error.message);if(token==='guest'&&error.status===401){localStorage.removeItem('castlab-guest');setData(null);setToken('')}}});
    else if(authLoaded)setData(null);
    return ()=>{active=false;};
  },[authLoaded,load,token]);
  useEffect(()=>{
    if(!data)return;
    const timer=setInterval(()=>{if(!document.hidden)load().catch(e=>{if(token==='guest'&&e.status===401){localStorage.removeItem('castlab-guest');location.reload()}});},25000);
    return ()=>clearInterval(timer);
  },[data?.user.email,load]);

  async function download(url:string,name:string){
    try{
      const response=await request(url,{},token,persona);
      const file=window.URL.createObjectURL(await response.blob());
      const link=document.createElement('a');link.href=file;link.download=name;link.click();
      setTimeout(()=>window.URL.revokeObjectURL(file),2000);
    }catch(error){setNotice({text:(error as Error).message,error:true});}
  }

  useEffect(()=>{
    if(token&&invitation&&(token!=='guest'||data)){history.replaceState(null,'','/');setInvitation('')}
  },[token,invitation,data]);
  async function signOut(){
    try{
      if(token==='guest'){await guestSession('logout');location.replace('/')}
      else await auth?.auth.signOut();
    }catch(e){setNotice({text:(e as Error).message,error:true})}
  }
  if(authLoaded&&auth&&!token&&invitation)return <JoinTeam link={invitation} joined={()=>setToken('guest')}/>;
  if(authLoaded&&auth&&!token) return <PasswordLogin client={auth}/>;
  if(!data) return <main className="login-shell"><div className="brand"><span className="brand-icon"><FlaskConical/></span><div><b>CastLab</b><small>Research workspace</small></div></div>{failure?<Empty title="Workspace is unavailable" text={failure} action={<button className="button primary" onClick={()=>load().catch(error=>setFailure(error.message))}>Retry</button>}/>:<p role="status">Loading your lab records…</p>}</main>;

  const context:Context={data,editable:true,api,load,navigate,id:path.id,token,persona,download,setDialog,setModal,notify:(text,error=false)=>setNotice({text,error}),save:async (kind,values,row,reason)=>{
    const result=await api('/records/'+kind+(row?'/'+row.id:''),post({data:values,expected:row?.revision,reason},row?'PATCH':'POST'));await load();setNotice({text:row?'Revision saved.':'Record saved.'});return result;
  }};
  const navPage=path.page==='today'?<LabHome {...context}/>:path.page==='strength'?<Strength key={path.id} {...context}/>:(path.page==='tools'||path.page.startsWith('hub-'))?<StageHome page={path.page} navigate={navigate}/>:['tracker','compare'].includes(path.page)?<Tracker {...context} page={path.page}/>:path.page==='journal'?<Today {...context}/>:path.page==='casting'?<Casting {...context}/>:path.page==='designs'?<Designs {...context}/>:path.page==='plan'?<Materials {...context}/>:path.page==='specimens'?<Specimens {...context}/>:['analysis','healing','validation'].includes(path.page)?<Analysis key={path.page} {...context} initialTab={path.page==='healing'?'Healing':path.page==='validation'?'Confirmation':'Results'}/>:path.page==='doe-results'?<DoeResults key={path.id} {...context}/>:path.page==='activity'?<ProjectActivity {...context}/>:path.page==='settings'?<Team {...context}/>:['mix','activator','doe','optimise','sustainability'].includes(path.page)?<ScienceTools key={path.page} {...context} tool={path.page}/>:<ResearchLibrary key={path.page} {...context} section={path.page}/>;
  const searchItems:SearchItem[]=searchOpen?[
    ...destinations.filter(link=>link.id!=='activity').map(link=>({id:'',page:link.id,set:'Workspace',title:link.title,search:link.search})),
    ...data.designs.map((row:Row)=>({id:row.id,page:'designs',set:'Mix design',title:row.code+' · '+row.name})),
    ...data.sessions.map((row:Row)=>({id:row.id,page:'casting',set:'Casting day',title:row.name,search:row.location})),
    ...data.specimens.map((row:Row)=>({id:row.id,page:'specimens',set:'Specimen',title:row.label})),
    ...data.doePlans.map((row:Row)=>({id:row.id,page:'doe',set:'Experiment design',title:row.name})),
    ...data.runs.map((row:Row)=>({id:'run-'+row.id,page:'doe',set:'Experimental run',title:'Run '+row.order+' · '+row.block})),
    ...data.batches.map((row:Row)=>({id:'batch-'+row.id,page:'casting',set:'Batch',title:row.label})),
    ...data.tests.map((row:Row)=>({id:'test-'+row.id,page:'specimens',set:'Test result',title:row.name,search:data.specimens.find((item:Row)=>item.id===row.specimenId)?.label})),
    ...data.files.map((row:Row)=>({id:row.purpose==='photo'?row.target:row.id,page:row.purpose==='photo'?'casting':row.purpose==='doe-results'?'doe-results':'documents',set:row.purpose==='photo'?'Casting photo':'File',title:row.caption||row.name,search:[row.name,row.altText].join(' ')})),
    ...data.evidence.map((row:Row)=>({id:row.id,page:'library',set:'Evidence',title:row.name,search:[row.category,...(row.tags||[])].join(' ')})),
    ...data.research.map((row:Row)=>({id:row.id,page:'lab-records',set:'Observation',title:row.name,search:row.notes})),
  ]:[];


  return <div className="shell" onClick={()=>{if(menu)setMenu('');}}>
    {mobile&&<button className="mobile-shade" aria-label="Close navigation" onClick={()=>setMobile(false)}/>}
    <aside className={'sidebar'+(mobile?' mobile-open':'')}>
      <button className="brand" onClick={()=>navigate('today')}><span className="brand-icon"><Cuboid size={23}/></span><div><b>CastLab<span>.</span></b></div></button>
      <nav aria-label="Main navigation" className="lab-navigation">
        {primaryNavigation.map(({id,title,icon:Icon,pages})=><button key={id} onClick={()=>navigate(id)} className={pages.includes(path.page)?'active':''} aria-current={path.page===id?'page':undefined}>
          <Icon size={19}/><span>{title}</span>
        </button>)}
        <button className={'lab-tools-link '+(path.page==='tools'||(tools.includes(path.page)&&!primaryNavigation.some(link=>link.pages.includes(path.page)))?'active':'')} onClick={()=>navigate('tools')}><PanelLeft size={19}/><span>Lab tools</span></button>
      </nav>
      <div className="side-foot">
        <button className={'settings-link '+(path.page==='activity'?'active':'')} aria-current={path.page==='activity'?'page':undefined} onClick={()=>navigate('activity')}><History size={18}/> Activity</button>
        <button className={'settings-link '+(path.page==='settings'?'active':'')} onClick={()=>navigate('settings')}><Settings size={18}/> Project settings</button>
        <button className="profile" aria-label="Account and theme" aria-expanded={menu==='account'} onClick={event=>{event.stopPropagation();setMenu(menu==='account'?'':'account');}}>
          <span className="avatar">{initials(data.user.name)}</span><span><b>{data.user.name}</b></span><ChevronDown size={15}/>
        </button>
        {menu==='account'&&<div className="popover account-menu" onClick={event=>event.stopPropagation()}>
          <button onClick={()=>{setDark(!dark);localStorage.setItem('castlab-theme',dark?'light':'dark');setMenu('');}}>{dark?<Sun size={17}/>:<Moon size={17}/>} {dark?'Light theme':'Dark theme'}</button>
          {data.demo&&data.team.map(member=><button key={member.email} onClick={()=>{setPersona(member.email);setMenu('');}}>{member.name}</button>)}
          {auth&&<button onClick={signOut}>Sign out</button>}
        </div>}
      </div>
    </aside>
    <div className="main-shell">
      <header className="topbar">
        <div className="breadcrumbs">
          <button className="icon-btn mobile-menu" onClick={()=>setMobile(!mobile)} aria-label={mobile?'Close menu':'Open menu'} aria-expanded={mobile}>{mobile?<X size={21}/>:<Menu size={21}/>}</button>
          <span className="project-title">Chitosan × Geopolymer</span>
          {data.demo&&<span className="demo-label">Demo</span>}
        </div>
        <div className="top-actions">
          <button className="icon-btn top-activity" aria-label="Open project activity" onClick={()=>navigate('activity')}><History size={19}/></button>
          <button className="finder" aria-label="Find anything" onClick={()=>setSearchOpen(true)}><Search size={18}/><span>Search the project</span><kbd>Ctrl K</kbd></button>
        </div>
      </header>
      <nav className="mobile-stage-nav lab-mobile-nav" aria-label="Research workspace">
        {primaryNavigation.map(({id,title,icon:Icon,pages})=><button key={id} aria-current={pages.includes(path.page)?'page':undefined} onClick={()=>navigate(id)}><Icon size={18}/>{title}</button>)}
      </nav>
      <main className="content">
        {!['today','compare'].includes(path.page)&&<div className="lab-trail"><button onClick={()=>navigate('today')}>Today</button><ChevronRight size={14}/>
        {tools.includes(path.page)&&<><button onClick={()=>navigate('tools')}>Lab tools</button><ChevronRight size={14}/></>}
        {path.id?<button onClick={()=>navigate(path.page)}>{titles[path.page]}</button>:titles[path.page]}</div>}
        {navPage}</main>
    </div>
    {dialog&&<Editor dialog={dialog} onClose={()=>setDialog(null)}/>}
    {modal&&<Modal title={modal.title} onClose={()=>setModal(null)}>{modal.body}</Modal>}
    {searchOpen&&<Modal title="Find anything" onClose={()=>setSearchOpen(false)}><ProjectSearch items={searchItems}
      navigate={(page,id)=>{setSearchOpen(false);navigate(page,id);}}/></Modal>}
    <Notifications message={notice} clear={()=>setNotice(null)}/>
  </div>;
}

function PasswordLogin({client}:{client:NonNullable<typeof auth>}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  return <main className="login-shell">
    <div className="brand"><span className="brand-icon"><FlaskConical/></span><div><b>CastLab</b><small>Research workspace</small></div></div>
    <h1>Sign in to your lab.</h1>
    <p>Use your project email and password.</p>
    <a className="track-link" href="/join">Open a private project link</a>
    <form onSubmit={async event=>{
      event.preventDefault();
      if(busy) return;
      const form=new FormData(event.currentTarget);
      setBusy(true);
      setError('');
      try {
        const {error}=await client.auth.signInWithPassword({
          email:String(form.get('email')).trim(),
          password:String(form.get('password'))
        });
        if(error) setError(error.code==='invalid_credentials'?'Incorrect email or password. Please try again.':error.message);
      } catch {
        setError('Unable to connect. Check your connection and try again.');
      } finally {
        setBusy(false);
      }
    }}>
      <label><span>Email address</span><input name="email" type="email" autoComplete="username" required/></label>
      <label><span>Password</span><input name="password" type="password" autoComplete="current-password" required/></label>
      {error&&<div role="alert">{error}</div>}
      <button type="submit" disabled={busy} className="button primary">{busy?'Signing in...':'Sign in'}</button>
    </form>
  </main>;
}
