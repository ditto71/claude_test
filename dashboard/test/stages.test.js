const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const mk = (over = {}) => ({ ...L.newTest({ testName: 't' }, '2026-01-01'), ...over });

test('advance records completion date and does not mutate', () => {
  const t = mk();
  const r = L.advance(t, '2026-01-10');
  assert.equal(r.ok, true);
  assert.equal(r.test.stage, 2);
  assert.equal(r.test.completed['1'], '2026-01-10');
  assert.equal(t.stage, 1);
  assert.deepEqual(t.completed, {});
});

test('advance at stage 9 blocked by unstored docs', () => {
  const t = mk({ stage: 9 });
  t.docs = t.docs.map((d, i) => ({ ...d, status: i === 0 ? 'wip' : 'stored' }));
  const r = L.advance(t, '2026-05-01');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'missing_docs');
  assert.equal(r.missing.length, 1);
  assert.equal(L.missingDocs(t).length, 1);
});

test('advance at stage 9 with all stored finishes', () => {
  const t = mk({ stage: 9 });
  t.docs = t.docs.map(d => ({ ...d, status: 'stored' }));
  const r = L.advance(t, '2026-05-01');
  assert.equal(r.ok, true);
  assert.equal(r.test.done, true);
  assert.equal(r.test.stage, 9);
  assert.equal(r.test.completed['9'], '2026-05-01');
});

test('revert steps back and clears completion date', () => {
  const t = mk({ stage: 4, completed: { '1': 'a', '2': 'b', '3': 'c' } });
  const r = L.revert(t);
  assert.equal(r.stage, 3);
  assert.equal(r.completed['3'], undefined);
  assert.equal(r.completed['2'], 'b');
  assert.equal(t.completed['3'], 'c');
});

test('revert of done test reopens stage 9', () => {
  const r = L.revert(mk({ stage: 9, done: true, completed: { '9': 'x' } }));
  assert.equal(r.done, false);
  assert.equal(r.stage, 9);
  assert.equal(r.completed['9'], undefined);
});

test('revert at stage 1 is a no-op', () => {
  assert.equal(L.revert(mk()).stage, 1);
});

test('no target dates means no delay', () => {
  assert.equal(L.currentDelay(mk({ stage: 2 }), '2030-01-01'), null);
});

test('target day itself is not delayed; next day is 1', () => {
  const t = mk({ stage: 2, gates: { '3': '2026-02-01', '5': null, '8': null } });
  assert.equal(L.currentDelay(t, '2026-02-01'), null);
  const d = L.currentDelay(t, '2026-02-02');
  assert.equal(d.days, 1);
  assert.equal(d.gate.stage, 3);
  assert.equal(d.target, '2026-02-01');
});

test('delay uses first unpassed gate', () => {
  const t = mk({ stage: 4, completed: { '3': '2026-01-20' }, gates: { '3': '2026-02-01', '5': '2026-03-01', '8': null } });
  const d = L.currentDelay(t, '2026-03-11');
  assert.equal(d.gate.stage, 5);
  assert.equal(d.days, 10);
});

test('done test is never delayed', () => {
  const t = mk({ stage: 9, done: true, completed: { '9': 'x' }, gates: { '3': '2026-02-01', '5': null, '8': null } });
  assert.equal(L.currentDelay(t, '2027-01-01'), null);
});

test('lateHistory lists gates passed after target', () => {
  const t = mk({ completed: { '3': '2026-02-06', '5': '2026-03-01' }, gates: { '3': '2026-02-01', '5': '2026-03-05', '8': null } });
  const h = L.lateHistory(t);
  assert.equal(h.length, 1);
  assert.equal(h[0].gate.stage, 3);
  assert.equal(h[0].days, 5);
  assert.equal(h[0].actual, '2026-02-06');
});

test('daysBetween crosses month end', () => {
  assert.equal(L.daysBetween('2026-02-28', '2026-03-01'), 1);
  assert.equal(L.daysBetween('2026-03-10', '2026-03-01'), -9);
});

test('completeThrough on a past stage only records the date', () => {
  const t = mk({ stage: 4, completed: { '1': '2026-01-02', '3': '2026-01-20' } });
  const r = L.completeThrough(t, 2, '2026-01-10');
  assert.equal(r.ok, true);
  assert.equal(r.test.stage, 4);
  assert.deepEqual(r.test.completed, { '1': '2026-01-02', '2': '2026-01-10', '3': '2026-01-20' });
  assert.deepEqual(t.completed, { '1': '2026-01-02', '3': '2026-01-20' });
});

