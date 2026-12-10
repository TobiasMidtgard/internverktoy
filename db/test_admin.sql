-- Regresjonstest for admin_v1 (kontrollpanelet). Rulles alltid tilbake.
-- Bruk: node --env-file=db/.env db/run.mjs db/test_admin.sql
-- Kontoer: ZZDV (dev), ZZM1 (sjef i A), ZZC1 (ansatt i A), ZZC2 (ansatt i A og B), ZZB1 (ansatt i B).
begin;

insert into public.stores (id, name, invite_code) values ('zz-a','Test A','zz-inv-a'), ('zz-b','Test B','zz-inv-b');
insert into public.coworkers (tag,name,role,pass_hash) values
  ('ZZDV','Test dev','dev',         extensions.crypt('pw-dev', extensions.gen_salt('bf'))),
  ('ZZM1','Test sjef','manager',    extensions.crypt('pw-m1',  extensions.gen_salt('bf'))),
  ('ZZC1','Test ansatt','coworker', extensions.crypt('pw-c1',  extensions.gen_salt('bf'))),
  ('ZZC2','Test to','coworker',     null),
  ('ZZB1','Test B','coworker',      null),
  ('ZZM2','Sjef to','manager',      extensions.crypt('pw-m2',  extensions.gen_salt('bf')));
insert into public.store_members (store_id, tag) values
  ('zz-a','ZZM1'), ('zz-a','ZZC1'), ('zz-a','ZZC2'), ('zz-b','ZZC2'), ('zz-b','ZZB1'), ('zz-a','ZZM2');

