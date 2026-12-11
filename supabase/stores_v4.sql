-- stores_v4: nye sykler legges ved de andre syklene, ikke «tilfeldig» på lerretet.
-- Krever stores_v3. Kjøres automatisk ved merge (migrate-db.yml), eller:
--   node --env-file=db/.env db/run.mjs supabase/stores_v4.sql
--
-- Utstillingen er et rutenett der hvert kort er 300 × 648 px og rutene 360 × 720 (samme som
-- bikes.html). Rutenettet følger kortene som står ute: øverste venstre kort er origo, og
-- bredden er antall kolonner i bruk i dag (minst 5 så lenge alt står på én rad). Første ledige rute leses som tekst (venstre→høyre,
-- ovenfra og ned); er alt fullt, begynner en ny rad under.
--
-- Før: _next_free_slot brukte et fast 5 × (340 × 460)-rutenett fra (140,140). Kortene er
-- 648 px høye, så automatisk utlagte kort overlappet, og nye importerte sykler i Fredrikstad
-- fikk posisjon etter rekkefølgen i Thansens katalog.

do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='stores' and column_name='active') then
    raise exception 'stores_v4 krever stores_v3 (kjør supabase/stores_v3.sql først)';
  end if;
end $$;

begin;

create or replace function public._free_slot(p_store text, p_except uuid default null)
 returns table (x double precision, y double precision)
 language plpgsql
 stable
 set search_path to 'public'
as $function$
declare x0 double precision; y0 double precision; cols int; nrows int; i int; cx double precision; cy double precision;
begin
  select min(b.x), min(b.y) into x0, y0 from public.bikes b
   where b.store_id = p_store and b.display_status = 'on_display' and not b.hidden and not b.discontinued
     and b.uid is distinct from p_except;
  if x0 is null then x := 140; y := 140; return next; return; end if;
  select greatest(1, max(round((b.x - x0) / 360)) + 1), greatest(1, max(round((b.y - y0) / 720)) + 1)
    into cols, nrows from public.bikes b
   where b.store_id = p_store and b.display_status = 'on_display' and not b.hidden and not b.discontinued
     and b.uid is distinct from p_except;
  if nrows = 1 then cols := greatest(cols, 5); end if;   -- én rad: fyll bortover først (som et tomt lerret)
  for i in 0 .. cols * (nrows + 1) loop
    cx := x0 + (i % cols) * 360; cy := y0 + (i / cols) * 720;
    if not exists (select 1 from public.bikes b
                   where b.store_id = p_store and b.display_status = 'on_display' and not b.hidden and not b.discontinued
                     and b.uid is distinct from p_except
                     and b.x < cx + 300 and b.x + 300 > cx and b.y < cy + 648 and b.y + 648 > cy) then
      x := cx; y := cy; return next; return;
    end if;
  end loop;
  x := x0; y := y0 + (nrows + 1) * 720; return next;
end $function$;
revoke all on function public._free_slot(text, uuid) from public, anon, authenticated;

-- Automatisk plassering (stores_v2) bruker samme rutenett som resten.
create or replace function public._auto_place_bike(p_uid uuid)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare b public.bikes; slot record;
begin
  select * into b from public.bikes where uid = p_uid for update;
  if not found or b.auto_placed_at is not null or b.hidden or b.discontinued then return false; end if;
  if b.display_status = 'on_display' then
    update public.bikes set auto_placed_at = now() where uid = p_uid;   -- står allerede ute
    return false;
  end if;
  select * into slot from public._free_slot(b.store_id, p_uid);
  update public.bikes set display_status = 'on_display', x = slot.x, y = slot.y,
                          auto_placed_at = now(), updated_at = now()
   where uid = p_uid;
  return true;
end $function$;
revoke all on function public._auto_place_bike(uuid) from public, anon, authenticated;

-- Importen: som stores_v3, men nye produkter som legges rett ut får ledig rute.
create or replace function public.import_thansen_bike(p jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare r record; slot record; v_country text := upper(coalesce(nullif(p->>'country',''),'NO'));
begin
  for r in
  insert into public.bikes (
    store_id, source, source_id, name, price, frame, item_number, availability, image_url, source_url, outlet,
    specs, spare_parts,
    wheel_size, color, color_name, descr, items,
    display_status, x, y, hidden, discontinued, last_synced
  )
  select
    s.id, 'thansen', p->>'source_id', coalesce(p->>'name',''), coalesce((p->>'price')::int,0),
    coalesce(p->>'frame',''), coalesce(p->>'item_number',''),
    p->>'availability', p->>'image_url', p->>'source_url',
    coalesce((p->>'outlet')::boolean,false),
    coalesce(p->'specs','{}'::jsonb), coalesce(p->'spare_parts','[]'::jsonb),
    coalesce(p->>'wheel_size',''), coalesce(p->>'color','#3fb6a8'), coalesce(p->>'color_name','—'),
    coalesce(p->>'descr',''), '[]'::jsonb,
    case when s.id = 'fredrikstad' and not (s.auto_place and (s.thansen_store_id is not null or s.thansen_slug is not null)
                                            and jsonb_typeof(p->'stock_stores') = 'array')
         then 'on_display' else 'non_display' end,
    coalesce((p->>'x')::double precision,0), coalesce((p->>'y')::double precision,0),
    coalesce((p->>'outlet')::boolean,false), false, now()
  from public.stores s
  where s.active and s.country = v_country
  -- frame er bevisst IKKE med i upserten: rammenummeret redigeres av bruker
  on conflict (store_id, source, source_id) where source is not null do update set
    name=excluded.name, price=excluded.price, item_number=excluded.item_number,
    availability=excluded.availability, image_url=excluded.image_url,
    source_url=excluded.source_url, outlet=excluded.outlet,
    specs=excluded.specs, spare_parts=excluded.spare_parts,
    discontinued=false, last_synced=now()
  returning uid, store_id, display_status, (xmax = 0) as inserted
  loop
    -- Nytt produkt som legges rett ut (fredrikstad uten lagerdata): i første ledige rute ved
    -- de andre syklene, ikke på importens katalog-rutenett der det kunne havne hvor som helst.
    if r.inserted and r.display_status = 'on_display' then
      select * into slot from public._free_slot(r.store_id, r.uid);
      update public.bikes set x = slot.x, y = slot.y where uid = r.uid;
    end if;
  end loop;

  if jsonb_typeof(p->'stock_stores') = 'array' then
    for r in
      select b.uid from public.bikes b join public.stores s on s.id = b.store_id
      where b.source = 'thansen' and b.source_id = p->>'source_id'
        and s.active and s.country = v_country and s.auto_place
        and ((s.thansen_store_id is not null and p->'stock_stores' ? s.thansen_store_id)
          or (s.thansen_slug     is not null and p->'stock_stores' ? s.thansen_slug))
        and b.auto_placed_at is null
      order by b.store_id
    loop
      perform public._auto_place_bike(r.uid);
    end loop;
  end if;
end $function$;

revoke all on function public.import_thansen_bike(jsonb) from public, anon, authenticated;
grant execute on function public.import_thansen_bike(jsonb) to service_role;

commit;

notify pgrst, 'reload schema';
