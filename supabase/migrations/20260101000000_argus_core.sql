-- ARGUS OS: esquema, papéis, RLS, autorização de dispositivos e auditoria encadeada.
-- O papel vem de app_metadata.argus_role no JWT, que só o servidor pode alterar.

create schema if not exists private;
grant usage on schema private to authenticated, anon;

create function private.argus_role() returns text
language sql stable set search_path = '' as $$
  select case
    when auth.jwt() -> 'app_metadata' ->> 'argus_role' in ('analyst', 'admin')
      then auth.jwt() -> 'app_metadata' ->> 'argus_role'
    else 'viewer'
  end
$$;

create function private.can_write() returns boolean
language sql stable set search_path = '' as $$ select private.argus_role() in ('analyst', 'admin') $$;

create function private.is_admin() returns boolean
language sql stable set search_path = '' as $$ select private.argus_role() = 'admin' $$;

revoke execute on all functions in schema private from public;
grant execute on all functions in schema private to authenticated;

-- Tabelas de trabalho ---------------------------------------------------------

create table public.entities (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  label text not null check (char_length(label) between 1 and 200),
  kind text not null check (kind in
    ('organization', 'domain', 'place', 'event', 'document', 'infrastructure')),
  notes text not null default '',
  source text not null,
  mode text not null default 'user' check (mode in ('simulated', 'live', 'user'))
);

create table public.relations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  source_id uuid not null references public.entities on delete cascade,
  target_id uuid not null references public.entities on delete cascade,
  label text not null,
  source text not null,
  confidence text not null check (confidence in ('low', 'medium', 'high')),
  mode text not null default 'user' check (mode in ('simulated', 'live', 'user')),
  check (source_id <> target_id)
);
create index on public.relations (source_id);
create index on public.relations (target_id);

create table public.monitors (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  name text not null,
  kind text not null default 'events' check (kind in ('events', 'news', 'domain')),
  category text,
  min_severity int not null default 1 check (min_severity between 1 and 4),
  keyword text not null default '',
  center_lat double precision check (center_lat between -90 and 90),
  center_lon double precision check (center_lon between -180 and 180),
  radius_km double precision check (radius_km > 0),
  mode text not null default 'user' check (mode in ('simulated', 'live', 'user')),
  check (num_nulls(center_lat, center_lon, radius_km) in (0, 3))
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  title text not null,
  sections text[] not null,
  body text not null,
  contains_simulated boolean not null
);

create table public.connector_settings (
  id text primary key,
  created_at timestamptz not null default now(),
  enabled boolean not null default false
);

-- Dispositivos autorizados ----------------------------------------------------

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  name text not null,
  kind text not null,
  owner text not null,
  legal_basis text not null check (legal_basis in ('owner', 'written_consent', 'contract')),
  evidence text not null check (char_length(evidence) > 0),
  scopes text[] not null check (
    cardinality(scopes) > 0 and scopes <@ array['status', 'location', 'sensors']),
  authorization_expires_at timestamptz not null,
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  status text not null default 'pending' check (status in ('pending', 'authorized', 'revoked')),
  mode text not null default 'user' check (mode in ('simulated', 'live', 'user')),
  check ('location' = any (scopes) or (lat is null and lon is null))
);

-- Só funções security definer leem ou gravam esta tabela.
create table public.device_credentials (
  device_id uuid primary key references public.devices on delete cascade,
  token_hash text not null
);

create table public.device_telemetry (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.devices on delete cascade,
  at timestamptz not null default now(),
  payload jsonb not null
);
create index on public.device_telemetry (device_id, at desc);

-- Auditoria -------------------------------------------------------------------

create table public.audit_events (
  seq bigint primary key,
  at timestamptz not null,
  actor_id uuid not null,
  actor_name text not null,
  action text not null,
  target text not null,
  detail jsonb not null default '{}',
  prev_hash text not null,
  hash text not null
);

create function private.audit_hash(e public.audit_events) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(jsonb_build_array(
    e.seq, to_char(e.at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US'), e.actor_id,
    e.actor_name, e.action, e.target, e.detail, e.prev_hash)::text, 'UTF8')), 'hex')
$$;

create function private.audit_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('argus.audit'));
  select a.seq + 1, a.hash into new.seq, new.prev_hash
    from public.audit_events a order by a.seq desc limit 1;
  new.seq := coalesce(new.seq, 1);
  new.prev_hash := coalesce(new.prev_hash, '');
  new.at := clock_timestamp();
  new.actor_id := auth.uid();
  new.hash := private.audit_hash(new);
  return new;
end $$;

create trigger audit_before_insert before insert on public.audit_events
  for each row execute function private.audit_before_insert();

create function private.audit_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'auditoria é somente inclusão';
end $$;

create trigger audit_immutable before update or delete or truncate on public.audit_events
  for each statement execute function private.audit_immutable();

