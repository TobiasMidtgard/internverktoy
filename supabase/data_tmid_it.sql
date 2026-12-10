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
