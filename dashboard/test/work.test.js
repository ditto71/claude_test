const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');
const mk = (over = {}) => ({ ...L.newTest({ testName: 't' }, '2026-01-01'), ...over });
const store = (t, kinds) => ({ ...t, docs: t.docs.map(d => kinds.includes(d.kind) ? { ...d, status: 'stored' } : d) });

test('nextGate is the first gate not yet passed', () => {
  const t = mk({ stage: 4, completed: { '3': '2026-01-20' }, gates: { '3': '2026-02-01', '5': '2026-03-01', '8': null } });
  assert.deepEqual(L.nextGate(t), { gate: L.GATES[1], target: '2026-03-01' });
  assert.equal(L.nextGate(mk({ done: true })), null);
  assert.equal(L.nextGate(mk()).target, null);
});

test('nextAction names the missing required document of the current stage', () => {
  assert.equal(L.nextAction(mk({ stage: 1 })), '시험의뢰서 올리기');
  assert.equal(L.nextAction(store(mk({ stage: 1 }), ['request'])), '이 단계 완료');
  assert.equal(L.nextAction(mk({ stage: 8 })), '시험성적서 올리기');
  assert.equal(L.nextAction(store(mk({ stage: 8 }), ['certificate'])), '성적서발행공문 올리기');
});

test('nextAction uses stage wording where no document is required', () => {
  assert.equal(L.nextAction(mk({ stage: 2 })), '절차서 작성');
  assert.equal(L.nextAction(mk({ stage: 5 })), '시험 수행');
  assert.equal(L.nextAction(mk({ stage: 6 })), '결과서 검토');
  assert.equal(L.nextAction(mk({ stage: 9 })), '필수 문서 6개 보관');
  assert.equal(L.nextAction(store(mk({ stage: 9 }), ['request', 'procedure', 'approval', 'result', 'certificate', 'notice'])), '결과물 정리 확인');
  assert.equal(L.nextAction(mk({ stage: 9, done: true })), '완료');
});

test('workGroups puts late and near-due tests first, sorted by due date, done apart', () => {
  const g = (id, stage, target, extra = {}) => mk({ id, stage, gates: { '3': target, '5': null, '8': null }, ...extra });
  const tests = [g('far', 1, '2026-12-30'), g('none', 1, null), g('late', 2, '2026-11-20'), g('soon', 1, '2026-12-05'), g('edge', 1, '2026-12-07'), g('done', 9, null, { done: true })];
  const r = L.workGroups(tests, '2026-11-30');
  assert.deepEqual(r.urgent.map(t => t.id), ['late', 'soon', 'edge']);
  assert.deepEqual(r.rest.map(t => t.id), ['far', 'none']);
  assert.deepEqual(r.done.map(t => t.id), ['done']);
});
