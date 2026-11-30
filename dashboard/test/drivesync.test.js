const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

// ---------- Task 1: 파일 이름 해석 ----------
test('parseDocFileName reads number and kind', () => {
  assert.deepEqual(L.parseDocFileName('ABC-2026-0001-0001 시험의뢰서.pdf'),
    { kind: 'request', number: 'ABC-2026-0001-0001', base: 'ABC-2026-0001-0001 시험의뢰서' });
  const n = L.parseDocFileName('ABC-0002_시험성적서발행공문_v2.hwp');
  assert.equal(n.kind, 'notice'); assert.equal(n.number, 'ABC-0002');
  assert.equal(L.parseDocFileName('ABC-0003 성적서발행공문.pdf').kind, 'notice');
  const a = L.parseDocFileName('ABC-0004-시험계획승인기안문(최종).docx');
  assert.equal(a.kind, 'approval'); assert.equal(a.number, 'ABC-0004');
  assert.deepEqual([L.parseDocFileName('시험성적서.pdf').kind, L.parseDocFileName('시험성적서.pdf').number], ['certificate', '']);
  assert.deepEqual([L.parseDocFileName('측정 로그 2026-11-01.csv').kind, L.parseDocFileName('측정 로그 2026-11-01.csv').number], ['', '']);
});

test('folderStage reads the two-digit prefix', () => {
  assert.equal(L.folderStage('03_절차서확정'), 3);
  assert.equal(L.folderStage('기타'), null);
  assert.equal(L.folderStage('10_x'), null);
});