test('completeThrough on a later stage moves the test forward and fills gaps', () => {
  const t = mk({ stage: 2, completed: { '1': '2026-01-02' }, gates: { '3': '2026-02-01', '5': null, '8': null } });
  const r = L.completeThrough(t, 4, '2026-02-10');
  assert.equal(r.ok, true);
  assert.equal(r.test.stage, 5);
  assert.deepEqual(r.test.completed, { '1': '2026-01-02', '2': '2026-02-10', '3': '2026-02-10', '4': '2026-02-10' });
  assert.equal(L.currentDelay(r.test, '2026-02-11'), null);
  assert.equal(L.lateHistory(r.test)[0].days, 9);
});

test('completeThrough on the current stage acts like advancing', () => {
  const r = L.completeThrough(mk({ stage: 3, completed: { '1': 'a', '2': 'b' } }), 3, '2026-03-01');
  assert.equal(r.test.stage, 4);
  assert.equal(r.test.completed['3'], '2026-03-01');
});

test('completeThrough to stage 9 needs all documents stored', () => {
  const t = mk({ stage: 7 });
  const blocked = L.completeThrough(t, 9, '2026-05-01');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'missing_docs');
  const ready = { ...t, docs: t.docs.map(d => ({ ...d, status: 'stored' })) };
  const r = L.completeThrough(ready, 9, '2026-05-01');
  assert.equal(r.ok, true);
  assert.equal(r.test.done, true);
  assert.equal(r.test.stage, 9);
  assert.deepEqual(Object.keys(r.test.completed).sort(), ['7', '8', '9']);
});

test('completeThrough ignores an empty date', () => {
  const t = mk({ stage: 2 });
  assert.equal(L.completeThrough(t, 5, '').test, t);
});

// ---------- 필수/선택 문서 ----------
test('RQ1: the default checklist drops 시험계획서 and keeps document ids stable', () => {
  const t = L.newTest({}, '2026-01-01');
  assert.equal(t.docs.some(d => d.name === '시험계획서'), false);
  assert.equal(t.docs.length, 10);
  assert.deepEqual(['1-0', '3-2', '4-4', '7-8', '8-9', '8-10'].map(id => t.docs.find(d => d.id === id).kind),
    ['request', 'procedure', 'approval', 'result', 'certificate', 'notice']);
});

test('RQ2: drafts and stage 5 records are optional; stage 5 records never link to Drive', () => {
  const t = L.newTest({}, '2026-01-01');
  const by = n => t.docs.find(d => d.name === n);
  for (const n of ['절차서 초안', '결과서 초안, 검토 의견', '측정 데이터/로그', '시험 사진']) assert.equal(by(n).optional, true, n);
  assert.equal(by('측정 데이터/로그').noDrive, true);
  assert.equal(by('시험 사진').noDrive, true);
  assert.equal(by('절차서 초안').noDrive, undefined);
  assert.equal(by('시험의뢰서').optional, undefined);
});

test('RQ3: stage 9 completes when only optional documents are missing', () => {
  const t = mk({ stage: 9 });
  t.docs = t.docs.map(d => ({ ...d, status: d.optional ? 'none' : 'stored' }));
  assert.deepEqual(L.missingDocs(t), []);
  assert.equal(L.advance(t, '2026-05-01').ok, true);
  t.docs = t.docs.map(d => d.kind === 'notice' ? { ...d, status: 'none' } : d);
  assert.deepEqual(L.missingDocs(t).map(d => d.kind), ['notice']);
});

test('RQ4: older tests lose an untouched 시험계획서 and gain the optional flags', () => {
  const old = mk();
  old.docs = old.docs.map(({ optional, noDrive, ...d }) => d);
  old.docs.splice(3, 0, { id: '4-3', stage: 4, name: '시험계획서', status: 'none', url: '', number: '' });
  const m = L.migrateDocs(old);
  assert.equal(m.docs.some(d => d.name === '시험계획서'), false);
  assert.equal(m.docs.find(d => d.name === '시험 사진').noDrive, true);
  const kept = L.migrateDocs({ docs: [{ id: '4-3', stage: 4, name: '시험계획서', status: 'wip', url: '', number: 'P-1' }] });
  assert.equal(kept.docs.some(d => d.name === '시험계획서'), true);
});

test('RQ5: Drive files never link to stage 5 record documents', () => {
  const r = L.applyDriveScan(mk(), [{ id: 'm', name: '측정 데이터 로그.csv', url: 'https://drive.google.com/file/d/m/view', modified: '', stage: 5 }], 'now');
  assert.equal(r.docs.find(d => d.name === '측정 데이터/로그').drive, undefined);
});
