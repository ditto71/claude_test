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

test('NUMBERED_DOCS covers the six numbered documents in stage order', () => {
  assert.deepEqual(L.NUMBERED_DOCS.map(n => [n.key, n.stage, n.name, n.label]), [
    ['request', 1, '시험의뢰서', '의뢰서 번호'],
    ['procedure', 3, '시험절차서(확정본)', '절차서 번호'],
    ['approval', 4, '시험계획승인기안문', '승인기안문 번호'],
    ['result', 7, '시험결과서(확정본)', '결과서 번호'],
    ['certificate', 8, '시험성적서', '성적서 번호'],
    ['notice', 8, '성적서발행공문', '발행공문 번호'],
  ]);
  assert.equal(L.isNumberedDoc({ stage: 8, name: '시험성적서' }), true);
  assert.equal(L.isNumberedDoc({ stage: 5, name: '시험 사진' }), false);
  assert.equal(L.isNumberedDoc({ stage: 4, name: '다른 이름', kind: 'approval' }), true);
  assert.equal(L.isNumberedDoc({ stage: 4, name: '승인 문서' }), true);
});

test('newTest has the numbered docs with kinds and keeps earlier doc ids', () => {
  const t = L.newTest({}, '2026-01-01');
  assert.equal(t.docs.length, 10);
  assert.deepEqual(t.docs.filter(d => d.kind).map(d => [d.id, d.kind]),
    [['1-0', 'request'], ['3-2', 'procedure'], ['4-4', 'approval'], ['7-8', 'result'], ['8-9', 'certificate'], ['8-10', 'notice']]);
  assert.equal(t.docs.find(d => d.id === '4-4').name, '시험계획승인기안문');
});

test('migrateDocs renames the old approval doc and adds the missing notice doc once', () => {
  const old = { id: 'a', docs: [
    { id: '4-4', stage: 4, name: '승인 문서', status: 'stored', url: 'https://x', number: '' },
    { id: '8-9', stage: 8, name: '시험성적서', status: 'wip', url: '', number: 'C-1' },
  ] };
  const m = L.migrateDocs(old);
  assert.equal(m.docs.find(d => d.id === '4-4').name, '시험계획승인기안문');
  assert.equal(m.docs.find(d => d.id === '4-4').kind, 'approval');
  assert.equal(m.docs.find(d => d.id === '4-4').status, 'stored');
  const notice = m.docs.filter(d => d.kind === 'notice');
  assert.equal(notice.length, 1);
  assert.equal(notice[0].stage, 8);
  assert.equal(notice[0].status, 'none');
  assert.equal(L.migrateDocs(m).docs.length, m.docs.length);
  assert.equal(old.docs[0].name, '승인 문서');
});

test('migrateDocs leaves a user-renamed doc alone when it has a kind', () => {
  const t = { docs: [{ id: 'z', stage: 4, name: '기안문(최종)', kind: 'approval', status: 'none', url: '', number: 'A-1' }] };
  const m = L.migrateDocs(t);
  assert.equal(m.docs.filter(d => d.kind === 'approval').length, 1);
  assert.equal(m.docs.find(d => d.kind === 'approval').name, '기안문(최종)');
});

test('newTest docs start with an empty number', () => {
  const t = L.newTest({}, '2026-01-01');
  assert.ok(t.docs.every(d => d.number === ''));
});

test('docNumbers reads approval and notice numbers too', () => {
  const t = L.newTest({}, '2026-01-01');
  t.docs = t.docs.map(d => d.kind === 'approval' ? { ...d, number: 'AP-1' } : d.kind === 'notice' ? { ...d, number: 'NT-2' } : d);
  const n = L.docNumbers(t);
  assert.equal(n.approval, 'AP-1');
  assert.equal(n.notice, 'NT-2');
});

test('docNumbers reads the four numbers', () => {
  const t = withNumbers('a', { request: 'REQ-1', certificate: 'CERT-9' });
  assert.deepEqual(L.docNumbers(t), { request: 'REQ-1', procedure: '', approval: '', result: '', certificate: 'CERT-9', notice: '' });
  assert.deepEqual(L.docNumbers({}), { request: '', procedure: '', approval: '', result: '', certificate: '', notice: '' });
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
  assert.deepEqual(header.filter(h => h.endsWith(' 번호')), ['의뢰서 번호', '절차서 번호', '승인기안문 번호', '결과서 번호', '성적서 번호', '발행공문 번호']);
  for (const [col, v] of [['의뢰서 번호', 'REQ-1'], ['절차서 번호', 'TP-2'], ['결과서 번호', 'TR-3'], ['성적서 번호', 'CERT-4']]) {
    assert.equal(row[header.indexOf(col)], v, col);
  }
});

test('normalizeTest keeps document numbers', () => {
  const t = L.normalizeTest({ id: 'a', docs: [{ id: 'x', stage: 8, name: '시험성적서', number: ' C-1 ' }] });
  assert.equal(t.docs[0].number, 'C-1');
});

test('newTest puts known numbers on their documents', () => {
  const t = L.newTest({ numbers: { request: ' ABC-1 ', certificate: 'ABC-9' } }, '2026-01-01');
  const by = k => t.docs.find(d => d.kind === k).number;
  assert.equal(by('request'), 'ABC-1');
  assert.equal(by('certificate'), 'ABC-9');
  assert.equal(by('procedure'), '');
});
