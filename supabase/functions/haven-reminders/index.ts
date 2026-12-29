import { createClient } from 'npm:@supabase/supabase-js@2.89.0';
import push from 'npm:web-push@3.6.7';

const db=createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  {auth:{persistSession:false,autoRefreshToken:false}});
const allowed=['https://haven-chi-lac.vercel.app','http://localhost:3000','http://127.0.0.1:3000'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function valid(sub:any) {
  try{
    const url=new URL(sub.endpoint);
    return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&
      ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','push.services.mozilla.com'].includes(url.hostname)
      && /^[a-zA-Z0-9_-]{87}$/.test(sub.keys.p256dh)&&/^[a-zA-Z0-9_-]{22}$/.test(sub.keys.auth);
  }catch{return false;}
}
async function keys(){
  const table=()=>db.from('haven_push_keys');
  const {data,error}=await table().select('*').eq('id',1).maybeSingle();
  if(error)throw error;
  if(data)return data;
  const pair=push.generateVAPIDKeys();
  const made=await table().insert({id:1,public_key:pair.publicKey,private_key:pair.privateKey});
  if(made.error && made.error.code!=='23505')throw made.error;
  return (await table().select('*').eq('id',1).single().throwOnError()).data;
}
Deno.serve(async req=>{
  const origin=req.headers.get('origin')||'';
  const headers={'Access-Control-Allow-Origin':allowed.includes(origin)?origin:allowed[0],
    'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',
    'Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
  const reply=(body:unknown,status=200)=>Response.json(body,{headers,status});
  if(req.method==='OPTIONS')return new Response(null,{headers});
  if(req.method!=='POST')return reply({},405);
  try{
    const raw=await req.text();
    if(raw.length>5000)return reply({},413);
    const b=JSON.parse(raw);
    if(b.job){
      if(!uuid.test(b.job))return reply({},403);
      const ticket=await db.from('haven_push_jobs').delete().eq('id',b.job)
        .gt('created_at',new Date(Date.now()-300000).toISOString()).select('id').maybeSingle();
      if(!ticket.data)return reply({},403);
      const {data}=await db.rpc('haven_due_reminders').throwOnError();
      if(!data?.length)return reply({sent:0});
      const k=await keys();
      let sent=0;
      for(let i=0;i<data.length;i+=10){
        await Promise.allSettled(data.slice(i,i+10).map(async (row:any)=>{
          if(!valid(row.subscription))return;
          const details=push.generateRequestDetails(row.subscription,null,{
            TTL:14400,vapidDetails:{subject:'https://haven-chi-lac.vercel.app',publicKey:k.public_key,privateKey:k.private_key}
          });
          const res=await fetch(details.endpoint,{method:'POST',headers:details.headers,redirect:'error',signal:AbortSignal.timeout(4500)});
          const table=db.from('haven_push_devices');
          if(res.ok){
            await table.update({last_sent:row.local_day}).eq('device',row.device).eq('user_id',row.user_id);
            sent++;
          }else if([404,410].includes(res.status)){
            await table.delete().eq('device',row.device).eq('user_id',row.user_id);
          }
        }));
      }
      return reply({sent});
    }
    const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if(!token)return reply({},401);
    const {data:{user}}=await db.auth.getUser(token);
    if(!user)return reply({},401);
    if(b.action==='key')return reply({key:(await keys()).public_key});
    if(!uuid.test(b.device))return reply({},400);
    if(b.action==='remove'){
      await db.from('haven_push_devices').delete().eq('user_id',user.id).eq('device',b.device).throwOnError();
      return reply({ok:true});
    }
    if(b.action!=='subscribe'||!uuid.test(b.home)||!valid(b.subscription))return reply({},400);
    const member=await db.from('household_memberships').select('id').eq('household_id',b.home)
      .eq('user_id',user.id).eq('status','active').maybeSingle();
    if(!member.data)return reply({},403);
    await db.from('haven_push_devices').upsert({user_id:user.id,household_id:b.home,device:b.device,
      subscription:b.subscription},{onConflict:'user_id,device'}).throwOnError();
    return reply({ok:true});
  }catch{return reply({error:'Reminder request unavailable'},400);}
});
