-- stores_v3 for Supabase → SQL Editor (f.eks. fra mobil): lim inn hele fila og kjør.
-- Samme innhold som supabase/stores_v3.sql, pluss loggføring i schema_migrations (som run.mjs gjør).
-- Stopper uten å endre noe hvis den allerede er kjørt. Siste resultat viser antall butikker per land.
do $$ begin
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='schema_migrations')
     and exists (select 1 from public.schema_migrations where name = 'stores_v3.sql') then
    raise exception 'stores_v3 er allerede kjørt — ingenting endret';
  end if;
end $$;

-- stores_v3: alle Thansen-butikker i Norge og Sverige, butikker som «tas i bruk», og
-- import per land. Krever stores_v1 + stores_v2 (admin_v1 er ikke nødvendig).
-- Kjøres med: node --env-file=db/.env db/run.mjs supabase/stores_v3.sql
-- (eller lim inn db/editor/stores_v3.sql i Supabase → SQL Editor)
--
-- Hva migreringen gjør:
--   1) stores får country ('NO'/'SE'), city, thansen_slug (adressen på thansen.no/.se) og
--      active. Eksisterende butikker er aktive. Navn på eksisterende butikker endres ikke.
--   2) Legger inn alle 57 norske og 36 svenske Thansen-butikker (thansen.no/butikker og
--      thansen.se/butiker, desember 2026). Norske id-er = adressen på thansen.no, svenske
--      har «se-» foran. De nye butikkene er IKKE aktive.
--   3) En butikk tas i bruk (active) automatisk når første ansatt legges til, eller av IT med
--      activate_store(). Da kopieres landets sykkelkatalog inn (i arkivet, ikke på lerretet).
--      Inaktive butikker får ingen sykkelrader, så 93 butikker gir ikke 93 kopier av katalogen.
--   4) Importen er per land: et produkt fra thansen_se_products havner bare i svenske
--      butikker, og «utgått»-feiingen gjelder bare landet som ble importert.
--   5) Automatisk plassering matcher lager både på thansen_store_id og thansen_slug.

begin;

-- ---------------------------------------------------------------------------
-- 1) Kolonner
-- ---------------------------------------------------------------------------
alter table public.stores add column if not exists country      text not null default 'NO';
alter table public.stores add column if not exists city         text;
alter table public.stores add column if not exists thansen_slug text;
alter table public.stores add column if not exists active       boolean not null default true;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stores_country_chk') then
    alter table public.stores add constraint stores_country_chk check (country in ('NO','SE'));
  end if;
end $$;
create unique index if not exists stores_country_slug_uidx on public.stores (country, thansen_slug)
  where thansen_slug is not null;

