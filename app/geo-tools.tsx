'use client';
import {useState} from 'react';

const tools=[
  {name:'Chitosan dose',inputs:['Dry precursor (kg)','Chitosan (% of dry precursor)','Stock concentration (% by mass)'],
    compute:([kg,dose,stock]:number[])=>{
      const grams=kg*10*dose;
      return [['Dry chitosan (g)',grams],['Stock solution (g)',grams*100/stock],['Non-chitosan portion (g)',grams*(100-stock)/stock]] as const;
    },note:'Use mass percent for the stock. Include the carrier in your liquid balance.'},
  {name:'Geopolymer mix',inputs:['Dry binder (kg)','Slag (%)','Activator / binder mass ratio','Silicate solution / hydroxide solution mass ratio'],
    compute:([kg,slag,ratio,split]:number[])=>[['Slag (kg)',kg*slag/100],['Other precursor (kg)',kg*(1-slag/100)],['Total activator (kg)',kg*ratio],['Silicate solution (kg)',kg*ratio*split/(1+split)],['Hydroxide solution (kg)',kg*ratio/(1+split)]] as const,
    note:'Two precursor masses and two solution masses. Use ratios from your approved mix.'},
  {name:'Cube volume',inputs:['Edge (mm)','Number of cubes','Extra mix (%)'],compute:([edge,count,extra]:number[])=>[['Mould volume (L)',edge**3*count/1e6],['Volume with extra (L)',edge**3*count*(1+extra/100)/1e6]] as const,note:'Use the inside edge length of the mould.'},
  {name:'Cube strength',inputs:['Peak load (kN)','Loaded width (mm)','Loaded length (mm)'],compute:([load,w,l]:number[])=>[['Loaded area (mm²)',w*l],['Strength (MPa)',load*1000/(w*l)]] as const,note:'Peak load in newtons divided by loaded area in square millimetres.'}
];
export function GeoTools({navigate}:{navigate:(page:string)=>void}){
  const [index,pick]=useState(0);
  const [values,set]=useState<Record<string,string>>({});
  const tool=tools[index];
  const inputs=tool.inputs.map(k=>Number(values[k]));
  const valid=inputs.every((v,i)=>Number.isFinite(v)&&!!values[tool.inputs[i]]&&v>=0&&
    (v>0||['Slag (%)','Extra mix (%)','Chitosan (% of dry precursor)','Silicate solution / hydroxide solution mass ratio'].includes(tool.inputs[i]))&&
    (!tool.inputs[i].includes('%')||v<=100)&&(tool.inputs[i]!=='Number of cubes'||Number.isInteger(v)));
  return <section className="cube-card"><h2>Geopolymer &amp; chitosan</h2>
    <div className="track-controls">{tools.map((t,i)=><button className={'button '+(i===index?'primary':'secondary')} key={i} onClick={()=>pick(i)}>{t.name}</button>)}</div>
    <p>{tool.note}</p><div className="form-grid">{tool.inputs.map(k=><label key={k}>{k}<input type="number" min="0" step="any" value={values[k]||''} onChange={e=>set({...values,[k]:e.target.value})}/></label>)}</div>
    <div className="track-controls" aria-live="polite">{valid?tool.compute(inputs).map(([k,v])=><b key={k}>{k} · {Number(v.toPrecision(6))}</b>):'Enter valid quantities in the units shown.'}</div>
    <div className="track-controls"><button className="track-link" onClick={()=>navigate('activator')}>Activator chemistry</button><button className="track-link" onClick={()=>navigate('mix')}>Scale a mix</button></div>
  </section>
}
