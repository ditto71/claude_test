const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const mk = (over = {}) => ({ ...L.newTest({ testName: 't' }, '2026-01-01'), ...over });

test('summarize counts active, delayed, and this month issued', () => {
  const tests = [
    mk({ stage: 9, completed: { '8': '2026-10-31' } }),
    mk({ stage: 9, completed: { '8': '2026-11-01' } }),
    mk({ stage: 9, done: true, completed: { '8': '2026-11-02', '9': '2026-11-03' } }),
    mk({ stage: 2, gates: { '3': '2026-11-01', '5': null, '8': null } }),
  ];
  assert.deepEqual(L.summarize(tests, '2026-11-28'), { active: 3, delayed: 1, issuedThisMonth: 2 });
});

test('delayedList sorted by days descending', () => {
  const a = mk({ id: 'a', stage: 2, gates: { '3': '2026-11-25', '5': null, '8': null } });
  const b = mk({ id: 'b', stage: 2, gates: { '3': '2026-11-18', '5': null, '8': null } });
  const c = mk({ id: 'c', stage: 2 });
  const r = L.delayedList([a, b, c], '2026-11-28');
  assert.deepEqual(r.map(x => x.delay.days), [10, 3]);
  assert.equal(r[0].test.id, 'b');
});

test('groupBy names empty as (미지정) and sorts', () => {
  const g = L.groupBy([mk({ business: '나사업' }), mk({ business: '' }), mk({ business: '가사업' }), mk({ business: '가사업' })], 'business');
  assert.deepEqual(g.map(x => x.name), ['(미지정)', '가사업', '나사업']);
  assert.equal(g[1].tests.length, 2);
});

test('businessPerformance counts issued in inclusive range', () => {
  const tests = [
    mk({ business: 'A', stage: 9, completed: { '8': '2026-10-31' } }),
    mk({ business: 'A', stage: 9, completed: { '8': '2026-11-01' } }),
    mk({ business: 'A', stage: 9, done: true, completed: { '8': '2026-11-30', '9': '2026-12-01' } }),
    mk({ business: 'B', stage: 3 }),
  ];
  const r = L.businessPerformance(tests, '2026-11-01', '2026-11-30');
  assert.deepEqual(r, [{ business: 'A', issued: 2, active: 2 }, { business: 'B', issued: 0, active: 1 }]);
});

test('linkedDocs returns only https-linked docs in stage order', () => {
  const t = mk();
  t.docs = [
    { id: 'a', stage: 5, name: '측정', status: 'stored', url: 'https://drive.google.com/x' },
    { id: 'b', stage: 2, name: '초안', status: 'wip', url: 'https://drive.google.com/y' },
    { id: 'c', stage: 3, name: '확정본', status: 'stored', url: 'javascript:alert(1)' },
    { id: 'd', stage: 1, name: '의뢰서', status: 'none', url: '' },
  ];
  assert.deepEqual(L.linkedDocs(t).map(d => d.id), ['b', 'a']);
  assert.deepEqual(L.linkedDocs({}), []);
});

test('completedList returns done tests, latest completion first', () => {
  const a = mk({ id: 'a', done: true, completed: { '9': '2026-10-01' } });
  const b = mk({ id: 'b', done: true, completed: { '9': '2026-11-20' } });
  const c = mk({ id: 'c', stage: 4 });
  const d = mk({ id: 'd', done: true, completed: {} });
  assert.deepEqual(L.completedList([a, c, d, b]).map(t => t.id), ['b', 'a', 'd']);
});
