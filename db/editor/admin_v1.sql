-- Kontrollpanel (admin_v1) + TMID ut av Fredrikstad / tittel IT. Lim inn hele fila i Supabase SQL Editor og kjør.
-- Siste resultat skal vise: TMID | IT | dev | (ingen butikker)

-- admin_v1: Kontrollpanel (admin.html) — IKKE KJØRT.
-- Krever stores_v1 + stores_v2. Kjøres med: node --env-file=db/.env db/run.mjs supabase/admin_v1.sql
-- Fra mobil: lim inn db/editor/admin_v1.sql i Supabase SQL Editor (samme innhold + TMID-endringen).
--
-- Kontrollpanelet gjenbruker RPC-ene som finnes (update_coworker, set_role, reset_password,
-- add_store_member, remove_store_member, set_invite_code, get_invite_code). Denne
-- migreringen legger bare til det som manglet:
--
--   admin_overview           alle ansatte med butikker, rolle og innlogginger + butikkene
--   admin_create_coworker    ny ansatt i én eller flere butikker (dev: også uten butikk),
--                            valgfritt med startpassord så kontoen kan brukes med en gang
--   admin_delete_coworker    slett en konto helt (ikke bare fra én butikk)
--   admin_logout_everywhere  logg en ansatt ut på alle enheter
--   admin_update_store       navn / Thansen-butikknr. / automatisk plassering (kun dev)
--   set_role                 samme som før, men nekter å fjerne den siste dev-kontoen
--   update_coworker, reset_password, register_account: hierarkiet under
--
-- Hierarki: nye kontoer velger ikke stilling selv (blir Butikkmedarbeider). IT utnevner
-- butikksjefer (rolle + tittel). En butikksjef setter stilling (Deltid/Butikkmedarbeider/BCT)
-- for medarbeiderne i egne butikker, men kan ikke endre andre butikksjefer eller IT,
-- ikke sin egen stilling, og ikke gi tittelen Butikksjef eller IT.
--
-- Tilgang (samme modell som stores_v1, håndhevet her i databasen):
--   * dev ser og forvalter alle ansatte og butikker.
--   * butikksjef (manager) ser bare ansatte som deler minst én butikk med seg, og bare
--     butikkene sine. Kan ikke endre roller, ikke røre andre butikksjefer/IT, og kan bare slette en
--     konto helt når alle butikkene kontoen står i, også er butikksjefens.
--
-- Test: node --env-file=db/.env db/run.mjs db/test_admin.sql (rulles tilbake)

begin;

-- ---------------------------------------------------------------------------
-- Hjelper: rolle for innlogget konto, krever butikksjef eller dev
-- ---------------------------------------------------------------------------
create or replace function public._require_admin(p_auth_tag text, p_auth_pw text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_role text;
begin
  v_role := public.account_role(p_auth_tag, p_auth_pw);
  if v_role is null then raise exception 'Logg inn først'; end if;
  if v_role not in ('manager','dev') then raise exception 'Krever butikksjef-tilgang'; end if;
  return v_role;
end $function$;
revoke all on function public._require_admin(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Oversikt
-- ---------------------------------------------------------------------------
create or replace function public.admin_overview(p_auth_tag text, p_auth_pw text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_role text; v_me text := upper(p_auth_tag); v_stores text[];
begin
  v_role := public._require_admin(p_auth_tag, p_auth_pw);
  if v_role = 'dev' then
    select coalesce(array_agg(id), '{}') into v_stores from public.stores;
  else
    select coalesce(array_agg(store_id), '{}') into v_stores from public.store_members where tag = v_me;
  end if;

  return jsonb_build_object(
    'me', jsonb_build_object('tag', v_me, 'role', v_role),
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'name', s.name, 'invite_code', s.invite_code,
               'thansen_store_id', s.thansen_store_id, 'auto_place', s.auto_place,
               'members', (select count(*) from public.store_members m where m.store_id = s.id))
             order by s.name)
      from public.stores s where s.id = any(v_stores)), '[]'::jsonb),
    'coworkers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'tag', c.tag, 'name', c.name, 'color', c.color, 'title', c.title, 'role', c.role,
               'has_account', c.pass_hash is not null, 'created_at', c.created_at,
               -- butikksjef ser bare medlemskap i egne butikker
               'stores', coalesce((select jsonb_agg(m.store_id order by m.store_id)
                                   from public.store_members m
                                   where m.tag = c.tag and m.store_id = any(v_stores)), '[]'::jsonb),
               'other_stores', (select count(*) from public.store_members m
                                where m.tag = c.tag and not (m.store_id = any(v_stores))),
               'sessions', (select count(*) from public.sessions x where x.tag = c.tag and x.expires_at > now()),
               'last_login', (select max(x.created_at) from public.sessions x where x.tag = c.tag))
             order by c.name, c.tag)
      from public.coworkers c
      where v_role = 'dev'
         or exists (select 1 from public.store_members m
                    where m.tag = c.tag and m.store_id = any(v_stores))), '[]'::jsonb)
  );
