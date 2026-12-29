import React,{useState,useEffect,useRef} from 'react';
import {supabase} from '../lib/supabase';
import {pendingKey,readPending,clearChange,Pending,samePurchase} from '../services/pending';
import {addCloudInventoryItem} from '../services/inventoryRepository';
import {addCloudShoppingItem,fetchCloudShoppingList} from '../services/shoppingRepository';
export function PendingChanges({user,home,refresh}:{user:string;home:string;refresh:()=>Promise<void>}){
  const key=pendingKey(user,home);
  const [pending,setPending]=useState(()=>readPending(key));
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const running=useRef(false);
  const active=useRef(true);
  async function sync(){
    if(!supabase||running.current||!navigator.onLine||!readPending(key).length)return;
    running.current=true;setBusy(true);setNotice('');
    try{
      for(const op of readPending(key)){
        const {data}=await supabase.auth.getUser();
        if(!active.current||data.user?.id!==user)return;
        if(op.kind==='toggle'){
          const current=(await fetchCloudShoppingList(home)).find(x=>x.id===op.item.id);
          if(!current||!samePurchase(current,op.item))throw Error('conflict');
          if(current.isCompleted!==op.completed){
            const result=await supabase.from('shopping_list_items').update({is_completed:op.completed})
              .eq('household_id',home).eq('id',current.id).eq('name',current.name).eq('unit',current.unit)
              .eq('quantity',current.quantity).eq('is_completed',current.isCompleted).select('id').single();
            if(result.error)throw Error('conflict');
          }
        }else{
          const result=await supabase.from(op.kind==='shop'?'shopping_list_items':'inventory_items')
            .select('id').eq('household_id',home).eq('created_by',user).eq('id',op.id).maybeSingle();
          if(result.error)throw result.error;
          if(!result.data){
            if(op.kind==='pantry')await addCloudInventoryItem({householdId:home,userId:user,item:op.item,requestId:op.id});
            else await addCloudShoppingItem({householdId:home,userId:user,item:op.item,requestId:op.id});
          }
        }
        clearChange(key,op.id);
      }
    }catch(e){
      setNotice(e instanceof Error&&e.message==='conflict'?'A shared item changed or was removed. Review the list, discard the conflicting edit and reapply it if needed.':'Unable to sync. Check your connection and try again.');
    }finally{
      if(active.current){await refresh();setBusy(false);}
      running.current=false;
    }
  }
  useEffect(()=>{
    active.current=true;
    const update=()=>setPending(readPending(key));
    const online=()=>void sync();
    window.addEventListener('haven-pending',update);window.addEventListener('online',online);
    online();
    return ()=>{active.current=false;window.removeEventListener('haven-pending',update);window.removeEventListener('online',online);};
  },[key]);
  if(!pending.length)return null;
  return <aside className="p-4 bg-amber-100 text-amber-950 mx-auto w-full max-w-xl rounded-xl text-sm">
    <p role="status">{busy?'Syncing…':notice||'Waiting to sync. Keep this tab open until connected.'}</p>
    {pending.map(op=><div className="flex justify-between gap-2 py-1" key={op.id}>
      <span>{op.kind==='toggle'?(op.completed?'Check':'Uncheck'):op.kind==='shop'?'Add to shopping':'Add to pantry'} · {op.item.name} · {op.item.quantity} {op.item.unit}</span>
      <button disabled={busy} className="underline" onClick={()=>{if(confirm('Discard this unsynced edit?')){clearChange(key,op.id);setNotice('');}}}>Discard</button>
    </div>)}
    <button disabled={busy} className="font-bold underline" onClick={()=>void sync()}>Sync now</button>
  </aside>;
}