-- ---------------------------------------------------------------------------
-- 2) Alle butikker (nye er inaktive; eksisterende beholder navn og status)
-- ---------------------------------------------------------------------------
insert into public.stores (id, name, city, country, thansen_slug, active)
select v.id, v.name, v.city, v.country, v.slug, false
from (values
  ('arendal', 'Arendal', 'Arendal', 'NO', 'arendal'),
  ('bamble', 'Bamble', 'Stathelle', 'NO', 'bamble'),
  ('bergen', 'Bergen (Åsane)', 'Nyborg', 'NO', 'bergen'),
  ('bjorkelangen', 'Bjørkelangen', 'Bjørkelangen', 'NO', 'bjorkelangen'),
  ('bodoe', 'Bodø', 'Bodø', 'NO', 'bodoe'),
  ('drammen', 'Drammen', 'Drammen', 'NO', 'drammen'),
  ('egersund', 'Egersund', 'Egersund', 'NO', 'egersund'),
  ('eidsvoll', 'Eidsvoll', 'Eidsvoll', 'NO', 'eidsvoll'),
  ('elverum', 'Elverum', 'Elverum', 'NO', 'elverum'),
  ('forus', 'Forus (Stavanger)', 'Stavanger', 'NO', 'forus'),
  ('fredrikstad', 'Fredrikstad', 'Fredrikstad', 'NO', 'fredrikstad'),
  ('fyllingsdalen', 'Fyllingsdalen (Bergen)', 'Fyllingsdalen', 'NO', 'fyllingsdalen'),
  ('gjoevik', 'Gjøvik', 'Hunndalen', 'NO', 'gjoevik'),
  ('hamar', 'Hamar', 'Hamar', 'NO', 'hamar'),
  ('haugesund', 'Haugesund', 'Haugesund', 'NO', 'haugesund'),
  ('hillevaag', 'Hillevåg (Stavanger)', 'Stavanger', 'NO', 'hillevaag'),
  ('holmen', 'Holmen', 'Nesbru', 'NO', 'holmen'),
  ('horten', 'Horten', 'Horten', 'NO', 'horten'),
  ('jessheim', 'Jessheim', 'Jessheim', 'NO', 'jessheim'),
  ('jaerhagen', 'Jærhagen (Stavanger)', 'Kleppe', 'NO', 'jaerhagen'),
  ('kongsberg', 'Kongsberg', 'Kongsberg', 'NO', 'kongsberg'),
  ('kristiansand', 'Kristiansand (Sørlandet)', 'Kristiansand S', 'NO', 'kristiansand'),
  ('kristiansund', 'Kristiansund (Nordlandet)', 'Kristiansund N', 'NO', 'kristiansund'),
  ('lade', 'Lade', 'Trondheim', 'NO', 'lade'),
  ('lagunen', 'Lagunen (Bergen)', 'Rådal', 'NO', 'lagunen'),
  ('larvik', 'Larvik', 'Larvik', 'NO', 'larvik'),
  ('levanger', 'Levanger', 'Levanger', 'NO', 'levanger'),
  ('liertoppen', 'Liertoppen', 'Lierskogen', 'NO', 'liertoppen'),
  ('lillehammer', 'Lillehammer', 'Lillehammer', 'NO', 'lillehammer'),
  ('lyngdal', 'Lyngdal', 'Lyngdal', 'NO', 'lyngdal'),
  ('mjoendalen', 'Mjøndalen', 'Mjøndalen', 'NO', 'mjoendalen'),
  ('moirana', 'Mo i Rana', 'Mo i Rana', 'NO', 'moirana'),
  ('molde', 'Molde', 'Molde', 'NO', 'molde'),
  ('mosjoeen', 'Mosjøen', 'Mosjøen', 'NO', 'mosjoeen'),
  ('moss', 'Moss', 'Moss', 'NO', 'moss'),
  ('namsos', 'Namsos', 'Namsos', 'NO', 'namsos'),
  ('narvik', 'Narvik', 'Narvik', 'NO', 'narvik'),
  ('orkanger', 'Orkanger', 'Orkanger', 'NO', 'orkanger'),
  ('sandefjord', 'Sandefjord', 'Sandefjord', 'NO', 'sandefjord'),
  ('sarpsborg', 'Sarpsborg', 'Sarpsborg', 'NO', 'sarpsborg'),
  ('skien', 'Skien', 'Skien', 'NO', 'skien'),
  ('skullerud', 'Skullerud', 'Oslo', 'NO', 'skullerud'),
  ('slitu', 'Slitu (Morenen)', 'Slitu', 'NO', 'slitu'),
  ('sofiemyr', 'Sofiemyr', 'Sofiemyr', 'NO', 'sofiemyr'),
  ('sogndal', 'Sogndal', 'Sogndal', 'NO', 'sogndal'),
  ('steinkjer', 'Steinkjer', 'Steinkjer', 'NO', 'steinkjer'),
  ('stord', 'Stord (Heiane)', 'Stord', 'NO', 'stord'),
  ('storo', 'Storo (Oslo)', 'Oslo', 'NO', 'storo'),
  ('straume', 'Straume', 'Straume', 'NO', 'straume'),
  ('stroemmen', 'Strømmen', 'Strømmen', 'NO', 'stroemmen'),
  ('tiller', 'Tiller', 'Tiller', 'NO', 'tiller'),
  ('toensberg', 'Tønsberg', 'Tønsberg', 'NO', 'toensberg'),
  ('vestby', 'Vestby', 'Vestby', 'NO', 'vestby'),
  ('vinstra', 'Vinstra', 'Vinstra', 'NO', 'vinstra'),
  ('voss', 'Voss', 'Voss', 'NO', 'voss'),
  ('vaagsbygd', 'Vågsbygd', 'Kristiansand S', 'NO', 'vaagsbygd'),
  ('aalesund', 'Ålesund', 'Ålesund', 'NO', 'aalesund'),
  ('se-barkarby', 'Barkarby (Stockholm)', 'Järfälla', 'SE', 'barkarby'),
  ('se-bolanderna', 'Boländerna', 'Uppsala', 'SE', 'bolanderna'),
  ('se-borlange', 'Borlänge', 'Borlänge', 'SE', 'borlange'),
  ('se-erikslund', 'Erikslund (Västerås)', 'Västerås', 'SE', 'erikslund'),
  ('se-eslov', 'Eslöv', 'Eslöv', 'SE', 'eslov'),
  ('se-falkenberg', 'Falkenberg', 'Falkenberg', 'SE', 'falkenberg'),
  ('se-gavle', 'Gävle', 'Gävle', 'SE', 'gavle'),
  ('se-halmstad', 'Halmstad', 'Halmstad', 'SE', 'halmstad'),
  ('se-jagersro', 'Jägersro (Malmö)', 'Malmö', 'SE', 'jagersro'),
  ('se-karlskrona', 'Karlskrona', 'Lyckeby', 'SE', 'karlskrona'),
  ('se-kristianstad', 'Kristianstad', 'Kristianstad', 'SE', 'kristianstad'),
  ('se-kristinehamn', 'Kristinehamn', 'Kristinehamn', 'SE', 'kristinehamn'),
  ('se-kungenskurva', 'Kungens Kurva', 'Kungens Kurva', 'SE', 'kungenskurva'),
  ('se-kungsbacka', 'Kungsbacka', 'Kungsbacka', 'SE', 'kungsbacka'),
  ('se-landskrona', 'Landskrona', 'Landskrona', 'SE', 'landskrona'),
  ('se-linkoping', 'Linköping', 'Linköping', 'SE', 'linkoping'),
  ('se-ljungby', 'Ljungby', 'Ljungby', 'SE', 'ljungby'),
  ('se-ludvika', 'Ludvika', 'Ludvika', 'SE', 'ludvika'),
  ('se-lanna', 'Länna (Stockholm)', 'Skogås', 'SE', 'lanna'),
  ('se-loddekopinge', 'Löddeköpinge', 'Löddeköpinge', 'SE', 'loddekopinge'),
  ('se-malmo', 'Malmö (Mobilia)', 'Malmö', 'SE', 'malmo'),
  ('se-mora', 'Mora', 'Mora', 'SE', 'mora'),
  ('se-motala', 'Motala', 'Motala', 'SE', 'motala'),
  ('se-norrkoping', 'Norrköping', 'Norrköping', 'SE', 'norrkoping'),
  ('se-nassjo', 'Nässjö', 'Nässjö', 'SE', 'nassjo'),
  ('se-sandviken', 'Sandviken', 'Sandviken', 'SE', 'sandviken'),
  ('se-sjobo', 'Sjöbo', 'Sjöbo', 'SE', 'sjobo'),
  ('se-skovde', 'Skövde', 'Skövde', 'SE', 'skovde'),
  ('se-stenhagen', 'Stenhagen (Uppsala)', 'Uppsala', 'SE', 'stenhagen'),
  ('se-sundsvall', 'Sundsvall', 'Sundsvall', 'SE', 'sundsvall'),
  ('se-vetlanda', 'Vetlanda', 'Vetlanda', 'SE', 'vetlanda'),
  ('se-vala', 'Väla', 'Ödåkra-Väla', 'SE', 'vala'),
  ('se-varnamo', 'Värnamo', 'Värnamo', 'SE', 'varnamo'),
  ('se-vastervik', 'Västervik', 'Västervik', 'SE', 'vastervik'),
  ('se-vaxjo', 'Växjö', 'Växjö', 'SE', 'vaxjo'),
  ('se-orebro', 'Örebro', 'Örebro', 'SE', 'orebro')
) as v(id, name, city, country, slug)
on conflict (id) do update set
  city         = coalesce(public.stores.city, excluded.city),
  country      = excluded.country,
  thansen_slug = coalesce(public.stores.thansen_slug, excluded.thansen_slug);

