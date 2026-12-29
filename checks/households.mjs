import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const A='10000000-0000-4000-8000-000000000001',B='20000000-0000-4000-8000-000000000002';
try{
await db.exec(`create role anon; create role authenticated;create role service_role;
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
await db.exec("grant select,insert,update,delete on public.inventory_items,public.households,public.household_memberships to authenticated; set role authenticated;");
const init=()=>one("select initialize_household()->'household'->>'id' as v");
const home=await init();assert.equal(await init(),home);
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
console.log('PASS: initialization, separate homes, membership acceptance, shared inventory, member role, invitation consumed');
}catch(e){console.log(e.message,e.detail,e.where,e.position);process.exitCode=1;}
await db.close();
