'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../bikes-export.js');

const bikes = [
  { name: 'B', itemNumber: '200', frame: 'F2' },
  { name: 'A', itemNumber: '100', frame: 'F9' },
  { name: 'A2', itemNumber: '100', frame: 'F1' },
  { name: 'Uten ramme', itemNumber: '300', frame: '' },
  { name: 'Lager', itemNumber: '400', frame: 'F4', displayStatus: 'non_display' },
  { name: 'Skjult', itemNumber: '500', frame: 'F5', hidden: true },
];

test('selectRows tar bare utstilte sykler med stelnummer, sortert på varenr og stelnr', () => {
  assert.deepEqual(X.selectRows(bikes).map(r => r.itemNumber + '/' + r.frame), ['100/F1', '100/F9', '200/F2']);
});

test('selectRows med includeOffDisplay tar med ikke-utstilte og skjulte', () => {
  assert.equal(X.selectRows(bikes, { includeOffDisplay: true }).length, 5);
});

test('missingFrame lister sykler uten stelnummer', () => {
  assert.deepEqual(X.missingFrame(bikes).map(b => b.name), ['Uten ramme']);
});

test('selectRows fjerner linjeskift og tabulatorer', () => {
  const [r] = X.selectRows([{ itemNumber: ' 1\t2 ', frame: 'A\nB' }]);
  assert.equal(r.itemNumber, '1 2');
  assert.equal(r.frame, 'A B');
});

test('paginate: 3 tabeller × 33 rader per side, alltid minst én side', () => {
  assert.equal(X.paginate([]).length, 1);
  const rows = Array.from({ length: 100 }, (_, i) => ({ itemNumber: String(i), frame: 'F' + i }));
  const pages = X.paginate(rows);
  assert.equal(pages.length, 2);
  assert.deepEqual(pages[0].map(t => t.length), [33, 33, 33]);
  assert.equal(pages[0][1][0].itemNumber, '33');
  assert.deepEqual(pages[1].map(t => t.length), [1, 0, 0]);
});

test('buildPdf tegner tittel, kolonnehoder, banner og alle rader', () => {
  const texts = []; let pages = 1;
  class Fake {
    constructor(o) { assert.equal(o.orientation, 'landscape'); assert.equal(o.format, 'a4'); }
    addPage() { pages++; }
    text(t) { texts.push(t); }
    getTextWidth(t) { return t.length * 2; }
    setFont() {} setFontSize() {} setTextColor() {} setFillColor() {} setDrawColor() {} setLineWidth() {}
    rect() {} line() {}
  }
  const rows = Array.from({ length: 120 }, (_, i) => ({ itemNumber: 'V' + i, frame: 'S' + i }));
  X.buildPdf(Fake, rows);
  assert.equal(pages, 2);
  assert.equal(texts.filter(t => t === X.TITLE).length, 2);
  assert.equal(texts.filter(t => t === X.BANNER).length, 2);
  assert.equal(texts.filter(t => t === 'Varenummer').length, 6);
  assert.ok(texts.includes('V119') && texts.includes('S0'));
});

test('fileName har butikk og dato', () => {
  assert.equal(X.fileName('Bergen Åsane', new Date(2026, 11, 10)), 'Stelnummeroversigt-Bergen-Åsane-2026-12-10.pdf');
  assert.equal(X.fileName('', new Date(2026, 0, 2)), 'Stelnummeroversigt-2026-01-02.pdf');
});
