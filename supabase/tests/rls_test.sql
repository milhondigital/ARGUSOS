-- Falha com erro se alguma política deixar passar o que não deve.
\set ON_ERROR_STOP on
create function pg_temp.login(n int, role text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-4000-8000-00000000000' || n,
    'app_metadata', json_build_object('argus_role', role),
    'user_metadata', json_build_object('argus_role', 'admin'))::text, false) $$;
create function pg_temp.denied(q text) returns void language plpgsql as $$
declare n int;
begin
  begin
    execute q;
    get diagnostics n = row_count;
  exception when insufficient_privilege or raise_exception or check_violation then return;
  end;
  if n > 0 then raise 'DEVERIA SER NEGADO: %', q; end if;
end $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as
  $$ begin if c is not true then raise 'FALHOU: %', m; end if; end $$;

set role anon;
select pg_temp.denied('select * from devices');
select pg_temp.denied('select * from audit_events');
select pg_temp.denied('select verify_audit_chain()');

set role authenticated;
select pg_temp.login(1, 'viewer');
select pg_temp.denied($$insert into entities(label, kind, source) values('x','place','s')$$);
select pg_temp.denied($$insert into connector_settings(id, enabled) values('usgs', true)$$);

select pg_temp.login(2, 'analyst');
insert into entities(label, kind, source) values ('x', 'place', 's');
insert into reports(title, sections, body, contains_simulated) values ('r', '{events}', 'b', true);
insert into devices(id, name, kind, owner, legal_basis, evidence, scopes, authorization_expires_at)
  values ('10000000-0000-4000-8000-000000000001', 'd', 'sensor', 'eu', 'owner', 'nf', '{status}',
          now() + interval '1 day');
select pg_temp.denied($$insert into devices(name, kind, owner, legal_basis, evidence, scopes,
  authorization_expires_at, status) values ('d','sensor','eu','owner','nf','{status}',
  now() + interval '1 day','authorized')$$);
select pg_temp.denied($$update devices set status = 'authorized'$$);
select pg_temp.denied($$select approve_device('10000000-0000-4000-8000-000000000001', 'h')$$);
select pg_temp.denied('select * from device_credentials');
insert into audit_events(actor_name, action, target) values ('a', 'x', 'y');
-- Autor forjado é sobrescrito pelo gatilho.
insert into audit_events(actor_id, actor_name, action, target)
  values ('00000000-0000-4000-8000-000000000003', 'a', 'x', 'y');
select pg_temp.denied($$update audit_events set target = 'z'$$);
select pg_temp.denied($$delete from audit_events$$);
select pg_temp.ok((select count(*) = 2 and bool_and(actor_id = auth.uid()) from audit_events), 'autor');

select pg_temp.login(4, 'analyst');
select pg_temp.denied('delete from reports');
select pg_temp.ok((select count(*) = 0 from audit_events), 'auditoria alheia invisível');

select pg_temp.login(3, 'admin');
select pg_temp.ok((select count(*) = 1 from approve_device(
  '10000000-0000-4000-8000-000000000001', 'hash')), 'aprovação');
insert into connector_settings(id, enabled) values ('usgs', true);
update connector_settings set enabled = false where id = 'usgs';
select pg_temp.ok((verify_audit_chain() ->> 'valid')::boolean, 'cadeia íntegra');

set role anon;
select set_config('request.jwt.claims', '', false);
select pg_temp.ok(not ingest_telemetry('10000000-0000-4000-8000-000000000001', 'errado', '{}'), 'token errado');
select pg_temp.ok(ingest_telemetry('10000000-0000-4000-8000-000000000001', 'hash',
  '{"battery": 50, "lat": 1, "lon": 2}'), 'ingestão');

set role authenticated;
select pg_temp.login(1, 'viewer');
select pg_temp.ok((select payload = '{"battery": 50}' from device_telemetry), 'escopo filtrado');

select pg_temp.login(3, 'admin');
select count(*) from revoke_device('10000000-0000-4000-8000-000000000001');
select pg_temp.ok((select count(*) = 0 from device_telemetry), 'revogação apaga telemetria');
select pg_temp.ok((select count(*) = 0 from approve_device(
  '10000000-0000-4000-8000-000000000001', 'h')), 'revogado não volta');

reset role;
alter table audit_events disable trigger audit_immutable;
update audit_events set target = 'adulterado' where seq = 1;
set role authenticated;
select pg_temp.ok(verify_audit_chain() ->> 'broken_at' = '1', 'adulteração detectada');
select 'RLS OK' as resultado;
