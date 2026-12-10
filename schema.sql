-- RepairAbility on Supabase: database schema, sign-up rules and row-level security.
-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again; it replaces the functions and policies.

create extension if not exists pgcrypto;

-- One table holds every record (jobs, users, orgs, ...) as a JSON document.
create table if not exists public.docs (
  path        text primary key,            -- 'jobs/abc123'
  coll        text not null,               -- 'jobs', 'users', 'orgs', 'blobs', 'meta' ...
  id          text not null,               -- 'abc123'
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);
create index if not exists docs_coll_idx on public.docs (coll);
create index if not exists docs_users_email_idx on public.docs (lower(data->>'email')) where coll = 'users';
create index if not exists docs_jobs_agent_idx on public.docs ((data->>'agent')) where coll = 'jobs';

create or replace function public.docs_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists docs_touch on public.docs;
create trigger docs_touch before insert or update on public.docs
  for each row execute function public.docs_touch();

-- ---------------------------------------------------------------------------
-- Who is the signed-in person? Looked up from the 'users' records by email.
-- SECURITY DEFINER so the lookup itself is not blocked by row-level security.
-- ---------------------------------------------------------------------------
create or replace function public.ra_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select data from public.docs
  where coll = 'users'
    and lower(data->>'email') = lower(coalesce(auth.jwt()->>'email',''))
    and data->>'status' = 'Active'
  limit 1
$$;
create or replace function public.ra_is_active() returns boolean language sql stable as $$ select public.ra_me() is not null $$;
create or replace function public.ra_is_admin()  returns boolean language sql stable as $$ select coalesce(public.ra_me()->>'role' = 'SYSADMIN', false) $$;
create or replace function public.ra_is_agent()  returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.docs o where o.coll = 'orgs' and o.id = (public.ra_me()->>'org') and o.data->>'orgType' = 'Servicer') $$;
create or replace function public.ra_my_org()    returns text    language sql stable as $$ select public.ra_me()->>'org' $$;
create or replace function public.ra_is_sysuser() returns boolean language sql stable security definer set search_path = public as $$ select coalesce(public.ra_me()->>'role' <> 'SYSADMIN', false) and not public.ra_is_agent() $$;
create or replace function public.ra_my_id()     returns text    language sql stable as $$ select public.ra_me()->>'id' $$;
revoke all on function public.ra_me() from public, anon;
grant execute on function public.ra_me(), public.ra_is_active(), public.ra_is_admin(), public.ra_is_agent(), public.ra_my_id(), public.ra_my_org(), public.ra_is_sysuser() to authenticated;

-- ---------------------------------------------------------------------------
-- Sign-up rules. The first account ever created becomes the SYSADMIN.
-- Everyone after that can only create an account if an administrator has
-- already added a person with that email address.
-- ---------------------------------------------------------------------------
create or replace function public.ra_before_signup() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare em text := lower(coalesce(new.email,'')); has_admin boolean; nm text;
begin
  perform pg_advisory_xact_lock(7770001);
  select exists (select 1 from public.docs where coll = 'users' and data->>'role' = 'SYSADMIN') into has_admin;
  nm := coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(em,'@',1));
  if not has_admin then
    if exists (select 1 from public.docs where coll = 'users' and lower(data->>'email') = em) then
      update public.docs set data = data || '{"role":"SYSADMIN","status":"Active"}'::jsonb
        where coll = 'users' and lower(data->>'email') = em;
    else
      insert into public.docs (path, coll, id, data)
      select 'users/'||x, 'users', x, jsonb_build_object('id', x, 'name', nm, 'email', em, 'phone', '',
             'role','SYSADMIN','status','Active','org','')
      from (select 'u'||substr(encode(gen_random_bytes(8),'hex'),1,10) as x) s;
    end if;
  elsif not exists (select 1 from public.docs where coll = 'users' and lower(data->>'email') = em and data->>'status' = 'Active') then
    raise exception 'No active person with the email address % has been set up. Ask an administrator to add you first.', em using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists ra_before_signup on auth.users;
create trigger ra_before_signup before insert on auth.users
  for each row execute function public.ra_before_signup();

-- ---------------------------------------------------------------------------
-- Row-level security
--   SYSADMIN : everything.
--   Service agent : sees and updates only jobs assigned to them; cannot change
--                   the locked job fields, the assignment or the organisation.
--   System users : see only jobs of their own organisation (none if no organisation).
--   Other people : read everything except as below; create and edit jobs; cannot
--                  delete jobs, change the organisation of a job, or touch
--                  people / organisations / setup data.
-- ---------------------------------------------------------------------------
create or replace function public.ra_job_visible(j jsonb) returns boolean language sql stable as $$
  select case when public.ra_is_admin() then true
              when public.ra_is_agent() then
                j->>'agent' = public.ra_my_id()
                or (coalesce(public.ra_my_org(),'') <> '' and (
                      j->>'sorg' = public.ra_my_org()
                      or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(j->'visits')='array' then j->'visits' else '[]'::jsonb end) v where v->>'sorg' = public.ra_my_org())))
              when public.ra_is_sysuser() then coalesce(public.ra_my_org(),'') <> '' and j->>'org' = public.ra_my_org()
              else public.ra_is_active() end $$;
