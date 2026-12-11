import { createClient } from '@supabase/supabase-js';

export function makeClient(url, serviceRoleKey){
  return createClient(url, serviceRoleKey, { auth: { persistSession: false } });
}

export async function upsertBike(client, bike){
  const { error } = await client.rpc('import_thansen_bike', { p: bike });
  if (error) throw new Error('upsertBike failed: ' + error.message);
}

export async function markDiscontinued(client, seenIds){
  const { data, error } = await client.rpc('mark_thansen_discontinued', { p_seen: seenIds });
  if (error) throw new Error('markDiscontinued failed: ' + error.message);
  return data;
}

// How many distinct Thansen products are currently active — used to sanity-check the
// discontinued-sweep against partial Algolia results. Counts products, not rows: since
// stores_v1 every product has one row per store, so a row count would grow with each
// new store and make every normal run look "partial".
export async function countActiveThansen(client){
  const { data, error } = await client.rpc('count_active_thansen');
  if (error) throw new Error('countActiveThansen failed: ' + error.message);
  return Number(data) || 0;
}

/* stores_v3: hvilke land har butikker i bruk. null = databasen har ikke stores_v3 ennå
   (da importeres bare Norge, akkurat som før). */
export async function thansenCountries(client){
  const { data, error } = await client.rpc('thansen_countries');
  if (error) return null;
  return new Map((data || []).map(r => [r.country, Number(r.stores) || 0]));
}

// Utgått-feiing og telling per land (stores_v3). Et svensk løp skal aldri røre norske sykler.
export async function markDiscontinuedCountry(client, seenIds, country){
  const { data, error } = await client.rpc('mark_thansen_discontinued_country', { p_seen: seenIds, p_country: country });
  if (error) throw new Error('markDiscontinuedCountry failed: ' + error.message);
  return data;
}
export async function countActiveThansenCountry(client, country){
  const { data, error } = await client.rpc('count_active_thansen_country', { p_country: country });
  if (error) throw new Error('countActiveThansenCountry failed: ' + error.message);
  return Number(data) || 0;
}
