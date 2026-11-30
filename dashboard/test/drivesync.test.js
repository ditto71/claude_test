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

// ---------- Task 2: 매칭·적용·알림·사용자 판단 ----------
const T = (over = {}) => ({ ...L.newTest({ testName: 't' }, '2026-01-01'), id: 'x', ...over });
const F = (id, name, stage, modified = '2026-11-01T00:00:00Z') => ({ id, name, url: 'https://drive.google.com/file/d/' + id + '/view', modified, stage });
const doc = (t, kind) => t.docs.find(d => d.kind === kind);

test('expected number in the file name links that document', () => {
  const t = T(); t.docs = t.docs.map(d => d.kind === 'request' ? { ...d, number: 'ABC-1' } : d);
  const r = L.applyDriveScan(t, [F('f1', 'ABC-1 접수자료.pdf', 1)], '2026-11-30T01:00:00Z');
  assert.equal(doc(r, 'request').drive.fileId, 'f1');
  assert.equal(r.driveCheckedAt, '2026-11-30T01:00:00Z');
});

test('kind word links the document and reads the actual number', () => {
  const r = L.applyDriveScan(T(), [F('f2', 'ABC-9 시험성적서.pdf', 8)], 'now');
  const c = doc(r, 'certificate');
  assert.equal(c.drive.number, 'ABC-9');
  assert.equal(c.status, 'stored');
  assert.equal(c.url, 'https://drive.google.com/file/d/f2/view');
});

test('the newest of several files wins and the rest are counted', () => {
  const r = L.applyDriveScan(T(), [F('old', 'A 시험성적서.pdf', 8, '2026-01-01T00:00:00Z'), F('new', 'B 시험성적서.pdf', 8, '2026-02-01T00:00:00Z')], 'now');
  assert.equal(doc(r, 'certificate').drive.fileId, 'new');
  assert.equal(doc(r, 'certificate').drive.extra, 1);
});

test('a file in the wrong stage folder still links but raises a folder alert', () => {
  const r = L.applyDriveScan(T(), [F('f3', 'A 시험성적서.pdf', 3)], 'now');
  assert.equal(doc(r, 'certificate').drive.fileId, 'f3');
  assert.ok(L.driveAlerts(r).some(a => a.type === 'folder' && a.docId === doc(r, 'certificate').id && a.fileStage === 3));
});

test('a different number in the file name raises a number alert', () => {
  const t = T(); t.docs = t.docs.map(d => d.kind === 'request' ? { ...d, number: 'ABC-1' } : d);
  const r = L.applyDriveScan(t, [F('f4', 'ABC-2 시험의뢰서.pdf', 1)], 'now');
  assert.equal(doc(r, 'request').drive.fileId, 'f4');
  assert.deepEqual(L.driveAlerts(r).find(a => a.type === 'number'), { type: 'number', docId: doc(r, 'request').id, expected: 'ABC-1', actual: 'ABC-2' });
});

test('an added document name in the same stage links its file', () => {
  const t = T(); t.docs = [...t.docs, { id: 'c1', stage: 5, name: '장비 교정성적서', status: 'none', url: '', number: '' }];
  const r = L.applyDriveScan(t, [F('f5', '장비교정성적서.pdf', 5)], 'now');
  assert.equal(r.docs.find(d => d.id === 'c1').drive.fileId, 'f5');
  assert.equal(doc(r, 'certificate').drive, undefined);
});

test('unknown files are reported until ignored', () => {
  const r = L.applyDriveScan(T(), [F('f6', '회의록.pdf', 4)], 'now');
  assert.ok(L.driveAlerts(r).some(a => a.type === 'unmatched' && a.file.id === 'f6'));
  const r2 = L.ignoreDriveFile(r, 'f6');
  assert.deepEqual(r2.driveIgnored, ['f6']);
  assert.equal(L.driveAlerts(r2).some(a => a.type === 'unmatched'), false);
});

test('a linked file that disappears unlinks the document and raises a lost alert', () => {
  const r = L.applyDriveScan(T(), [F('f7', 'A 시험의뢰서.pdf', 1)], 'now');
  const r2 = L.applyDriveScan(r, [], 'later');
  const q = doc(r2, 'request');
  assert.equal(q.drive, undefined);
  assert.equal(q.status, 'none');
  assert.equal(q.url, '');
  assert.ok(L.driveAlerts(r2).some(a => a.type === 'lost' && a.docId === q.id));
});

