import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const A='10000000-0000-4000-8000-000000000001',B='20000000-0000-4000-8000-000000000002';
try{
await db.exec(`create role anon; create role authenticated;create role service_role;
alter default privileges in schema public grant all on tables to anon,authenticated;
alter default privileges in schema public grant execute on functions to anon,authenticated;
create schema auth;
create table auth.users(id uuid primary key, email text,email_confirmed_at timestamptz,deleted_at timestamptz);
create table fixture(id uuid);
insert into fixture values('${A}');
create function auth.uid() returns uuid stable language sql security definer as 'select id from public.fixture';
grant usage on schema auth to authenticated;
insert into auth.users values('${A}','a@example.test',now(),null),('${B}','b@example.test',now(),null);`);
for(const file of ['schema.sql',...readdirSync('supabase/migrations').sort().filter(f=>f.endsWith('.sql')&&!f.includes('005')).map(f=>'migrations/'+f)]){
const sql=readFileSync('supabase/'+file,'utf8').replace(/CREATE EXTENSION [^;]+;/gi,'').replaceAll('uuid_generate_v4()','gen_random_uuid()');
console.log(file);await db.exec(sql);
}
const one=async sql=>(await db.query(sql)).rows[0].v;
await db.exec("grant select,insert,update,delete on public.inventory_items,public.households,public.household_memberships,public.waste_history to authenticated; set role authenticated;");
await db.exec('reset role');
for(const sig of ['save_kitchen_state(uuid,text,jsonb,integer)','commit_kitchen_cooking(uuid,uuid,jsonb)','initialize_household(text,text,text,text)','is_household_member(uuid)','is_household_owner(uuid)','get_user_household_id()','commit_inventory_operations(uuid,text,jsonb)','migrate_guest_data(uuid,text,jsonb,jsonb)']){
 assert.equal(await one(`select has_function_privilege('anon','public.${sig}','EXECUTE') v`),false);
 assert.equal(await one(`select has_function_privilege('authenticated','public.${sig}','EXECUTE') v`),true);
}
assert.equal(await one("select has_table_privilege('anon','public.kitchen_user_state','SELECT') v"),false);
assert.equal(await one("select has_table_privilege('authenticated','public.kitchen_user_state','UPDATE') v"),false);
assert.equal(await one("select has_table_privilege('authenticated','public.kitchen_cooking_operations','SELECT') v"),false);
await db.exec('set role authenticated');
const init=()=>one("select initialize_household()->'household'->>'id' as v");
const home=await init();assert.equal(await init(),home);
assert.equal(await one(`select save_kitchen_state('${home}','saved','["kitchen-idli"]'::jsonb,0) v`),1);
await assert.rejects(()=>one(`select save_kitchen_state('${home}','saved','[]'::jsonb,0) v`),/changed on another device/);
assert.equal(await one("select count(*)::int v from kitchen_user_state"),1);
await db.exec(`insert into inventory_items(household_id,name,category,quantity,unit,storage_location,purchase_date,expiry_date) values('${home}','Spinach','Vegetables',1,'pack','Fridge',current_date,current_date+2)`);
await one(`select haven_invites('send','${home}',null,'b@example.test') as v`);
await db.exec(`reset role;update fixture set id='${B}';set role authenticated;`);
const homeB=await init();assert.notEqual(homeB,home);
assert.equal(await one('select count(*)::int v from inventory_items'),0);
const invites=await one("select haven_invites() as v");assert.equal(invites.length,1);
await one(`select haven_invites('accept',null,'${invites[0].id}') as v`);
assert.equal(await one('select count(*)::int v from inventory_items'),1);
assert.equal(await one(`select role v from household_memberships where household_id='${home}' and user_id='${B}'`),'member');
assert.equal((await one("select haven_invites() as v")).length,0);
assert.equal(await one("select count(*)::int v from kitchen_user_state"),0);
assert.equal(await one(`select save_kitchen_state('${home}','prefs','{"dietary":["Vegan"]}'::jsonb,0) v`),1);
const batch=(await db.query('select id,name,quantity,unit,expiry_date::text from inventory_items')).rows[0];
const allocation={id:batch.id,name:batch.name,expected_quantity:Number(batch.quantity),unit:batch.unit,expiry_date:batch.expiry_date,quantity:0.5};
const req='30000000-0000-4000-8000-000000000003';
const commit=(entries,id=req)=>one(`select commit_kitchen_cooking('${home}','${id}','${JSON.stringify(entries)}'::jsonb) v`);
await assert.rejects(()=>commit([allocation,{...allocation,id:'ffffffff-ffff-4fff-8fff-ffffffffffff'}]),/Pantry batch changed/);
assert.equal(Number(await one('select quantity v from inventory_items')),1);
assert.equal((await commit([allocation])).deducted_batches,1);
assert.equal(Number(await one('select quantity v from inventory_items')),0.5);
assert.equal((await commit([allocation])).already_committed,true);
assert.equal(Number(await one('select quantity v from inventory_items')),0.5);
assert.equal(await one('select count(*)::int v from waste_history'),1);
await assert.rejects(()=>one(`select commit_kitchen_cooking('${homeB}','${req}','${JSON.stringify([allocation])}'::jsonb) v`),/Pantry batch changed/);
console.log('PASS: direct anon/default ACL hardening, initialization, separate homes, membership acceptance, shared inventory, member role, invitation consumed, kitchen isolation/CAS, atomic rollback, idempotent cooking');
}catch(e){console.log(e.message,e.detail,e.where,e.position);process.exitCode=1;}
await db.close();