grant execute on function public.ra_job_visible(jsonb) to authenticated;

alter table public.docs enable row level security;
alter table public.docs force row level security;
revoke all on public.docs from anon;
grant select, insert, update, delete on public.docs to authenticated;

drop policy if exists docs_select on public.docs;
create policy docs_select on public.docs for select to authenticated using (
  public.ra_is_admin()
  or (public.ra_is_active() and (coll <> 'jobs' or public.ra_job_visible(data)))
);

drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert to authenticated with check (
  public.ra_is_admin()
  or (public.ra_is_active() and (
        coll in ('blobs','meta')
        or (coll = 'jobs' and public.ra_job_visible(data)
            and (not public.ra_is_agent() or exists (select 1 from public.docs d where d.coll = 'jobs' and d.id = docs.id)))))
);

drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update to authenticated
using (
  public.ra_is_admin()
  or (public.ra_is_active() and (
        coll in ('blobs','meta')
        or (coll = 'jobs' and public.ra_job_visible(data))))
)
with check (
  public.ra_is_admin()
  or (public.ra_is_active() and (
        coll in ('blobs','meta')
        or (coll = 'jobs' and public.ra_job_visible(data))))
);

drop policy if exists docs_delete on public.docs;
create policy docs_delete on public.docs for delete to authenticated using (public.ra_is_admin());

-- Field-level rules for non-administrators editing a job.
create or replace function public.ra_guard_jobs() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; locked text[] := array['title','jobType','addr1','addr2','town','county','postcode',
                                       'priority','minutes','jobPrice','custName','custEmail','custPhone','org'];
begin
  if new.coll <> 'jobs' or public.ra_is_admin() then return new; end if;
  if tg_op = 'UPDATE' then
    if coalesce(new.data->>'org','') is distinct from coalesce(old.data->>'org','') then
      raise exception 'Only a system administrator can change the organisation of a job' using errcode = '42501';
    end if;
    if public.ra_is_agent() then
      foreach k in array locked loop
        if coalesce(new.data->k,'null'::jsonb) is distinct from coalesce(old.data->k,'null'::jsonb) then
          raise exception 'Service agents cannot change %', k using errcode = '42501';
        end if;
      end loop;
      -- booking fields: a servicer may only book to its own organisation or release the booking
      if coalesce(new.data->>'sorg','') is distinct from coalesce(old.data->>'sorg','')
         and coalesce(new.data->>'sorg','') not in ('', coalesce(public.ra_my_org(),'-')) then
        raise exception 'Service agents can only book jobs to their own organisation' using errcode = '42501';
      end if;
      if coalesce(new.data->>'agent','') is distinct from coalesce(old.data->>'agent','')
         and coalesce(new.data->>'agent','') <> '' then
        raise exception 'Service agents cannot change agent' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ra_guard_jobs on public.docs;
create trigger ra_guard_jobs before insert or update on public.docs
  for each row execute function public.ra_guard_jobs();

-- Only administrators may write people / organisations / setup data (covered above:
-- non-admins cannot insert, update or delete outside jobs, blobs and meta).

-- ---------------------------------------------------------------------------
-- Live updates between users
-- ---------------------------------------------------------------------------
alter table public.docs replica identity full;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'docs') then
    alter publication supabase_realtime add table public.docs;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Job numbers allocated by the database (used by the app and by the API below).
-- The counter lives in the 'meta/app' record as jobSeq; it can never go backwards.
-- ---------------------------------------------------------------------------
create or replace function public.ra_next_job_number() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.role() <> 'service_role' and not public.ra_is_active() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.docs (path, coll, id, data)
  values ('meta/app', 'meta', 'app', jsonb_build_object('jobSeq', 1560))
  on conflict (path) do update
    set data = jsonb_set(docs.data, '{jobSeq}', to_jsonb(coalesce((docs.data->>'jobSeq')::int, 1559) + 1))
  returning (data->>'jobSeq')::int into n;
  return n;
end $$;
revoke all on function public.ra_next_job_number() from public, anon;
grant execute on function public.ra_next_job_number() to authenticated, service_role;

create or replace function public.ra_meta_seq_guard() returns trigger
language plpgsql as $$
begin
  if new.path = 'meta/app' and tg_op = 'UPDATE' and (old.data ? 'jobSeq') then
    new.data := jsonb_set(new.data, '{jobSeq}',
      to_jsonb(greatest(coalesce((new.data->>'jobSeq')::int, 0), (old.data->>'jobSeq')::int)));
  end if;
  return new;
