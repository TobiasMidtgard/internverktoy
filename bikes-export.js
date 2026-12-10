/* Stelnummeroversigt — eksport av varenummer + stelnummer (rammenummer) for syklene i én butikk,
   som PDF i samme oppsett som Thansens skjema «Stelnummer kontrol på cykler der er bogført i butik»:
   A4 liggende, tre tabeller side om side (Varenummer | Stelnummer, 33 rader hver, grå annenhver rad)
   og et blått «DEN BLÅ VERDEN»-banner nederst. Flere enn 99 sykler gir flere sider.
   Ingen DOM, ingen nettverk: velger rader, deler dem på sider og tegner med en jsPDF-instans
   som kalleren gir inn. UMD: window.BikesExport i nettleseren, module.exports i Node (tester). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BikesExport = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const TITLE = 'Stelnummer kontrol på cykler der er bogført i butik';
  const BANNER = 'DEN BLÅ VERDEN';
  const TABLES_PER_PAGE = 3;
  const ROWS_PER_TABLE = 33;
  const ROWS_PER_PAGE = TABLES_PER_PAGE * ROWS_PER_TABLE;

  /* mål i mm (A4 liggende = 297 × 210) */
  const L = {
    pageW: 297, pageH: 210, marginX: 20,
    titleY: 15, headY: 18.5, headH: 5.5, rowH: 5.0,
    gap: 13.5, bannerGap: 3, bannerH: 12,
  };
  const BLUE = [47, 74, 138];     // skjemaets mørkeblå (tittel, kolonnehoder, banner)
  const STRIPE = [239, 239, 239];
  const RULE = [210, 210, 210];
  const INK = [20, 20, 20];

  const clean = v => String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim();
  const offDisplay = b => !!(b.hidden || b.discontinued || b.displayStatus === 'non_display');

  /* Sykler som skal med: må ha stelnummer. Skjulte/utgåtte/ikke-utstilte tas bare med når
     includeOffDisplay er satt. Sortert på varenummer, deretter stelnummer. */
  function selectRows(bikes, opts) {
    const o = opts || {};
    return (bikes || [])
      .filter(b => clean(b.frame))
      .filter(b => o.includeOffDisplay || !offDisplay(b))
      .map(b => ({ itemNumber: clean(b.itemNumber), frame: clean(b.frame), name: clean(b.name) }))
      .sort((a, b) => a.itemNumber.localeCompare(b.itemNumber, 'nb', { numeric: true })
                   || a.frame.localeCompare(b.frame, 'nb', { numeric: true }));
  }

  /* Sykler i utvalget som mangler stelnummer (vises som varsel i dialogen). */
  function missingFrame(bikes, opts) {
    const o = opts || {};
    return (bikes || []).filter(b => !clean(b.frame)).filter(b => o.includeOffDisplay || !offDisplay(b));
  }

  /* rader -> sider -> tabeller (fylles ovenfra og ned, én tabell av gangen). Alltid minst én side,
     så et tomt utvalg gir et blankt skjema til håndutfylling. */
  function paginate(rows) {
    const pages = [];
    const n = Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE));
    for (let p = 0; p < n; p++) {
      const tables = [];
      for (let t = 0; t < TABLES_PER_PAGE; t++) {
        const start = p * ROWS_PER_PAGE + t * ROWS_PER_TABLE;
        tables.push(rows.slice(start, start + ROWS_PER_TABLE));
      }
      pages.push(tables);
    }
    return pages;
  }

  /* skriv tekst, forkortet med … hvis den ikke får plass i cellen */
  function fitText(doc, text, maxW) {
    if (doc.getTextWidth(text) <= maxW) return text;
    let t = text;
    while (t.length > 1 && doc.getTextWidth(t + '…') > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  /* Tegner hele oversikten i en ny jsPDF (konstruktøren gis inn: window.jspdf.jsPDF / require('jspdf').jsPDF). */
  function buildPdf(JsPDF, rows) {
    const doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const tableW = (L.pageW - 2 * L.marginX - (TABLES_PER_PAGE - 1) * L.gap) / TABLES_PER_PAGE;
    const colW = tableW / 2;
    const tableBottom = L.headY + L.headH + ROWS_PER_TABLE * L.rowH;
    const pages = paginate(rows);

    pages.forEach((tables, pi) => {
      if (pi > 0) doc.addPage('a4', 'landscape');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...BLUE);
      doc.text(TITLE, L.marginX, L.titleY);

      tables.forEach((list, ti) => {
        const x = L.marginX + ti * (tableW + L.gap);
        // stripete rader (første datarad grå, som i skjemaet)
        doc.setFillColor(...STRIPE);
        for (let r = 0; r < ROWS_PER_TABLE; r += 2) {
          doc.rect(x, L.headY + L.headH + r * L.rowH, tableW, L.rowH, 'F');
        }
        // linjer
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.2);
        doc.rect(x, L.headY, tableW, tableBottom - L.headY, 'S');
        doc.line(x + colW, L.headY, x + colW, tableBottom);
        for (let r = 0; r <= ROWS_PER_TABLE; r++) {
          const y = L.headY + L.headH + r * L.rowH;
          doc.line(x, y, x + tableW, y);
        }
        // kolonnehoder
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(...BLUE);
        doc.text('Varenummer', x + 2, L.headY + L.headH - 1.5);
        doc.text('Stelnummer', x + colW + 2, L.headY + L.headH - 1.5);
        // data
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(...INK);
        list.forEach((row, r) => {
          const y = L.headY + L.headH + (r + 1) * L.rowH - 1.5;
          doc.text(fitText(doc, row.itemNumber, colW - 4), x + 2, y);
          doc.text(fitText(doc, row.frame, colW - 4), x + colW + 2, y);
        });
      });

      // banner
      const by = tableBottom + L.bannerGap;
      doc.setFillColor(...BLUE);
      doc.rect(L.marginX, by, L.pageW - 2 * L.marginX, L.bannerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(24);
      doc.setTextColor(255, 255, 255);
      doc.text(BANNER, L.marginX + 3, by + L.bannerH - 3);

      if (pages.length > 1) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...INK);
        doc.text('Side ' + (pi + 1) + ' / ' + pages.length, L.pageW - L.marginX, L.titleY, { align: 'right' });
      }
    });
    return doc;
  }

  /* tabulatorseparert (for innliming i regneark) */
  function toTsv(rows) {
    return ['Varenummer\tStelnummer'].concat(rows.map(r => r.itemNumber + '\t' + r.frame)).join('\r\n') + '\r\n';
  }

  function fileName(storeName, date) {
    const d = date || new Date();
    const pad = n => String(n).padStart(2, '0');
    const stamp = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const store = clean(storeName).replace(/[^\wæøåÆØÅ-]+/g, '-').replace(/^-+|-+$/g, '');
    return 'Stelnummeroversigt' + (store ? '-' + store : '') + '-' + stamp + '.pdf';
  }

  return { TITLE, BANNER, ROWS_PER_TABLE, ROWS_PER_PAGE, selectRows, missingFrame, paginate, buildPdf, toTsv, fileName };
});
