/* Stelnummerskanner — leser rammenummeret (stelnummeret) med mobilkameraet.

   To kilder, begge i samme dialog:
   1. Strekkode på klistremerke (Code 128/39, DataMatrix, QR): BarcodeDetector der nettleseren
      har den (Chrome/Android), ellers ZXing fra CDN (iPhone/Safari).
   2. Preget/gravert tekst på rammen: OCR med Tesseract.js fra CDN, kun på utsnittet i
      siktet, i flere bildevarianter (gråtone, terskel, invertert).

   Nøyaktighet: ingenting lagres uten at brukeren bekrefter. Live-lesing godtas først når
   samme verdi er lest likt flere ganger. Kandidatene rettes mot formatene som allerede finnes i
   butikken (WTU381000G = AAA999999A: en «O» der det skal stå et siffer blir 0, osv.), og resultatet
   valideres (tegn, lengde, kjent format, duplikat, likt varenummer) før det kan brukes.

   Logikken (normalize/learn/rank/vote/validate) er ren og testes i Node.
   UMD: window.FrameScan i nettleseren, module.exports i Node. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FrameScan = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';

  /* ======================= Ren logikk ======================= */

  const MIN_LEN = 5, MAX_LEN = 25;
  /* Vanlige OCR-forvekslinger. Bare de som faktisk ligner i preget skrift. */
  const DIGIT_FOR = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6' };
  const LETTERS_FOR = { '0': ['O', 'D', 'Q'], '1': ['I', 'L'], '2': ['Z'], '5': ['S'], '8': ['B'], '6': ['G'] };

  /* Kanonisk form: store bokstaver, uten mellomrom og skilletegn. */
  function normalize(s) {
    return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  }
  /* Bokstav → A, siffer → 9: WTU381000G → AAA999999A */
  function shape(s) {
    return normalize(s).replace(/[A-Z]/g, 'A').replace(/[0-9]/g, '9');
  }
  /* Kort, lesbar form av et mønster: AAA999999A → «3 bokstaver, 6 siffer, 1 bokstav» */
  function describeShape(sh) {
    const parts = [];
    sh.replace(/A+|9+/g, run => { parts.push(run.length + (run[0] === 'A' ? (run.length > 1 ? ' bokstaver' : ' bokstav') : ' siffer')); return run; });
    return parts.join(', ');
  }

  /* Lærer formatene fra stelnumrene som allerede er registrert i butikken. */
  function learn(frames) {
    const shapes = new Map();
    const prefixes = new Map();
    let total = 0;
    for (const f of frames || []) {
      const n = normalize(f);
      if (n.length < MIN_LEN || n.length > MAX_LEN) continue;
      total++;
      const sh = shape(n);
      let e = shapes.get(sh);
      if (!e) shapes.set(sh, e = { shape: sh, count: 0, examples: [], posLetters: [] });
      e.count++;
      if (e.examples.length < 50) e.examples.push(n);
      for (let i = 0; i < n.length; i++) {
        if (/[A-Z]/.test(n[i])) {
          const m = e.posLetters[i] || (e.posLetters[i] = {});
          m[n[i]] = (m[n[i]] || 0) + 1;
        }
      }
      const p = n.slice(0, 3);
      prefixes.set(p, (prefixes.get(p) || 0) + 1);
    }
    return { shapes, prefixes, total };
  }

  /* Prøver å tvinge token inn i et kjent mønster ved å rette OCR-forvekslinger.
     Gir { value, edits } eller null hvis et tegn ikke kan passe. */
  function fitShape(token, entry) {
    const sh = entry.shape;
    if (token.length !== sh.length) return null;
    let out = '', edits = 0;
    for (let i = 0; i < sh.length; i++) {
      const c = token[i], want = sh[i];
      const isDigit = c >= '0' && c <= '9';
      if (want === '9') {
        if (isDigit) out += c;
        else if (DIGIT_FOR[c]) { out += DIGIT_FOR[c]; edits++; }
        else return null;
      } else {
        if (!isDigit) out += c;
        else if (LETTERS_FOR[c]) {
          // velg den bokstaven som oftest står på denne plassen i butikkens stelnumre
          const seen = entry.posLetters[i] || {};
          const opts = LETTERS_FOR[c].slice().sort((a, b) => (seen[b] || 0) - (seen[a] || 0));
          out += opts[0]; edits++;
        } else return null;
      }
    }
    return { value: out, edits };
  }

  /* Hvor rimelig ser en verdi ut som stelnummer uten kjent mønster? */
  function genericScore(v) {
    let s = 0;
    if (v.length >= 7 && v.length <= 17) s += 1.5; else if (v.length < 6) s -= 2;
    const letters = (v.match(/[A-Z]/g) || []).length, digits = v.length - letters;
    if (digits >= 3) s += 1; else s -= 2;
    if (letters > 0 && digits > 0) s += 0.5;
    if (letters > digits + 2) s -= 1.5;              // mest bokstaver = sannsynligvis ord/støy
    if (/(.)\1\1\1/.test(v)) s -= 1;                  // AAAA / 1111 er typisk støy
    return s;
  }

  /* Token-kandidater fra OCR-tekst: hvert ord, og nabo-ord slått sammen (preget tekst har ofte
     mellomrom), uten skilletegn. */
  function tokens(text) {
    const out = new Set();
    for (const line of String(text || '').split(/\r?\n/)) {
      const words = line.split(/\s+/).map(normalize).filter(Boolean);
      for (let i = 0; i < words.length; i++) {
        let acc = '';
        for (let j = i; j < Math.min(words.length, i + 4); j++) {
          acc += words[j];
          if (acc.length >= MIN_LEN && acc.length <= MAX_LEN) out.add(acc);
        }
      }
    }
    return [...out];
  }

  /* Rangerte kandidater for én OCR-lesing. conf = Tesseracts konfidens 0–100 (valgfri). */
  function rank(text, model, conf) {
    model = model || learn([]);
    const best = new Map();
    const add = (value, score, info) => {
      const cur = best.get(value);
      if (!cur || cur.score < score) best.set(value, Object.assign({ value, score }, info));
    };
    const confAdj = conf == null ? 0 : (conf - 70) / 25;
    for (const tok of tokens(text)) {
      add(tok, genericScore(tok) + confAdj, { known: false, edits: 0 });
      for (const e of model.shapes.values()) {
        // tillat at OCR har fått med 1–2 støytegn i hver ende
        const extra = tok.length - e.shape.length;
        if (extra < 0 || extra > 3) continue;
        const tries = [];
        for (let a = 0; a <= extra; a++) tries.push({ t: tok.slice(a, a + e.shape.length), pen: 1.5 * extra });
        // OCR setter av og til inn et ekstra tegn midt i (f.eks. Ø-lignende 0 lest som «00»)
        if (extra === 1) for (let k = 1; k < tok.length - 1; k++) tries.push({ t: tok.slice(0, k) + tok.slice(k + 1), pen: 2 });
        for (const tr of tries) {
          const f = fitShape(tr.t, e);
          if (!f) continue;
          const pre = model.prefixes.get(f.value.slice(0, 3)) || 0;
          const s = 3 + Math.log2(1 + e.count) + (pre ? 2 + Math.log2(1 + pre) : 0) - 1.2 * f.edits - tr.pen + confAdj;
          add(f.value, s, { known: true, edits: f.edits, trimmed: extra });
        }
      }
    }
    return [...best.values()].filter(c => c.score > 0).sort((a, b) => b.score - a.score);
  }

  /* Slår sammen flere lesinger (live-bilder eller bildevarianter). En verdi «vinner» når den er
     lest som klar førstekandidat minst `need` ganger og oftere enn nest beste. En lesing der to
     kandidater står likt (f.eks. to mulige måter å rette på) teller ikke som treff for noen.
     Med requireKnown godtas bare verdier som passer et format butikken allerede har. */
  function vote(reads, need, requireKnown) {
    need = need || 2;
    const tally = new Map();
    for (const r of reads) {
      const seen = new Set();
      const clear = r && r[0] && (!r[1] || r[0].score - r[1].score >= 0.75);
      (r || []).slice(0, 3).forEach((c, i) => {
        if (seen.has(c.value)) return; seen.add(c.value);
        const t = tally.get(c.value) || { value: c.value, hits: 0, top: 0, score: 0, known: false };
        t.hits++; if (i === 0 && clear) t.top++;
        t.score += c.score; t.known = t.known || !!c.known;
        tally.set(c.value, t);
      });
    }
    const list = [...tally.values()].sort((a, b) => (b.top - a.top) || (b.hits - a.hits) || (b.score - a.score));
    const lead = list[0] || null, second = list[1];
    const ok = !!lead && lead.top >= need && (!second || lead.top > second.top) && (!requireKnown || lead.known);
    return { best: lead, ok, alternatives: list.slice(0, 4) };
  }

  /* EAN-8/EAN-13/UPC (varestrekkoder) skal ikke tolkes som stelnummer. */
  function isRetailCode(v) {
    if (!/^\d+$/.test(v) || ![8, 12, 13].includes(v.length)) return false;
    const d = v.split('').map(Number), check = d.pop();
    let sum = 0;
    d.reverse().forEach((x, i) => { sum += x * (i % 2 === 0 ? 3 : 1); });
    return (10 - (sum % 10)) % 10 === check;
  }

  /* Validering av en ferdig verdi. ctx: { model, others:[{frame,name}], itemNumber }
     level: 'empty' | 'error' (kan ikke lagres) | 'warn' (sjekk) | 'ok' */
  function validate(value, ctx) {
    ctx = ctx || {};
    const raw = String(value == null ? '' : value).trim();
    const msgs = [];
    if (!raw) return { level: 'empty', msgs };
    if (/[^A-Za-z0-9 \-\/.]/.test(raw)) return { level: 'error', msgs: ['Ugyldige tegn. Bruk bare bokstaver og tall.'] };
    const n = normalize(raw);
    if (n.length < MIN_LEN) return { level: 'error', msgs: ['For kort til å være et stelnummer (minst ' + MIN_LEN + ' tegn).'] };
    if (n.length > MAX_LEN) return { level: 'error', msgs: ['For langt til å være et stelnummer.'] };
    let level = 'ok';
    const warn = m => { msgs.push(m); level = 'warn'; };
    if (!/\d/.test(n)) warn('Inneholder ingen siffer. Stelnumre har nesten alltid tall.');
    if (ctx.itemNumber && normalize(ctx.itemNumber) === n) warn('Dette er varenummeret, ikke stelnummeret.');
    if (isRetailCode(n)) warn('Ser ut som en EAN-strekkode for varen, ikke et stelnummer.');
    const dup = (ctx.others || []).find(o => normalize(o.frame) === n);
    if (dup) warn('Finnes allerede på «' + (dup.name || 'en annen sykkel') + '». To sykler kan ikke ha samme stelnummer.');
    const model = ctx.model;
    if (model && model.total >= 3) {
      const e = model.shapes.get(shape(n));
      if (e) {
        if (level === 'ok') msgs.push('Samme format som ' + e.count + ' ' + (e.count === 1 ? 'annen sykkel' : 'andre sykler') + ' i butikken (f.eks. ' + e.examples[0] + ').');
      } else {
        const common = [...model.shapes.values()].sort((a, b) => b.count - a.count)[0];
        warn('Uvanlig format (' + describeShape(shape(n)) + '). Vanligst i butikken: ' + describeShape(common.shape) + ', f.eks. ' + common.examples[0] + '. Sjekk tegn for tegn.');
      }
    }
    if (level === 'ok' && /[OIQ]/.test(n) && /\d/.test(n)) msgs.push('Inneholder O/I/Q: sjekk at det ikke skal være 0/1.');
    return { level, msgs, value: n };
  }

  const core = { normalize, shape, describeShape, learn, fitShape, tokens, rank, vote, validate, isRetailCode };

  /* ======================= Nettleser-UI ======================= */
  if (typeof document === 'undefined') return core;

  const CDN = {
    tesseract: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
    worker: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
    core: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
    lang: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int',
    zxing: 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js',
  };
  const LIVE_NEED = 3;   // like lesinger fra ulike kamerabilder før forslaget fylles inn
  const WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  /* Live: hver runde bruker neste variant. Bilde: alle varianter. */
  const VARIANTS = [
    { pre: 'adapt', psm: '11' },
    { pre: 'gray', psm: '7' },
    { pre: 'adinv', psm: '11' },
    { pre: 'gray', psm: '11' },
    { pre: 'adapt', psm: '7' },
  ];

  const scripts = {};
  function loadScript(src) {
    if (!scripts[src]) scripts[src] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = res; s.onerror = () => { delete scripts[src]; rej(new Error('Kunne ikke laste ' + src)); };
      document.head.appendChild(s);
    });
    return scripts[src];
  }

  let workerP = null;
  function getWorker() {
    if (!workerP) workerP = (async () => {
      await loadScript(CDN.tesseract);
      const w = await root.Tesseract.createWorker('eng', 1, { workerPath: CDN.worker, corePath: CDN.core, langPath: CDN.lang });
      await w.setParameters({ tessedit_char_whitelist: WHITELIST, preserve_interword_spaces: '1' });
      return w;
    })().catch(e => { workerP = null; throw e; });
    return workerP;
  }

  /* ---- Strekkode ---- */
  let nativeDet = null, zx = null;
  async function barcodeReader() {
    if (nativeDet || zx) return true;
    if ('BarcodeDetector' in root) {
      try {
        const want = ['code_128', 'code_39', 'code_93', 'data_matrix', 'qr_code', 'itf', 'codabar'];
        const have = await root.BarcodeDetector.getSupportedFormats();
        const fm = want.filter(f => have.includes(f));
        if (fm.length) { nativeDet = new root.BarcodeDetector({ formats: fm }); return true; }
      } catch (e) { /* fall tilbake til ZXing */ }
    }
    try {
      await loadScript(CDN.zxing);
      const Z = root.ZXing;
      const hints = new Map();
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.CODE_93,
        Z.BarcodeFormat.DATA_MATRIX, Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.ITF, Z.BarcodeFormat.CODABAR]);
      hints.set(Z.DecodeHintType.TRY_HARDER, true);
      const r = new Z.MultiFormatReader(); r.setHints(hints);
      zx = { Z, r };
      return true;
    } catch (e) { return false; }
  }
  async function readBarcodes(canvas) {
    if (nativeDet) {
      try { return (await nativeDet.detect(canvas)).map(b => b.rawValue); } catch (e) { return []; }
    }
    if (zx) {
      const { Z, r } = zx;
      try {
        const src = new Z.HTMLCanvasElementLuminanceSource(canvas);
        const res = r.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(src)));
        return res ? [res.getText()] : [];
      } catch (e) { return []; } finally { try { r.reset(); } catch (e) {} }
    }
    return [];
  }

  /* ---- Bildebehandling ---- */
  function toCanvas(src, sx, sy, sw, sh, maxW, flip) {
    const scale = Math.min(maxW / sw, 3);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * scale)); c.height = Math.max(1, Math.round(sh * scale));
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    if (flip) { g.translate(c.width, c.height); g.rotate(Math.PI); }
    g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  }
  /* gråtone + kontraststrekk (2–98 %), valgfritt Otsu-terskel og invertering */
  function preprocess(c, mode) {
    const out = document.createElement('canvas');
    out.width = c.width; out.height = c.height;
    const g = out.getContext('2d', { willReadFrequently: true });
    g.drawImage(c, 0, 0);
    const img = g.getImageData(0, 0, out.width, out.height), d = img.data, n = d.length / 4;
    const lum = new Uint8ClampedArray(n), hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) { const v = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000; lum[i] = v; hist[lum[i]]++; }
    let lo = 0, hi = 255, acc = 0;
    for (; lo < 255; lo++) { acc += hist[lo]; if (acc > n * 0.02) break; }
    acc = 0;
    for (; hi > 0; hi--) { acc += hist[hi]; if (acc > n * 0.02) break; }
    const span = Math.max(1, hi - lo);
    const h2 = new Uint32Array(256);
    for (let i = 0; i < n; i++) { lum[i] = (lum[i] - lo) * 255 / span; h2[lum[i]]++; }
    if (mode === 'adapt' || mode === 'adinv') {
      // Bradley-terskel (lokalt snitt via integralbilde): tåler skjev belysning og gjenskinn på rør
      const W = out.width, H = out.height, I = new Float64Array((W + 1) * (H + 1));
      for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += lum[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
      const r = Math.max(8, Math.round(Math.min(W, H) / 6)), T = 0.12, bin = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
        const sum = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
        const i = y * W + x;
        bin[i] = lum[i] * (x1 - x0) * (y1 - y0) < sum * (1 - T) ? 1 : 0;
      }
      // fjern løse prikker (rust, skitt, sandblåst lakk): mørke piksler med få mørke naboer
      for (let pass = 0; pass < 2; pass++) {
        const src = bin.slice();
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
          const i = y * W + x; if (!src[i]) continue;
          const nb = src[i - 1] + src[i + 1] + src[i - W] + src[i + W] + src[i - W - 1] + src[i - W + 1] + src[i + W - 1] + src[i + W + 1];
          if (nb <= 2) bin[i] = 0;
        }
      }
      for (let i = 0; i < W * H; i++) {
        let v = bin[i] ? 0 : 255;
        if (mode === 'adinv') v = 255 - v;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      return out;
    }
    let thr = -1;
    if (mode !== 'gray') {   // Otsu
      let sum = 0; for (let t = 0; t < 256; t++) sum += t * h2[t];
      let sB = 0, wB = 0, best = 0;
      for (let t = 0; t < 256; t++) {
        wB += h2[t]; if (!wB) continue;
        const wF = n - wB; if (!wF) break;
        sB += t * h2[t];
        const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
        if (v > best) { best = v; thr = t; }
      }
    }
    for (let i = 0; i < n; i++) {
      let v = lum[i];
      if (thr >= 0) v = v > thr ? 255 : 0;
      if (mode === 'inv') v = 255 - v;
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return out;
  }

  async function ocr(canvas, variant, model) {
    const w = await getWorker();
    await w.setParameters({ tessedit_pageseg_mode: variant.psm });
    const { data } = await w.recognize(preprocess(canvas, variant.pre));
    return rank(data.text, model, data.confidence);
  }

  /* ---- Stil ---- */
  function injectCss() {
    if (document.getElementById('fsc-css')) return;
    const st = document.createElement('style'); st.id = 'fsc-css';
    st.textContent = `
.fsc{position:fixed;inset:0;z-index:160;display:none;padding:12px;overflow-y:auto;
  padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));
  background:rgba(6,9,13,.82);}
.fsc.show{display:flex;}
.fsc-card{background:var(--panel,#161b22);border:1px solid var(--line,#2a323d);border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.55);
  width:min(520px,100%);margin:auto;padding:18px;display:flex;flex-direction:column;gap:12px;color:var(--ink,#f1f4f8);}
.fsc-head{display:flex;align-items:center;gap:10px}
.fsc-head h2{font-size:17px;font-weight:800;flex:1;margin:0}
.fsc-x{background:none;border:1px solid var(--line,#2a323d);color:var(--ink,#f1f4f8);border-radius:10px;width:44px;height:44px;font-size:18px;cursor:pointer}
.fsc-view{position:relative;background:#000;border-radius:10px;overflow:hidden;aspect-ratio:4/3;max-height:52vh;width:100%}
.fsc-view video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.fsc-guide{position:absolute;left:7%;right:7%;top:38%;height:24%;border:2px solid var(--accent,#ffd400);border-radius:8px;
  box-shadow:0 0 0 9999px rgba(0,0,0,.42);pointer-events:none}
.fsc-guide.hit{border-color:#3ecf6e}
.fsc-status{position:absolute;left:8px;right:8px;bottom:8px;font:600 11px/1.35 var(--font-mono,monospace);color:#fff;
  background:rgba(0,0,0,.6);border-radius:8px;padding:7px 9px;text-align:center}
.fsc-idle{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--muted,#97a3b2);font-size:13px;text-align:center;padding:16px}
.fsc-idle[hidden],.fsc-status[hidden],.fsc-guide[hidden],.fsc-tools [hidden]{display:none!important}
.fsc-tools{display:flex;gap:8px;flex-wrap:wrap}
.fsc-tools .btn{flex:1 1 auto;min-height:44px}
.fsc-tools .btn[aria-pressed=true]{border-color:var(--accent,#ffd400);color:var(--accent,#ffd400)}
.fsc-tip{font-size:12px;color:var(--muted,#97a3b2);line-height:1.45}
.fsc-in{font:600 20px/1.2 var(--font-mono,monospace)!important;letter-spacing:.12em;text-transform:uppercase}
.fsc-alts{display:flex;gap:6px;flex-wrap:wrap}
.fsc-alts:empty{display:none}
.fsc-alt{font:600 12px/1 var(--font-mono,monospace);padding:9px 11px;border-radius:999px;border:1px solid var(--line,#2a323d);
  background:var(--bg,#0f1318);color:var(--ink,#f1f4f8);cursor:pointer;min-height:36px}
.fsc-chk{font-size:12px;line-height:1.45;border-radius:10px;padding:9px 11px;background:var(--bg,#0f1318);border:1px solid var(--line,#2a323d)}
.fsc-chk:empty{display:none}
.fsc-chk.ok{border-color:rgba(62,207,110,.5);color:#8fe3aa}
.fsc-chk.warn{border-color:rgba(255,212,0,.55);color:#ffe27a}
.fsc-chk.error{border-color:rgba(227,6,19,.6);color:#ff8a8f}
.fsc-chars{display:flex;gap:3px;flex-wrap:wrap;margin-top:6px}
.fsc-chars span{font:600 13px/1 var(--font-mono,monospace);min-width:22px;padding:6px 0;text-align:center;border-radius:5px;background:var(--panel-2,#1c232d);color:var(--ink,#f1f4f8)}
.fsc-chars span.d{color:#7db8f0}
.fsc-actions{display:flex;gap:10px;align-items:center}
.fsc-actions .spc{flex:1}
.fsc-actions .btn{min-height:44px}
.frame-scan-btn{flex:none;width:46px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;padding:0!important}
.frame-input-row{display:flex;gap:6px;align-items:stretch}
.frame-input-row input{flex:1;min-width:0}
.frame-hint{font-size:11.5px;line-height:1.4;color:var(--muted,#97a3b2)}
.frame-hint:empty{display:none}
.frame-hint.warn{color:#ffe27a}.frame-hint.error{color:#ff8a8f}.frame-hint.ok{color:#8fe3aa}
`;
    document.head.appendChild(st);
  }
  const CAM_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h3l2-3h8l2 3h3v11H3z"/><circle cx="12" cy="13" r="3.5"/></svg>';

  /* ---- Dialogen ---- */
  let ui = null;
  function build() {
    injectCss();
    const el = document.createElement('div');
    el.className = 'fsc'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = `
<div class="fsc-card">
  <div class="fsc-head"><h2 data-title>Skann stelnummer</h2><button type="button" class="fsc-x" data-close aria-label="Lukk">✕</button></div>
  <div class="fsc-sub fsc-tip" data-sub hidden></div>
  <div class="fsc-view">
    <video playsinline muted></video>
    <div class="fsc-guide" hidden></div>
    <div class="fsc-idle" data-idle>
      <div>Kameraet er av.</div>
      <button type="button" class="btn primary" data-start>${CAM_SVG} Start kamera</button>
    </div>
    <div class="fsc-status" data-status hidden></div>
  </div>
  <div class="fsc-tools">
    <button type="button" class="btn" data-flip aria-pressed="false" title="Teksten står opp ned (vanlig under krankboksen)">Snu 180°</button>
    <button type="button" class="btn" data-torch aria-pressed="false" hidden>Lys</button>
    <button type="button" class="btn" data-photo title="Ta et skarpt bilde med kamera-appen og les det">Ta bilde</button>
    <input type="file" accept="image/*" capture="environment" data-file hidden>
  </div>
  <div class="fsc-tip">Hold stelnummeret vannrett inne i rammen, 10–15 cm unna. Tørk av skitt og unngå gjenskinn. En strekkode på klistremerke leses automatisk. Står det opp ned, trykk «Snu 180°».</div>
  <div class="field"><label for="fsc-in">Stelnummer (sjekk før du bruker det)</label>
    <input id="fsc-in" class="fsc-in" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Leses fra kamera, eller skriv inn"></div>
  <div class="fsc-alts" data-alts></div>
  <div class="fsc-chk" data-chk></div>
  <div class="fsc-actions">
    <button type="button" class="btn" data-again hidden>Les igjen</button>
    <span class="spc"></span>
    <button type="button" class="btn" data-cancel>Avbryt</button>
    <button type="button" class="btn primary" data-ok>Bruk</button>
  </div>
</div>`;
    document.body.appendChild(el);
    const q = s => el.querySelector(s);
    ui = {
      el, video: q('video'), guide: q('.fsc-guide'), idle: q('[data-idle]'), status: q('[data-status]'),
      title: q('[data-title]'), sub: q('[data-sub]'), input: q('#fsc-in'), alts: q('[data-alts]'), chk: q('[data-chk]'),
      flip: q('[data-flip]'), torch: q('[data-torch]'), photo: q('[data-photo]'), file: q('[data-file]'),
      again: q('[data-again]'), ok: q('[data-ok]'),
    };
    q('[data-close]').onclick = () => finish(null);
    q('[data-cancel]').onclick = () => finish(null);
    q('[data-start]').onclick = () => startCamera();
    ui.ok.onclick = () => {
      const v = validate(ui.input.value, S.ctx);
      if (v.level === 'error') { renderCheck(); ui.input.focus(); return; }
      if (v.level === 'empty' && !S.opts.allowEmpty) { renderCheck('Skriv inn eller skann et stelnummer.'); return; }
      if (v.level === 'warn' && !S.armed) { S.armed = true; ui.ok.textContent = 'Bruk likevel'; renderCheck(); return; }
      finish(v.level === 'empty' ? '' : normalize(ui.input.value));
    };
    ui.input.addEventListener('input', () => {
      S.userEdited = true; S.armed = false; ui.ok.textContent = 'Bruk';
      renderCheck();
    });
    ui.input.addEventListener('keydown', e => { if (e.key === 'Enter') ui.ok.click(); });
    ui.flip.onclick = () => { S.flip = !S.flip; ui.flip.setAttribute('aria-pressed', String(S.flip)); S.reads = []; };
    ui.torch.onclick = async () => {
      S.torchOn = !S.torchOn;
      try { await S.track.applyConstraints({ advanced: [{ torch: S.torchOn }] }); } catch (e) { S.torchOn = false; }
      ui.torch.setAttribute('aria-pressed', String(S.torchOn));
    };
    ui.photo.onclick = () => ui.file.click();
    ui.file.onchange = () => { const f = ui.file.files && ui.file.files[0]; ui.file.value = ''; if (f) readPhoto(f); };
    ui.again.onclick = () => { S.reads = []; S.found = false; S.userEdited = false; ui.again.hidden = true; ui.guide.classList.remove('hit'); if (S.stream) loop(); };
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); finish(null); } });
    return ui;
  }

  let S = null;
  function setStatus(t) { ui.status.hidden = !t; ui.status.textContent = t || ''; }

  function renderCheck(extra) {
    const v = validate(ui.input.value, S.ctx);
    ui.chk.className = 'fsc-chk ' + (extra ? 'error' : v.level === 'empty' ? '' : v.level);
    ui.chk.textContent = '';
    const msgs = extra ? [extra] : v.msgs;
    if (v.level === 'ok' && !msgs.length) msgs.push('Gyldig format.');
    msgs.forEach(m => { const d = document.createElement('div'); d.textContent = m; ui.chk.appendChild(d); });
    // tegn for tegn, siffer i blått: gjør O/0 og I/1 lette å sjekke mot rammen
    const n = normalize(ui.input.value);
    if (n && v.level !== 'error') {
      const row = document.createElement('div'); row.className = 'fsc-chars';
      for (const ch of n) { const s = document.createElement('span'); s.textContent = ch; if (/\d/.test(ch)) s.className = 'd'; row.appendChild(s); }
      ui.chk.appendChild(row);
    }
  }

  function showResult(value, alts, how) {
    if (!S.userEdited) { ui.input.value = value; S.armed = false; ui.ok.textContent = 'Bruk'; }
    ui.alts.textContent = '';
    (alts || []).filter(a => a.value !== value).slice(0, 3).forEach(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'fsc-alt'; b.textContent = a.value;
      b.title = 'Bruk dette i stedet';
      b.onclick = () => { ui.input.value = a.value; S.userEdited = true; S.armed = false; ui.ok.textContent = 'Bruk'; renderCheck(); };
      ui.alts.appendChild(b);
    });
    renderCheck();
    setStatus(how);
    if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) {}
  }

  function guideRect() {
    // siktet i videoelementet → kildepiksler (object-fit: cover)
    const v = ui.video, vw = v.videoWidth, vh = v.videoHeight;
    const cw = v.clientWidth, ch = v.clientHeight;
    const g = ui.guide.getBoundingClientRect(), b = v.getBoundingClientRect();
    const sc = Math.max(cw / vw, ch / vh), ox = (cw - vw * sc) / 2, oy = (ch - vh * sc) / 2;
    const pad = 0.04;
    let x = (g.left - b.left - ox) / sc, y = (g.top - b.top - oy) / sc, w = g.width / sc, h = g.height / sc;
    x -= w * pad; w *= 1 + 2 * pad; y -= h * pad * 2; h *= 1 + 4 * pad;
    x = Math.max(0, x); y = Math.max(0, y); w = Math.min(vw - x, w); h = Math.min(vh - y, h);
    return { x, y, w, h };
  }

  async function startCamera() {
    if (S.stream) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      ui.idle.firstElementChild.textContent = 'Nettleseren gir ikke tilgang til kameraet her. Bruk «Ta bilde».';
      return;
    }
    ui.idle.firstElementChild.textContent = 'Starter kamera…';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (!S || S.closed) { stream.getTracks().forEach(t => t.stop()); return; }
      S.stream = stream; S.track = stream.getVideoTracks()[0];
      try {
        const cap = S.track.getCapabilities ? S.track.getCapabilities() : {};
        if (cap.torch) ui.torch.hidden = false;
        if (cap.focusMode && cap.focusMode.includes('continuous')) await S.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
      } catch (e) {}
      ui.video.srcObject = stream;
      await ui.video.play().catch(() => {});
      ui.idle.hidden = true; ui.guide.hidden = false;
      setStatus('Laster tekstgjenkjenning…');
      barcodeReader();
      getWorker().catch(() => setStatus('Fikk ikke lastet tekstgjenkjenning. Strekkoder leses fortsatt, ellers skriv inn.'));
      loop();
    } catch (e) {
      ui.idle.firstElementChild.textContent = (e && e.name === 'NotAllowedError')
        ? 'Kameraet er blokkert. Gi nettleseren tilgang til kameraet, eller bruk «Ta bilde».'
        : 'Fant ikke kamera. Bruk «Ta bilde», eller skriv inn nummeret.';
    }
  }
  function stopCamera() {
    if (S && S.stream) { S.stream.getTracks().forEach(t => t.stop()); S.stream = null; S.track = null; }
    if (ui) { ui.video.srcObject = null; ui.idle.hidden = false; ui.guide.hidden = true; ui.torch.hidden = true; ui.idle.firstElementChild.textContent = 'Kameraet er av.'; }
  }

  function acceptBarcode(raw) {
    const n = normalize(raw);
    if (!n || isRetailCode(n)) return null;
    if (S.ctx.itemNumber && normalize(S.ctx.itemNumber) === n) return null;
    const v = validate(n, S.ctx);
    return v.level === 'error' ? null : n;
  }

  /* Live-løkka: strekkode hver runde, OCR på utsnittet med vekslende variant. Stopper når en verdi
     er lest likt minst to ganger (strekkode: én gang er nok, den har egen kontrollsum). */
  async function loop() {
    const my = S; if (my.running) return; my.running = true;
    let i = 0;
    try {
      while (!my.closed && my.stream && !my.found) {
        const v = ui.video;
        if (!v.videoWidth) { await new Promise(r => setTimeout(r, 150)); continue; }
        const r = guideRect();
        const crop = toCanvas(v, r.x, r.y, r.w, r.h, 1400, my.flip);
        const codes = await readBarcodes(crop);
        if (!codes.length && i % 3 === 0) codes.push(...await readBarcodes(toCanvas(v, 0, 0, v.videoWidth, v.videoHeight, 1280, false)));
        const bc = codes.map(acceptBarcode).find(Boolean);
        if (bc) { my.found = true; ui.guide.classList.add('hit'); showResult(bc, [], 'Lest fra strekkode ✓'); ui.again.hidden = false; break; }
        let w = null;
        try { w = await Promise.race([getWorker(), new Promise(r2 => setTimeout(r2, 300))]); } catch (e) {}
        if (!w) { await new Promise(r2 => setTimeout(r2, 200)); continue; }
        const variant = VARIANTS[i++ % VARIANTS.length];
        const cands = await ocr(crop, variant, my.ctx.model);
        if (my.closed || my.found) break;
        my.reads.push(cands); if (my.reads.length > 8) my.reads.shift();
        const res = vote(my.reads, LIVE_NEED, my.ctx.model.total >= 3);
        if (res.ok) {
          my.found = true; ui.guide.classList.add('hit');
          showResult(res.best.value, res.alternatives, 'Lest likt ' + res.best.top + ' ganger ✓ Sjekk mot rammen.');
          ui.again.hidden = false; break;
        }
        setStatus(res.best ? 'Leser… beste så langt: ' + res.best.value + ' (' + res.best.top + '/' + LIVE_NEED + ')' : 'Leser… hold stelnummeret i rammen');
      }
    } catch (e) {
      setStatus('Feil i lesingen: ' + (e && e.message || e));
    } finally { my.running = false; }
  }

  async function readPhoto(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
      const was = S.found; S.found = true;   // pause live-lesing mens bildet leses
      setStatus('Leser bildet…'); if (S.stream) ui.idle.hidden = true;
      const full = toCanvas(img, 0, 0, img.naturalWidth, img.naturalHeight, 2000, S.flip);
      await barcodeReader();
      const bc = (await readBarcodes(full)).map(acceptBarcode).find(Boolean);
      if (bc) { showResult(bc, [], 'Lest fra strekkode i bildet ✓'); ui.again.hidden = !S.stream; return; }
      const reads = [];
      const PV = [{ pre: 'gray', psm: '11' }, { pre: 'adapt', psm: '11' }, { pre: 'otsu', psm: '11' }, { pre: 'adinv', psm: '11' }, { pre: 'gray', psm: '6' }];
      for (const variant of PV) {
        setStatus('Leser bildet… (' + (reads.length + 1) + '/' + PV.length + ')');
        reads.push(await ocr(full, variant, S.ctx.model));
        if (S.closed) return;
      }
      const res = vote(reads, 2, S.ctx.model.total >= 3);
      if (res.best) {
        showResult(res.best.value, res.alternatives, res.ok ? 'Lest likt i ' + res.best.top + ' av ' + PV.length + ' varianter. Sjekk mot rammen.' : 'Usikker lesing. Sjekk tegn for tegn, eller ta et nærmere bilde.');
      } else {
        setStatus('Fant ingen tekst. Ta bildet nærmere, rett forfra og med godt lys.');
        S.found = was;
      }
      ui.again.hidden = !S.stream;
    } catch (e) {
      setStatus('Kunne ikke lese bildet.');
    } finally { URL.revokeObjectURL(url); }
  }

  let resolveFn = null;
  function finish(value) {
    if (!S) return;
    S.closed = true; stopCamera();
    ui.el.classList.remove('show');
    const r = resolveFn; resolveFn = null; S = null;
    if (r) r(value);
  }

  /* Åpner dialogen. opts: { frames: [{frame,name,uid}], selfUid, itemNumber, initial, title, sub, autoStart, allowEmpty }
     Gir Promise<string|null> (null = avbrutt). */
  function open(opts) {
    opts = opts || {};
    if (!ui) build();
    if (S) finish(null);
    const all = (opts.frames || []).filter(b => b && normalize(b.frame));
    const others = all.filter(b => !opts.selfUid || b.uid !== opts.selfUid);
    S = {
      opts, reads: [], found: false, flip: false, armed: false, userEdited: false, closed: false,
      ctx: { model: learn(others.map(b => b.frame)), others, itemNumber: opts.itemNumber || '' },
    };
    ui.title.textContent = opts.title || 'Skann stelnummer';
    ui.sub.hidden = !opts.sub; ui.sub.textContent = opts.sub || '';
    ui.input.value = opts.initial ? String(opts.initial) : '';
    ui.alts.textContent = ''; ui.again.hidden = true; ui.ok.textContent = 'Bruk';
    ui.flip.setAttribute('aria-pressed', 'false'); ui.guide.classList.remove('hit'); setStatus('');
    renderCheck();
    ui.el.classList.add('show');
    if (opts.autoStart !== false) startCamera(); else setTimeout(() => ui.input.focus(), 50);
    return new Promise(res => { resolveFn = res; });
  }

  /* Legger en kameraknapp ved siden av et eksisterende felt og viser formatsjekk under det.
     getCtx() → { frames, selfUid, itemNumber } (leses ved hver bruk). */
  function attach(input, getCtx) {
    injectCss();
    const row = document.createElement('div'); row.className = 'frame-input-row';
    input.parentNode.insertBefore(row, input); row.appendChild(input);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn frame-scan-btn'; btn.innerHTML = CAM_SVG;
    btn.title = 'Skann stelnummer med kamera'; btn.setAttribute('aria-label', 'Skann stelnummer med kamera');
    row.appendChild(btn);
    const hint = document.createElement('div'); hint.className = 'frame-hint';
    row.parentNode.insertBefore(hint, row.nextSibling);
    const ctxNow = () => {
      const c = getCtx() || {};
      const others = (c.frames || []).filter(b => b && normalize(b.frame) && (!c.selfUid || b.uid !== c.selfUid));
      return { model: learn(others.map(b => b.frame)), others, itemNumber: c.itemNumber || '' };
    };
    const refresh = () => {
      if (input.readOnly) { hint.textContent = ''; return; }
      const v = validate(input.value, ctxNow());
      hint.className = 'frame-hint ' + (v.level === 'empty' ? '' : v.level);
      hint.textContent = v.level === 'ok' ? '' : v.msgs.join(' ');
    };
    input.addEventListener('input', refresh);
    btn.onclick = async () => {
      const c = getCtx() || {};
      const val = await open({ frames: c.frames, selfUid: c.selfUid, itemNumber: c.itemNumber, initial: input.value.trim() });
      if (val != null) { input.value = val; input.dispatchEvent(new Event('input', { bubbles: true })); }
    };
    return { refresh, check: () => validate(input.value, ctxNow()) };
  }

  return Object.assign({}, core, { open, attach, icon: CAM_SVG, _preprocess: preprocess, _rankImage: ocr, _cdn: CDN });
});