test('adding a document from a file does not duplicate on later checks', () => {
  const files = [F('f9', '회의록.pdf', 4)];
  let t = L.applyDriveScan(T(), files, 'now');
  t = L.addDocFromDriveFile(t, 'f9', '회의록', 4);
  t = L.applyDriveScan(t, files, 'again');
  t = L.applyDriveScan(t, files, 'again2');
  const added = t.docs.filter(d => d.name === '회의록');
  assert.equal(added.length, 1);
  assert.equal(added[0].stage, 4);
  assert.equal(added[0].drive.fileId, 'f9');
  assert.equal(L.driveAlerts(t).some(a => a.type === 'unmatched'), false);
});

test('linkDriveFile assigns an unknown file to a chosen document', () => {
  let t = L.applyDriveScan(T(), [F('f8', '스캔본 001.pdf', 2)], 'now');
  const draft = t.docs.find(d => d.stage === 2);
  t = L.linkDriveFile(t, 'f8', draft.id);
  assert.equal(t.docs.find(d => d.id === draft.id).drive.fileId, 'f8');
  assert.equal(t.driveLinks.f8, draft.id);
});

test('docNumbers prefers the number read from the file', () => {
  const t = T(); t.docs = t.docs.map(d => d.kind === 'request' ? { ...d, number: 'EXPECTED' } : d);
  const r = L.applyDriveScan(t, [F('f1', 'ACTUAL 시험의뢰서.pdf', 1)], 'now');
  assert.equal(L.docNumbers(r).request, 'ACTUAL');
  assert.equal(L.docNumbers(t).request, 'EXPECTED');
});

test('normalizeTest keeps Drive fields', () => {
  const r = L.applyDriveScan(T(), [F('f2', 'A 시험성적서.pdf', 8), F('u', '기타.pdf', null)], '2026-11-30T01:00:00Z');
  const n = L.normalizeTest(L.ignoreDriveFile(r, 'u'));
  assert.equal(n.driveCheckedAt, '2026-11-30T01:00:00Z');
  assert.equal(n.driveFiles.length, 2);
  assert.deepEqual(n.driveIgnored, ['u']);
  assert.equal(n.docs.find(d => d.kind === 'certificate').drive.fileId, 'f2');
});

// ---------- Task 3: Drive 폴더 읽기 ----------
const FOLDER = 'application/vnd.google-apps.folder';
const item = (id, title, parentId, mimeType = 'application/pdf', modifiedTime = '2026-11-01T00:00:00Z') =>
  ({ id, title, parentId, mimeType, modifiedTime, viewUrl: 'https://drive.google.com/file/d/' + id + '/view' });

test('readDriveTree resolves stages through nested folders and pages', async () => {
  const calls = [];
  const pages = [
    { files: [item('s3', '03_절차서확정', 'TOP', FOLDER), item('sub', '참고', 's3', FOLDER), item('a', 'A 시험절차서.pdf', 's3')], nextPageToken: 'p2' },
    { files: [item('b', '참고자료.pdf', 'sub'), item('c', '목록.xlsx', 'TOP')] },
  ];
  const callTool = async (server, tool, input) => { calls.push({ server, tool, input }); return { payload: pages[calls.length - 1] }; };
  const r = await L.readDriveTree(callTool, 'TOP');
  assert.equal(r.ok, true);
  assert.deepEqual(r.files.map(f => [f.id, f.stage]), [['a', 3], ['b', 3], ['c', null]]);
  assert.equal(r.files[0].name, 'A 시험절차서.pdf');
  assert.equal(r.files[0].url, 'https://drive.google.com/file/d/a/view');
  assert.equal(r.files[0].modified, '2026-11-01T00:00:00Z');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].input.pageToken, 'p2');
  assert.equal(calls[0].server, 'Google Drive');
  assert.equal(calls[0].tool, 'search_files');
  assert.equal(calls[0].input.excludeContentSnippets, true);
  assert.match(calls[0].input.query, /'TOP' in ancestors/);
  assert.match(calls[0].input.query, /trashed = false/);
});

test('readDriveTree reports a refused call', async () => {
  const r = await L.readDriveTree(async () => { throw { code: 'needs_reauth', message: 'x' }; }, 'TOP');
  assert.deepEqual([r.ok, r.code], [false, 'needs_reauth']);
});

