const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const t1 = { ...L.newTest({ businessId: 'b1', business: 'KOREN R&D 사업', businessCode: 'RNDT', project: '과제, A', requester: 'A연구원',
  testName: '빔 "정밀" 시험', requestDate: '2026-03-02', gates: { '3': '2026-04-01' } }, '2026-03-02'),
  id: 'x', stage: 4, completed: { '1': '2026-03-03', '2': '2026-03-20', '3': '2026-04-03' }, memo: '줄1\n줄2', delayReason: '=SUM(A1)' };
t1.docs = t1.docs.map((d, i) => ({ ...d, status: i < 3 ? 'stored' : 'none' }));

function parse(csv) { return csv.replace(/^﻿/, '').split('\r\n'); }

test('CSV starts with BOM and has Korean header', () => {
  const csv = L.testsToCsv([t1], new Map([['x', '2026-RNDT-A연구원-빔']]), '2026-11-28');
  assert.ok(csv.startsWith('﻿'));
  const header = parse(csv)[0].split(',');
  assert.deepEqual(header.slice(0, 10), ['고유번호', '사업명', '사업코드', '과제명', '의뢰기관', '시험명', '의뢰일', '현재 단계', '상태', '지연일']);
  assert.ok(header.includes('완료일: 시험결과물 정리'));
  assert.ok(header.includes('목표일: 성적서 발행'));
  assert.ok(header.includes('문서 보관'));
});

test('CSV escapes commas, quotes, newlines and formula prefixes', () => {
  const csv = L.testsToCsv([t1], new Map([['x', 'ID1']]), '2026-11-28');
  assert.ok(csv.includes('"과제, A"'));
  assert.ok(csv.includes('"빔 ""정밀"" 시험"'));
  assert.ok(csv.includes('"줄1\n줄2"'));
  assert.ok(csv.includes("'=SUM(A1)"));
  assert.ok(!csv.includes(',=SUM'));
});

test('CSV row values: stage, status, completion dates, docs stored count', () => {
  const csv = L.testsToCsv([t1], new Map([['x', 'ID1']]), '2026-11-28');
  const lines = parse(csv);
  assert.equal(lines.length, 2);
  assert.ok(lines[1].startsWith('ID1,KOREN R&D 사업,RNDT,'));
  assert.ok(lines[1].includes(',4. 시험계획 승인,진행 중,'));
  assert.ok(lines[1].includes(',2026-04-03,'));
  assert.ok(lines[1].includes(',3/11,'));
});

test('CSV marks delayed and done status', () => {
  const late = { ...t1, id: 'y', stage: 2, completed: {} };
  const done = { ...t1, id: 'z', done: true, stage: 9 };
  const lines = parse(L.testsToCsv([late, done], new Map([['y', 'Y'], ['z', 'Z']]), '2026-11-28'));
  assert.ok(lines[1].includes(',지연,'), lines[1]);
  assert.ok(lines[2].includes(',완료,완료,'), lines[2]);
});

test('backupJson contains settings and tests without volatile ids lost', () => {
  const s = { idFormat: L.DEFAULT_ID_FORMAT, businesses: [{ id: 'b1', name: 'KOREN R&D 사업', code: 'RNDT' }] };
  const out = JSON.parse(L.backupJson([t1], s, '2026-11-28T10:00:00Z'));
  assert.equal(out.format, 'test-dashboard-backup');
  assert.equal(out.version, 1);
  assert.equal(out.exportedAt, '2026-11-28T10:00:00Z');
  assert.deepEqual(out.settings, s);
  assert.equal(out.tests.length, 1);
  assert.equal(out.tests[0].id, 'x');
  assert.equal(out.tests[0].memo, '줄1\n줄2');
});
