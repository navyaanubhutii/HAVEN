import React,{useState,useEffect} from 'react';
import {supabase} from '../lib/supabase';

const storage='haven.push.device';
type Device={device:string;user:string;home:string};
function current():Device|null{return JSON.parse(localStorage.getItem(storage)||'null');}
async function request(body:Record<string,string|PushSubscription>){
  if(!supabase)throw Error();
  const {data,error}=await supabase.functions.invoke('haven-reminders',{body});
  if(error||!data)throw Error();
  return data;
}
export async function disableExpiryPush(){
  const saved=current();
  if(!saved)return;
  const reg=await navigator.serviceWorker.getRegistration();
  const sub=await reg?.pushManager.getSubscription();
  if(sub)await sub.unsubscribe();
  await request({action:'remove',device:saved.device}).catch(()=>{});
  localStorage.removeItem(storage);
}
export function ExpiryPush({user,home}:{user:string;home:string}){
  const [key,setKey]=useState<string>();
  const [device,setDevice]=useState(current);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const supported='serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const enabled=device?.home===home&&device?.user===user;
  useEffect(()=>{
    if(!supported)return;
    request({action:'key'}).then(data=>setKey(data.key)).catch(()=>setMessage('Push is unavailable. Check your connection and reopen Me.'));
  },[supported]);
  async function toggle(){
    setBusy(true);setMessage('');
    try{
      if(device){
        await disableExpiryPush();
        setDevice(null);return;
      }
      if(!key || await Notification.requestPermission()!=='granted'){
        setMessage('Notifications are off. You can change permission in browser settings.');return;
      }
      const reg=await navigator.serviceWorker.getRegistration();
      if(!reg?.active)throw Error();
      const sub=await reg.pushManager.subscribe({applicationServerKey:key,userVisibleOnly:true});
      const next={user,home,device:crypto.randomUUID()};
      try{
        await request({action:'subscribe',home,device:next.device,subscription:sub});
        localStorage.setItem(storage,JSON.stringify(next));setDevice(next);
      }catch{await sub.unsubscribe();throw Error();}
    }catch{setMessage('Could not update reminders. Check device support and try again.');}
    finally{setBusy(false);}
  }
  return <section className="rounded-xl border p-4 space-y-2 text-sm">
    <h2 className="font-bold">Morning reminders</h2>
    <p>Receive a private reminder around 9 am in your household time zone when an item is due within three days. No product names appear on the lock screen.</p>
    {supported?<button className="font-semibold underline" disabled={busy||(!key&&!device)} onClick={toggle}>
      {busy?'Updating…':enabled?'Turn off reminders':device?'Disconnect previous household reminders':'Enable on this device'}
    </button>:<p>Use a browser with Web Push support or check the in-app reminders above.</p>}
    <p role="status">{message}</p>
  </section>;
}