do $$
declare r jsonb; n int;
begin
  -- 1) Oversikt: ansatt nektes, sjef ser bare sin butikk og dens folk, dev ser alt
  begin
    perform public.admin_overview('ZZC1','pw-c1');
    raise exception 'FAIL: ansatt fikk se kontrollpanelet';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;

  r := public.admin_overview('ZZM1','pw-m1');
  if (select count(*) from jsonb_array_elements(r->'stores') s where s->>'id' like 'zz-%') <> 1 then
    raise exception 'FAIL: sjef skulle se 1 testbutikk: %', r->'stores'; end if;
  if exists (select 1 from jsonb_array_elements(r->'coworkers') c where c->>'tag' = 'ZZB1') then
    raise exception 'FAIL: sjef i A så ansatt som bare er i B'; end if;
  if (select c->'stores' from jsonb_array_elements(r->'coworkers') c where c->>'tag' = 'ZZC2') <> '["zz-a"]'::jsonb then
    raise exception 'FAIL: sjef skal bare se medlemskap i egne butikker'; end if;
  if (select (c->>'other_stores')::int from jsonb_array_elements(r->'coworkers') c where c->>'tag' = 'ZZC2') <> 1 then
    raise exception 'FAIL: other_stores for ZZC2 skulle være 1'; end if;

  r := public.admin_overview('ZZDV','pw-dev');
  if not exists (select 1 from jsonb_array_elements(r->'coworkers') c where c->>'tag' = 'ZZB1') then
    raise exception 'FAIL: dev så ikke alle ansatte'; end if;

  -- 2) Ny ansatt: sjef må velge egen butikk; dev kan lage uten butikk
  begin
    perform public.admin_create_coworker('ZZM1','pw-m1','ZZN1','Ny','#123456','Deltid','["zz-b"]'::jsonb, null);
    raise exception 'FAIL: sjef i A opprettet ansatt i B';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.admin_create_coworker('ZZM1','pw-m1','ZZN1','Ny','#123456','Deltid','[]'::jsonb, null);
    raise exception 'FAIL: sjef opprettet ansatt uten butikk';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  perform public.admin_create_coworker('ZZM1','pw-m1','zzn1','Ny','#123456','Deltid','["zz-a"]'::jsonb, 'start1');
  if public.account_role('ZZN1','start1') is distinct from 'coworker' then
    raise exception 'FAIL: startpassordet virker ikke'; end if;
  if not exists (select 1 from public.store_members where tag = 'ZZN1' and store_id = 'zz-a') then
    raise exception 'FAIL: ny ansatt ble ikke medlem av A'; end if;
  perform public.admin_create_coworker('ZZDV','pw-dev','ZZIT','IT-person',null,'IT','[]'::jsonb, null);
  if (select title from public.coworkers where tag = 'ZZIT') <> 'IT' then raise exception 'FAIL: IT-tittel'; end if;
  begin
    perform public.admin_create_coworker('ZZDV','pw-dev','ZZC1','Dup',null,null,'[]'::jsonb, null);
    raise exception 'FAIL: duplikat kode ble godtatt';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;

  -- 3) Slette konto: sjef kan ikke slette noen som også er i en annen butikk, ikke dev, ikke seg selv
  begin
    perform public.admin_delete_coworker('ZZM1','pw-m1','ZZC2');
    raise exception 'FAIL: sjef slettet ansatt som også er i B';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.admin_delete_coworker('ZZM1','pw-m1','ZZB1');
    raise exception 'FAIL: sjef slettet ansatt i annen butikk';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.admin_delete_coworker('ZZM1','pw-m1','ZZM1');
    raise exception 'FAIL: sjef slettet seg selv';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  perform public.admin_delete_coworker('ZZM1','pw-m1','ZZN1');
  if exists (select 1 from public.coworkers where tag = 'ZZN1') then raise exception 'FAIL: ZZN1 ble ikke slettet'; end if;
  perform public.admin_delete_coworker('ZZDV','pw-dev','ZZC2');
  if exists (select 1 from public.store_members where tag = 'ZZC2') then raise exception 'FAIL: medlemskap hang igjen'; end if;

  -- 4) Logg ut overalt
  perform public._issue_session('ZZC1');
  n := public.admin_logout_everywhere('ZZM1','pw-m1','ZZC1');
  if n < 1 or exists (select 1 from public.sessions where tag = 'ZZC1') then raise exception 'FAIL: logg ut overalt'; end if;
  begin
    perform public.admin_logout_everywhere('ZZM1','pw-m1','ZZB1');
    raise exception 'FAIL: sjef logget ut ansatt i annen butikk';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;

  -- 5) Butikkinnstillinger: kun dev
  begin
    perform public.admin_update_store('ZZM1','pw-m1','zz-a','Kapret',null,null);
    raise exception 'FAIL: sjef endret butikkinnstillinger';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  perform public.admin_update_store('ZZDV','pw-dev','zz-a',' Ny A ','123',false);
  if (select name || thansen_store_id || auto_place::text from public.stores where id = 'zz-a') <> 'Ny A123false' then
    raise exception 'FAIL: butikkinnstillinger ble ikke lagret'; end if;

  -- 6) set_role: kun dev, og siste dev kan ikke degraderes
  begin
    perform public.set_role('ZZM1','pw-m1','ZZC1','manager');
    raise exception 'FAIL: sjef endret rolle';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  perform public.set_role('ZZDV','pw-dev','ZZC1','manager');
  if (select role from public.coworkers where tag = 'ZZC1') <> 'manager' then raise exception 'FAIL: set_role'; end if;
  update public.coworkers set role = 'manager' where role = 'dev' and tag <> 'ZZDV';   -- bare ZZDV igjen (rulles tilbake)
  begin
    perform public.set_role('ZZDV','pw-dev','ZZDV','manager');
    raise exception 'FAIL: siste dev ble degradert';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;

  -- 7) Hierarki: sjef setter stilling for medarbeidere, men ikke for andre sjefer/IT eller seg selv
  update public.coworkers set role = 'coworker' where tag = 'ZZC1';
  update public.coworkers set role = 'manager' where tag = 'ZZM2';
  perform public.update_coworker('ZZM1','pw-m1','ZZC1',null,null,'BCT');
  if (select title from public.coworkers where tag = 'ZZC1') <> 'BCT' then raise exception 'FAIL: sjef fikk ikke sette stilling'; end if;
  begin
    perform public.update_coworker('ZZM1','pw-m1','ZZC1',null,null,'Butikksjef');
    raise exception 'FAIL: sjef ga tittelen Butikksjef';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.update_coworker('ZZM1','pw-m1','ZZM2','Kapret',null,null);
    raise exception 'FAIL: sjef endret annen sjef';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.update_coworker('ZZM1','pw-m1','ZZM1',null,null,'BCT');
    raise exception 'FAIL: sjef endret egen stilling';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  perform public.update_coworker('ZZM1','pw-m1','ZZM1','Nytt navn',null,null);   -- eget navn er lov
  begin
    perform public.reset_password('ZZM1','pw-m1','ZZM2','overtatt');
    raise exception 'FAIL: sjef nullstilte passordet til annen sjef';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.remove_store_member('ZZM1','pw-m1','zz-a','ZZM2');
    raise exception 'FAIL: sjef fjernet annen sjef fra butikken';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.delete_coworker('ZZM1','pw-m1','zz-a','ZZM2');
    raise exception 'FAIL: sjef slettet annen sjef';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.admin_create_coworker('ZZM1','pw-m1','ZZN2','X',null,'IT','["zz-a"]'::jsonb, null);
    raise exception 'FAIL: sjef opprettet IT-tittel';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  perform public.update_coworker('ZZDV','pw-dev','ZZM2',null,null,'Butikksjef');   -- IT kan

  -- 8) Registrering: tittelen som sendes ignoreres
  perform public.register_account('ZZR1','Ny selv','Butikksjef',null,'pw-r1','zz-inv-a');
  if (select title || role from public.coworkers where tag = 'ZZR1') <> 'Butikkmedarbeidercoworker' then
    raise exception 'FAIL: ny konto valgte egen stilling'; end if;

  raise notice 'OK: kontrollpanelets tilgang håndheves (admin_v1)';
end $$;

rollback;
