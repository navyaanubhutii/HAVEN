-- The scheduler sends a short-lived, single-use job ID, never a service credential.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create table public.haven_push_keys (
  id int primary key check (id=1), public_key text not null, private_key text not null
);
create table public.haven_push_devices (
  user_id uuid references auth.users on delete cascade not null,
  household_id uuid references public.households on delete cascade not null,
  device uuid not null,
  subscription jsonb not null,
  last_sent date,
  primary key (user_id,device)
);
create table public.haven_push_jobs (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now()
);
alter table public.haven_push_keys enable row level security;
alter table public.haven_push_devices enable row level security;
alter table public.haven_push_jobs enable row level security;
revoke all on public.haven_push_keys,public.haven_push_devices,public.haven_push_jobs from public,anon,authenticated;
grant select,insert on public.haven_push_keys to service_role;
grant select,insert,update,delete on public.haven_push_devices to service_role;
grant select,delete on public.haven_push_jobs to service_role;
create function public.haven_due_reminders()
returns table (user_id uuid, device uuid, subscription jsonb, local_day date)
language sql stable security invoker set search_path='' as $$
  select d.user_id,d.device,d.subscription, (now() at time zone coalesce(z.name,'UTC'))::date
  from public.haven_push_devices d
  join public.households h on h.id=d.household_id
  join public.household_memberships m on m.user_id=d.user_id and m.household_id=h.id and m.status='active'
  left join pg_catalog.pg_timezone_names z on z.name=h.timezone
  where extract(hour from now() at time zone coalesce(z.name,'UTC'))=9
    and d.last_sent is distinct from (now() at time zone coalesce(z.name,'UTC'))::date
    and exists (select 1 from public.inventory_items i where i.household_id=h.id and i.quantity>0
      and i.expiry_date between (now() at time zone coalesce(z.name,'UTC'))::date and (now() at time zone coalesce(z.name,'UTC'))::date+3)
  limit 100;
$$;
revoke all on function public.haven_due_reminders() from public,anon,authenticated;
grant execute on function public.haven_due_reminders() to service_role;
select cron.schedule('haven-expiry-reminders','5 * * * *',$job$
  delete from public.haven_push_jobs where created_at < now()-interval '10 minutes';
  with ticket as (
    insert into public.haven_push_jobs(id) select gen_random_uuid() where exists(select 1 from public.haven_push_devices) returning id
  )
  select net.http_post(url:='https://YOUR_PROJECT_REF.supabase.co/functions/v1/haven-reminders',body:=jsonb_build_object('job',id),timeout_milliseconds:=30000) from ticket;
$job$);