// ---------- 검토 지적 재현 ----------
test('FI1: an expected number does not match a longer number that contains it', () => {
  const t = T(); t.docs = t.docs.map(d => d.kind === 'request' ? { ...d, number: 'ABC-1' } : d.kind === 'certificate' ? { ...d, number: 'ABC-12' } : d);
  const r = L.applyDriveScan(t, [F('c', 'ABC-12 시험성적서.pdf', 8)], 'now');
  assert.equal(doc(r, 'certificate').drive.fileId, 'c');
  assert.equal(doc(r, 'request').drive, undefined);
  assert.equal(L.driveAlerts(r).length, 0);
});

test('FI2a: a draft in its own stage folder links the stage document even when its name has commas', () => {
  const r = L.applyDriveScan(T(), [F('d6', 'ABC 결과서 초안.hwp', 6)], 'now');
  const six = r.docs.find(d => d.stage === 6);
  assert.equal(six.drive.fileId, 'd6');
  assert.equal(doc(r, 'result').drive, undefined);
});

test('FI2b: a linked file can be unlinked back to the unknown list', () => {
  let t = L.applyDriveScan(T(), [F('c', 'A 시험성적서.pdf', 8)], 'now');
  t = L.unlinkDriveFile(t, 'c');
  assert.equal(doc(t, 'certificate').drive, undefined);
  assert.ok(L.driveAlerts(t).some(a => a.type === 'unmatched' && a.file.id === 'c'));
  t = L.linkDriveFile(t, 'c', doc(t, 'certificate').id);
  assert.equal(doc(t, 'certificate').drive.fileId, 'c');
});

test('FI3a: readDriveTree removes files repeated across pages', async () => {
  const pages = [{ files: [item('a', 'A 시험의뢰서.pdf', 'TOP')], nextPageToken: 'p2' }, { files: [item('a', 'A 시험의뢰서.pdf', 'TOP')] }];
  let n = 0;
  const r = await L.readDriveTree(async () => ({ payload: pages[n++] }), 'TOP');
  assert.equal(r.files.length, 1);
  assert.equal(r.truncated, false);
});

test('FI3b: readDriveTree says when it stopped at the page cap', async () => {
  let n = 0;
  const r = await L.readDriveTree(async () => ({ payload: { files: [item('x' + n++, 'f.pdf', 'TOP')], nextPageToken: 'more' } }), 'TOP');
  assert.equal(r.ok, true);
  assert.equal(r.truncated, true);
});

test('FM5: spaced kind words are recognised without leaking into the number', () => {
  assert.deepEqual([L.parseDocFileName('ABC 성적서 발행공문.pdf').kind, L.parseDocFileName('ABC 성적서 발행공문.pdf').number], ['notice', 'ABC']);
  assert.deepEqual([L.parseDocFileName('ABC_시험 성적서.pdf').kind, L.parseDocFileName('ABC_시험 성적서.pdf').number], ['certificate', 'ABC']);
});

// ---------- 실제 관례: <번호> <설명> <종류> ----------
test('FN1: the number is the first token before the kind word, not the whole description', () => {
  const cases = [
    ['ABC-2026-4200-0074 시험(분석)의뢰서_설명#.pdf', 'request', 'ABC-2026-4200-0074'],
    ['XYZ-26-6GVT-0026 Evolved SBA 프레임워크 개발(1단계) 시험절차서-v1.0#.hwp', 'procedure', 'XYZ-26-6GVT-0026'],
    ['ABC-2026-3000-088 6G 4-1 모바일코어 시험성적서(스캔본)#.pdf', 'certificate', 'ABC-2026-3000-088'],
    ['ABC-1_설명_시험결과서.pdf', 'result', 'ABC-1'],
  ];
  for (const [name, kind, number] of cases) {
    const p = L.parseDocFileName(name);
    assert.deepEqual([p.kind, p.number], [kind, number], name);
  }
});

test('FN2: descriptive file names raise no number alerts when the numbers match', () => {
  const t = T(); t.docs = t.docs.map(d => d.kind === 'procedure' ? { ...d, number: 'XYZ-26-6GVT-0026' } : d);
  const r = L.applyDriveScan(t, [F('p', 'XYZ-26-6GVT-0026 Evolved SBA 프레임워크 개발 시험절차서-v1.0#.pdf', 3)], 'now');
  assert.equal(doc(r, 'procedure').drive.number, 'XYZ-26-6GVT-0026');
  assert.equal(L.driveAlerts(r).length, 0);
});