-- ---------------------------------------------------------------------------
-- 3) Ta en butikk i bruk
-- ---------------------------------------------------------------------------
-- Kopierer landets Thansen-katalog inn i butikken (arkivet) og markerer den aktiv.
-- Trygg å kalle flere ganger.
create or replace function public._activate_store(p_store text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_country text;
begin
  update public.stores set active = true where id = p_store and not active
  returning country into v_country;
  if not found then return false; end if;
  insert into public.bikes (store_id, source, source_id, name, price, frame, item_number, availability,
                            image_url, source_url, outlet, specs, spare_parts, wheel_size, color, color_name,
                            descr, items, display_status, x, y, hidden, discontinued, last_synced)
  select distinct on (b.source_id)
         p_store, b.source, b.source_id, b.name, b.price, '', b.item_number, b.availability,
         b.image_url, b.source_url, b.outlet, b.specs, b.spare_parts, b.wheel_size, b.color, b.color_name,
         b.descr, '[]'::jsonb, 'non_display', b.x, b.y, b.outlet, b.discontinued, b.last_synced
  from public.bikes b join public.stores s on s.id = b.store_id
  where b.source = 'thansen' and s.country = v_country and s.id <> p_store
  order by b.source_id, b.last_synced desc nulls last
  on conflict (store_id, source, source_id) where source is not null do nothing;
  return true;
end $function$;
revoke all on function public._activate_store(text) from public, anon, authenticated;

-- Første ansatt i en butikk (invitasjonskode, kontrollpanelet, add_store_member) tar den i bruk.
create or replace function public._store_member_activates()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform public._activate_store(new.store_id);
  return new;
end $function$;
revoke all on function public._store_member_activates() from public, anon, authenticated;
drop trigger if exists store_members_activate on public.store_members;
create trigger store_members_activate after insert on public.store_members
  for each row execute function public._store_member_activates();

-- IT kan ta en butikk i bruk uten å legge til ansatte (f.eks. for å forberede Velodex).
create or replace function public.activate_store(p_auth_tag text, p_auth_pw text, p_store text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if public.account_role(p_auth_tag, p_auth_pw) is distinct from 'dev' then raise exception 'Krever IT-tilgang'; end if;
  if not exists (select 1 from public.stores where id = p_store) then raise exception 'Ukjent butikk'; end if;
  perform public._activate_store(p_store);
  return true;
end $function$;

-- Ny butikk fra «+ Ny butikk»: norsk, aktiv, med norsk katalog (som før, men bare NO).
create or replace function public.create_store(p_auth_tag text, p_auth_pw text, p_id text, p_name text)
 returns table (id text, name text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_id text := lower(btrim(coalesce(p_id,'')));
begin
  if public.account_role(p_auth_tag, p_auth_pw) is distinct from 'dev' then raise exception 'Krever IT-tilgang'; end if;
  if v_id !~ '^[a-z0-9][a-z0-9-]{1,31}$' then raise exception 'Butikk-id: 2–32 tegn, a–z, 0–9 og bindestrek'; end if;
  if nullif(btrim(coalesce(p_name,'')),'') is null then raise exception 'Butikken må ha et navn'; end if;
  if exists (select 1 from public.stores s where s.id = v_id) then raise exception 'Butikken finnes allerede'; end if;
  insert into public.stores (id, name, country, active) values (v_id, btrim(p_name), 'NO', false);
  perform public._activate_store(v_id);
  return query select s.id, s.name from public.stores s where s.id = v_id;
end $function$;

-- ---------------------------------------------------------------------------
-- 4) Butikkvelgeren får land, by og status (returtypen endres → drop + create)
-- ---------------------------------------------------------------------------
drop function if exists public.list_stores(text, text);
create function public.list_stores(p_auth_tag text default null, p_auth_pw text default null)
 returns table (id text, name text, country text, city text, active boolean)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_role text;
begin
  if p_auth_tag is null then
    return query select s.id, s.name, s.country, s.city, s.active from public.stores s order by s.country, s.name;
    return;
  end if;
  v_role := public.account_role(p_auth_tag, p_auth_pw);
  if v_role is null then raise exception 'Logg inn først'; end if;
  if v_role = 'dev' then
    return query select s.id, s.name, s.country, s.city, s.active from public.stores s order by s.country, s.name;
  else
    return query select s.id, s.name, s.country, s.city, s.active from public.stores s
      join public.store_members m on m.store_id = s.id and m.tag = upper(p_auth_tag)
      order by s.country, s.name;
  end if;
end $function$;

-- ---------------------------------------------------------------------------
-- 5) Import per land
-- ---------------------------------------------------------------------------
-- Som stores_v2, men bare aktive butikker i produktets land (p->>'country', standard NO),
-- og lager matches på thansen_store_id eller thansen_slug.
create or replace function public.import_thansen_bike(p jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare r record; v_country text := upper(coalesce(nullif(p->>'country',''),'NO'));
begin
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
    discontinued=false, last_synced=now();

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

-- «Utgått»-feiingen per land: en norsk import skal aldri merke svenske sykler som utgått.
create or replace function public.mark_thansen_discontinued_country(p_seen jsonb, p_country text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare n int;
begin
  if jsonb_array_length(coalesce(p_seen,'[]'::jsonb)) = 0 then return 0; end if;
  update public.bikes b set discontinued = true
    from public.stores s
   where s.id = b.store_id and s.country = upper(p_country)
     and b.source = 'thansen' and b.discontinued = false
     and b.source_id not in (select jsonb_array_elements_text(p_seen));
  get diagnostics n = row_count; return n;
end $function$;

create or replace function public.count_active_thansen_country(p_country text)
 returns integer
 language sql
 security definer
 set search_path to 'public'
as $function$
  select count(distinct b.source_id)::int from public.bikes b join public.stores s on s.id = b.store_id
  where b.source = 'thansen' and not b.discontinued and s.country = upper(p_country);
$function$;

-- Hvilke land har aktive butikker (importen hopper over land uten butikker i bruk).
create or replace function public.thansen_countries()
 returns table (country text, stores integer)
 language sql
 security definer
 set search_path to 'public'
as $function$
  select s.country, count(*)::int from public.stores s where s.active group by s.country order by s.country;
$function$;

create or replace function public.auto_place_stores()
 returns table (id text, thansen_store_id text)
 language sql
 security definer
 set search_path to 'public'
as $function$
  select s.id, coalesce(s.thansen_store_id, s.thansen_slug) from public.stores s
  where s.active and s.auto_place and coalesce(s.thansen_store_id, s.thansen_slug) is not null order by s.id
$function$;

-- ---------------------------------------------------------------------------
-- 6) Rettigheter
-- ---------------------------------------------------------------------------
revoke all on function public.list_stores(text, text) from public;
grant execute on function public.list_stores(text, text) to anon, authenticated;
revoke all on function public.activate_store(text, text, text) from public;
grant execute on function public.activate_store(text, text, text) to anon, authenticated;
revoke all on function public.create_store(text, text, text, text) from public;
grant execute on function public.create_store(text, text, text, text) to anon, authenticated;
revoke all on function public.mark_thansen_discontinued_country(jsonb, text) from public, anon, authenticated;
revoke all on function public.count_active_thansen_country(text) from public, anon, authenticated;
revoke all on function public.thansen_countries() from public, anon, authenticated;
revoke all on function public.auto_place_stores() from public, anon, authenticated;
revoke all on function public.import_thansen_bike(jsonb) from public, anon, authenticated;
grant execute on function public.mark_thansen_discontinued_country(jsonb, text) to service_role;
grant execute on function public.count_active_thansen_country(text) to service_role;
grant execute on function public.thansen_countries() to service_role;
grant execute on function public.auto_place_stores() to service_role;
grant execute on function public.import_thansen_bike(jsonb) to service_role;

commit;

create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now());
insert into public.schema_migrations (name) values ('stores_v3.sql') on conflict do nothing;
notify pgrst, 'reload schema';

-- Sjekk: NO | 57+ butikker, SE | 36 butikker
select country, count(*) as butikker, count(*) filter (where active) as i_bruk from public.stores group by country order by country;