end $function$;

-- ---------------------------------------------------------------------------
-- Ny ansatt
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_coworker(p_auth_tag text, p_auth_pw text, p_tag text, p_name text,
                                                        p_color text, p_title text, p_stores jsonb, p_password text)
 returns coworkers_public
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare v_role text; v_tag text := upper(btrim(coalesce(p_tag,''))); v_store text; r public.coworkers_public;
begin
  v_role := public._require_admin(p_auth_tag, p_auth_pw);
  if v_tag !~ '^[A-ZÆØÅ0-9]{4}$' then raise exception 'Koden må være 4 tegn (A-Å eller 0-9)'; end if;
  if exists (select 1 from public.coworkers where tag = v_tag) then
    raise exception 'Koden % finnes allerede — legg personen til i butikken i stedet', v_tag;
  end if;
  if p_stores is null or jsonb_typeof(p_stores) <> 'array' then p_stores := '[]'::jsonb; end if;
  if jsonb_array_length(p_stores) = 0 and v_role <> 'dev' then
    raise exception 'Velg minst én butikk';
  end if;
  for v_store in select jsonb_array_elements_text(p_stores) loop
    perform public._require_store_manager(p_auth_tag, p_auth_pw, v_store);
  end loop;
  if v_role <> 'dev' and public._reserved_title(p_title) then
    raise exception 'Kun IT kan gi tittelen %', btrim(p_title);
  end if;
  if nullif(p_password,'') is not null and length(p_password) < 4 then
    raise exception 'Passord må ha minst 4 tegn';
  end if;

  insert into public.coworkers (tag, name, color, title, pass_hash)
  values (v_tag, coalesce(nullif(btrim(p_name),''),'Ansatt'),
          coalesce(public._clean_color(nullif(p_color,''), null), '#004595'),
          coalesce(nullif(btrim(p_title),''),'Butikkmedarbeider'),
          case when nullif(p_password,'') is null then null else crypt(p_password, gen_salt('bf')) end);
  insert into public.store_members (store_id, tag, added_by)
  select s, v_tag, upper(p_auth_tag) from jsonb_array_elements_text(p_stores) s
  on conflict do nothing;
  select * into r from public.coworkers_public where tag = v_tag; return r;
end $function$;

