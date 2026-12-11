// Thansen renders its bike listings client-side via Algolia. We query the SAME public,
// search-only credentials the website exposes in its own page source (NOT secrets), against
// the same index — so this reads exactly what a visitor's browser would, no site scraping.
const APP_ID = 'OD48YHEOTK';
const SEARCH_KEY = '62be5f66604910c596a0da1f567c3237';
const INDEX = 'thansen_no_products';

export function algoliaUrl(appId = APP_ID, index = INDEX){
  return `https://${appId}-dsn.algolia.net/1/indexes/${index}/query`;
}

// Only the real bike categories (complete bikes with frame numbers)
const BIKE_FACETS = [[
  'al_menu.lvl2:Sykkel > Sykler > Elsykler',
  'al_menu.lvl2:Sykkel > Sykler > Barnesykler 12-18" (1-6 år)',
  'al_menu.lvl2:Sykkel > Sykler > Juniorsykler 20-26" (6-14 år)',
  'al_menu.lvl2:Sykkel > Sykler > Mountainbikes',
  'al_menu.lvl2:Sykkel > Sykler > Herresykler',
  'al_menu.lvl2:Sykkel > Sykler > Damesykler',
  'al_menu.lvl2:Sykkel > Sykler > Racer  Gravel',
  'al_menu.lvl2:Sykkel > Sykler > Sammenleggbare sykler'
]];

// fetchJson(url, options) -> parsed JSON. Injected so tests can stub the network.
// Pages through the index (Algolia caps hitsPerPage at 1000) so partial results
// can't masquerade as the full catalogue and trigger a false discontinued-sweep.
/* Én katalog per land. Svenske butikker selger svenske produkter (egne varenumre og priser
   i SEK) fra thansen.se. Den svenske indeksen og kategorinavnene er ikke bekreftet fra
   utviklingsmiljøet (Algolia er blokkert der): vi spør på hele «Cykel > Cyklar» og beholder
   bare treff med en URL under de kompletta cykelkategoriene på thansen.se/cykel/cyklar
   (ikke sparkcyklar/rullatorer). Gir det 0 treff, hoppes Sverige over uten å skrive noe. */
export const COUNTRIES = {
  NO: {
    country: 'NO', index: INDEX, base: 'https://www.thansen.no',
    facetFilters: BIKE_FACETS, keep: () => true,
    spareFacet: 'node_tree.name:Reservedeler',
  },
  SE: {
    country: 'SE', index: 'thansen_se_products', base: 'https://www.thansen.se',
    facetFilters: [['al_menu.lvl1:Cykel > Cyklar']],
    keep: h => /\/cykel\/cyklar\/(elcykel|barncyklar|juniorcyklar|mountainbikes|herrcyklar|damcyklar|racer-gravel|hopfallbara|bmx|laadcykel)/i.test(h.url || ''),
    spareFacet: 'node_tree.name:Reservdelar',
  },
};

export async function fetchBikeHits(fetchJson, { hitsPerPage = 1000, cfg = COUNTRIES.NO } = {}){
  const all = [];
  let page = 0, nbPages = 1;
  do {
    const body = JSON.stringify({ query: '', hitsPerPage, page, facetFilters: cfg.facetFilters });
    const data = await fetchJson(algoliaUrl(APP_ID, cfg.index), {
      method: 'POST',
      headers: {
        'X-Algolia-Application-Id': APP_ID,
        'X-Algolia-API-Key': SEARCH_KEY,
        'Content-Type': 'application/json'
      },
      body
    });
    if (!data || !Array.isArray(data.hits)){
      throw new Error('Algolia returned no hits array: ' + ((data && data.message) || 'unknown'));
    }
    all.push(...data.hits);
    nbPages = Number.isInteger(data.nbPages) ? data.nbPages : 1;
    page += 1;
  } while (page < nbPages);
  return all.filter(h => h && h.url && cfg.keep(h)); // bare komplette sykler
}

export const defaultFetchJson = async (url, opts) => {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`Algolia HTTP ${res.status}`);
  return res.json();
};

export async function fetchSpareParts(fetchJson, model, { hitsPerPage = 50, cfg = COUNTRIES.NO } = {}){
  if (!model) return [];
  const body = JSON.stringify({
    query: model,
    hitsPerPage,
    facetFilters: [cfg.spareFacet]
  });
  const data = await fetchJson(algoliaUrl(APP_ID, cfg.index), {
    method: 'POST',
    headers: {
      'X-Algolia-Application-Id': APP_ID,
      'X-Algolia-API-Key': SEARCH_KEY,
      'Content-Type': 'application/json'
    },
    body
  });
  if (!data || !Array.isArray(data.hits)) return [];
  return data.hits
    .filter(h => h && h.item_number && h.url)
    .map(h => ({
      title:       String(h.title || '').trim(),
      item_number: String(h.item_number || '').trim(),
      price:       Math.round(Number(h.price) || 0),
      category:    (h.node_tree || []).slice(-1)[0]?.name || '',
    }));
}
