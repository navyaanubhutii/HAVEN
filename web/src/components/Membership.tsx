import React from 'react';
import {supabase} from '../lib/supabase';

type Invitation={id:string;name:string;incoming:boolean;expires:string;recipient?:string};
type Home={household_id:string;households:{name:string};role:string};
export function Membership({home,user,owner}:{home:string;user:string;owner:boolean}){
  const [homes,setHomes]=React.useState<Home[]>([]);
  const [invites,setInvites]=React.useState<Invitation[]>([]);
  const [email,setEmail]=React.useState('');
  const [busy,setBusy]=React.useState(false);
  const [note,setNote]=React.useState('');
  async function update(action='list',id?:string){
    if(!supabase||busy)return;
    setBusy(true);setNote('');
    try {
      const {data,error}=await supabase.rpc('haven_invites',{p_home:home,p_action:action,p_invite:id||null,p_email:action==='send'?email.trim():null});
      if(error)throw error;
      setInvites(data||[]);
      if(action==='send'){setEmail('');setNote('Eligible verified accounts will see an invitation under Me. No email was sent.');}
      if(action==='accept')setNote('Membership added. Choose a household below to switch.');
      const result=await supabase.from('household_memberships').select('household_id,role,households(name)').eq('user_id',user).eq('status','active');
      if(result.error)throw result.error;
      setHomes((result.data||[]) as unknown as Home[]);
    }catch{setNote('Could not refresh memberships. Check your connection and refresh before retrying.');}
    finally{setBusy(false);}
  }
  React.useEffect(()=>{void update();},[home,user]);
  return <section className="rounded-2xl border border-emerald-600/30 p-4 space-y-3 text-sm">
    <div className="flex justify-between"><h2 className="font-bold">Your households</h2><button className="underline" disabled={busy} onClick={()=>update()}>Refresh</button></div>
    {homes.map(h=><button className="block w-full text-left p-2 bg-emerald-100 text-emerald-950 rounded-lg" key={h.household_id} disabled={busy||h.household_id===home} onClick={()=>{
      if(!confirm('Switch households? This will reload HAVEN.'))return;
      sessionStorage.setItem('haven.home.'+user,h.household_id);window.location.reload();
    }}>{h.household_id===home?'Current':'Switch to'} · {h.households?.name} ({h.role})</button>)}
    {owner && <form className="space-y-2" onSubmit={e=>{e.preventDefault();if(confirm('Invite '+email+' to view and edit shared household data?'))void update('send');}}>
      <label className="block">Invite an existing HAVEN member
        <input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="Account email" className="block w-full border dark:bg-slate-900 p-2 mt-2 rounded-lg"/>
      </label>
      <p className="text-xs">Members can view and change shared inventory, shopping lists and meal plans. In-app invitations expire after seven days.</p>
      <button className="rounded-full bg-emerald-800 text-white py-2 px-4" disabled={busy}>Create invitation</button>
    </form>}
    {invites.map(i=><div key={i.id} className="border-t pt-2 space-x-3">
      <p>{i.incoming?'Join '+i.name:'Pending invitation · '+i.recipient} · expires {new Date(i.expires).toLocaleDateString()}</p>
      {i.incoming && <button disabled={busy} className="underline" onClick={()=>update('accept',i.id)}>Accept</button>}
      <button disabled={busy} className="underline" onClick={()=>update(i.incoming?'decline':'cancel',i.id)}>{i.incoming?'Decline':'Cancel invitation'}</button>
    </div>)}
    <p role="status">{busy?'Updating…':note}</p>
  </section>;
}
