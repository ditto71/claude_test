const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const ctx = { year: '2026', code: 'RNDT' };

test('numberPrefix fills tokens up to the serial part', () => {
  assert.equal(L.numberPrefix('ABC-{YYYY}-4200-{NNN}', ctx), 'ABC-2026-4200-');
  assert.equal(L.numberPrefix('XYZ-{YY}-{CODE}-{NNNN}', ctx), 'XYZ-26-RNDT-');
  assert.equal(L.numberPrefix('', ctx), '');
  assert.equal(L.numberPrefix('XYZ-{YY}-{CODE}-{NNNN}', { year: '2026', code: '' }), 'XYZ-26-');
});

test('checkNumber compares a number with its format', () => {
  assert.equal(L.checkNumber('ABC-2026-4200-001', 'ABC-{YYYY}-4200-{NNN}', ctx), 'ok');
  assert.equal(L.checkNumber('ABC-2026-4200-1', 'ABC-{YYYY}-4200-{NNN}', ctx), 'mismatch');
  assert.equal(L.checkNumber('ABC-2025-4200-001', 'ABC-{YYYY}-4200-{NNN}', ctx), 'mismatch');
  assert.equal(L.checkNumber('xyz-26-rndt-0007', 'XYZ-{YY}-{CODE}-{NNNN}', ctx), 'ok');
  assert.equal(L.checkNumber('', 'ABC-{YYYY}-4200-{NNN}', ctx), 'empty');
  assert.equal(L.checkNumber('anything', '', ctx), 'ok');
});

test('numberContext reads year from the request date and the business code', () => {
  assert.deepEqual(L.numberContext({ requestDate: '2026-03-02', businessCode: 'RNDT' }), { year: '2026', code: 'RNDT' });
});

test('normalizeSettings keeps number formats only for numbered kinds', () => {
  const s = L.normalizeSettings({ numberFormats: { request: ' ABC-{YYYY}-{NNN} ', bogus: 'x', result: 5 } });
  assert.deepEqual(s.numberFormats, { request: 'ABC-{YYYY}-{NNN}' });
  assert.deepEqual(L.normalizeSettings({}).numberFormats, {});
});
