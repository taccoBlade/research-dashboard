'use client';
import {GroupLink} from './guest';
import { useState } from 'react';
import { Activity, ArrowDownToLine, ClipboardCheck, FlaskConical, ShieldCheck, Users } from 'lucide-react';
import { crackBaseline, HealingProgress } from './healing-progress';
import { waitJob } from './designs';
import { addButton, choices, Comments, field, find, Head, launch, RecordActions, secondary, select, Table, type Context } from './screens';
import { Chip, Empty, FileImage, Section, TextLink, formatDate, initials, options, post, short, type Row } from './ui';

export function Team(c:Context){
  const manage=!c.data.demo&&!c.data.user.email.endsWith('@guest.invalid');
  const invite=()=>c.setDialog({
    title:'Invite a collaborator',
    fields:[field('name','Name','text',true),field('email','Email address','email',true)],
    submit:'Send invitation',
    save:async values=>{await c.api('/members',post({data:values}));await c.load();c.notify('Invitation sent.');},
  });
  const configure=()=>c.setDialog({
    title:'Configure design fields',hint:'Enter one field per line, with its unit after a vertical bar.',
    fields:[field('schema','Fields','textarea',false,c.data.settings.fields.map((item:{name:string;unit:string})=>item.name+' | '+item.unit).join('\n'))],
    submit:'Save fields',
    save:async ({schema})=>{
      const fields=schema.split('\n').filter((line:string)=>line.trim()).map((line:string)=>{
        const [name,unit='']=line.split('|');
        return {name:name.trim(),unit:unit.trim()};
      });
      await c.api('/settings',post({data:{fields},expected:c.data.settings.revision??1}));await c.load();c.notify('Design fields saved.');
    },
  });
  return <><Head title="Project settings">{secondary('View project activity',()=>c.navigate('activity'))}</Head>
    {manage&&<GroupLink c={c}/>}
    <Section title="Project team" subtitle="All invited collaborators can edit records and share files." action={manage&&addButton('Invite collaborator',invite)}>
      {c.data.demo&&<p className="inline-info">Invitations are available in the connected private workspace.</p>}
      <div className="team-list">{c.data.team.map(member=><div key={member.email} className="member-row">
        <span className="avatar" aria-hidden="true">{initials(member.name)}</span>
        <div><b>{member.name}{member.email===c.data.user.email&&' (You)'}</b>{!c.data.demo&&<small>{member.email.endsWith('@guest.invalid')?'Guest':member.email}</small>}</div>
        {manage&&member.email.endsWith('@guest.invalid')&&<button className="track-link" onClick={async()=>{
          if(!confirm('Remove '+member.name+'? Disable the invite link too if you do not want them to rejoin.'))return;
          try{await c.api('/guest/remove',post({data:{email:member.email}}));await c.load()}catch(e){c.notify((e as Error).message,true)}
        }}>Remove guest</button>}
      </div>)}</div>
    </Section>
    <Section title="Concrete design fields"  action={secondary('Configure fields',configure)}>
      {c.data.settings.fields.length?<Table columns={['Field','Unit']} rows={c.data.settings.fields.map((item:{name:string;unit:string})=>({...item,id:item.name,revision:1}))} render={row=>[row.name,row.unit||'—']}/>:<Empty title="No custom fields" text="Add fields for the mix proportions and factors used in your experiment."/>}
    </Section>
  </>;
}
function Plot({points,c,unit}:{points:Row[];c:Context;unit:string}) {
  const numeric=points.filter(point=>typeof point.value==='number'&&typeof point.actualAge==='number');
  if(!numeric.length)return <Empty title="No readings to plot" text="Record measurements to see observations by test age."/>;
  const values=numeric.map(row=>row.value);
  const ages=numeric.map(row=>row.actualAge);
  const min=Math.min(...values),max=Math.max(...values),first=Math.min(...ages),last=Math.max(...ages);
  const span=max-min||1;
  const palette=['#2849ef','#ab54d9','#07845f','#cc5b1c','#1579a7'];
  const codes=[...new Set(numeric.map(row=>String(row.designCode)))];
  const x=(age:number)=>first===last?0.5:(age-first)/(last-first);
  const y=(value:number)=>min===max?0.5:(value-min)/span;
  function exportPlot(){
    const canvas=document.createElement('canvas');canvas.width=1500;canvas.height=900;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,1500,900);ctx.fillStyle='#151c35';ctx.font='32px sans-serif';ctx.fillText('Observed results ('+unit+')',100,67);
    ctx.strokeStyle='#d0d6e4';ctx.beginPath();ctx.moveTo(130,110);ctx.lineTo(130,730);ctx.lineTo(1360,730);ctx.stroke();
    ctx.font='24px sans-serif';ctx.fillText('Actual test age (days)',620,795);ctx.fillText(String(first),125,765);if(last!==first)ctx.fillText(String(last),1330,765);
    for(let i=0;i<5;i++){const value=max-i*(max-min)/4;ctx.fillText(short(value),20,120+i*152);}
    for(const row of numeric){ctx.fillStyle=palette[codes.indexOf(row.designCode)%palette.length];ctx.beginPath();ctx.arc(150+x(row.actualAge)*1190,710-y(row.value)*580,9,0,Math.PI*2);ctx.fill();}
    codes.forEach((code,i)=>{ctx.fillStyle=palette[i%palette.length];ctx.fillText(code,120+i*150,850);});
    const link=document.createElement('a');link.download='castlab-observations.png';link.href=canvas.toDataURL();link.click();
  }
  return <div className="plot-wrap"><div className="plot-title"><b>Observations by actual age · {unit}</b>{secondary('Download PNG',exportPlot)}</div><div className="plot"><div className="ticks">{Array.from({length:5},(_,i)=><span key={i}>{short(max-i*(max-min)/4)}</span>)}</div><div className="plot-area">{numeric.map(row=><button key={row.id} title={row.designCode+' · '+row.value+' '+unit+' · '+row.actualAge+' d'} aria-label={'Open source result for '+row.designCode+', '+row.value+' '+unit} className="point" style={{left:(4+x(row.actualAge)*92)+'%',bottom:(7+y(row.value)*86)+'%',background:palette[codes.indexOf(row.designCode)%palette.length]}} onClick={()=>c.navigate('specimens','test-'+(row.testId||row.id))}/>)}</div></div><div className="plot-bottom"><small>{first===last?first+' d':first+' d – '+last+' d'} · Actual test age</small><div className="plot-key">{codes.map((code,index)=><span key={code}><i style={{background:palette[index%palette.length]}}/>{code}</span>)}</div></div></div>;
}
function Surface({surface,unit}:{surface:any;unit:string}){
  const [direction,setDirection]=useState('');
  const supported=surface.points.filter((point:any)=>point.value!=null);
  const min=Math.min(...supported.map((point:any)=>point.value));
  const max=Math.max(...supported.map((point:any)=>point.value));
  const best=direction?[...supported].sort((a,b)=>direction==='min'?a.value-b.value:b.value-a.value).slice(0,5):[];
  return <Section title="Quadratic response surface" subtitle={surface.reference}><div className="section-body"><div className="surface-grid" style={{gridTemplateColumns:'repeat('+surface.size+', minmax(0,1fr))'}} aria-label="Predicted response within the observed factor region">{surface.points.map((point:any,index:number)=><span key={index} title={short(point.a)+' '+surface.units[0]+' · '+short(point.b)+' '+surface.units[1]+' · '+(point.value==null?'Outside observed region':short(point.value)+' '+unit)} style={point.value==null?undefined:{background:'hsl('+(245-85*(point.value-min)/(max-min||1))+' 72% '+(83-30*(point.value-min)/(max-min||1))+'%)'}}/>)}</div><p>{surface.axes[0]} ({surface.units[0]}) × {surface.axes[1]} ({surface.units[1]}) · {short(min)} to {short(max)} {unit}</p><p>Blank cells fall outside the observed factor region. Predictions use a grid approximation.</p><label><span>Rank feasible grid points</span><select value={direction} onChange={event=>setDirection(event.target.value)}><option value="">Select objective</option><option value="max">Maximise response</option><option value="min">Minimise response</option></select></label>{best.length>0&&<Table columns={[...surface.axes,'Predicted response']} rows={best.map((point,index)=>({...point,id:String(index),revision:1}))} render={row=>[short(row.a)+' '+surface.units[0],short(row.b)+' '+surface.units[1],short(row.value)+' '+unit]}/>}</div></Section>;
}
export function Analysis(c:Context & {initialTab?:string}){
  const [tab,setTab]=useState(c.initialTab||'Results');
  const [response,setResponse]=useState('');
  const [unit,setUnit]=useState('');
  const [age,setAge]=useState('');
  const [designFilter,setDesignFilter]=useState('');
  const [batchFilter,setBatchFilter]=useState('');
  const [lotFilter,setLotFilter]=useState('');
  const [dateFilter,setDateFilter]=useState('');
  const dataset=find(c,'datasets',c.id);
  const analysis=find(c,'analyses',c.id);
  const entries=c.data.tests as Row[];
  const all=entries.filter(row=>row.status==='Recorded').map((row):Row=>{const batch=find(c,'batches',row.batchId);const design=find(c,'designs',batch?.designId);const revision=design?.revision===batch?.designRevision?design:design?.history?.find((item:Row)=>item.revision===batch?.designRevision);return {...row,designCode:revision?.code||'—',designId:design?.id,batchLabel:batch?.label,lots:batch?.lots||[],castDate:batch?.actualDate||find(c,'sessions',batch?.sessionId)?.date};});
  const responses=[...new Set<string>(all.map(row=>row.name))];
  const chosen=response||responses[0]||'';
  const units=[...new Set<string>(all.filter(row=>row.name===chosen).map(row=>row.unit))];
  const chosenUnit=unit||units[0]||'';
  const observations=all.filter(row=>row.name===chosen&&row.unit===chosenUnit&&(age===''||String(row.actualAge)===age)&&(!designFilter||row.designId===designFilter)&&(!batchFilter||row.batchId===batchFilter)&&(!lotFilter||row.lots.includes(lotFilter))&&(!dateFilter||row.castDate===dateFilter));
  const grouped=new Map<string,Row>();
  for(const observation of observations){
    const key=observation.batchId+':'+observation.actualAge;
    const entry=grouped.get(key)||{id:key,revision:1,designCode:observation.designCode,batchLabel:observation.batchLabel,actualAge:observation.actualAge,sum:0,count:0};
    entry.sum+=observation.value;entry.count++;grouped.set(key,entry);
  }
  const freeze=()=>c.setDialog({
    title:'Freeze a dataset',
    hint:'Use recorded readings. Declared exclusions and their reasons are saved with the dataset.' ,
    fields:[
      field('name','Dataset name','text',true),
      select('doePlanId','DOE plan',options(c.data.doePlans)),
      select('runKey','Specific DOE run',(c.data.runs as Row[]).map(row=>({value:row.id,label:(find(c,'doePlans',row.planId)?.name||'DOE')+' · Run '+row.order}))),
      select('batchId','Batch',options(c.data.batches,'label')),
      select('specimenId','Specimen',options(c.data.specimens,'label')),
      select('nameFilter','Response',responses.map(value=>({value,label:value}))),
      field('actualAge','Actual age (days)','number'),
      {...field('omit','Exclude recorded tests','multi'),options:all.map(row=>({value:row.id,label:row.designCode+' · '+row.batchLabel+' · '+row.name+' · '+row.actualAge+' d'}))},
      field('reason','Reason for exclusions','textarea'),
    ],
    submit:'Freeze dataset',
    save:async ({name,omit,reason,nameFilter,...filters})=>{
      const selection=Object.fromEntries(Object.entries({...filters,name:nameFilter}).filter(([,value])=>value!==''));
      const result=await c.api('/datasets',post({data:{name,selection,excluded:Object.fromEntries(omit.map((id:string)=>[id,reason]))}}));
      await c.load();
      c.notify('Dataset frozen.');
      c.navigate('analysis',result.id);
    },
  });
  const run=(mode:string)=>{
    const isComparison=mode==='compare'||mode==='blocked-compare';
    c.setDialog({
      title:mode==='blocked-compare'?'Compare designs by block':isComparison?'Compare design means':'Fit a batch-level model',
      hint:'Use a matching response, actual age and unit from this frozen dataset.',
      fields:[
        field('response','Response','text',true,dataset?.rows[0]?.name),
        field('age','Actual test age (days)','number',true,dataset?.rows[0]?.actualAge),
        field('unit','Unit','text',true,dataset?.rows[0]?.unit),
        ...(isComparison?[
          select('a','Design A',options(c.data.designs),true),
          select('b','Design B',options(c.data.designs),true),
        ]:[
          select('model','Model structure',[{value:'model',label:'Main effects'},{value:'interaction',label:'Main effects and interactions'},{value:'surface',label:'Two-factor quadratic surface'}],true,'model'),
          {...field('factors','Independent numeric factors','multi'),options:c.data.settings.fields.map((item:{name:string})=>({label:item.name,value:item.name}))},
        ]),
      ],
      submit:'Run analysis',
      save:async values=>{
        const job=await c.api('/analyses',post({data:{...values,age:Number(values.age),datasetId:dataset?.id,mode:values.model||mode}}));
        await waitJob(c,job.id);
        await c.load();
        c.navigate('analysis',job.id);
        c.notify('Analysis saved.');
      },
    });
  };
  const crack=(row?:Row,initial?:Record<string,any>)=>launch(c,'cracks',row?'Correct crack observation':'Add calibrated observation',[select('specimenId','Specimen',options(c.data.specimens,'label'),true),field('name','Crack ID','text',true),field('point','Measurement point','text',true),field('date','Observation date','date',true),select('fileId','Original photo',options(c.data.files.filter((file:Row)=>file.purpose==='photo')),true),field('pixels','Measured width (px)','number',true),field('scalePixels','Reference length (px)','number',true),field('scaleMm','Reference length (mm)','number',true),select('baselineId','Earlier baseline',c.data.cracks.filter((item:Row)=>!item.baselineId&&item.id!==row?.id).map((item:Row)=>({value:item.id,label:item.name+' · '+item.point+' · '+item.date}))),field('notes','Exposure and measurement notes','textarea')],row,initial);
  const photos=c.data.files.filter((file:Row)=>file.purpose==='photo');
  const suggest=()=>c.setDialog({title:'Propose an image measurement',hint:'Choose an original image and enter the pixel coordinates of a crop around a dark crack. Results are proposals for manual verification.',fields:[select('fileId','Original photo',options(photos),true),select('comparison','Comparison photo for alignment (optional)',options(photos)),...([['x','Crop left (px)'],['y','Crop top (px)'],['width','Crop width (px)'],['height','Crop height (px)'],['scalePixels','Reference length (px)'],['scaleMm','Reference length (mm)']].map(([key,label],index)=>field(key,label,'number',index<4)))],submit:'Calculate proposal',save:async values=>{const proposal=await c.api('/healing/proposal',post({data:Object.fromEntries(Object.entries(values).filter(([,value])=>value!==''))}));await c.load();c.setModal({title:'Proposed crack measurement',body:<div className="section-body"><div className="photo-grid"><FileImage id={values.fileId} label="Original crack image" token={c.token} persona={c.persona}/>{values.comparison&&<FileImage id={values.comparison} label="Comparison image" token={c.token} persona={c.persona}/>}</div><p>Median width {short(proposal.result.pixelWidthMedian)} px · segmented area {short(proposal.result.pixelArea)} px².</p>{proposal.result.medianWidthMm!=null&&<p>Calibrated estimate {short(proposal.result.medianWidthMm)} mm.</p>}{proposal.result.alignmentProposal&&<p>Proposed shift · {short(proposal.result.alignmentProposal.horizontalPx)} px horizontal, {short(proposal.result.alignmentProposal.verticalPx)} px vertical.</p>}<p>Verify the detected feature and scale before saving a measured observation.</p>{secondary('Open manual verification',()=>{c.setModal(null);crack(undefined,{fileId:values.fileId,pixels:proposal.result.pixelWidthMedian,scalePixels:values.scalePixels,scaleMm:values.scaleMm,proposalId:proposal.id});})}</div>});}});
  const showCrack=(row:Row)=>{const baseline=crackBaseline(c,row);c.setModal({title:row.name+' · '+row.point,body:<div className="section-body"><div className="photo-grid">{baseline&&<figure><FileImage id={baseline.fileId} label={find(c,'files',baseline.fileId)?.altText||'Baseline image'} token={c.token} persona={c.persona}/><figcaption>Baseline · {formatDate(baseline.date)}</figcaption></figure>}<figure><FileImage id={row.fileId} label={find(c,'files',row.fileId)?.altText||'Observation image'} token={c.token} persona={c.persona}/><figcaption>Observation · {formatDate(row.date)}</figcaption></figure></div><p>Calibrated width {short(row.widthMm)} mm{row.closure!=null?' · closure '+short(row.closure)+'%':''}</p>{row.notes&&<p>{row.notes}</p>}{c.editable&&secondary('Revise observation',()=>{c.setModal(null);crack(row);})}</div>});};
  const prediction=(row?:Row)=>launch(c,'predictions',row?'Record confirmation':'Freeze a candidate prediction',row?[select('batchId','New confirmation batch',options(c.data.batches.filter((batch:Row)=>batch.designId===row.designId),'label'),true),select('testId','Recorded observation',c.data.tests.filter((test:Row)=>test.name===row.name&&test.unit===row.unit&&test.status==='Recorded').map((test:Row)=>({value:test.id,label:(find(c,'batches',test.batchId)?.label||'Batch')+' · '+short(test.value)+' '+test.unit})),true),field('notes','Conditions or deviations','textarea')]:[field('name','Candidate response','text',true),select('analysisId','Fitted model',options(c.data.analyses.filter((item:Row)=>['model','interaction','surface'].includes(item.config?.mode))),true),select('designId','Candidate design',options(c.data.designs),true),field('value','Model prediction','number',true),field('lower','Prediction interval lower bound','number',true),field('upper','Prediction interval upper bound','number',true),field('unit','Unit','text',true),field('criterion','Prospective acceptance criteria','textarea',true)],row);
  if(dataset){
    return <><TextLink onClick={()=>c.navigate('analysis')}>Analysis workspace</TextLink><Head title={dataset.name} subtitle={dataset.rows.length+' frozen observations · '+dataset.actor}>{secondary('Export evidence',()=>c.download('/exports?format=zip&dataset='+dataset.id,'castlab-evidence.zip'))}{c.editable&&secondary('Compare means',()=>run('compare'))}{c.editable&&secondary('Compare by block',()=>run('blocked-compare'))}{c.editable&&secondary('Fit regression',()=>run('model'))}</Head><Section title="Frozen observations"><Table columns={['Test','Design','Batch','Age','Value']} rows={dataset.rows} render={row=>[row.name,row.designCode,row.batchLabel,row.actualAge??'—',short(row.value)+' '+row.unit]} onClick={row=>c.setModal({title:row.name+' · frozen revision '+row.revision,body:<div className="section-body"><dl className="detail-fields"><div><dt>Reading</dt><dd>{short(row.value)} {row.unit}</dd></div><div><dt>Batch</dt><dd>{row.batchLabel}</dd></div><div><dt>Design revision</dt><dd>{row.designCode} · r{row.designRevision}</dd></div><div><dt>Actual casting date</dt><dd>{formatDate(row.castDate)}</dd></div></dl><TextLink onClick={()=>{c.setModal(null);c.navigate('specimens','test-'+row.testId);}}>Open live test record</TextLink></div>})}/></Section>{Object.keys(dataset.excluded||{}).length>0&&<Section title="Recorded exclusions"><Table columns={['Test','Reason']} rows={Object.entries(dataset.excluded).map(([id,reason])=>({id,revision:1,reason}))} render={row=>[find(c,'tests',row.id)?.name||row.id,String(row.reason)]} onClick={row=>c.navigate('specimens','test-'+row.id)}/></Section>}<Section title="Comments and history"><div className="section-body"><RecordActions c={c} kind="datasets" row={dataset}/><Comments c={c} kind="datasets" row={dataset}/></div></Section></>;
  }
  if(analysis){
    return <><TextLink onClick={()=>c.navigate('analysis',analysis.datasetId)}>Source dataset</TextLink><Head title={analysis.name} subtitle={analysis.method}/><Section title="Batch-level summary"><Table columns={['Design','Independent batches','Mean','Between-batch SD']} rows={analysis.summaries.map((row:Row)=>({...row,id:row.designId,revision:1}))} render={row=>[find(c,'designs',row.designId)?.code,row.count,short(row.mean),short(row.sd)]}/><div className="section-body">{analysis.difference!==undefined&&<p>Difference (A − B) · <b>{short(analysis.difference)} {analysis.config.unit}</b>{analysis.interval&&' · 95% CI '+analysis.interval.map(short).join(' to ')}</p>}{analysis.note&&<p>{analysis.note}</p>}</div></Section>{analysis.blocks&&<Section title="Matched blocks"><Table columns={['Block','Design A batches','Design B batches','Difference (A − B)']} rows={analysis.blocks.map((row:Row)=>({...row,id:row.blockKey||row.block,revision:1}))} render={row=>[row.block,row.countA,row.countB,short(row.difference)+' '+analysis.config.unit]}/></Section>}{analysis.coefficients&&<Section title="Standardised factor effects" subtitle={analysis.df+' residual degrees of freedom'}><Table columns={['Factor','Estimate','Standard error','95% CI']} rows={analysis.coefficients.map((row:Row)=>({...row,id:row.factor,revision:1}))} render={row=>[row.factor,short(row.estimate),short(row.se),short(row.low)+' to '+short(row.high)]}/></Section>}{analysis.anova&&<Section title="ANOVA against the block-only model"><Table columns={['Source','Degrees of freedom','Sum of squares','F','p']} rows={[{id:'Factors',revision:1,df:analysis.anova.modelDf,ss:analysis.anova.modelSS,f:analysis.anova.f,p:analysis.anova.p},{id:'Residuals',revision:1,df:analysis.anova.errorDf,ss:analysis.anova.errorSS}]} render={row=>[row.id,row.df,short(row.ss),short(row.f),short(row.p)]}/></Section>}{analysis.surface&&<Surface surface={analysis.surface} unit={analysis.config.unit}/>} {analysis.diagnostics&&<Section title="Residual diagnostics"><Table columns={['Batch','Fitted','Residual']} rows={analysis.diagnostics.map((row:Row)=>({...row,id:row.batchId,revision:1}))} render={row=>[find(c,'batches',row.id)?.label||row.id,short(row.fitted),short(row.residual)]}/></Section>}<Section title="Comments and history"><div className="section-body"><RecordActions c={c} kind="analyses" row={analysis}/><Comments c={c} kind="analyses" row={analysis}/></div></Section></>;
  }
  const focused=c.initialTab==='Healing'||c.initialTab==='Confirmation';
  const title=c.initialTab==='Healing'?'Crack healing':c.initialTab==='Confirmation'?'Confirmation tests':'Test results';
  return <><Head title={title}>
    {!focused&&c.editable&&secondary('Record a test',()=>c.navigate('specimens','new'))}
    {!focused&&<button className="button primary" onClick={()=>c.navigate('doe-results')}>Design-Expert results</button>}
  </Head>
  {!focused&&<div className="research-tabs" role="group" aria-label="Result views">
    {['Results','Readiness','Datasets'].map(value=><button key={value} className={tab===value?'selected':''} aria-pressed={tab===value} onClick={()=>setTab(value)}>{{Results:'Recorded tests',Readiness:'Test schedule',Datasets:'Datasets and models'}[value]}</button>)}
  </div>}
  {tab==='Results'&&<><Section title="Results explorer" action={secondary('Download CSV',()=>c.download('/exports','castlab-results.csv'))} subtitle={new Set(observations.map(row=>row.specimenId).filter(Boolean)).size+' specimens · '+new Set(observations.map(row=>row.batchId)).size+' independently prepared batches'}><div className="filter-bar analysis-filter"><label>Response<select value={chosen} onChange={event=>{setResponse(event.target.value);setUnit('');setAge('');}}><option value="">Select response</option>{responses.map(value=><option key={value}>{value}</option>)}</select></label><label>Unit<select value={chosenUnit} onChange={event=>{setUnit(event.target.value);setAge('');}}><option value="">Select unit</option>{units.map(value=><option key={value}>{value}</option>)}</select></label><label>Age<select value={age} onChange={event=>setAge(event.target.value)}><option value="">All ages</option>{[...new Set<number>(all.filter(row=>row.name===chosen&&row.unit===chosenUnit).map(row=>row.actualAge))].sort((a,b)=>a-b).map(value=><option key={value} value={value}>{value} days</option>)}</select></label></div><details className="result-filters"><summary>Filter designs and batches</summary><div className="form-grid science-fields"><label><span>Design</span><select value={designFilter} onChange={event=>setDesignFilter(event.target.value)}><option value="">All designs</option>{c.data.designs.map((row:Row)=><option key={row.id} value={row.id}>{row.code}</option>)}</select></label><label><span>Batch</span><select value={batchFilter} onChange={event=>setBatchFilter(event.target.value)}><option value="">All batches</option>{c.data.batches.map((row:Row)=><option key={row.id} value={row.id}>{row.label}</option>)}</select></label><label><span>Material lot</span><select value={lotFilter} onChange={event=>setLotFilter(event.target.value)}><option value="">All lots</option>{c.data.lots.map((row:Row)=><option key={row.id} value={row.id}>{row.code}</option>)}</select></label><label><span>Casting date</span><input type="date" value={dateFilter} onChange={event=>setDateFilter(event.target.value)}/></label></div></details><Plot points={observations} c={c} unit={chosenUnit}/></Section>{grouped.size>0&&<Section title="Batch summaries"><Table columns={['Design','Batch','Age','Readings','Batch mean']} rows={[...grouped.values()]} render={row=>[row.designCode,row.batchLabel,row.actualAge+' d',row.count,short(row.sum/row.count)+' '+chosenUnit]}/></Section>}{observations.length>0&&<Section title="Observations"><Table columns={['Test','Design','Batch','Casting date','Age','Value']} rows={observations} render={row=>[row.name,row.designCode,row.batchLabel,formatDate(row.castDate),row.actualAge??'—',short(row.value)+' '+row.unit]} onClick={row=>c.navigate('specimens','test-'+row.id)}/></Section>}</>}
  {tab==='Readiness'&&<><Section title="DOE run coverage" subtitle="Compare each registered run with the batches actually cast.">{c.data.designs.some((row:Row)=>row.source==='DOE')?<Table columns={['Design','Source run','Scheduled batches','Completed sessions','Recorded tests']} rows={c.data.designs.filter((row:Row)=>row.source==='DOE')} render={row=>{const batches=c.data.batches.filter((batch:Row)=>batch.designId===row.id);return [row.code,row.runId||'—',batches.length,batches.filter((batch:Row)=>find(c,'sessions',batch.sessionId)?.status==='Complete').length,entries.filter(test=>test.status==='Recorded'&&batches.some((batch:Row)=>batch.id===test.batchId)).length];}} onClick={row=>c.navigate('designs',row.id)}/>:<Empty title="No registered DOE runs" text="Register a DOE source to compare planned runs with lab activity."/>}</Section><Section title="Planned versus completed" subtitle={entries.filter(row=>row.status==='Recorded').length+' of '+entries.length+' tests recorded'}>{entries.length?<Table columns={['Test','Batch','Design','Planned age','Actual age','Status','Needs attention']} rows={entries} render={row=>{const batch=find(c,'batches',row.batchId);return [row.name,batch?.label,find(c,'designs',batch?.designId)?.code,row.plannedAge??'—',row.actualAge??'—',<Chip key="s">{row.status}</Chip>,row.status==='Missed'?row.notes:row.status==='Planned'?'Reading due':row.plannedAge!=null&&row.actualAge!==row.plannedAge?'Age deviation':'—'];}} onClick={row=>c.navigate('specimens','test-'+row.id)}/>:<Empty title="No tests entered" text="Plan and log tests from a specimen or casting batch."/>}</Section></>}
  {tab==='Datasets'&&<><Section title="Frozen datasets" action={c.editable&&addButton('Freeze dataset',freeze)}>{c.data.datasets.length?<Table columns={['Dataset','Observations','Created by']} rows={c.data.datasets} render={row=>[row.name,row.rows.length,row.actor]} onClick={row=>c.navigate('analysis',row.id)}/>:<Empty title="No frozen datasets" text="Review recorded tests before freezing a dataset."/>}</Section><Section title="Saved analyses">{c.data.analyses.length?<Table columns={['Analysis','Method']} rows={c.data.analyses} render={row=>[row.name,row.method]} onClick={row=>c.navigate('analysis',row.id)}/>:<Empty title="No analyses yet" text="Open a frozen dataset to compare designs or fit a model."/>}</Section></>}
  {tab==='Healing'&&<><HealingProgress c={c}/><Section title="Calibrated crack observations" subtitle="Capture a positive-width baseline before recording follow-up measurements at the same point." action={c.editable&&<div className="inline-actions">{secondary('Image measurement proposal',suggest)}{addButton('Add observation',()=>crack())}</div>}>{c.data.cracks.length?<Table columns={['Crack','Specimen','Point','Observed','Width','Closure']} rows={c.data.cracks} render={row=>[row.name,find(c,'specimens',row.specimenId)?.label,row.point,formatDate(row.date),short(row.widthMm)+' mm',row.closure==null?'Baseline':short(row.closure)+'%']} onClick={showCrack}/>:<Empty title="No crack observations" text="Upload an original calibrated photo to its casting day before registering the measurement."/>}</Section></>}
  {tab==='Confirmation'&&<Section title="Candidate predictions" subtitle="Freeze the interval and criteria before recording results from a new batch." action={c.editable&&addButton('Freeze prediction',()=>prediction())}>{c.data.predictions.length?<Table columns={['Response','Design','Predicted','Interval','Observed','Absolute error']} rows={c.data.predictions} render={row=>[row.name,find(c,'designs',row.designId)?.code,short(row.value)+' '+row.unit,short(row.lower)+' to '+short(row.upper),short(row.observed),short(row.absoluteError)]} onClick={c.editable?row=>prediction(row):undefined}/>:<Empty title="No candidate predictions" text="Only register candidates supported by eligible modelling."/>}</Section>}</>;
}
