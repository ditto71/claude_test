const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

function withNumbers(id, nums) {
  const t = { ...L.newTest({ testName: 'T' + id }, '2026-01-01'), id };
  t.docs = t.docs.map(d => {
    const n = L.NUMBERED_DOCS.find(x => x.stage === d.stage && x.name === d.name);
    return n && nums[n.key] ? { ...d, number: nums[n.key] } : d;
  });
  return t;
}

test('NUMBERED_DOCS covers request, procedure, result and certificate', () => {
  assert.deepEqual(L.NUMBERED_DOCS.map(n => [n.key, n.stage, n.name]), [
    ['request', 1, '시험의뢰서'], ['procedure', 3, '시험절차서(확정본)'], ['result', 7, '시험결과서(확정본)'], ['certificate', 8, '시험성적서'],
  ]);
  assert.equal(L.isNumberedDoc({ stage: 8, name: '시험성적서' }), true);
  assert.equal(L.isNumberedDoc({ stage: 5, name: '시험 사진' }), false);
});

test('newTest docs start with an empty number', () => {
  const t = L.newTest({}, '2026-01-01');
  assert.ok(t.docs.every(d => d.number === ''));
});

test('docNumbers reads the four numbers', () => {
  const t = withNumbers('a', { request: 'REQ-1', certificate: 'CERT-9' });
  assert.deepEqual(L.docNumbers(t), { request: 'REQ-1', procedure: '', result: '', certificate: 'CERT-9' });
  assert.deepEqual(L.docNumbers({}), { request: '', procedure: '', result: '', certificate: '' });
});

test('findDuplicateNumber ignores case and spaces and the same doc', () => {
  const a = withNumbers('a', { certificate: 'CERT-9' });
  const b = withNumbers('b', { request: ' cert-9 ' });
  const dup = L.findDuplicateNumber([a, b], 'a', '8-9', 'CERT-9');
  assert.equal(dup.length, 1);
  assert.equal(dup[0].test.id, 'b');
  assert.deepEqual(L.findDuplicateNumber([a], 'a', '8-9', 'CERT-9'), []);
  assert.deepEqual(L.findDuplicateNumber([a, b], 'a', '8-9', ''), []);
});

test('matchesSearch finds by test name, display id and document number', () => {
  const t = withNumbers('a', { procedure: 'TP-2026-013' });
  assert.equal(L.matchesSearch(t, 'tp-2026', 'ID-X'), true);
  assert.equal(L.matchesSearch(t, 'Ta', 'ID-X'), true);
  assert.equal(L.matchesSearch(t, 'id-x', 'ID-X'), true);
  assert.equal(L.matchesSearch(t, 'zzz', 'ID-X'), false);
  assert.equal(L.matchesSearch(t, '  ', 'ID-X'), true);
});

test('CSV has the four number columns', () => {
  const t = withNumbers('a', { request: 'REQ-1', procedure: 'TP-2', result: 'TR-3', certificate: 'CERT-4' });
  const lines = L.testsToCsv([t], new Map([['a', 'ID']]), '2026-11-28').replace(/^﻿/, '').split('\r\n');
  const header = lines[0].split(',');
  const row = lines[1].split(',');
  for (const [col, v] of [['의뢰서 번호', 'REQ-1'], ['절차서 번호', 'TP-2'], ['결과서 번호', 'TR-3'], ['성적서 번호', 'CERT-4']]) {
    assert.equal(row[header.indexOf(col)], v, col);
  }
});

test('normalizeTest keeps document numbers', () => {
  const t = L.normalizeTest({ id: 'a', docs: [{ id: 'x', stage: 8, name: '시험성적서', number: ' C-1 ' }] });
  assert.equal(t.docs[0].number, 'C-1');
});