end $$;
drop trigger if exists ra_meta_seq_guard on public.docs;
create trigger ra_meta_seq_guard before update on public.docs
  for each row execute function public.ra_meta_seq_guard();

create unique index if not exists docs_job_number_uq on public.docs ((data->>'number')) where coll = 'jobs';
create index if not exists docs_jobs_extref_idx on public.docs ((data->>'org'), (data->>'extRef')) where coll = 'jobs';

-- ---------------------------------------------------------------------------
-- API keys for outside systems. Only a hash of each key is stored.
-- Create one (as a database admin, in the SQL editor):
--   select * from public.ra_create_api_key('CRM system');
-- The key is shown once. To switch one off:
--   update public.ra_api_keys set active = false where name = 'CRM system';
-- ---------------------------------------------------------------------------
create table if not exists public.ra_api_keys (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  key_hash    text not null unique,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  last_used   timestamptz
);
alter table public.ra_api_keys enable row level security;
alter table public.ra_api_keys force row level security;
revoke all on public.ra_api_keys from public, anon, authenticated;

create or replace function public.ra_create_api_key(p_name text) returns table (api_key text, name text)
language plpgsql security definer set search_path = public, extensions as $$
declare k text := 'ra_' || encode(gen_random_bytes(24), 'hex');
begin
  insert into public.ra_api_keys (name, key_hash) values (p_name, encode(digest(k, 'sha256'), 'hex'));
  return query select k, p_name;
