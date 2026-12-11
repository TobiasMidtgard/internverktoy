/* Thansen Internverktøy — delt konfig + konto-innlogging (roller: dev > manager > coworker).
   v16: «Teknisk presisjon»-redesign — nye tokens (fonter, flater, bevegelse), re-skinnet
   modal/toast/knapper. DOM-kontrakten (klasser, data-attributter, keyframe-navn) er uendret. */
window.THelper = (function () {
  const SB_URL = 'https://tfjvgvrqngevsiuueixf.supabase.co';
  const SB_KEY = 'sb_publishable_O-gjCbc7E1pX-I0o9DawbQ_xbnV6uJY';
  const sb = (window.supabase && window.supabase.createClient)
    ? window.supabase.createClient(SB_URL, SB_KEY) : null;

  const SESSION_KEY = 'thelper.session';
  const TITLES = ['Deltid', 'Butikkmedarbeider', 'BCT', 'Butikksjef'];
  const LEVEL = { dev: 3, manager: 2, coworker: 1 };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- delt SVG-ikonbibliotek (erstatter emoji-ikoner i UI-et) ----------
     Strek-ikoner i Lucide/Feather-stil, 24x24, arver currentColor og skaleres med
     font-size via .th-ic. Dekorativt: aria-hidden — knapper trenger egen aria-label. */
  const ICONS = {
    lock:    '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock:  '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    bike:    '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>',
    board:   '<path d="M6 5v11"/><path d="M12 5v6"/><path d="M18 5v14"/>',
    book:    '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    external:'<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    link:    '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    wrench:  '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    gear:    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    disc:    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>',
    weight:  '<circle cx="12" cy="5" r="3"/><path d="M6.5 8a2 2 0 0 0-1.9 1.46L2.1 18.5A2 2 0 0 0 4 21h16a2 2 0 0 0 1.93-2.54L19.4 9.5A2 2 0 0 0 17.48 8Z"/>',
    banknote:'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><line x1="6" y1="12" x2="6.01" y2="12"/><line x1="18" y1="12" x2="18.01" y2="12"/>',
    vault:   '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="13" cy="12" r="4"/><line x1="13" y1="12" x2="13" y2="8.5"/><line x1="6.5" y1="17" x2="6.5" y2="19.5"/>',
    bolt:    '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    battery: '<rect x="1" y="6" width="18" height="12" rx="2"/><line x1="23" y1="13" x2="23" y2="11"/>',
    star:    '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    pencil:  '<path d="M17 3a2.83 2.83 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
    x:       '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    plus:    '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    'chevron-right': '<polyline points="9 18 15 12 9 6"/>',
    copy:    '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    terminal:'<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
    sync:    '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    clock:   '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
    calendar:'<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    search:  '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    'arrow-right': '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
  };
  function icon(name, cls = ''){
    return `<svg class="th-ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
  }

  /* ---------- session (lagrer KUN sesjonstoken, aldri passord) ----------
     localStorage så innloggingen overlever fane-/nettleserlukking (tokenet
     utløper server-side etter 30 dager, og kan trekkes tilbake med logg ut). */
  function getSession(){
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY));
      if (s && !s.token && s.pw) s.token = s.pw;   // eldre sesjoner (pre-token) — passordet godtas fortsatt av serveren
      return s;
    } catch { return null; }
  }
  function setSession(user, token){
    localStorage.setItem(SESSION_KEY, JSON.stringify({ user, token }));
    try { sessionStorage.removeItem(SESSION_KEY); } catch {}
  }
  function clearSession(){
    _stores = null;
    const s = getSession();
    if (s && s.token && sb) sb.rpc('logout_account', { p_tag: s.user.tag, p_token: s.token }).then(()=>{}, ()=>{});
    localStorage.removeItem(SESSION_KEY);
    try { sessionStorage.removeItem(SESSION_KEY); } catch {}
  }
  const getUser = () => { const s = getSession(); return s ? s.user : null; };
  const role    = () => { const u = getUser(); return u ? u.role : null; };
  const level   = () => LEVEL[role()] || 0;
  const canManage = () => level() >= 2;
  const isDev   = () => role() === 'dev';

  /* ---------- butikker (stores_v1) ----------
     Hver side viser én butikk om gangen. Valget huskes per enhet. Innlogget ser du bare
     butikkene du er medlem av (dev: alle); uten innlogging kan alle butikker vises, men
     ikke endres. Tilgangen håndheves i databasen — dette styrer bare hva UI-et tilbyr. */
  const STORE_KEY = 'thelper.store';
  let _stores = null;            // [{id,name}] for gjeldende innlogging, null = ikke hentet
  const storedStore = () => { try { return localStorage.getItem(STORE_KEY); } catch { return null; } };
  function setStore(id){ try { localStorage.setItem(STORE_KEY, id); } catch {} }
  const stores  = () => _stores || [];
  let _storesFailed = false;     // list_stores feilet (nett): fall tilbake til siste valg
  const storeId = () => {
    const want = storedStore();
    if (!_stores || _storesFailed) return want;   // før lasting / ved nettfeil: siste valg
    return (_stores.find(x => x.id === want) || _stores[0] || {}).id || null;
  };
  const storeName = () => (stores().find(x => x.id === storeId()) || {}).name || '';
  /* Valgt butikk med land/by/status (stores_v3). Eldre database uten disse feltene: norsk og i bruk. */
  const currentStore = () => stores().find(x => x.id === storeId()) || null;
  /* Kan innlogget konto skrive i valgt butikk? (lista er medlemskapene når man er logget inn) */
  const canEditStore = () => !!getUser() && !!_stores && _stores.some(x => x.id === storeId());

  async function loadStores(){
    if (!sb) { _stores = []; return _stores; }
    const s = getSession();
    const args = s ? { p_auth_tag: s.user.tag, p_auth_pw: s.token } : {};
    let { data, error } = await sb.rpc('list_stores', args);
    if (error && s) {                       // utløpt sesjon: vis butikkene uten innlogging
      ({ data, error } = await sb.rpc('list_stores', {}));
    }
    /* Nettfeil: behold siste valgte butikk i stedet for å late som brukeren ikke har noen.
       Før ga en kortvarig feil her «ikke lagt til i noen butikk» og et tomt sykkellerret.
       Redigering forblir av (canEditStore krever lista), lesing fungerer som før. */
    if (error) { _storesFailed = true; _stores = []; return _stores; }
    _storesFailed = false;
    _stores = data || [];
    const id = storeId();
    if (id && id !== storedStore()) setStore(id);
    return _stores;
  }

  /* Butikkvelgeren i `host`: en knapp med valgt butikk som åpner en søkbar liste (93 butikker
     i Norge og Sverige er for mange for en vanlig nedtrekksliste). Bytte laster siden på nytt —
     enkelt og sikkert, ingen side kan da blande data fra to butikker. Dev får «+ Ny butikk». */
  const RECENT_KEY = 'thelper.store.recent';
  const recentStores = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter(x => typeof x === 'string'); } catch { return []; } };
  function pushRecent(id){
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentStores().filter(x => x !== id)].slice(0, 4))); } catch {}
  }
  const COUNTRY_NAME = { NO: 'Norge', SE: 'Sverige' };
  const fold = v => String(v || '').toLowerCase().replace(/æ/g, 'ae').replace(/[øö]/g, 'o').replace(/[åä]/g, 'a')
                                    .normalize('NFD').replace(/[̀-ͯ]/g, '');
  const storeLabel = x => x ? x.name : (storeId() || 'Ingen butikk');
  function storeSelect(host){
    if (!host) return;
    injectCss();
    const list = stores(), cur = storeId();
    const curStore = list.find(x => x.id === cur);
    host.classList.add('th-store');
    const canPick = list.length > 1 || isDev();
    host.innerHTML = `<button type="button" class="th-store-btn" aria-haspopup="dialog" ${canPick ? '' : 'disabled'}
      title="${getUser() ? 'Bytt butikk' : 'Butikk (logg inn for å endre)'}"><span class="th-store-name">${esc(list.length || cur ? storeLabel(curStore) : 'Ingen butikk')}</span></button>`;
    host.querySelector('button').onclick = () => storePicker();
  }
  function storePicker(){
    injectCss();
    const list = stores(), cur = storeId();
    const byId = new Map(list.map(x => [x.id, x]));
    const ov = document.createElement('div'); ov.className = 'th-ov';
    ov.innerHTML = `<div class="th-dialog th-picker" role="dialog" aria-modal="true" aria-label="Velg butikk">
      <div class="th-dialog-head">Velg butikk</div>
      <input type="search" class="th-pick-q" placeholder="Søk etter butikk eller by…" autocomplete="off" aria-label="Søk etter butikk">
      <div class="th-pick-list" role="listbox"></div>
      <div class="th-row th-pick-foot">${isDev() ? '<button type="button" class="th-btn ghost" data-x="new">+ Ny butikk</button>' : ''}<button type="button" class="th-btn ghost" data-x="close">Lukk</button></div>
    </div>`;
    document.body.appendChild(ov);
    const q = ov.querySelector('.th-pick-q'), box = ov.querySelector('.th-pick-list');
    let rows = [], hi = -1;
    const close = () => { document.removeEventListener('keydown', onKey, true); ov.remove(); };
    const choose = id => {
      if (!id) return;
      pushRecent(id);
      if (id === cur) { close(); return; }
      setStore(id); location.reload();
    };
    const item = x => {
      const sub = x.city && !fold(x.name).includes(fold(x.city)) ? x.city : '';
      return `<div class="th-pick-item${x.id === cur ? ' cur' : ''}" role="option" data-id="${esc(x.id)}" aria-selected="${x.id === cur}">
        <span class="th-pick-main"><span class="th-pick-nm">${esc(x.name)}</span>${sub ? `<span class="th-pick-sub">${esc(sub)}</span>` : ''}</span>
        ${x.active === false ? '<span class="th-pick-tag" title="Ingen ansatte eller sykler registrert ennå">Ikke i bruk</span>' : ''}
        ${x.id === cur ? '<span class="th-pick-cur" aria-hidden="true">✓</span>' : ''}</div>`;
    };
    function render(){
      const term = fold(q.value.trim());
      const match = x => !term || term.split(/\s+/).every(t =>
        fold(x.name).includes(t) || fold(x.city).includes(t) || fold(x.id).includes(t) || fold(COUNTRY_NAME[x.country] || '').startsWith(t));
      const hits = list.filter(match);
      const byName = (a, b) => a.name.localeCompare(b.name, 'nb');
      let html = '', rest = hits;
      if (!term && list.length > 6){
        const rec = recentStores().map(id => byId.get(id)).filter(x => x && x.id !== cur).slice(0, 3);
        const curS = byId.get(cur);
        const top = [curS, ...rec].filter(Boolean);
        if (top.length) html += `<div class="th-pick-sec">Valgt og nylig brukt</div>` + top.map(item).join('');
        // Butikker i bruk først — med 93 butikker er de fleste ikke tatt i bruk ennå
        const used = hits.filter(x => x.active !== false && !top.includes(x)).sort(byName);
        if (used.length && hits.some(x => x.active === false)){
          html += `<div class="th-pick-sec">I bruk <span>${used.length}</span></div>` + used.map(item).join('');
          rest = hits.filter(x => x.active === false && !top.includes(x));
        } else rest = hits.filter(x => !top.includes(x));
      }
      const countries = [...new Set(hits.map(x => x.country || 'NO'))];
      const multi = countries.length > 1 || countries.some(c => c !== 'NO');
      for (const c of ['NO', 'SE', ...countries.filter(c => c !== 'NO' && c !== 'SE')]){
        const grp = rest.filter(x => (x.country || 'NO') === c).sort(byName);
        if (!grp.length) continue;
        if (multi) html += `<div class="th-pick-sec">${esc(COUNTRY_NAME[c] || c)} <span>${grp.length}</span></div>`;
        html += grp.map(item).join('');
      }
      box.innerHTML = html || `<div class="th-pick-empty">Ingen butikk passer «${esc(q.value.trim())}».</div>`;
      rows = [...box.querySelectorAll('.th-pick-item')];
      hi = term && rows.length ? 0 : -1;
      paint();
    }
    function paint(){
      rows.forEach((r, i) => r.classList.toggle('hi', i === hi));
      if (hi >= 0) rows[hi].scrollIntoView({ block: 'nearest' });
    }
    const onKey = e => {
      if (e.key === 'Escape'){ e.stopPropagation(); e.preventDefault(); close(); }
      else if (e.key === 'ArrowDown' && rows.length){ e.preventDefault(); hi = Math.min(rows.length - 1, hi + 1); paint(); }
      else if (e.key === 'ArrowUp' && rows.length){ e.preventDefault(); hi = Math.max(0, hi - 1); paint(); }
      else if (e.key === 'Enter' && hi >= 0){ e.preventDefault(); choose(rows[hi].dataset.id); }
    };
    document.addEventListener('keydown', onKey, true);
    box.onclick = e => { const r = e.target.closest('.th-pick-item'); if (r) choose(r.dataset.id); };
    q.oninput = render;
    ov.onclick = e => { if (e.target === ov) close(); };
    ov.querySelector('[data-x=close]').onclick = close;
    const nb = ov.querySelector('[data-x=new]');
    if (nb) nb.onclick = async () => { close(); await createStoreFlow(); };
    render();
    // tastaturet åpnes ikke av seg selv på mobil
    if (!matchMedia('(pointer:coarse)').matches) q.focus();
  }
  async function createStoreFlow(){
    const name = (prompt('Navn på den nye butikken (f.eks. «Sarpsborg»):', '') || '').trim();
    if (!name) return;
    const slug = name.toLowerCase().replace(/æ/g,'ae').replace(/ø/g,'o').replace(/å/g,'a')
                     .replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0, 32);
    try {
      const res = await rpcAuth('create_store', { p_id: slug, p_name: name });
      const row = Array.isArray(res) ? res[0] : res;
      setStore(row.id); toast('Butikk opprettet: ' + row.name);
      setTimeout(() => location.reload(), 600);
    } catch (e) { toast('Kunne ikke opprette butikk: ' + ((e && e.message) || 'ukjent feil')); }
  }

  /* ---------- shared CSS ---------- */
  function injectCss(){
    if (document.getElementById('th-shared-css')) return;
    const st = document.createElement('style'); st.id = 'th-shared-css';
    st.textContent = `
      /* Felles designtokens for hele suiten — nye sider/komponenter bør bruke disse
         i stedet for å hardkode farger (kanonisk kilde for merkevarefargene).
         «Teknisk presisjon»: Schibsted Grotesk (UI/display) + Martian Mono (måledata). */
      :root{ --th-brand:#004595; --th-brand-2:#2684e6; --th-yellow:#ffd400; --th-red:#e30613;
             --th-bg:#0f1318; --th-panel:#161b22; --th-line:#2a323d; --th-text:#f1f4f8; --th-muted:#97a3b2;
             --th-blue-btn:#1666c4; /* fylte knapper: hvit tekst = 5.6:1 (AA), flate mot panel = 3.1:1 */
             --th-blue-deep:#06101f; --th-blue-line:rgba(38,132,230,.28); --th-grid:rgba(38,132,230,.07);
             --th-font-ui:'Schibsted Grotesk',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
             --th-font-mono:'Martian Mono',ui-monospace,'Cascadia Mono','Roboto Mono',monospace;
             --th-radius:10px; --th-radius-lg:14px; --th-shadow:0 6px 18px -8px rgba(0,0,0,.5);
             --th-dur:180ms; --th-dur-slow:240ms; --th-ease:cubic-bezier(0.16,1,0.3,1); }
      .th-ic{width:1em;height:1em;vertical-align:-0.125em;display:inline-block;flex:none;}
      /* Delte bevegelsesbyggesteiner — tilstand, ikke pynt (DESIGN.md) */
      @keyframes th-fade-up{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
      @keyframes th-scale-in{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}
      @keyframes th-fade-in{from{opacity:0}to{opacity:1}}
      @keyframes th-slide-up{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
      @keyframes th-shimmer{from{background-position:200% 0}to{background-position:-200% 0}}
      @keyframes th-tick-pop{0%{transform:scale(1)}40%{transform:scale(1.18)}100%{transform:scale(1)}}
      @keyframes th-draw{to{stroke-dashoffset:0}}
      .th-skel{border-radius:var(--th-radius);background:linear-gradient(90deg,rgba(255,255,255,.04) 25%,rgba(255,255,255,.09) 50%,rgba(255,255,255,.04) 75%);
        background-size:200% 100%;animation:th-shimmer 1.4s linear infinite;}
      /* Mono mikro-etikett — måledata-språket i hele suiten */
      .th-kicker{font:600 11px/1 var(--th-font-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--th-muted);}
      @media (prefers-reduced-motion: reduce){
        *,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important;}
      }
      .th-toast-wrap{position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;flex-direction:column;gap:8px;z-index:99999;align-items:center;pointer-events:none;}
      .th-toast{background:var(--th-panel);color:var(--th-text);border:1px solid var(--th-line);border-radius:var(--th-radius);padding:10px 14px;font:500 14px/1.3 var(--th-font-ui);box-shadow:var(--th-shadow);display:flex;align-items:center;gap:10px;pointer-events:auto;max-width:90vw;animation:th-slide-up var(--th-dur-slow) var(--th-ease);transition:opacity var(--th-dur),transform var(--th-dur);}
      .th-toast.th-out{opacity:0;transform:translateY(8px);}
      .th-toast::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--th-brand-2);flex:none;}
      /* Modaler: overlayet ruller selv om dialogen likevel skulle bli for høy, og dialogen er låst
         til den SYNLIGE høyden (dvh — vh på mobil inkluderer området bak adresselinja, så en
         90vh-modal stakk ut over toppen og under bunnen). margin:auto i stedet for
         align-items:center, så for høyt innhold aldri havner over toppkanten der det ikke kan nås. */
      .th-ov{position:fixed;inset:0;background:rgba(6,9,13,.72);display:flex;z-index:100000;overflow-y:auto;overscroll-behavior:contain;
        padding:max(16px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));
        animation:th-fade-in var(--th-dur) var(--th-ease);}
      .th-dialog{margin:auto;background:var(--th-panel);border:1px solid var(--th-line);border-radius:var(--th-radius-lg);padding:20px;width:100%;max-width:380px;
        max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px - env(safe-area-inset-top) - env(safe-area-inset-bottom));overflow-y:auto;overscroll-behavior:contain;
        box-shadow:0 20px 60px rgba(0,0,0,.55);color:var(--th-text);font:400 15px/1.5 var(--th-font-ui);animation:th-scale-in var(--th-dur-slow) var(--th-ease);position:relative;}
      .th-dialog::before{content:"";position:absolute;top:10px;left:10px;width:14px;height:14px;border-top:1px solid var(--th-blue-line);border-left:1px solid var(--th-blue-line);pointer-events:none;}
      .th-dialog::after{content:"";position:absolute;bottom:10px;right:10px;width:14px;height:14px;border-bottom:1px solid var(--th-blue-line);border-right:1px solid var(--th-blue-line);pointer-events:none;}
      .th-dialog-head{font:600 11px/1 var(--th-font-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--th-muted);display:flex;align-items:center;gap:8px;margin:2px 2px 14px;}
      .th-dialog-head::after{content:"";flex:1;height:1px;background:var(--th-line);}
      .th-tabs{display:flex;gap:6px;margin-bottom:14px;background:var(--th-bg);border:1px solid var(--th-line);border-radius:var(--th-radius);padding:3px;}
      .th-tabs button{flex:1;background:transparent;color:var(--th-muted);border:0;border-radius:8px;padding:8px;font:600 13px var(--th-font-ui);cursor:pointer;transition:color var(--th-dur),background var(--th-dur);}
      .th-tabs button.on{background:var(--th-blue-btn);color:#fff;}
      .th-f{display:flex;flex-direction:column;gap:5px;margin-bottom:10px;}
      .th-f label{color:var(--th-muted);font:600 10.5px/1 var(--th-font-mono);letter-spacing:.1em;text-transform:uppercase;}
      .th-f input,.th-f select{background:var(--th-bg);color:var(--th-text);border:1px solid var(--th-line);border-radius:var(--th-radius);padding:10px 12px;font:400 16px var(--th-font-ui);transition:border-color var(--th-dur),box-shadow var(--th-dur);}
      .th-f input:focus,.th-f select:focus{outline:none;border-color:var(--th-brand-2);box-shadow:0 0 0 3px rgba(38,132,230,.18);}
      .th-err{color:#ff9b9b;font-size:13px;min-height:16px;margin:2px 0 8px;}
      .th-row{display:flex;gap:10px;justify-content:flex-end;}
      .th-btn{background:var(--th-blue-btn);color:#fff;border:0;border-radius:var(--th-radius);padding:10px 16px;font:600 15px var(--th-font-ui);cursor:pointer;transition:filter var(--th-dur),transform var(--th-dur);}
      .th-btn:hover{filter:brightness(1.08);}
      .th-btn:active{transform:scale(.97);}
      .th-btn.ghost{background:transparent;border:1px solid var(--th-line);color:var(--th-text);}
      .th-btn.ghost:hover{filter:none;border-color:var(--th-brand-2);}
      /* iOS zoomer inn på felt under 16px når de får fokus (og zoomer ikke ut igjen) — DESIGN.md: aldri under 16px */
      @media (pointer:coarse){
        input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range]):not([type=button]):not([type=submit]),select,textarea{font-size:16px!important;}
      }
      :where(button,a,input,select,textarea,[role=button]):focus-visible{outline:2px solid var(--th-yellow);outline-offset:2px;}
      /* Butikkvelger (stores_v1) — arver tekstfarge så den passer i alle sidehoder.
         :where() gir null spesifisitet, så sidenes egne regler (f.eks. index.html som skjuler
         den ene av to velgere på stor/liten skjerm) alltid vinner over disse standardene. */
      :where(.th-store){display:inline-flex;align-items:center;gap:6px;min-width:0;}
      :where(.th-store) :where(select,.th-store-btn){appearance:none;-webkit-appearance:none;background:transparent;color:inherit;max-width:44vw;
        border:1px solid rgba(128,140,160,.45);border-radius:8px;min-height:36px;padding:6px 26px 6px 10px;
        font:600 12px/1.2 var(--th-font-ui);cursor:pointer;text-overflow:ellipsis;white-space:nowrap;overflow:hidden;text-align:left;
        background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);
        background-position:calc(100% - 13px) 50%,calc(100% - 9px) 50%;background-size:4px 4px;background-repeat:no-repeat;
        transition:border-color var(--th-dur);}
      :where(.th-store) :where(select,.th-store-btn):hover{border-color:var(--th-brand-2);}
      :where(.th-store) :where(select,.th-store-btn):disabled{cursor:default;opacity:.85;background-image:none;padding-right:10px;}
      :where(.th-store-btn) .th-store-name{display:block;overflow:hidden;text-overflow:ellipsis;}
      .th-picker{max-width:440px;display:flex;flex-direction:column;gap:10px;}
      .th-pick-q{background:var(--th-bg);color:var(--th-text);border:1px solid var(--th-line);border-radius:var(--th-radius);padding:10px 12px;font:400 16px var(--th-font-ui);width:100%;}
      .th-pick-q:focus{outline:none;border-color:var(--th-brand-2);box-shadow:0 0 0 3px rgba(38,132,230,.18);}
      .th-pick-list{min-height:120px;max-height:min(56vh,520px);max-height:min(56dvh,520px);overflow-y:auto;overscroll-behavior:contain;margin:0 -6px;padding:0 6px;}
      .th-pick-sec{position:sticky;top:0;z-index:1;background:var(--th-panel);font:600 10.5px/1 var(--th-font-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--th-muted);padding:12px 4px 6px;display:flex;gap:6px;}
      .th-pick-sec span{opacity:.6;}
      .th-pick-item{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:8px;cursor:pointer;min-height:44px;}
      .th-pick-item:hover,.th-pick-item.hi{background:rgba(38,132,230,.14);}
      .th-pick-item.cur{box-shadow:inset 2px 0 0 var(--th-yellow);}
      .th-pick-main{flex:1;min-width:0;display:flex;flex-direction:column;}
      .th-pick-nm{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .th-pick-sub{font:500 11px/1.4 var(--th-font-mono);color:var(--th-muted);}
      .th-pick-tag{font:600 9.5px/1 var(--th-font-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--th-muted);border:1px solid var(--th-line);border-radius:5px;padding:4px 6px;flex:none;}
      .th-pick-cur{color:var(--th-yellow);font-weight:700;flex:none;}
      .th-pick-empty{color:var(--th-muted);padding:18px 6px;font-size:14px;}
      .th-pick-foot{margin-top:2px;}
      :where(.th-store) option{background:var(--th-panel);color:var(--th-text);}`;
    document.head.appendChild(st);
  }

  /* ---------- toast ---------- */
  let toastWrap;
  function toast(msg, opts = {}){
    injectCss();
    if (!toastWrap){ toastWrap = document.createElement('div'); toastWrap.className = 'th-toast-wrap'; toastWrap.setAttribute('aria-live','polite'); document.body.appendChild(toastWrap); }
    const t = document.createElement('div'); t.className = 'th-toast'; t.setAttribute('role','status'); t.append(msg);
    toastWrap.appendChild(t);
    const ms = opts.ms || 3500;
    setTimeout(() => t.classList.add('th-out'), ms - 200);   // gli ut før fjerning
    setTimeout(() => t.remove(), ms); return t;
  }

  /* ---------- auth (login/register returnerer {user, token}) ---------- */
  async function callLogin(tag, pw){
    const { data, error } = await sb.rpc('login_account', { p_tag: tag, p_password: pw });
    if (error) throw error; return Array.isArray(data) ? data[0] : data;
  }
  async function callRegister(tag, name, title, color, pw, invite){
    const { data, error } = await sb.rpc('register_account', { p_tag: tag, p_name: name, p_title: title, p_color: color, p_password: pw, p_invite: invite });
    if (error) throw error; return Array.isArray(data) ? data[0] : data;
  }

  function authModal(initial = 'login'){
    return new Promise(resolve => {
      injectCss();
      const ov = document.createElement('div'); ov.className = 'th-ov';
      ov.innerHTML = `
        <div class="th-dialog" role="dialog" aria-modal="true" aria-label="Innlogging">
          <div class="th-dialog-head">Internverktøy · Konto</div>
          <div class="th-tabs"><button data-t="login">Logg inn</button><button data-t="reg">Ny konto</button><button data-t="pw">Bytt passord</button></div>
          <div data-pane="login">
            <div class="th-f"><label for="thi-tag">Ansattkode (4 bokstaver)</label><input id="thi-tag" class="thi-tag" maxlength="4" autocomplete="username" placeholder="MORT" style="text-transform:uppercase"></div>
            <div class="th-f"><label for="thi-pw">Passord</label><input id="thi-pw" class="thi-pw" type="password" autocomplete="current-password" placeholder="••••"></div>
          </div>
          <div data-pane="reg" hidden>
            <div class="th-f"><label for="thr-name">Fullt navn</label><input id="thr-name" class="thr-name" placeholder="Ola Nordmann"></div>
            <div class="th-f"><label for="thr-tag">Ansattkode (4 bokstaver)</label><input id="thr-tag" class="thr-tag" maxlength="4" placeholder="OLAN" style="text-transform:uppercase"></div>
            <div class="th-f"><label for="thr-pw">Passord (min. 4 tegn)</label><input id="thr-pw" class="thr-pw" type="password" autocomplete="new-password" placeholder="••••"></div>
            <div class="th-f"><label for="thr-inv">Invitasjonskode (spør butikksjefen)</label><input id="thr-inv" class="thr-inv" autocomplete="off" placeholder="····"></div>
          </div>
          <div data-pane="pw" hidden>
            <div class="th-f"><label for="thp-tag">Ansattkode (4 bokstaver)</label><input id="thp-tag" class="thp-tag" maxlength="4" autocomplete="username" placeholder="MORT" style="text-transform:uppercase"></div>
            <div class="th-f"><label for="thp-old">Nåværende passord</label><input id="thp-old" class="thp-old" type="password" autocomplete="current-password" placeholder="••••"></div>
            <div class="th-f"><label for="thp-new">Nytt passord (min. 4 tegn)</label><input id="thp-new" class="thp-new" type="password" autocomplete="new-password" placeholder="••••"></div>
          </div>
          <div class="th-err"></div>
          <div class="th-row"><button class="th-btn ghost" data-x="cancel">Avbryt</button><button class="th-btn" data-x="ok">Logg inn</button></div>
        </div>`;
      document.body.appendChild(ov);
      const q = s => ov.querySelector(s);
      const err = q('.th-err'), okBtn = q('[data-x=ok]');
      let mode = initial, busy = false;
      const setMode = m => {
        mode = m; err.textContent = '';
        ov.querySelectorAll('.th-tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === m));
        q('[data-pane="login"]').hidden = m !== 'login';
        q('[data-pane="reg"]').hidden = m !== 'reg';
        q('[data-pane="pw"]').hidden = m !== 'pw';
        okBtn.textContent = m === 'login' ? 'Logg inn' : m === 'reg' ? 'Opprett konto' : 'Bytt passord';
        setTimeout(() => (m === 'login' ? q('.thi-tag') : m === 'reg' ? q('.thr-name') : q('.thp-tag')).focus(), 20);
      };
      ov.querySelectorAll('.th-tabs button').forEach(b => b.onclick = () => setMode(b.dataset.t));
      const close = v => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const submit = async () => {
        if (busy) return; busy = true; err.textContent = ''; okBtn.textContent = '…';
        try {
          let res;
          if (mode === 'pw'){
            const tag = q('.thp-tag').value.trim().toUpperCase(), oldPw = q('.thp-old').value, newPw = q('.thp-new').value;
            if (tag.length !== 4 || !oldPw) throw new Error('Fyll inn kode og nåværende passord');
            if (newPw.length < 4) throw new Error('Nytt passord må ha minst 4 tegn');
            const { error } = await sb.rpc('change_password', { p_tag: tag, p_old: oldPw, p_new: newPw });
            if (error) throw error;
            res = await callLogin(tag, newPw);   // passordbyttet drepte alle sesjoner — logg inn på nytt
            toast('Passord byttet ✓');
          } else if (mode === 'login'){
            const tag = q('.thi-tag').value.trim().toUpperCase(), pw = q('.thi-pw').value;
            if (tag.length !== 4 || !pw) throw new Error('Fyll inn kode og passord');
            res = await callLogin(tag, pw);
          } else {
            const tag = q('.thr-tag').value.trim().toUpperCase(), pw = q('.thr-pw').value;
            const name = q('.thr-name').value.trim(), title = null, color = '#004595';   // stillingen settes av butikksjefen (admin_v1)
            const invite = q('.thr-inv').value.trim();
            if (tag.length !== 4) throw new Error('Koden må være 4 bokstaver');
            if (pw.length < 4) throw new Error('Passord må ha minst 4 tegn');
            if (!invite) throw new Error('Fyll inn invitasjonskoden (spør butikksjefen)');
            res = await callRegister(tag, name, title, color, pw, invite);
          }
          setSession(res.user, res.token);
          const before = storedStore();
          await loadStores();
          if (before && storeId() !== before) { location.reload(); return; }   // viste butikk er ikke din
          close(res.user);
        } catch (e) {
          err.textContent = (e && e.message) || 'Noe gikk galt';
          okBtn.textContent = mode === 'login' ? 'Logg inn' : mode === 'reg' ? 'Opprett konto' : 'Bytt passord';
        } finally { busy = false; }
      };
      okBtn.onclick = submit;
      q('[data-x=cancel]').onclick = () => close(null);
      ov.onclick = e => { if (e.target === ov) close(null); };
      const onKey = e => { if (e.key === 'Escape'){ e.stopPropagation(); close(null); } else if (e.key === 'Enter'){ e.preventDefault(); submit(); } };
      document.addEventListener('keydown', onKey);
      setMode(initial);
    });
  }

  async function ensureUser(){ return getUser() || await authModal('login'); }

  /* manager+/role-gated RPC — injects the logged-in account's session token */
  async function rpcAuth(fn, args = {}){
    let s = getSession();
    if (!s){ const u = await ensureUser(); if (!u) throw new Error('no-auth'); s = getSession(); }
    const { data, error } = await sb.rpc(fn, { p_auth_tag: s.user.tag, p_auth_pw: s.token, ...args });
    if (error) throw error;
    return data;
  }

  /* Som rpcAuth, men med valgt butikk som p_store */
  const rpcStore = (fn, args = {}) => rpcAuth(fn, { p_store: storeId(), ...args });

  injectCss();   // tokens + .th-ic må finnes før sidene rendrer ikoner (før første toast/modal)

  return { SB_URL, SB_KEY, sb, esc, toast, TITLES, icon,
           getUser, role, level, canManage, isDev, clearSession,
           authModal, ensureUser, rpcAuth, rpcStore,
           loadStores, stores, storeId, storeName, setStore, canEditStore, storeSelect, storePicker, currentStore };
})();
