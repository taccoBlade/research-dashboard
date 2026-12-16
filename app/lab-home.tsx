'use client';
import {ArrowUpRight,CalendarDays,ClipboardCheck,FolderOpen,LayoutGrid,SlidersHorizontal,ChartColumn} from 'lucide-react';
import {GroupLink} from './guest';
import {CalendarActions} from './calendar-actions';
import type {Context} from './screens';
import {LabCalendar,scheduleDay} from './strength';

const sections=[
  ['tracker','Designs','Import a file or mark a run cast',LayoutGrid],
  ['casting','Casting','Open batches and photos',CalendarDays],
  ['strength','Results','Enter cube readings',ClipboardCheck],
  ['compare','Compare','Rank designs by test',ChartColumn],
  ['documents','Files','Find or upload documents',FolderOpen],
  ['tools','Lab tools','Mix and chitosan calculators',SlidersHorizontal],
] as const;

export function LabHome(c:Context){
  return <div className="lab-start">
    <div className="track-top lab-home-heading"><h1>Lab calendar</h1>
      {!c.data.demo&&<div className="track-controls"><CalendarActions c={c}/>
      {!c.data.user.email.endsWith('@guest.invalid')&&<button className="button secondary" onClick={()=>c.setModal({title:'Share team link',body:<GroupLink c={c}/>})}>Share team link</button>}</div>}
    </div>
    <LabCalendar c={c} home casting={day=>scheduleDay(c,day)}/>
    <h2>Workspace</h2>
    <nav aria-label="Workspace shortcuts" className="lab-links">
      {sections.map(([page,title,detail,Icon])=><button key={page} onClick={()=>c.navigate(page)}>
        <Icon size={21}/><span><strong>{title}</strong><small>{detail}</small></span><ArrowUpRight size={16}/>
      </button>)}
    </nav>
  </div>
}
