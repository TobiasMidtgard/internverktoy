'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../frame-scan.js');

// stelnumre fra Thansens eksempel-skjema (Stelnummeroversigt)
const store = ['WTU381000G', 'WTU381231G', 'WTU381007G', 'WTU381238G', 'WTU381014G', 'WTU381245G'];
const model = F.learn(store);

test('normalize og shape', () => {
  assert.equal(F.normalize(' wtu 381-000 g '), 'WTU381000G');
  assert.equal(F.shape('WTU381000G'), 'AAA999999A');
  assert.equal(F.describeShape('AAA999999A'), '3 bokstaver, 6 siffer, 1 bokstav');
});

test('learn teller formater og prefikser', () => {
  assert.equal(model.total, 6);
  assert.equal(model.shapes.get('AAA999999A').count, 6);
  assert.equal(model.prefixes.get('WTU'), 6);
});

test('rank retter OCR-forvekslinger mot butikkens format', () => {
  // O→0, I→1, S→5, B→8 på sifferplasser; 0→O ikke aktuelt her
  assert.equal(F.rank('WTU38IOOSG', model)[0].value, 'WTU381005G');
  assert.equal(F.rank('WTU 381 2B4 G', model)[0].value, 'WTU381284G');
  // 6 på en bokstavplass blir G (G er det som står der i butikken)
  assert.equal(F.rank('WTU3810006', model)[0].value, 'WTU381000G');
  // støytegn i kanten fjernes
  assert.equal(F.rank('IWTU381000G', model)[0].value, 'WTU381000G');
});

test('rank uten kjente formater gir rimelige kandidater og forkaster ord', () => {
  const r = F.rank('MADE IN TAIWAN\nSK 12345678', F.learn([]));
  assert.equal(r[0].value, 'SK12345678');
  assert.ok(!r.some(c => c.value === 'TAIWAN'));
});

test('vote krever samme lesing minst to ganger', () => {
  const a = [{ value: 'WTU381000G', score: 5 }], b = [{ value: 'WTU381800G', score: 5 }];
  assert.equal(F.vote([a]).ok, false);
  assert.equal(F.vote([a, b]).ok, false);
  const v = F.vote([a, b, a]);
  assert.equal(v.ok, true);
  assert.equal(v.best.value, 'WTU381000G');
});

test('validate: feil, advarsler og ok', () => {
  const others = store.map((f, i) => ({ frame: f, name: 'Sykkel ' + i }));
  const ctx = { model, others, itemNumber: '112642217' };
  assert.equal(F.validate('', ctx).level, 'empty');
  assert.equal(F.validate('WTU#1', ctx).level, 'error');
  assert.equal(F.validate('AB12', ctx).level, 'error');
  assert.equal(F.validate('WTU381999G', ctx).level, 'ok');
  assert.match(F.validate('wtu381000g', ctx).msgs.join(), /Finnes allerede på «Sykkel 0»/);
  assert.match(F.validate('112642217', ctx).msgs.join(), /varenummeret/);
  assert.match(F.validate('AB12345', ctx).msgs.join(), /Uvanlig format/);
  assert.equal(F.validate('5701234567899', {}).level, 'warn'); // gyldig EAN-13
});

test('isRetailCode kjenner igjen EAN-13 med riktig kontrollsiffer', () => {
  assert.equal(F.isRetailCode('5701234567899'), true);
  assert.equal(F.isRetailCode('5701234567892'), false);
  assert.equal(F.isRetailCode('WTU381000G'), false);
});
