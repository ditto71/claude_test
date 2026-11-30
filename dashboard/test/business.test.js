const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const list = [
  { id: 'b1', name: 'KOREN R&D 사업', code: 'RNDT' },
  { id: 'b2', name: '6G시험검증사업', code: '6GVT' },
];

test('default ID format uses business code', () => {
  assert.deepEqual(L.DEFAULT_ID_FORMAT, ['year', 'businessCode', 'requester', 'testName']);
  assert.equal(L.ID_FIELDS.businessCode, '사업코드');
});

test('buildBaseId with businessCode', () => {
  const t = { requestDate: '2026-03-02', business: '6G시험검증사업', businessCode: '6GVT', requester: 'A연구원', testName: '빔 시험' };
  assert.equal(L.buildBaseId(t, L.DEFAULT_ID_FORMAT), '2026-6GVT-A연구원-빔 시험');
  assert.equal(L.buildBaseId(t, ['year', 'business', 'requester', 'testName']), '2026-6G시험검증사업-A연구원-빔 시험');
});

test('normalizeCode uppercases and keeps only letters and digits', () => {
  assert.equal(L.normalizeCode(' 6g-vt '), '6GVT');
  assert.equal(L.normalizeCode('rn_dt/1'), 'RNDT1');
});

test('validateBusiness requires name and code and rejects duplicates', () => {
  assert.equal(L.validateBusiness(list, { name: '', code: 'X' }), '사업명을 입력하세요.');
  assert.equal(L.validateBusiness(list, { name: '새 사업', code: '' }), '사업코드를 입력하세요.');
  assert.equal(L.validateBusiness(list, { name: '새 사업', code: 'rndt' }), '이미 쓰고 있는 사업코드입니다: RNDT');
  assert.equal(L.validateBusiness(list, { name: '6G시험검증사업', code: 'NEW' }), '이미 있는 사업명입니다: 6G시험검증사업');
  assert.equal(L.validateBusiness(list, { id: 'b2', name: '6G시험검증사업', code: '6GVT' }), null);
  assert.equal(L.validateBusiness(list, { name: '새 사업', code: 'NEW' }), null);
});

test('resolveBusiness follows the list and falls back to stored copies', () => {
  assert.deepEqual(L.resolveBusiness({ businessId: 'b2', business: '옛 이름', businessCode: 'OLD' }, list),
    { business: '6G시험검증사업', businessCode: '6GVT' });
  assert.deepEqual(L.resolveBusiness({ businessId: 'gone', business: '옛 이름', businessCode: 'OLD' }, list),
    { business: '옛 이름', businessCode: 'OLD' });
  assert.deepEqual(L.resolveBusiness({ business: '자유입력' }, list), { business: '자유입력', businessCode: '' });
});

test('businessUsage counts tests per business id', () => {
  const ts = [{ businessId: 'b1' }, { businessId: 'b1' }, { businessId: 'b2' }, {}];
  assert.equal(L.businessUsage(ts, 'b1'), 2);
  assert.equal(L.businessUsage(ts, 'b3'), 0);
});

test('newTest stores businessId and copies', () => {
  const t = L.newTest({ businessId: 'b1', business: 'KOREN R&D 사업', businessCode: 'RNDT', testName: 't' }, '2026-11-28');
  assert.equal(t.businessId, 'b1');
  assert.equal(t.businessCode, 'RNDT');
  assert.equal(t.business, 'KOREN R&D 사업');
});

test('effectiveIdFormat drops unchecked optional parts only', () => {
  const fmt = ['year', 'businessCode', 'requester', 'testName'];
  assert.deepEqual(L.effectiveIdFormat({ idFormat: fmt }), fmt);
  assert.deepEqual(L.effectiveIdFormat({ idFormat: fmt, idOff: ['testName'] }), ['year', 'businessCode', 'requester']);
  assert.deepEqual(L.effectiveIdFormat({ idFormat: fmt, idOff: ['year', 'businessCode', 'requester', 'testName'] }), ['year', 'businessCode']);
  assert.deepEqual(L.effectiveIdFormat({}), L.DEFAULT_ID_FORMAT);
  assert.deepEqual(L.ID_OPTIONAL, ['requester', 'testName']);
});

test('normalizeSettings keeps only optional parts in idOff', () => {
  const s = L.normalizeSettings({ idFormat: ['year', 'businessCode', 'requester', 'testName'], idOff: ['testName', 'year', 'bogus'], businesses: [] });
  assert.deepEqual(s.idOff, ['testName']);
  assert.deepEqual(L.normalizeSettings({}).idOff, []);
});