end $$;
revoke all on function public.ra_create_api_key(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Create a job from an outside system. Called by the create-job Edge Function
-- (service role only). Errors use codes: RA401 bad key, RA422 bad data.
-- A repeat of the same extRef for the same organisation returns the existing job.
-- ---------------------------------------------------------------------------
create or replace function public.ra_api_create_job(p jsonb, p_key text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  kid uuid; kname text; org jsonb; jt jsonb; pri text; jid text; num integer; j jsonb; pc text;
  ext text := btrim(coalesce(p->>'extRef','')); ttl text := btrim(coalesce(p->>'title',''));
  cn text := btrim(coalesce(p->>'custName','')); a1 text := btrim(coalesce(p->>'addr1',''));
  lim numeric; basis text := ''; al text; mins numeric; em text := btrim(coalesce(p->>'custEmail',''));
  ex jsonb; f text;
  mf text := btrim(coalesce(p->>'manufacturer','')); md text := btrim(coalesce(p->>'model',''));
  sn text := btrim(coalesce(p->>'serialNumber','')); mfr jsonb; mdl jsonb; mfid text := ''; mdid text := ''; unl boolean;
begin
  select id, name into kid, kname from public.ra_api_keys
   where active and key_hash = encode(digest(coalesce(p_key,''), 'sha256'), 'hex');
  if kid is null then raise exception 'Invalid or missing API key' using errcode = 'RA401'; end if;
  update public.ra_api_keys set last_used = now() where id = kid;

  if jsonb_typeof(p) is distinct from 'object' then raise exception 'The body must be a JSON object' using errcode = 'RA422'; end if;
  foreach f in array array['title','custName','addr1','postcode','manufacturer','model'] loop
    if btrim(coalesce(p->>f,'')) = '' then raise exception '% is required', f using errcode = 'RA422'; end if;
  end loop;
  if coalesce(p->>'org','') = '' and coalesce(p->>'orgName','') = '' then
    raise exception 'org (organisation id) or orgName is required' using errcode = 'RA422'; end if;
  if coalesce(p->>'jobType','') = '' and coalesce(p->>'jobTypeName','') = '' then
    raise exception 'jobType (job type id) or jobTypeName is required' using errcode = 'RA422'; end if;
  if length(ttl) > 200 or length(cn) > 200 or length(a1) > 200 or length(ext) > 100
     or length(mf) > 200 or length(md) > 200 or length(sn) > 100
     or length(coalesce(p->>'notes','')) > 4000 then
    raise exception 'A field is too long' using errcode = 'RA422'; end if;
  if em <> '' and em !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'custEmail is not a valid email address' using errcode = 'RA422'; end if;

  select data into org from public.docs where coll = 'orgs'
    and data->>'orgType' = 'Customer' and data->>'status' = 'Active'
    and ((coalesce(p->>'org','') <> '' and data->>'id' = p->>'org')
      or (coalesce(p->>'org','') = '' and lower(data->>'name') = lower(btrim(p->>'orgName')))) limit 1;
  if org is null then raise exception 'No active customer organisation matches' using errcode = 'RA422'; end if;

  select data into jt from public.docs where coll = 'jobTypes'
    and ((coalesce(p->>'jobType','') <> '' and data->>'id' = p->>'jobType')
      or (coalesce(p->>'jobType','') = '' and lower(data->>'name') = lower(btrim(p->>'jobTypeName')))) limit 1;
  if jt is null then raise exception 'No job type matches' using errcode = 'RA422'; end if;

  pc := upper(regexp_replace(p->>'postcode', '\s+', '', 'g'));
  if pc !~ '^(GIR0AA|[A-PR-UWYZ]([0-9]{1,2}|([A-HK-Y][0-9]([0-9ABEHMNPRV-Y])?)|[0-9][A-HJKPS-UW])[0-9][ABD-HJLNP-UW-Z]{2})$' then
    raise exception 'postcode is not a valid UK postcode' using errcode = 'RA422'; end if;
  pc := left(pc, length(pc) - 3) || ' ' || right(pc, 3);

  -- Same extRef for the same organisation: return the job already created.
  if ext <> '' then
    select data into ex from public.docs where coll = 'jobs' and data->>'org' = org->>'id' and data->>'extRef' = ext limit 1;
    if ex is not null then
      return jsonb_build_object('id', ex->>'id', 'number', (ex->>'number')::int, 'duplicate', true);
    end if;
  end if;

  -- Appliance: match the manufacturer and model to the Manufacturers and Models lists (case-insensitive).
  -- When there is no match the typed text is kept on the job and the caller is told to raise the notification email.
  select data into mfr from public.docs where coll = 'manufacturers' and lower(btrim(data->>'name')) = lower(mf) limit 1;
  if mfr is not null then
    mfid := mfr->>'id';
    select data into mdl from public.docs where coll = 'models' and data->>'manufacturer' = mfid
       and lower(btrim(data->>'modelId')) = lower(md) limit 1;
    if mdl is not null then mdid := mdl->>'id'; end if;
  end if;
  unl := (mdid = '');

  mins := coalesce(nullif(p->>'minutes','')::numeric, nullif(jt->>'minutes','')::numeric);
  num := public.ra_next_job_number();
  jid := 'x' || substr(encode(gen_random_bytes(8), 'hex'), 1, 10);
  j := jsonb_build_object(
    'id', jid, 'number', num, 'title', ttl, 'extRef', ext, 'status', 'New',
    'org', org->>'id', 'jobType', jt->>'id', 'sorg', '', 'agent', '', 'date', '', 'bookingWindow', '',
    'minutes', to_jsonb(mins),
    'custName', cn, 'custEmail', em, 'custPhone', btrim(coalesce(p->>'custPhone','')),
    'addr1', a1, 'addr2', btrim(coalesce(p->>'addr2','')), 'town', btrim(coalesce(p->>'town','')),
    'county', btrim(coalesce(p->>'county','')), 'postcode', pc,
    'notes', coalesce(p->>'notes',''), 'jobPrice', null,
    'created', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'events', '[]'::jsonb,
    'visits', '[]'::jsonb, 'log', jsonb_build_array(jsonb_build_object('id', 'l' || substr(encode(gen_random_bytes(6), 'hex'), 1, 10),
      'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'by', 'api',
      'byName', 'API (' || kname || ')', 'kind', 'created', 'text', 'Job created through the API')));
  j := j || jsonb_build_object('applMfr', mfid, 'applModel', mdid,
      'applMfrText', case when mfr is null then mf else '' end, 'applModelText', case when unl then md else '' end,
      'serial', sn, 'applMail', case when unl then lower(coalesce(mfr->>'name', mf) || '|' || md) else '' end);
  insert into public.docs (path, coll, id, data) values ('jobs/' || jid, 'jobs', jid, j);
  return jsonb_build_object('id', jid, 'number', num, 'duplicate', false, 'unlisted', unl,
    'manufacturer', coalesce(mfr->>'name', mf), 'model', md, 'serial', sn, 'title', ttl, 'org', org->>'name');
end $$;
revoke all on function public.ra_api_create_job(jsonb, text) from public, anon, authenticated;
grant execute on function public.ra_api_create_job(jsonb, text) to service_role;

-- A new job cannot be inserted without a manufacturer and a model (chosen from the lists or typed in).
-- Rows that already exist are left alone so older jobs can still be updated.
create or replace function public.ra_jobs_require_appliance() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.coll = 'jobs' and not exists (select 1 from public.docs d where d.path = new.path) then
    if not ((coalesce(nullif(btrim(new.data->>'applMfr'), ''), nullif(btrim(new.data->>'applMfrText'), '')) is not null)
        and (coalesce(nullif(btrim(new.data->>'applModel'), ''), nullif(btrim(new.data->>'applModelText'), '')) is not null)) then
      raise exception 'A job needs a manufacturer and a model' using errcode = 'RA422';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ra_jobs_require_appliance on public.docs;
create trigger ra_jobs_require_appliance before insert on public.docs
  for each row execute function public.ra_jobs_require_appliance();


-- ---------------------------------------------------------------------------
-- Sign-ups are closed once a SYSADMIN exists. Only the very first account (which
-- becomes the SYSADMIN) can be created through the sign-up screen. After that an
-- administrator creates accounts from the person form (Edge Function
-- set-user-password -> ra_admin_set_password), so no confirmation emails are needed.
-- ---------------------------------------------------------------------------
create or replace function public.ra_signup_open() returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.docs where coll = 'users' and data->>'role' = 'SYSADMIN')
$$;
grant execute on function public.ra_signup_open() to anon, authenticated;

create or replace function public.ra_before_signup() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare em text := lower(coalesce(new.email,'')); has_admin boolean; nm text;
begin
  perform pg_advisory_xact_lock(7770001);
  select exists (select 1 from public.docs where coll = 'users' and data->>'role' = 'SYSADMIN') into has_admin;
  nm := coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(em,'@',1));
  if not has_admin then
    if exists (select 1 from public.docs where coll = 'users' and lower(data->>'email') = em) then
      update public.docs set data = data || '{"role":"SYSADMIN","status":"Active"}'::jsonb
        where coll = 'users' and lower(data->>'email') = em;
    else
      insert into public.docs (path, coll, id, data)
      select 'users/'||x, 'users', x, jsonb_build_object('id', x, 'name', nm, 'email', em, 'phone', '',
             'role','SYSADMIN','status','Active','org','')
      from (select 'u'||substr(encode(gen_random_bytes(8),'hex'),1,10) as x) s;
    end if;
  elsif coalesce(current_setting('ra.allow_signup', true), '') <> '1' then
    raise exception 'Sign-ups are closed. Ask an administrator to create your account.' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.ra_admin_set_password(p_email text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare em text := lower(btrim(coalesce(p_email,''))); uid uuid;
begin
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address' using errcode = 'RA422'; end if;
  if length(coalesce(p_password,'')) < 10 or length(p_password) > 72 then
    raise exception 'The password must be between 10 and 72 characters' using errcode = 'RA422'; end if;
  select id into uid from auth.users where lower(email) = em;
  if uid is not null then
    update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')),
           email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = uid;
    return jsonb_build_object('created', false);
  end if;
  perform set_config('ra.allow_signup', '1', true);
  uid := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
      reauthentication_token, phone_change, phone_change_token)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em,
      crypt(p_password, gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}',
      jsonb_build_object('name', coalesce((select data->>'name' from public.docs where coll = 'users' and lower(data->>'email') = em limit 1), split_part(em,'@',1))),
      now(), now(), '', '', '', '', '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (uid::text, uid, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true, 'phone_verified', false),
      'email', now(), now(), now());
  return jsonb_build_object('created', true);
