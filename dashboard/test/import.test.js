const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const biz = [{ id: 'b1', name: 'KOREN R&D 사업', code: 'RNDT' }];
const mkT = (id, over = {}) => ({ ...L.newTest({ businessId: 'b1', testName: 'T' + id }, '2026-01-01'), id, ...over });
const backupOf = (tests, settings) => L.backupJson(tests, settings, '2026-11-28T10:00:00Z');

test('parseBackup accepts a file made by backupJson', () => {
  const r = L.parseBackup(backupOf([mkT('a')], { idFormat: L.DEFAULT_ID_FORMAT, businesses: biz }));
  assert.equal(r.ok, true);
  assert.equal(r.backup.tests.length, 1);
  assert.equal(r.backup.tests[0].id, 'a');
  assert.equal(r.backup.exportedAt, '2026-11-28T10:00:00Z');
  assert.deepEqual(r.backup.settings.businesses, biz);
});

test('parseBackup rejects non-JSON, other formats and bad ids', () => {
  assert.equal(L.parseBackup('not json').ok, false);
  assert.match(L.parseBackup('{"tests":[]}').error, /이 현황판에서 저장한 백업 파일이 아닙니다/);
  assert.match(L.parseBackup(backupOf([mkT('a/b')], { businesses: [] })).error, /시험 ID/);
  assert.match(L.parseBackup(JSON.stringify({ format: 'test-dashboard-backup', version: 2, tests: [], settings: {} })).error, /버전/);
});

test('normalizeTest fills missing fields and clamps stage', () => {
  const t = L.normalizeTest({ id: 'a', testName: 3, stage: 42, docs: [{ name: 'x', status: 'weird' }], completed: { '1': '2026-01-02', '2': 5 } });
  assert.equal(t.testName, '3');
  assert.equal(t.stage, 9);
  assert.equal(t.done, false);
  assert.deepEqual(t.gates, { '3': null, '5': null, '8': null });
  assert.deepEqual(t.completed, { '1': '2026-01-02' });
  assert.equal(t.docs[0].status, 'none');
  assert.equal(t.docs[0].stage, 1);
  assert.ok(t.docs[0].id);
  assert.equal(L.normalizeTest({ id: 'b', stage: 0 }).stage, 1);
});

test('planImport merge adds and updates, keeps others, merges businesses', () => {
  const cur = [mkT('a'), mkT('b')];
  const bk = { tests: [mkT('b', { memo: 'new' }), mkT('c')], settings: { idFormat: ['year', 'business', 'requester', 'testName'], businesses: [{ id: 'b2', name: '6G', code: '6GVT' }] } };
  const p = L.planImport(cur, { idFormat: L.DEFAULT_ID_FORMAT, businesses: biz }, bk, 'merge');
  assert.deepEqual(p.writes.map(w => w.id).sort(), ['b', 'c']);
  assert.deepEqual(p.deletes, []);
  assert.deepEqual(p.summary, { added: 1, updated: 1, unchanged: 0, deleted: 0 });
  assert.deepEqual(p.settings.businesses.map(b => b.id), ['b1', 'b2']);
  assert.deepEqual(p.settings.idFormat, L.DEFAULT_ID_FORMAT);
  assert.equal(p.writes.find(w => w.id === 'b').data.id, undefined);
});

test('planImport skips unchanged tests', () => {
  const a = mkT('a');
  const p = L.planImport([a], { businesses: biz }, { tests: [JSON.parse(JSON.stringify(a))], settings: { businesses: [] } }, 'merge');
  assert.deepEqual(p.writes, []);
  assert.equal(p.summary.unchanged, 1);
});

test('planImport replace deletes tests missing from backup and takes backup settings', () => {
  const bs = { idFormat: ['year', 'business', 'requester', 'testName'], businesses: [{ id: 'b2', name: '6G', code: '6GVT' }] };
  const p = L.planImport([mkT('a'), mkT('b')], { idFormat: L.DEFAULT_ID_FORMAT, businesses: biz }, { tests: [mkT('b')], settings: bs }, 'replace');
  assert.deepEqual(p.deletes, ['a']);
  assert.equal(p.summary.deleted, 1);
  assert.deepEqual(p.settings, { ...bs, idOff: [], driveParent: '', numberFormats: {} });
});

test('planImport merge refuses a business code clash under a different id', () => {
  const p = L.planImport([], { businesses: biz }, { tests: [], settings: { businesses: [{ id: 'zz', name: '다른 사업', code: 'rndt' }] } }, 'merge');
  assert.match(p.error, /RNDT/);
});

test('parseBackup brings older backups up to the current document list', () => {
  const old = mkT('a');
  old.docs = old.docs.filter(d => d.kind !== 'notice').map(d => { const { kind, ...r } = d; return d.id === '4-4' ? { ...r, name: '승인 문서' } : r; });
  const r = L.parseBackup(backupOf([old], { businesses: [] }));
  const docs = r.backup.tests[0].docs;
  assert.equal(docs.find(d => d.id === '4-4').name, '시험계획승인기안문');
  assert.equal(docs.filter(d => d.kind === 'notice').length, 1);
  const p = L.planImport([L.migrateDocs(old)], { businesses: [] }, r.backup, 'merge');
  assert.equal(p.summary.unchanged, 1);
});
