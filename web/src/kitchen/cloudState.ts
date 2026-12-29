import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '../lib/supabase';
type Meta={revision:number;dirty:boolean};
type SyncStatus='local'|'syncing'|'synced'|'offline'|'conflict'|'unavailable';
function read<T>(key:string,fallback:T):T {try{const v=localStorage.getItem(key);return v===null?fallback:JSON.parse(v);}catch{return fallback;}}
function write(key:string,value:unknown){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
const syncable=new Set(['prefs','saved','recent','leftovers','cooked']);
/** Separate per-user, per-household key and revision. No guest or timer data is sent. */
export function kitchenCloudScope(key:string){
 const fields=key.split(':');
 return fields.length===4&&fields[0]==='haven-kitchen-v1'&&fields[1]&&fields[2]&&syncable.has(fields[3])?{user:fields[1],household:fields[2],kind:fields[3]}:null;
}
export function useSyncedKitchenValue<T>(key:string,initial:T){
 const scope=kitchenCloudScope(key);
 const [value,setValue]=useState<T>(()=>read(key,initial));
 const ref=useRef(value);
 const meta=useRef<Meta>(read(key+':sync',{revision:0,dirty:read(key,null)!==null}));
 const [status,setStatus]=useState<SyncStatus>(scope?'syncing':'local');
 const [trigger,setTrigger]=useState(0);
 const running=useRef(false),queued=useRef(false),mounted=useRef(true);
 const persist=(m:Meta)=>{meta.current=m;write(key+':sync',m);};
 const apply=useCallback((next:T)=>{ref.current=next;setValue(next);write(key,next);},[key]);
 const update=useCallback((change:T|((old:T)=>T))=>{
   const next=typeof change==='function'?(change as (old:T)=>T)(ref.current):change;
   apply(next);persist({...meta.current,dirty:true});setTrigger(n=>n+1);
 },[key,apply]);
 const remote=useRef<{payload:T;revision:number}|null>(null);
 const resolve=useCallback((choice:'cloud'|'device')=>{
   const r=remote.current;
   if(!r)return;
   if(choice==='cloud'){apply(r.payload);persist({revision:r.revision,dirty:false});}
   else persist({revision:r.revision,dirty:true});
   setStatus('syncing');setTrigger(n=>n+1);
 },[key,apply]);
 useEffect(()=>{mounted.current=true;const refresh=()=>setTrigger(n=>n+1);window.addEventListener('online',refresh);window.addEventListener('focus',refresh);return()=>{mounted.current=false;window.removeEventListener('online',refresh);window.removeEventListener('focus',refresh);};},[key]);
 useEffect(()=>{
   if(!scope||!supabase){if(scope)setStatus('unavailable');return;}
   const db=supabase;
   if(!navigator.onLine){setStatus('offline');return;}
   const timer=setTimeout(async()=>{
     if(running.current){queued.current=true;return;}
     running.current=true;
     try{
       if(mounted.current)setStatus('syncing');
       // RLS also verifies user identity and current household membership.
       const {data,error}=await db.from('kitchen_user_state').select('payload,revision').eq('household_id',scope.household).eq('user_id',scope.user).eq('kind',scope.kind).maybeSingle();
       if(error)throw error;
       if(!mounted.current)return;
       const r=data as {payload:T;revision:number}|null;
       remote.current=r;
       const m=meta.current, revision=r?.revision||0;
       if(m.dirty&&r&&revision!==m.revision){setStatus('conflict');return;}
       if(!m.dirty){if(r){apply(r.payload);persist({revision,dirty:false});}setStatus('synced');return;}
       const uploading=ref.current;
       const {data:saved,error:saveError}=await db.rpc('save_kitchen_state',{p_household_id:scope.household,p_kind:scope.kind,p_payload:uploading,p_expected_revision:revision});
       if(saveError){
         if(saveError.code==='40001'){queued.current=true;return;}
         throw saveError;
       }
       const stillDirty=ref.current!==uploading;
       persist({revision:Number(saved),dirty:stillDirty});
       if(stillDirty)queued.current=true;
       if(mounted.current)setStatus('synced');
     }catch{if(mounted.current)setStatus(navigator.onLine?'unavailable':'offline');}
     finally{running.current=false;if(queued.current){queued.current=false;if(mounted.current)setTrigger(n=>n+1);}}
   },250);
   return()=>clearTimeout(timer);
 },[key,trigger]);
 return [value,update,status,resolve] as const;
}