end $$;
revoke all on function public.ra_admin_set_password(text, text) from public, anon, authenticated;
grant execute on function public.ra_admin_set_password(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Photo storage. Photos live as files in a private Storage bucket ("photos"),
-- one object per image, named by its content hash. Only active people can read
-- or add photos; only administrators can delete them.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('photos', 'photos', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists ra_photos_read on storage.objects;
create policy ra_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.ra_is_active());
drop policy if exists ra_photos_add on storage.objects;
create policy ra_photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.ra_is_active());
drop policy if exists ra_photos_del on storage.objects;
create policy ra_photos_del on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.ra_is_admin());

-- Person type and job history removed; job events replace history
update public.docs set data = data - 'personType' where coll='users' and data ? 'personType';
update public.docs set data = data - 'history' where coll='jobs' and data ? 'history';

-- ---------------------------------------------------------------------------
-- Booking options handed out by the get-bookings Edge Function. Each option has
-- its own unique key; confirm-booking uses the key to book the job. Service role only.
-- ---------------------------------------------------------------------------
create table if not exists public.ra_booking_options (
  key        text primary key,
  job_id     text not null,
  sorg       text not null,
  book_date   text not null default '',
  book_window text not null default '',
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists ra_booking_options_job_idx on public.ra_booking_options (job_id);
alter table public.ra_booking_options enable row level security;
revoke all on public.ra_booking_options from public, anon, authenticated;

-- Is this an active API key? (Same keys as create-job.) Marks it as used.
create or replace function public.ra_api_check_key(p_key text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare kid uuid;
begin
  select id into kid from public.ra_api_keys
   where active and key_hash = encode(digest(coalesce(p_key,''), 'sha256'), 'hex');
  if kid is null then return false; end if;
  update public.ra_api_keys set last_used = now() where id = kid;
  return true;
end $$;
revoke all on function public.ra_api_check_key(text) from public, anon, authenticated;
grant execute on function public.ra_api_check_key(text) to service_role;


-- Stored-file clean-up: which of the given stored-file ids no record refers to any more.
-- Used by the purge-blobs Edge Function (service role only).
create or replace function public.ra_blob_unused(ids text[]) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(i), '{}'::text[])
  from unnest(ids) as i
  where i ~ '^[a-z0-9]{3,64}$'
    and not exists (
      select 1 from public.docs d
      where d.coll <> 'blobs' and position('"blob:' || i || '"' in d.data::text) > 0
    );
$$;
revoke all on function public.ra_blob_unused(text[]) from public, anon, authenticated;
grant execute on function public.ra_blob_unused(text[]) to service_role;

-- ===== Performance at scale (tens of thousands of jobs) =====
-- Resolve the signed-in user once per query instead of once per row.
create index if not exists docs_users_email_idx on public.docs (lower(data->>'email')) where coll='users';

create or replace function public.ra_job_vis(j jsonb, me jsonb, agent boolean)
returns boolean language sql immutable as $$
  select case
    when me is null then false
    when me->>'role' = 'SYSADMIN' then true
    when agent then
      j->>'agent' = me->>'id'
      or (coalesce(me->>'org','') <> '' and (
            j->>'sorg' = me->>'org'
            or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(j->'visits')='array' then j->'visits' else '[]'::jsonb end) v where v->>'sorg' = me->>'org')))
    else coalesce(me->>'org','') <> '' and j->>'org' = me->>'org'
  end $$;

