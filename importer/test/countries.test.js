import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchBikeHits, fetchSpareParts, COUNTRIES } from '../src/algolia.js';
import { mapHitToBike } from '../src/map.js';
import { thansenCountries, markDiscontinuedCountry } from '../src/supabase.js';

test('SE: queries the Swedish index and keeps only complete-bike URLs', async () => {
  let captured;
  const fake = async (url, opts) => { captured = { url, opts }; return { nbPages: 1, hits: [
    { url: '/cykel/cyklar/elcykel/elcykel-x/pn1' },
    { url: '/cykel/cyklar/juniorcyklar-6-14-aar/juniorcykel-24/n-1288219427/pn-233427665' },
    { url: '/cykel/cyklar/herrcyklar/herrcykel-y/pn2' },
    { url: '/cykel/cyklar/rullatorer/rullator/pn3' },
    { url: '/cykel/cyklar/springcyklar-och-sparkcyklar/spark/pn4' },
  ] }; };
  const hits = await fetchBikeHits(fake, { cfg: COUNTRIES.SE });
  assert.ok(captured.url.includes('thansen_se_products'));
  assert.deepEqual(hits.map(h => h.url), ['/cykel/cyklar/elcykel/elcykel-x/pn1',
    '/cykel/cyklar/juniorcyklar-6-14-aar/juniorcykel-24/n-1288219427/pn-233427665', '/cykel/cyklar/herrcyklar/herrcykel-y/pn2']);
  assert.ok(captured.opts.body.includes('node_tree.name:Cyklar'));
});

test('SE spare parts use the Swedish index and Reservdelar', async () => {
  let captured;
  await fetchSpareParts(async (url, opts) => { captured = { url, opts }; return { hits: [] }; }, '26.21', { cfg: COUNTRIES.SE });
  assert.ok(captured.url.includes('thansen_se_products'));
  assert.ok(captured.opts.body.includes('Reservdelar'));
});

test('mapHitToBike: Swedish base URL and country; Norway sends no country (old DBs unchanged)', () => {
  // ekte svensk URL-form (bekreftet): «/pn-233470504»
  const se = mapHitToBike({ url: '/cykel/cyklar/elcykel/el-cykel-city-2/n-1263330393/pn-233470504', title: 'T', price: 1, item_number: '9' }, { base: COUNTRIES.SE.base, country: 'SE' });
  assert.equal(se.source_url, 'https://www.thansen.se/cykel/cyklar/elcykel/el-cykel-city-2/n-1263330393/pn-233470504');
  assert.equal(se.source_id, '233470504');
  assert.equal(se.country, 'SE');
  const no = mapHitToBike({ url: '/x/pn1', title: 'T', price: 1, item_number: '9' }, { country: 'NO' });
  assert.equal(no.country, undefined);
});

test('thansenCountries returns null on a database without stores_v3', async () => {
  assert.equal(await thansenCountries({ rpc: async () => ({ data: null, error: { message: 'function does not exist' } }) }), null);
  const m = await thansenCountries({ rpc: async () => ({ data: [{ country: 'NO', stores: 3 }], error: null }) });
  assert.equal(m.get('NO'), 3);
});

test('markDiscontinuedCountry scopes the sweep to one country', async () => {
  let call;
  await markDiscontinuedCountry({ rpc: async (name, args) => { call = { name, args }; return { data: 0, error: null }; } }, ['a'], 'SE');
  assert.deepEqual(call, { name: 'mark_thansen_discontinued_country', args: { p_seen: ['a'], p_country: 'SE' } });
});
