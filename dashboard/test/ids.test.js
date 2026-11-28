const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

test('stages and folders', () => {
  assert.equal(L.STAGES.length, 9);
  assert.equal(L.STAGES[0], '시험의뢰 접수');
  assert.equal(L.STAGES[8], '시험결과물 정리');
  assert.equal(L.FOLDERS[0], '01_의뢰접수');
  assert.equal(L.FOLDERS[8], '09_결과물정리');
  assert.deepEqual(L.GATES.map(g => g.stage), [3, 5, 8]);
});

test('sanitizeSegment removes forbidden chars and trims', () => {
  assert.equal(L.sanitizeSegment(' A/B:C*? '), 'ABC');
  assert.equal(L.sanitizeSegment('a\\b"c<d>e|f'), 'abcdef');
});

const base = { requestDate: '2026-03-02', business: 'AI-RAN고도화', requester: 'OO연구원', testName: '빔포밍 시험' };

test('buildBaseId default format', () => {
  assert.equal(L.buildBaseId(base, L.DEFAULT_ID_FORMAT), '2026-AI-RAN고도화-OO연구원-빔포밍 시험');
});

test('buildBaseId skips empty segments', () => {
  assert.equal(L.buildBaseId({ ...base, requester: '' }, L.DEFAULT_ID_FORMAT), '2026-AI-RAN고도화-빔포밍 시험');
  assert.equal(L.buildBaseId({ ...base, requester: ' / ' }, L.DEFAULT_ID_FORMAT), '2026-AI-RAN고도화-빔포밍 시험');
});

test('buildBaseId custom order', () => {
  assert.equal(L.buildBaseId(base, ['business', 'year', 'testName']), 'AI-RAN고도화-2026-빔포밍 시험');
});

test('assignDisplayIds suffixes duplicates by createdAt regardless of input order', () => {
  const a = { ...base, id: 'a', createdAt: '2026-01-01T00:00:00Z' };
  const b = { ...base, id: 'b', createdAt: '2026-01-02T00:00:00Z' };
  const c = { ...base, id: 'c', createdAt: '2026-01-03T00:00:00Z' };
  const id = '2026-AI-RAN고도화-OO연구원-빔포밍 시험';
  for (const order of [[a, b, c], [c, a, b]]) {
    const m = L.assignDisplayIds(order, L.DEFAULT_ID_FORMAT);
    assert.equal(m.get('a'), id);
    assert.equal(m.get('b'), id + '-2');
    assert.equal(m.get('c'), id + '-3');
  }
});

test('newTest defaults', () => {
  const t = L.newTest({ ...base, gates: { '3': '2026-04-01' } }, '2026-11-28');
  assert.equal(t.stage, 1);
  assert.equal(t.done, false);
  assert.equal(t.docs.length, 10);
  assert.ok(t.docs.every(d => d.status === 'none' && d.url === ''));
  assert.equal(new Set(t.docs.map(d => d.id)).size, 10);
  assert.deepEqual(t.gates, { '3': '2026-04-01', '5': null, '8': null });
  assert.deepEqual(t.completed, {});
  assert.ok(typeof t.createdAt === 'string');
});