drop policy if exists docs_select on public.docs;
create policy docs_select on public.docs for select using (
  (select public.ra_is_admin())
  or ((select public.ra_is_active())
      and (coll <> 'jobs' or public.ra_job_vis(data, (select public.ra_me()), (select public.ra_is_agent())))));

drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update using (
  (select public.ra_is_admin())
  or ((select public.ra_is_active())
      and (coll = any (array['blobs','meta'])
           or (coll = 'jobs' and public.ra_job_vis(data, (select public.ra_me()), (select public.ra_is_agent()))))));

-- ===== Saved filter profiles (stored on the user record as data.filterProfiles) =====
-- Non-admins may write only the filterProfiles of their OWN user record; any other change is ignored.
create or replace function public.ra_guard_users() returns trigger language plpgsql as $$
declare old_data jsonb;
begin
  if new.coll <> 'users' or current_user <> 'authenticated' or public.ra_is_admin() then return new; end if;
  if tg_op = 'UPDATE' then old_data := old.data;
  else select d.data into old_data from public.docs d where d.path = new.path; end if;
  if old_data is null then return new; end if;
  new.data := (old_data - 'filterProfiles') || case when new.data ? 'filterProfiles' then jsonb_build_object('filterProfiles', new.data->'filterProfiles') else '{}'::jsonb end;
  return new;
end $$;

drop trigger if exists ra_guard_users on public.docs;
create trigger ra_guard_users before insert or update on public.docs
  for each row execute function public.ra_guard_users();

drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert with check (
  (select public.ra_is_admin())
  or ((select public.ra_is_active())
      and ((coll = any (array['blobs','meta']))
           or (coll = 'users' and id = (select public.ra_my_id()))
           or (coll = 'jobs' and public.ra_job_visible(data)
               and ((not public.ra_is_agent())
                    or exists (select 1 from public.docs d where d.coll = 'jobs' and d.id = docs.id))))));

drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update using (
  (select public.ra_is_admin())
  or ((select public.ra_is_active())
      and (coll = any (array['blobs','meta'])
           or (coll = 'users' and id = (select public.ra_my_id()))
           or (coll = 'jobs' and public.ra_job_vis(data, (select public.ra_me()), (select public.ra_is_agent()))))));

-- ===== Fix: "infinite recursion detected in policy for relation docs" on upserts =====
-- The insert policy must not query docs directly; use a security-definer helper instead.
-- ra_guard_users also made security definer and keyed on the JWT role.
create or replace function public.ra_doc_exists(p_coll text, p_id text) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.docs d where d.coll = p_coll and d.id = p_id) $$;

create or replace function public.ra_guard_users() returns trigger language plpgsql security definer set search_path = public as $$
declare old_data jsonb;
begin
  if new.coll <> 'users' or coalesce(auth.role(),'') <> 'authenticated' or public.ra_is_admin() then return new; end if;
  if tg_op = 'UPDATE' then old_data := old.data;
  else select d.data into old_data from public.docs d where d.path = new.path; end if;
  if old_data is null then return new; end if;
  new.data := (old_data - 'filterProfiles') || case when new.data ? 'filterProfiles' then jsonb_build_object('filterProfiles', new.data->'filterProfiles') else '{}'::jsonb end;
  return new;
end $$;

drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert with check (
  (select public.ra_is_admin())
  or ((select public.ra_is_active())
      and ((coll = any (array['blobs','meta']))
           or (coll = 'users' and id = (select public.ra_my_id()))
           or (coll = 'jobs' and public.ra_job_vis(data, (select public.ra_me()), (select public.ra_is_agent()))
               and ((not (select public.ra_is_agent())) or public.ra_doc_exists('jobs', id))))));

-- ===== Chat with Repairability =====
-- chats: one doc per conversation {userId, org, orgName, userName, subject, jobId, status, assignee, assigneeName, created}
-- chatMsgs: one doc per message {chat, cu (conversation owner user id), by, side 'user'|'ra', text, at}  (append-only)
-- Administrators (Repairability staff) see and answer every conversation; everyone else only their own.
drop policy if exists docs_select on public.docs;
create policy docs_select on public.docs for select using (
  (select public.ra_is_admin())
  or ((select public.ra_is_active())
      and (case coll
             when 'jobs' then public.ra_job_vis(data, (select public.ra_me()), (select public.ra_is_agent()))
             when 'chats' then data->>'userId' = (select public.ra_my_id())
             when 'chatMsgs' then data->>'cu' = (select public.ra_my_id())
             else true end)));

drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert with check (
  (select public.ra_is_admin())
  or ((select public.ra_is_active())
      and ((coll = any (array['blobs','meta']))
           or (coll = 'users' and id = (select public.ra_my_id()))
           or (coll = 'chats' and data->>'userId' = (select public.ra_my_id()))
           or (coll = 'chatMsgs' and data->>'cu' = (select public.ra_my_id()) and data->>'by' = (select public.ra_my_id()) and data->>'side' = 'user')
           or (coll = 'jobs' and public.ra_job_vis(data, (select public.ra_me()), (select public.ra_is_agent()))
               and ((not (select public.ra_is_agent())) or public.ra_doc_exists('jobs', id))))));

drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update using (
  (select public.ra_is_admin())
  or ((select public.ra_is_active())
      and (coll = any (array['blobs','meta'])
           or (coll = 'users' and id = (select public.ra_my_id()))
           or (coll = 'chats' and data->>'userId' = (select public.ra_my_id()))
           or (coll = 'jobs' and public.ra_job_vis(data, (select public.ra_me()), (select public.ra_is_agent()))))));

-- Only administrators may assign a conversation: non-admin writes keep the stored assignee.
create or replace function public.ra_guard_chats() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.coll <> 'chats' or coalesce(auth.role(),'') <> 'authenticated' or public.ra_is_admin() then return new; end if;
  if tg_op = 'UPDATE' then
    new.data := new.data || jsonb_build_object('assignee', coalesce(old.data->'assignee', '""'::jsonb), 'assigneeName', coalesce(old.data->'assigneeName', '""'::jsonb));
  else
    new.data := new.data || '{"assignee":"","assigneeName":""}'::jsonb;
  end if;
  return new;
end $$;
drop trigger if exists ra_guard_chats on public.docs;
create trigger ra_guard_chats before insert or update on public.docs for each row execute function public.ra_guard_chats();


