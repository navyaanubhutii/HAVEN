create table public.haven_invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  invited_by uuid not null references auth.users(id) on delete cascade,
  recipient uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now()+interval '7 days',
  unique(household_id,recipient)
);
alter table public.haven_invitations enable row level security;
revoke all on public.haven_invitations from public, anon, authenticated;

create function public.haven_invites(p_action text default 'list',p_home uuid default null,p_invite uuid default null,p_email text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  dest uuid;
  inv public.haven_invitations%rowtype;
begin
  if actor is null then raise exception 'Sign in required'; end if;
  if p_action='send' then
    if not public.is_household_owner(p_home) then raise exception 'Owner required'; end if;
    select id into dest from auth.users where lower(email)=lower(trim(p_email)) and email_confirmed_at is not null and deleted_at is null;
    if dest is not null and dest<>actor and not exists(select 1 from public.household_memberships where household_id=p_home and user_id=dest) then
      insert into public.haven_invitations(household_id,invited_by,recipient) values(p_home,actor,dest)
      on conflict(household_id,recipient) do update set expires_at=now()+interval '7 days',invited_by=actor;
    end if;
  elsif p_action in ('accept','decline','cancel') then
    select * into inv from public.haven_invitations where id=p_invite and expires_at>now()
      and ((p_action='cancel' and public.is_household_owner(household_id)) or (p_action in ('accept','decline') and recipient=actor))
      for update;
    if not found then raise exception 'Invitation unavailable'; end if;
    if p_action='accept' then
      perform 1 from public.household_memberships where household_id=inv.household_id and user_id=inv.invited_by and role='owner' and status='active' for update;
      if not found then raise exception 'Invitation unavailable'; end if;
      insert into public.household_memberships(household_id,user_id,role,status) values(inv.household_id,actor,'member','active');
    end if;
    delete from public.haven_invitations where id=inv.id;
  elsif p_action is distinct from 'list' then raise exception 'Unknown action'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',h.name,'incoming',i.recipient=actor,'expires',i.expires_at,
    'recipient',case when i.recipient<>actor then left(i.recipient::text,8) end))
    from public.haven_invitations i join public.households h on h.id=i.household_id
    where i.expires_at>now() and (i.recipient=actor or (i.household_id=p_home and public.is_household_owner(i.household_id)))),'[]'::jsonb);
end;
$$;
revoke all on function public.haven_invites(text,uuid,uuid,text) from public,anon;
grant execute on function public.haven_invites(text,uuid,uuid,text) to authenticated;