// Lager per Thansen-butikk → supabase import_thansen_bike(p.stock_stores) → automatisk
// plassering i Velodex (supabase/stores_v2.sql).
//
// Returnerer en liste med Thansen-butikknumre der produktet er på lager, eller null når
// treffet ikke sier noe om lager per butikk. null betyr «ingen endring i plassering» —
// importen oppfører seg da som før.
//
// Bekreftet 2026-12-11: søkeindeksen har IKKE lager per butikk (bare in_stock, has_offers,
// offers=[]). Produktsiden viser «Lagervara i 4 butiker», og lista over butikker hentes av
// nettsiden når man trykker «Velg butikk». Den forespørselen må kartlegges før dette kan
// fylles inn — resten av kjeden (stores_v2/v3/v4) er ferdig og testet.
export function stockStoresFromHit(hit){
  void hit;
  return null;
}
