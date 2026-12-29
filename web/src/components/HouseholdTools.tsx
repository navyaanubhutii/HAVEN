import React from 'react';
import type {InventoryItem,ShoppingItem} from '../types';

export function HouseholdTools({inventory,list,cloud,reload,busy}:{inventory:InventoryItem[];list:ShoppingItem[];cloud:boolean;reload:()=>void;busy:boolean}){
  const [online,setOnline]=React.useState(navigator.onLine);
  const [days,setDays]=React.useState(3);
  const [feedback,setFeedback]=React.useState('');
  React.useEffect(()=>{
    const update=()=>setOnline(navigator.onLine);
    window.addEventListener('online',update);
    window.addEventListener('offline',update);
    return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  const reminders=inventory.filter(i=>i.quantity>0&&i.daysRemaining!=null&&i.daysRemaining>=0&&i.daysRemaining<=days)
    .sort((a,b)=>a.daysRemaining!-b.daysRemaining!);
  const open=list.filter(i=>!i.isCompleted).map(i=>i.name+' · '+i.quantity+' '+i.unit).join('\n');
  async function share(){
    try{
      if(navigator.share) await navigator.share({title:'HAVEN shopping list',text:open});
      else {await navigator.clipboard.writeText(open);setFeedback('Copied open items.');}
    }catch(e){if((e as Error).name!=='AbortError')setFeedback('Select the list text and copy it manually.');}
  }
  return <section className="rounded-2xl bg-emerald-950 text-white p-4 space-y-3 text-sm mb-5">
    <h2 className="font-serif text-xl">Household check-in</h2>
    {!online && <p role="status">{cloud?'Offline. Pantry additions, shopping additions and checkmarks can wait in this tab. Other cloud actions require a connection.':'Offline. Guest changes stay on this device.'}</p>}
    {cloud && <button disabled={!online||busy} className="underline" onClick={reload}>Refresh shared household data</button>}
    <details>
      <summary className="cursor-pointer">{reminders.length} expiry reminders · {days===0?'today':'next '+days+' days'}</summary>
      <select aria-label="Reminder window" value={days} onChange={e=>setDays(+e.target.value)} className="my-3 text-slate-900 rounded-lg p-2 bg-white">
        {[0,1,3,7].map(n=><option value={n} key={n}>{n===0?'Today':'Within '+n+' days'}</option>)}
      </select>
      {reminders.map(i=><p key={i.id}>{i.name} · {i.expiryDate}{i.expirySource==='estimated'?' (estimated)':''}</p>)}
    </details>
    <details>
      <summary className="cursor-pointer">Share open shopping items</summary>
      <p className="whitespace-pre-wrap my-3">{open||'No open items.'}</p>
      {open && <button onClick={share} className="rounded-full bg-lime-100 text-emerald-950 px-4 py-2">{typeof navigator.share==='function'?'Choose recipient…':'Copy list'}</button>}
      <p role="status">{feedback}</p>
    </details>
  </section>;
}