-- ---------------------------------------------------------------------------
-- Slett konto helt
-- ---------------------------------------------------------------------------
create or replace function public.admin_delete_coworker(p_auth_tag text, p_auth_pw text, p_target text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_role text; v_tag text := upper(p_target); t_role text;
begin
  v_role := public._require_over(p_auth_tag, p_auth_pw, p_target);
  if v_tag = upper(p_auth_tag) then raise exception 'Du kan ikke slette din egen konto'; end if;
  select role into t_role from public.coworkers where tag = v_tag;
  if not found then raise exception 'Ukjent ansattkode'; end if;
  if v_role <> 'dev' then
    if t_role = 'dev' then raise exception 'Kun IT (dev) kan slette dev-kontoer'; end if;
    if exists (select 1 from public.store_members t
               where t.tag = v_tag
                 and not exists (select 1 from public.store_members a
                                 where a.tag = upper(p_auth_tag) and a.store_id = t.store_id)) then
      raise exception 'Personen står også i en butikk du ikke er butikksjef i — fjern fra din butikk i stedet';
    end if;
  end if;
  delete from public.sessions where tag = v_tag;
  delete from public.coworkers where tag = v_tag;   -- store_members følger med (on delete cascade)
end $function$;

-- ---------------------------------------------------------------------------
-- Logg ut overalt
-- ---------------------------------------------------------------------------
create or replace function public.admin_logout_everywhere(p_auth_tag text, p_auth_pw text, p_target text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_role text; n integer;
begin
  v_role := public._require_over(p_auth_tag, p_auth_pw, p_target);
  delete from public.sessions where tag = upper(p_target);
  get diagnostics n = row_count;
  return n;
end $function$;

-- ---------------------------------------------------------------------------
-- Butikkinnstillinger (kun dev)
-- ---------------------------------------------------------------------------
create or replace function public.admin_update_store(p_auth_tag text, p_auth_pw text, p_store text, p_name text,
                                                     p_thansen_store_id text, p_auto_place boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if public.account_role(p_auth_tag, p_auth_pw) is distinct from 'dev' then raise exception 'Krever IT-tilgang'; end if;
  if nullif(btrim(coalesce(p_name,'')),'') is null then raise exception 'Butikken må ha et navn'; end if;
  update public.stores
     set name = btrim(p_name),
         thansen_store_id = nullif(btrim(coalesce(p_thansen_store_id,'')),''),
         auto_place = coalesce(p_auto_place, auto_place)
   where id = p_store;
  if not found then raise exception 'Ukjent butikk'; end if;
end $function$;

-- ---------------------------------------------------------------------------
-- set_role: som før, men den siste dev-kontoen kan ikke miste dev
-- ---------------------------------------------------------------------------
create or replace function public.set_role(p_auth_tag text, p_auth_pw text, p_target text, p_role text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if public.account_role(p_auth_tag,p_auth_pw) is distinct from 'dev' then raise exception 'Krever IT-tilgang'; end if;
  if p_role not in ('coworker','manager','dev') then raise exception 'Ugyldig rolle'; end if;
  if p_role <> 'dev'
     and exists (select 1 from public.coworkers where tag = upper(p_target) and role = 'dev')
     and (select count(*) from public.coworkers where role = 'dev') <= 1 then
    raise exception 'Kan ikke fjerne den siste IT-kontoen';
  end if;
  update public.coworkers set role = p_role where tag = upper(p_target);
  if not found then raise exception 'Ukjent ansattkode'; end if;
end $function$;

-- ---------------------------------------------------------------------------
-- Hierarki (Tobias, 10.12.2026): nye kontoer velger ikke stilling selv. IT (dev)
-- utnevner butikksjefer; en butikksjef setter stilling for medarbeiderne i sine butikker,
-- men kan ikke endre andre butikksjefer/IT eller gi noen tittelen Butikksjef/IT.
-- ---------------------------------------------------------------------------

-- Som _require_manager_of, men en butikksjef når bare medarbeidere (og seg selv).
create or replace function public._require_over(p_auth_tag text, p_auth_pw text, p_target text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_role text;
begin
  v_role := public._require_manager_of(p_auth_tag, p_auth_pw, p_target);
  if v_role <> 'dev' and upper(p_target) <> upper(p_auth_tag)
     and exists (select 1 from public.coworkers where tag = upper(p_target) and role <> 'coworker') then
    raise exception 'Kun IT kan endre butikksjefer og IT-kontoer';
  end if;
  return v_role;
end $function$;
revoke all on function public._require_over(text, text, text) from public, anon, authenticated;

-- Titler bare IT kan gi
create or replace function public._reserved_title(p_title text)
 returns boolean language sql immutable as $$ select coalesce(btrim(p_title),'') in ('Butikksjef','IT') $$;

create or replace function public.update_coworker(p_auth_tag text, p_auth_pw text, p_tag text, p_name text, p_color text, p_title text)
 returns coworkers_public
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare r public.coworkers_public; v_role text; v_old text;
begin
  v_role := public._require_over(p_auth_tag, p_auth_pw, p_tag);
  select title into v_old from public.coworkers where tag = upper(p_tag);
  if not found then raise exception 'Coworker not found'; end if;
  if v_role <> 'dev' and nullif(p_title,'') is not null and p_title is distinct from v_old then
    if upper(p_tag) = upper(p_auth_tag) then raise exception 'Du kan ikke endre din egen stilling — spør IT'; end if;
    if public._reserved_title(p_title) then raise exception 'Kun IT kan gi tittelen %', p_title; end if;
  end if;
  update public.coworkers set name=coalesce(nullif(trim(p_name),''),name),
    color=coalesce(public._clean_color(nullif(p_color,''), null), color),
    title=coalesce(nullif(p_title,''),title)
  where tag=upper(p_tag);
  select * into r from public.coworkers_public where tag=upper(p_tag); return r;
end $function$;

create or replace function public.reset_password(p_auth_tag text, p_auth_pw text, p_target text, p_new text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
begin
  perform public._require_over(p_auth_tag, p_auth_pw, p_target);
  if length(coalesce(p_new,'')) < 4 then raise exception 'Nytt passord må ha minst 4 tegn'; end if;
  update public.coworkers set pass_hash = crypt(p_new, gen_salt('bf')) where tag = upper(p_target);
  if not found then raise exception 'Ukjent ansattkode'; end if;
  delete from public.sessions where tag = upper(p_target);   -- logg ut alle enheter
end $function$;

-- Registrering: stillingen settes ikke lenger av den som registrerer seg (p_title ignoreres,
-- signaturen beholdes så eldre sider ikke feiler). Ny konto = Butikkmedarbeider; en konto
-- som butikksjefen har lagt inn på forhånd beholder tittelen den fikk.
create or replace function public.register_account(p_tag text, p_name text, p_title text, p_color text, p_password text, p_invite text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare ex public.coworkers; v_store text;
begin
  select id into v_store from public.stores
   where invite_code is not null and invite_code = btrim(coalesce(p_invite,''));
  if v_store is null then
    raise exception 'Feil invitasjonskode — spør butikksjefen';
  end if;
  if upper(p_tag) !~ '^[A-ZÆØÅ0-9]{4}$' then raise exception 'Koden må være 4 tegn (A-Å eller 0-9)'; end if;
  if length(coalesce(p_password,'')) < 4 then raise exception 'Passord må ha minst 4 tegn'; end if;
  select * into ex from public.coworkers where tag = upper(p_tag);
  if found then
    if ex.pass_hash is not null then raise exception 'Det finnes allerede en konto for denne koden'; end if;
    if coalesce(ex.role,'coworker') <> 'coworker' then
      raise exception 'Denne kontoen må aktiveres av IT (TMID)';
    end if;
    update public.coworkers set pass_hash = crypt(p_password, gen_salt('bf')),
      name  = coalesce(nullif(trim(p_name),''), name),
      color = coalesce(public._clean_color(nullif(p_color,''), null), color)
    where tag = upper(p_tag);
  else
    insert into public.coworkers (tag,name,color,title,role,pass_hash)
    values (upper(p_tag), coalesce(nullif(trim(p_name),''),'Ansatt'),
            coalesce(public._clean_color(nullif(p_color,''), null), '#004595'),
            'Butikkmedarbeider', 'coworker', crypt(p_password, gen_salt('bf')));
  end if;
  insert into public.store_members (store_id, tag, added_by)
  values (v_store, upper(p_tag), 'invite') on conflict do nothing;
  return public._issue_session(p_tag);
end $function$;

-- Butikksjef kan bare fjerne medarbeidere (og seg selv) fra butikken, ikke andre butikksjefer/IT.
create or replace function public._guard_under(p_auth_tag text, p_role text, p_target text)
 returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if p_role <> 'dev' and upper(p_target) <> upper(p_auth_tag)
     and exists (select 1 from public.coworkers where tag = upper(p_target) and role <> 'coworker') then
    raise exception 'Kun IT kan endre butikksjefer og IT-kontoer';
  end if;
end $function$;
revoke all on function public._guard_under(text, text, text) from public, anon, authenticated;

create or replace function public.remove_store_member(p_auth_tag text, p_auth_pw text, p_store text, p_tag text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform public._guard_under(p_auth_tag, public._require_store_manager(p_auth_tag, p_auth_pw, p_store), p_tag);
  delete from public.store_members where store_id = p_store and tag = upper(p_tag);
end $function$;

create or replace function public.delete_coworker(p_auth_tag text, p_auth_pw text, p_store text, p_tag text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform public._guard_under(p_auth_tag, public._require_store_manager(p_auth_tag, p_auth_pw, p_store), p_tag);
  delete from public.store_members where store_id = p_store and tag = upper(p_tag);
  if not exists (select 1 from public.store_members where tag = upper(p_tag)) then
    delete from public.coworkers where tag = upper(p_tag) and role <> 'dev';
  end if;
end $function$;

revoke all on function public.admin_overview(text, text) from public;
revoke all on function public.admin_create_coworker(text, text, text, text, text, text, jsonb, text) from public;
revoke all on function public.admin_delete_coworker(text, text, text) from public;
revoke all on function public.admin_logout_everywhere(text, text, text) from public;
revoke all on function public.admin_update_store(text, text, text, text, text, boolean) from public;
grant execute on function public.admin_overview(text, text) to anon, authenticated;
grant execute on function public.admin_create_coworker(text, text, text, text, text, text, jsonb, text) to anon, authenticated;
grant execute on function public.admin_delete_coworker(text, text, text) to anon, authenticated;
grant execute on function public.admin_logout_everywhere(text, text, text) to anon, authenticated;
grant execute on function public.admin_update_store(text, text, text, text, text, boolean) to anon, authenticated;
grant execute on function public.set_role(text, text, text, text) to anon, authenticated;

commit;

-- Dataendring (des. 2026): TMID ut av Fredrikstad, tittel «IT».
-- Kjøres med: node --env-file=db/.env db/run.mjs supabase/data_tmid_it.sql
-- (eller lim inn i Supabase SQL Editor — står også nederst i db/editor/admin_v1.sql).
--
-- TMID beholder rollen dev, og dev har tilgang til alle butikker uten medlemskap
-- (stores_v1). Så du kan fortsatt velge og redigere Fredrikstad — du vises bare ikke
-- lenger som ansatt der (ukeplan, fravær, tildeling).
begin;

do $$
begin
  if not exists (select 1 from public.coworkers where tag = 'TMID' and role = 'dev') then
    raise exception 'Avbrutt: TMID finnes ikke eller er ikke dev — da ville kontoen mistet butikktilgangen';
  end if;
end $$;

delete from public.store_members where tag = 'TMID' and store_id = 'fredrikstad';
update public.coworkers set title = 'IT' where tag = 'TMID';

-- Sjekk: skal vise TMID | IT | dev | (ingen butikker)
select c.tag, c.title, c.role,
       coalesce((select string_agg(m.store_id, ', ') from public.store_members m where m.tag = c.tag), '(ingen butikker)') as butikker
from public.coworkers c where c.tag = 'TMID';

commit;