-- Job history: jobs created through the API start with a log entry (shown on the job's History tab to
-- system administrators). The app adds the other entries itself on every save. confirm-booking uses this
-- to name the API key in the entries it writes.
create or replace function public.ra_api_key_name(p_key text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare kid uuid; kn text;
begin
  select id, name into kid, kn from public.ra_api_keys
   where active and key_hash = encode(digest(coalesce(p_key,''), 'sha256'), 'hex');
  if kid is null then return null; end if;
  update public.ra_api_keys set last_used = now() where id = kid;
  return kn;
end $$;
revoke all on function public.ra_api_key_name(text) from public, anon, authenticated;
grant execute on function public.ra_api_key_name(text) to service_role;

-- One device at a time: the token of the newest sign-in for each user. Older sessions see a different token and sign themselves out.
create table if not exists public.ra_sessions(user_id uuid primary key references auth.users(id) on delete cascade, token text not null, updated_at timestamptz not null default now());
alter table public.ra_sessions enable row level security;
drop policy if exists ra_sessions_sel on public.ra_sessions; create policy ra_sessions_sel on public.ra_sessions for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists ra_sessions_ins on public.ra_sessions; create policy ra_sessions_ins on public.ra_sessions for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists ra_sessions_upd on public.ra_sessions; create policy ra_sessions_upd on public.ra_sessions for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Models grid: one page of models (with the total that match) so the screen does not wait for the whole list.
create or replace function public.ra_models_page(p_q text default '', p_mfr text default '', p_cat text default '', p_sub text default '', p_inst text default '', p_off int default 0, p_lim int default 50)
returns table(total bigint, id text, mname text, data jsonb)
language sql stable security invoker set search_path = public as $$
  with w as (select lower(x) as x from unnest(regexp_split_to_array(trim(coalesce(p_q,'')), '\s+')) x where x <> ''),
  f as (
    select d.id, d.data, coalesce(m.data->>'name','') as mname,
      lower(concat_ws(' ', d.data->>'modelId', d.data->>'ean', d.data->>'description', d.data->>'category', d.data->>'subcategory', m.data->>'name')) as hay
    from docs d left join docs m on m.coll = 'manufacturers' and m.id = d.data->>'manufacturer'
    where d.coll = 'models'
      and (coalesce(p_mfr,'') = '' or d.data->>'manufacturer' = p_mfr)
      and (coalesce(p_cat,'') = '' or lower(d.data->>'category') = lower(p_cat))
      and (coalesce(p_sub,'') = '' or lower(d.data->>'subcategory') = lower(p_sub))
      and (coalesce(p_inst,'') = '' or coalesce(nullif(d.data->>'install',''),'Freestanding') = p_inst)
  )
  select count(*) over (), f.id, f.mname, f.data from f
  where not exists (select 1 from w where position(w.x in f.hay) = 0)
  order by lower(f.mname), lower(f.data->>'modelId'), f.id
  offset greatest(coalesce(p_off,0),0) limit least(greatest(coalesce(p_lim,50),1),100000)
$$;
grant execute on function public.ra_models_page(text,text,text,text,text,int,int) to authenticated;

-- Lean model search for the appliance picker on jobs (no notes or pictures), so the app does not have to hold every model.
create or replace function public.ra_models_lite(p_q text default '', p_mfr text default '', p_cat text default '', p_sub text default '', p_off int default 0, p_lim int default 100)
returns table(total bigint, id text, manufacturer text, "modelId" text, ean text, description text, category text, subcategory text)
language sql stable set search_path to 'public' as $$
  with w as (select lower(x) as x from unnest(regexp_split_to_array(trim(coalesce(p_q,'')), '\s+')) x where x <> ''),
  f as (
    select d.id, d.data->>'manufacturer' as mf, d.data->>'modelId' as mid, d.data->>'ean' as ean, d.data->>'description' as dsc,
      d.data->>'category' as cat, d.data->>'subcategory' as sub, coalesce(m.data->>'name','') as mname,
      lower(concat_ws(' ', d.data->>'modelId', d.data->>'ean', d.data->>'description', d.data->>'category', d.data->>'subcategory', m.data->>'name')) as hay
    from docs d left join docs m on m.coll = 'manufacturers' and m.id = d.data->>'manufacturer'
    where d.coll = 'models'
      and (coalesce(p_mfr,'') = '' or d.data->>'manufacturer' = p_mfr)
      and (coalesce(p_cat,'') = '' or lower(d.data->>'category') = lower(p_cat))
      and (coalesce(p_sub,'') = '' or lower(d.data->>'subcategory') = lower(p_sub))
  )
  select count(*) over (), f.id, f.mf, f.mid, f.ean, f.dsc, f.cat, f.sub from f
  where not exists (select 1 from w where position(w.x in f.hay) = 0)
  order by lower(f.mname), lower(f.mid), f.id
  offset greatest(coalesce(p_off,0),0) limit least(greatest(coalesce(p_lim,100),1),100000)
$$;

-- How many models there are per manufacturer, category and sub-category (category screens, filters, delete checks).
create or replace function public.ra_model_counts()
returns table(manufacturer text, category text, subcategory text, n bigint)
language sql stable set search_path to 'public' as $$
  select d.data->>'manufacturer', coalesce(d.data->>'category',''), coalesce(d.data->>'subcategory',''), count(*)
  from docs d where d.coll = 'models' group by 1, 2, 3
$$;

-- Renaming or moving a category / sub-category updates the models that use it (administrators only).
create or replace function public.ra_models_recat(p_oc text, p_nc text, p_os text default null, p_ns text default null)
returns int language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not public.ra_is_admin() then raise exception 'Not allowed'; end if;
  if p_os is null then
    update docs set data = jsonb_set(data, '{category}', to_jsonb(p_nc))
      where coll = 'models' and lower(trim(coalesce(data->>'category',''))) = lower(trim(p_oc));
  else
    update docs set data = jsonb_set(jsonb_set(data, '{category}', to_jsonb(p_nc)), '{subcategory}', to_jsonb(p_ns))
      where coll = 'models' and lower(trim(coalesce(data->>'category',''))) = lower(trim(p_oc))
        and lower(trim(coalesce(data->>'subcategory',''))) = lower(trim(p_os));
  end if;
  get diagnostics n = row_count; return n;
end $$;
grant execute on function public.ra_models_lite(text,text,text,text,int,int), public.ra_model_counts(), public.ra_models_recat(text,text,text,text) to authenticated;
