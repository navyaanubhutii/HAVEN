import React from 'react';
import type {WasteHistoryItem} from '../types';

export function summarizeHistory(events:WasteHistoryItem[], days:number, now=new Date()){
  const start=new Date(now);
  start.setHours(0,0,0,0);
  start.setDate(start.getDate()-days+1);
  const previous=new Date(start);
  previous.setDate(start.getDate()-days);
  const categories=new Map<string,number>();
  let used=0,discarded=0,priorDiscards=0,priorTotal=0;
  for(const event of events){
    const date=new Date(event.loggedAt);
    if(!Number.isFinite(+date)||date>now||date<previous) continue;
    if(date<start){
      priorTotal++;
      if(event.actionType==='wasted')priorDiscards++;
    }else if(event.actionType==='wasted'){
      discarded++;
      categories.set(event.category,(categories.get(event.category)||0)+1);
    }else used++;
  }
  return {used,discarded,priorDiscards,priorTotal,rows:[...categories].sort((a,b)=>b[1]-a[1])};
}

export function WasteTrend({events}:{events:WasteHistoryItem[]}){
  const [days,setDays]=React.useState(30);
  const {used,discarded,priorDiscards,priorTotal,rows}=summarizeHistory(events,days);
  return <section className="p-5 rounded-2xl bg-emerald-950 text-white space-y-4">
    <div className="flex justify-between items-center gap-2">
      <h2 className="font-serif text-xl">Use &amp; waste</h2>
      <select aria-label="History period" className="rounded-lg bg-white text-emerald-950 text-xs p-2" value={days} onChange={e=>setDays(+e.target.value)}>
        {[7,30,90].map(n=><option key={n} value={n}>Last {n} days</option>)}
      </select>
    </div>
    <div aria-live="polite">
      <p>{used+discarded ? used+' used · '+discarded+' discarded':'No actions recorded in this period.'}</p>
      <p className="text-xs text-emerald-100 mt-1">{priorTotal?'Previous '+days+' days: '+priorDiscards+' discards across '+priorTotal+' actions.':'No earlier records for comparison.'}</p>
    </div>
    {rows.map(([category,count])=><div key={category}>
      <div className="flex justify-between text-sm"><span>{category}</span><span>{count} discarded</span></div>
      <div className="rounded-full bg-white/15 mt-1"><div className="rounded-full bg-lime-200 h-2" style={{width:(100*count/discarded)+'%'}}/></div>
    </div>)}
    {rows[0]?.[1]>1 && <p className="text-sm">Review your {rows[0][0].toLowerCase()} stock before shopping. This category appeared in {rows[0][1]} discards.</p>}
    <p className="text-xs text-emerald-100">Counts reflect logged actions. Each bar shows a category’s share of discards by count.</p>
  </section>;
}
