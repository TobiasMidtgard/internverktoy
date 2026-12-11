-- Regresjonstest for stores_v3: alle butikker, «ta i bruk» og import per land. Rulles alltid tilbake.
-- Bruk: node --env-file=db/.env db/run.mjs db/test_stores_v3.sql
begin;

insert into public.coworkers (tag,name,role,pass_hash) values
  ('ZZDV','Test dev','dev',      extensions.crypt('pw-dev', extensions.gen_salt('bf'))),
  ('ZZC1','Test ansatt','coworker', extensions.crypt('pw-c1', extensions.gen_salt('bf')));

do $$
declare n int; m int; ok boolean;
begin
  -- 1) Butikklista: 57 norske + 36 svenske Thansen-butikker finnes, nye er ikke i bruk
  select count(*) into n from public.stores where country = 'NO' and thansen_slug is not null;
  if n < 57 then raise exception 'FAIL: forventet minst 57 norske butikker, fant %', n; end if;
  select count(*) into n from public.stores where country = 'SE';
  if n <> 36 then raise exception 'FAIL: forventet 36 svenske butikker, fant %', n; end if;
  if not (select active from public.stores where id = 'fredrikstad') then raise exception 'FAIL: fredrikstad skal være aktiv'; end if;
  if (select active from public.stores where id = 'se-vaxjo') then raise exception 'FAIL: nye butikker skal ikke være i bruk'; end if;
  select count(*) into n from public.list_stores() where id = 'se-vaxjo' and country = 'SE' and city = 'Växjö';
  if n <> 1 then raise exception 'FAIL: list_stores mangler se-vaxjo med land og by'; end if;

  -- 2) Import per land: norsk produkt bare i aktive norske butikker, svensk bare i aktive svenske
  update public.stores set active = false where id = 'moss';
  perform public.import_thansen_bike('{"source_id":"zz-no-1","name":"ZZ norsk","price":1000,"item_number":"1"}'::jsonb);
  perform public.import_thansen_bike('{"source_id":"zz-se-1","name":"ZZ svensk","price":1000,"item_number":"2","country":"SE"}'::jsonb);
  select count(*) into n from public.bikes b join public.stores s on s.id=b.store_id where b.source_id='zz-no-1' and s.country<>'NO';
  if n <> 0 then raise exception 'FAIL: norsk produkt havnet i % svenske butikker', n; end if;
  select count(*) into n from public.bikes where source_id='zz-no-1' and store_id='moss';
  if n <> 0 then raise exception 'FAIL: norsk produkt i inaktiv butikk'; end if;
  select count(*) into n from public.bikes where source_id='zz-no-1' and store_id='fredrikstad';
  if n <> 1 then raise exception 'FAIL: norsk produkt mangler i fredrikstad'; end if;
  select count(*) into n from public.bikes where source_id='zz-se-1';
  if n <> 0 then raise exception 'FAIL: svensk produkt uten aktive svenske butikker ga % rader', n; end if;

  -- 3) Første ansatt tar butikken i bruk og kopierer landets katalog inn i arkivet
  insert into public.store_members (store_id, tag) values ('moss','ZZC1');
  if not (select active from public.stores where id='moss') then raise exception 'FAIL: moss ble ikke aktiv'; end if;
  select count(*) into n from public.bikes where store_id='moss' and source_id='zz-no-1' and display_status='non_display';
  if n <> 1 then raise exception 'FAIL: katalogen ble ikke kopiert til moss (arkiv)'; end if;

  -- 4) activate_store: bare IT. Svensk butikk får svensk katalog.
  begin
    perform public.activate_store('ZZC1','pw-c1','se-vaxjo');
    raise exception 'FAIL: medarbeider tok i bruk en butikk';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  perform public.activate_store('ZZDV','pw-dev','se-vaxjo');
  perform public.import_thansen_bike('{"source_id":"zz-se-1","name":"ZZ svensk","price":1000,"item_number":"2","country":"SE"}'::jsonb);
  select count(*) into n from public.bikes where source_id='zz-se-1' and store_id='se-vaxjo';
  if n <> 1 then raise exception 'FAIL: svensk produkt mangler i aktiv svensk butikk'; end if;
  perform public.activate_store('ZZDV','pw-dev','se-malmo');
  select count(*) into n from public.bikes where store_id='se-malmo' and source_id='zz-se-1';
  if n <> 1 then raise exception 'FAIL: svensk katalog ikke kopiert til se-malmo'; end if;
  select count(*) into n from public.bikes where store_id='se-malmo' and source_id='zz-no-1';
  if n <> 0 then raise exception 'FAIL: norsk katalog kopiert til svensk butikk'; end if;

  -- 5) Utgått-feiingen gjelder bare landet
  perform public.mark_thansen_discontinued_country('["zz-se-1"]'::jsonb, 'SE');
  select count(*) into n from public.bikes where source_id='zz-no-1' and discontinued;
  if n <> 0 then raise exception 'FAIL: svensk feiing merket norske sykler som utgått'; end if;
  perform public.mark_thansen_discontinued_country('["zz-annet"]'::jsonb, 'SE');
  select count(*) into n from public.bikes where source_id='zz-se-1' and not discontinued;
  if n <> 0 then raise exception 'FAIL: svensk sykkel ikke merket utgått'; end if;
  if public.count_active_thansen_country('NO') < 1 then raise exception 'FAIL: count_active_thansen_country(NO)'; end if;

  -- 6) Automatisk plassering via thansen_slug
  update public.stores set auto_place = true where id = 'moss';
  perform public.import_thansen_bike('{"source_id":"zz-no-2","name":"ZZ lager","price":1,"item_number":"3","stock_stores":["moss"]}'::jsonb);
  insert into public.store_members (store_id, tag) values ('moss','ZZDV') on conflict do nothing;
  select count(*) into n from public.bikes where store_id='moss' and source_id='zz-no-2' and display_status='on_display';
  if n <> 1 then raise exception 'FAIL: sykkel på lager i moss ble ikke plassert ut'; end if;

  raise notice 'OK: stores_v3 — alle tester bestått';
end $$;

rollback;
