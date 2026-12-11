-- Regresjonstest for stores_v4: nye sykler i første ledige rute ved de andre. Rulles alltid tilbake.
-- Bruk: node --env-file=db/.env db/run.mjs db/test_stores_v4.sql
begin;

insert into public.stores (id, name, active) values ('zz-grid','Test rutenett', true);

do $$
declare s record; n int;
begin
  -- Tomt lerret → (140,140)
  select * into s from public._free_slot('zz-grid');
  if (s.x, s.y) <> (140::double precision, 140::double precision) then raise exception 'FAIL: tomt lerret ga %,%', s.x, s.y; end if;

  -- 2 rader × 3 kolonner fra (1000,2000) med et hull i rute (1,0) → hullet fylles først
  insert into public.bikes (store_id, name, frame, item_number, x, y, display_status) values
    ('zz-grid','a','','',1000,2000,'on_display'), ('zz-grid','c','','',1720,2000,'on_display'),
    ('zz-grid','d','','',1000,2720,'on_display'), ('zz-grid','e','','',1360,2720,'on_display'), ('zz-grid','f','','',1720,2720,'on_display'),
    ('zz-grid','arkiv','','',1360,2000,'non_display');   -- kort i arkivet opptar ingen rute
  select * into s from public._free_slot('zz-grid');
  if (s.x, s.y) <> (1360::double precision, 2000::double precision) then raise exception 'FAIL: hullet ble ikke fylt, fikk %,%', s.x, s.y; end if;

  -- Fullt rutenett → ny rad under, første kolonne
  insert into public.bikes (store_id, name, frame, item_number, x, y, display_status) values ('zz-grid','b','','',1360,2000,'on_display');
  select * into s from public._free_slot('zz-grid');
  if (s.x, s.y) <> (1000::double precision, 3440::double precision) then raise exception 'FAIL: ny rad ga %,%', s.x, s.y; end if;

  -- Et kort som ligger litt skjevt opptar ruta det overlapper
  insert into public.bikes (store_id, name, frame, item_number, x, y, display_status) values ('zz-grid','skjev','','',1010,3460,'on_display');
  select * into s from public._free_slot('zz-grid');
  if (s.x, s.y) = (1000::double precision, 3440::double precision) then raise exception 'FAIL: rute oppå skjevt kort'; end if;

  -- Importen: nytt produkt som legges rett ut i fredrikstad havner i ledig rute, ikke på (x,y) fra payload
  perform public.import_thansen_bike('{"source_id":"zz-v4","name":"ZZ v4","item_number":"4","x":99999,"y":99999}'::jsonb);
  select count(*) into n from public.bikes where source_id='zz-v4' and store_id='fredrikstad' and display_status='on_display' and x < 99999;
  if exists (select 1 from public.bikes where source_id='zz-v4' and store_id='fredrikstad' and display_status='on_display') and n <> 1 then
    raise exception 'FAIL: importert sykkel i fredrikstad ble ikke lagt i ledig rute';
  end if;

  raise notice 'OK: plassering i rutenett (stores_v4)';
end $$;

rollback;