create function public.verify_audit_chain() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.audit_events;
  prev text := '';
  n bigint := 0;
begin
  if not private.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  for e in select * from public.audit_events order by seq loop
    n := n + 1;
    if e.seq <> n or e.prev_hash <> prev or e.hash <> private.audit_hash(e) then
      return jsonb_build_object('valid', false, 'checked', n, 'broken_at', e.seq);
    end if;
    prev := e.hash;
  end loop;
  return jsonb_build_object('valid', true, 'checked', n, 'broken_at', null);
end $$;

-- Ciclo de vida dos dispositivos ----------------------------------------------

create function public.approve_device(p_device_id uuid, p_token_hash text)
returns setof public.devices
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  update public.devices set status = 'authorized'
    where id = p_device_id and status <> 'revoked' and authorization_expires_at > now();
  if not found then
    return;
  end if;
  insert into public.device_credentials values (p_device_id, p_token_hash)
    on conflict (device_id) do update set token_hash = excluded.token_hash;
  return query select * from public.devices where id = p_device_id;
end $$;

create function public.revoke_device(p_device_id uuid) returns setof public.devices
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  delete from public.device_credentials where device_id = p_device_id;
  delete from public.device_telemetry where device_id = p_device_id;
  return query update public.devices set status = 'revoked' where id = p_device_id returning *;
end $$;

create function public.ingest_telemetry(p_device_id uuid, p_token_hash text, p_payload jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  allowed text[] := '{}';
  v_scopes text[];
begin
  select d.scopes into v_scopes
    from public.devices d join public.device_credentials c on c.device_id = d.id
    where d.id = p_device_id and c.token_hash = p_token_hash
      and d.status = 'authorized' and d.authorization_expires_at > now();
  if not found then
    return false;
  end if;
  if 'status' = any (v_scopes) then allowed := allowed || array['online', 'battery']; end if;
  if 'location' = any (v_scopes) then allowed := allowed || array['lat', 'lon']; end if;
  if 'sensors' = any (v_scopes) then allowed := allowed || array['temperature', 'humidity']; end if;
  insert into public.device_telemetry (device_id, payload)
    select p_device_id, coalesce(jsonb_object_agg(key, value), '{}')
    from jsonb_each(jsonb_strip_nulls(p_payload)) where key = any (allowed);
  return true;
end $$;

-- Permissões: nega por padrão, libera o mínimo ---------------------------------

alter table public.entities enable row level security;
alter table public.relations enable row level security;
alter table public.monitors enable row level security;
alter table public.reports enable row level security;
alter table public.connector_settings enable row level security;
alter table public.devices enable row level security;
alter table public.device_credentials enable row level security;
alter table public.device_telemetry enable row level security;
alter table public.audit_events enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select, insert, delete on public.entities, public.relations, public.monitors, public.reports
  to authenticated;
grant select, insert, update on public.connector_settings to authenticated;
grant select, insert on public.devices, public.audit_events to authenticated;
grant select on public.device_telemetry to authenticated;

do $$
declare t text;
begin
  foreach t in array array['entities', 'relations', 'monitors'] loop
    execute format('create policy read on public.%I for select to authenticated using (true)', t);
    execute format('create policy add on public.%I for insert to authenticated
      with check ((select private.can_write()) and created_by = (select auth.uid()))', t);
    execute format('create policy remove on public.%I for delete to authenticated
      using ((select private.can_write()))', t);
  end loop;
end $$;

create policy read on public.reports for select to authenticated using (true);
create policy add on public.reports for insert to authenticated
  with check ((select private.can_write()) and created_by = (select auth.uid()));
create policy remove on public.reports for delete to authenticated using (
  (select private.is_admin())
  or ((select private.can_write()) and created_by = (select auth.uid())));

create policy read on public.connector_settings for select to authenticated using (true);
create policy add on public.connector_settings for insert to authenticated
  with check ((select private.is_admin()));
create policy edit on public.connector_settings for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy read on public.devices for select to authenticated using (true);
create policy add on public.devices for insert to authenticated with check (
  (select private.can_write()) and created_by = (select auth.uid()) and status = 'pending');

create policy read on public.device_telemetry for select to authenticated using (
  exists (select 1 from public.devices d where d.id = device_id
    and d.status = 'authorized' and d.authorization_expires_at > now()));

create policy read on public.audit_events for select to authenticated using (
  (select private.is_admin()) or actor_id = (select auth.uid()));
create policy add on public.audit_events for insert to authenticated
  with check (actor_id = (select auth.uid()));

revoke execute on function public.verify_audit_chain(), public.approve_device(uuid, text),
  public.revoke_device(uuid), public.ingest_telemetry(uuid, text, jsonb) from public, anon;
grant execute on function public.verify_audit_chain(), public.approve_device(uuid, text),
  public.revoke_device(uuid) to authenticated;
grant execute on function public.ingest_telemetry(uuid, text, jsonb) to anon, authenticated;
