import { fetchBikeHits, fetchSpareParts, defaultFetchJson, COUNTRIES } from './algolia.js';
import { mapHitToBike } from './map.js';
import { makeClient, upsertBike, markDiscontinued, countActiveThansen,
         thansenCountries, markDiscontinuedCountry, countActiveThansenCountry } from './supabase.js';

const GRID_COLS = 5, GRID_DX = 340, GRID_DY = 460, GRID_X0 = 140, GRID_Y0 = 140;
const SPARE_DELAY_MS = 800; // polite delay between per-model spare-part queries
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Importerer ett lands katalog. Returnerer antall sykler, eller kaster ved feil.
async function importCountry(cfg, { client, dryRun, perCountry }){
  const hits = await fetchBikeHits(defaultFetchJson, { cfg });
  console.log(`[${cfg.country}] Algolia returned ${hits.length} complete-bike products`);

  const bikes = hits
    .map(h => mapHitToBike(h, { base: cfg.base, country: cfg.country }))
    .filter(b => b.source_id && b.name && b.item_number);

  // Safety: if mapping yielded nothing (API change / blocked key), abort WITHOUT writing.
  if (bikes.length === 0) return 0;

  // Enrich with spare parts — one Algolia query per UNIQUE model (cached across bikes).
  // A single model's lookup failure must not abort the whole run.
  const modelParts = new Map();
  for (const b of bikes){
    const model = b.specs?.model;
    if (!model || modelParts.has(model)) continue;
    try {
      const parts = await fetchSpareParts(defaultFetchJson, model, { cfg });
      modelParts.set(model, parts);
      if (parts.length) console.log(`  [${cfg.country}] spare parts for ${model}: ${parts.length} found`);
    } catch (e) {
      console.warn(`  [${cfg.country}] spare parts lookup failed for ${model}: ${e.message}`);
      modelParts.set(model, []);
    }
    await sleep(SPARE_DELAY_MS);
  }
  bikes.forEach(b => { b.spare_parts = modelParts.get(b.specs?.model) || []; });

  // Dense grid positions — only used on first insert (user-owned thereafter).
  bikes.forEach((b, i) => {
    b.x = GRID_X0 + (i % GRID_COLS) * GRID_DX;
    b.y = GRID_Y0 + Math.floor(i / GRID_COLS) * GRID_DY;
  });

  const seen = [];
  for (const b of bikes){
    seen.push(b.source_id);
    if (dryRun){
      console.log(`[dry-run ${cfg.country}] ${b.outlet ? '(outlet) ' : ''}${b.name} — ${b.price} kr — ${b.availability} — #${b.item_number} — specs:${b.specs?.gears || '?'}gir parts:${b.spare_parts.length}`);
    } else {
      const { spare_parts_count, ...payload } = b; // spare_parts_count is not a DB column
      await upsertBike(client, payload);
    }
  }
  // Discontinued-sweep guard: if this run saw far fewer bikes than are currently
  // active, the Algolia result was probably partial (outage, renamed category) —
  // sweeping then would hide real showroom bikes. Skip and let the next run retry.
  let disc = 0;
  if (!dryRun && seen.length){
    const count = perCountry ? countActiveThansenCountry(client, cfg.country) : countActiveThansen(client);
    const active = await count.catch(e => { console.warn('sweep count failed: ' + e.message); return null; });
    if (active !== null && active > 0 && seen.length < active * 0.7){
      console.warn(`[${cfg.country}] discontinued-sweep SKIPPED: saw ${seen.length} bikes vs ${active} active — looks partial`);
    } else {
      disc = perCountry ? await markDiscontinuedCountry(client, seen, cfg.country) : await markDiscontinued(client, seen);
    }
  }
  console.log(`[${cfg.country}] upserted=${bikes.length} discontinued=${disc} dryRun=${dryRun}`);
  return bikes.length;
}

async function main(){
  const dryRun = process.argv.includes('--dry-run');
  const client = dryRun ? null : makeClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE);

  // stores_v3 i databasen → import per land. Uten stores_v3 (null): bare Norge, som før.
  const countries = dryRun ? new Map([['NO', 1], ['SE', 1]]) : await thansenCountries(client);
  const perCountry = countries !== null;

  // Norge: som før. 0 sykler = noe er galt hos Algolia → feil (gir issue i repoet).
  const n = await importCountry(COUNTRIES.NO, { client, dryRun, perCountry });
  if (n === 0){
    console.error('Aborting: 0 bikes mapped for NO. No writes performed.');
    process.exit(1);
  }

  // Sverige: bare når databasen har stores_v3 og minst én svensk butikk er tatt i bruk.
  // Feil her stopper ikke importen — den svenske indeksen er ikke bekreftet ennå.
  if (perCountry && (countries.get('SE') || 0) > 0){
    try {
      const m = await importCountry(COUNTRIES.SE, { client, dryRun, perCountry });
      if (m === 0) console.warn('[SE] 0 bikes mapped — skipped Sweden (index/category names need checking). No SE writes.');
    } catch (e) {
      console.warn('[SE] import failed, skipped: ' + e.message);
    }
  } else {
    console.log('[SE] skipped: ' + (perCountry ? 'no Swedish store in use' : 'database has no stores_v3'));
  }
}

main().catch(e => { console.error(e); process.exit(1); });
