'use client';

import { ArrowRight, CalendarDays, Camera, ChevronRight, ClipboardCheck, Clock3, History, MapPin, QrCode } from 'lucide-react';
import { attachment, find, select, today, type Context } from './screens';
import { Chip, Empty, Section, TextLink, formatDate, type Row } from './ui';

const compactDate={day:'numeric',month:'short'} as const;

export function Today(c:Context){
  const date=today();
  const sessions=(c.data.sessions as Row[]).slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.time||'').localeCompare(String(b.time||'')));
  const happening=sessions.filter(row=>row.status!=='Cancelled'&&(row.date===date||row.actualDate===date));
  const upcoming=sessions.filter(row=>row.date>date&&!happening.includes(row)&&!['Cancelled','Complete'].includes(row.status));
  const next=happening.find(row=>row.status!=='Complete')||happening[0]||upcoming[0];
  const schedule=[...happening,...upcoming,...sessions.filter(row=>row.date<date&&row.status==='Complete'&&!happening.includes(row)).reverse()].slice(0,4);
  const tests=(c.data.tests as Row[]).filter(row=>row.status==='Planned').sort((a,b)=>String(a.plannedDate||'9999-12-31').localeCompare(String(b.plannedDate||'9999-12-31')));
  const due=tests.filter(row=>row.plannedDate&&row.plannedDate<=date).length;
  const recent=(c.data.activity as Row[]).slice(0,3);
  const batchCount=(sessionId:string)=>(c.data.batches as Row[]).filter(batch=>batch.sessionId===sessionId&&batch.status!=='Cancelled').length;
  const uploadTo=(id:string)=>{c.navigate('casting',id);attachment(c,'photo',id);};
  const addPhotos=()=>{
    if(happening.length===1){uploadTo(happening[0].id);return;}
    c.setDialog({
      title:'Choose a casting day',
      fields:[select('sessionId','Casting day',[...sessions].reverse().map(row=>({value:row.id,label:formatDate(row.date,compactDate)+' / '+row.name})),true)],
      submit:'Choose photos',
      save:async ({sessionId})=>uploadTo(sessionId),
    });
  };

  return <div className="lab-home">
    <header className="lab-heading">
      <div><h1>Today in the lab</h1><p>{formatDate(date,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</p></div>
      {c.editable&&<button className="button secondary" onClick={()=>c.navigate('casting','new')}><CalendarDays size={18}/> Schedule casting</button>}
    </header>

    <section className="lab-feature" aria-labelledby="lab-feature-title">
      <div className="lab-feature-photo" aria-hidden="true"/>
      <div className="lab-feature-body">
        <h2 id="lab-feature-title">{next?.name||'No casting scheduled'}</h2>
        <p className="lab-feature-status">{happening.length
          ? (happening.length===1?'Casting today':happening.length+' casting sessions today')+' / '+next?.status
          : next?'Next scheduled casting':'Add a casting day to plan your batches.'}</p>
        {next&&<div className="lab-feature-meta">
          <span><Clock3 size={16}/>{formatDate(happening.includes(next)&&next.actualDate===date?date:next.date,compactDate)}{next.time?' at '+next.time:''}</span>
          {next.location&&<span><MapPin size={16}/>{next.location}</span>}
        </div>}
        <div className="lab-feature-actions">
          <button className="button feature-button" onClick={()=>c.navigate('casting',next?.id||'')}>
            {next?'Open casting day':'Open casting schedule'}<ArrowRight size={18}/>
          </button>
          {next&&<small>{batchCount(next.id)} batches</small>}
        </div>
      </div>
    </section>
    <nav className="lab-quick-actions"  aria-label="Quick lab actions">
      <button onClick={()=>c.navigate('specimens')}><ClipboardCheck size={19}/><span>Specimens &amp; tests</span><ChevronRight size={16}/></button>
      <button onClick={()=>c.navigate('specimens','scan')}><QrCode size={19}/><span>Scan specimen</span><ChevronRight size={16}/></button>
      <button onClick={()=>c.navigate('specimens',c.editable?'new':'')}><ClipboardCheck size={19}/><span>{c.editable?'Record test':'View tests'}</span><ChevronRight size={16}/></button>
      {c.editable&&sessions.length>0&&<button onClick={addPhotos}><Camera size={19}/><span>Add casting photos</span><ChevronRight size={16}/></button>}
    </nav>

    <div className="lab-home-grid">
      <Section title="Casting schedule" action={<TextLink onClick={()=>c.navigate('casting')}>Full schedule</TextLink>}>
        {schedule.length?schedule.map(row=><button key={row.id} className="schedule-row" onClick={()=>c.navigate('casting',row.id)}>
          <span className={'date-block'+(happening.includes(row)?' first':'')}><small>{formatDate(row.date,{month:'short'})}</small><strong>{row.date.slice(-2)}</strong></span>
          <span className="schedule-name"><b>{row.name}</b><small>{row.location||'Location pending'}</small></span>
          <Chip>{row.status}</Chip><ChevronRight size={17}/>
        </button>):<Empty title="No casting days to show" text="Schedule a casting day to organise batches and specimens."/>}
      </Section>
      <Section title="Upcoming tests" subtitle={due?due+' due today or earlier':undefined} action={<TextLink onClick={()=>c.navigate('specimens',due?'tests-due':'')}>All tests</TextLink>}>
        {tests.length?tests.slice(0,3).map(row=><button className="test-row" key={row.id} onClick={()=>c.navigate('specimens','test-'+row.id)}>
          <span className="lab-test-icon"><ClipboardCheck size={18}/></span>
          <span><b>{row.name}</b><small>{find(c,'specimens',row.specimenId)?.label||'Batch test'}</small></span>
          <small>{row.plannedDate?formatDate(row.plannedDate,compactDate):'Date pending'}</small>
          <ChevronRight size={16}/>
        </button>):<Empty title="No tests scheduled" text="Add a test from a specimen or casting batch."/>}
      </Section>
    </div>
    {recent.length>0&&<Section title="Recent changes" action={<TextLink onClick={()=>c.navigate('activity')}>Full activity</TextLink>}>
      {recent.map(row=><button className="today-change" key={row.id} onClick={()=>c.navigate('activity',row.id)}>
        <History size={17}/><span><b>{row.message}</b><small>{row.actor}</small></span><ChevronRight size={17}/>
      </button>)}
    </Section>}
  </div>;
}
