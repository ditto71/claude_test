// 화면 회귀 테스트: 가짜 db(쓰기 100ms, 쓰기마다 스냅샷 반향)로 실제 브라우저에서 확인.
// playwright가 없는 환경에서는 건너뜀.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { /* skip */ }
const skip = !chromium && 'playwright not installed';

async function open() {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 1600 } });
  p.setDefaultTimeout(3000);
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    const store = new Map(); let subs = []; window.__writes = [];
    const emit = () => { const docs = [...store.entries()].map(([id, d]) => ({ id, data: () => JSON.parse(JSON.stringify(d)) })); subs.forEach(f => f({ docs })); };
    window.__emit = emit; window.__store = store;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const coll = {
      onSnapshot(fn) { subs.push(fn); setTimeout(emit, 10); },
      doc: id => ({ set: async d => { await wait(100); store.set(id, JSON.parse(JSON.stringify(d))); window.__writes.push(id); emit(); },
                    delete: async () => { await wait(20); store.delete(id); emit(); } }),
      add: async d => { const id = 't' + store.size; store.set(id, JSON.parse(JSON.stringify(d))); emit(); return { id }; },
    };
    let settings = { businesses: [{ id: 'b1', name: 'KOREN R&D 사업', code: 'RNDT' }, { id: 'b2', name: '6G시험검증사업', code: '6GVT' }] };
    let ssubs = [];
    const semit = () => ssubs.forEach(f => f({ exists: true, data: () => JSON.parse(JSON.stringify(settings)) }));
    window.__settings = () => settings;
    const sdoc = { onSnapshot(fn) { ssubs.push(fn); setTimeout(semit, 5); }, set: async d => { await wait(30); settings = JSON.parse(JSON.stringify(d)); semit(); } };
    window.__saved = []; window.__declineNext = false;
    const downloads = { save: async r => { if (window.__declineNext) { window.__declineNext = false; throw { code: 'declined', message: 'no' }; } window.__saved.push(r); return {}; } };
    window.__mcpCalls = []; window.__mcpFail = null;
    window.__driveItems = [];
    const mcp = { callTool: async (server, tool, input) => {
      if (tool === 'search_files') { if (window.__mcpFail) throw window.__mcpFail; return { payload: { files: window.__driveItems } }; }
      window.__mcpCalls.push({ server, tool, input });
      if (window.__mcpFail) throw window.__mcpFail;
      const id = 'F' + (window.__mcpCalls.length - 1);
      return { payload: { id, title: input.title, mimeType: 'application/vnd.google-apps.folder', viewUrl: 'https://drive.google.com/drive/folders/' + id } };
    } };
    window.claude = { use: async n => n === 'db' ? { collection: () => coll, doc: () => sdoc } : n === 'user' ? { canEdit: async () => true } : n === 'downloads' ? downloads : n === 'mcp' ? mcp : null };
    window.__seed = () => { const t = window.TestLogic.newTest({ business: 'B', requester: 'R', testName: 'T' }, '2026-01-01'); store.set('x', t); emit(); };
  });
  await p.goto('file://' + path.join(__dirname, '..', 'index.html') + '#manage');
  await p.waitForTimeout(100);
  await p.evaluate(() => window.__seed());
  await p.click('.inbox-row');
  await p.click('#expand-all');   // 기존 테스트는 모든 단계·기본 정보가 펼쳐진 상태를 전제로 한다
  return { b, p, errs };
}
async function run(fn) {
  const { b, p, errs } = await open();
  try { return await fn(p, errs); } finally { await b.close(); }
}



test('I1: rapid edits are not lost when a snapshot echoes an older write', { skip }, async () => {
  const [d, errs] = await run(async (p, errs) => {
    await p.fill('#d-memo', 'M'); await p.focus('#d-delayReason');
    await p.fill('#d-delayReason', 'D'); await p.focus('#d-requester');
    await p.waitForTimeout(150);
    await p.fill('#d-requester', 'R2'); await p.focus('#d-memo');
    await p.waitForTimeout(600);
    return [await p.evaluate(() => window.__store.get('x')), errs];
  });
  assert.deepEqual([d.memo, d.delayReason, d.requester], ['M', 'D', 'R2']);
  assert.deepEqual(errs, []);
});

test('I2: typing is kept when a snapshot arrives', { skip }, async () => {
  const v = await run(async p => {
    await p.click('#d-add-3'); await p.keyboard.type('추가문서');
    await p.evaluate(() => window.__emit());
    await p.waitForTimeout(50);
    return p.inputValue('#d-add-3');
  });
  assert.equal(v, '추가문서');
});

test('I2b: create form keeps typed values across a snapshot', { skip }, async () => {
  const v = await run(async p => {
    await p.click('text=새 시험 등록');
    await p.fill('#n-testName', '새시험'); await p.click('#n-project'); await p.keyboard.type('사업');
    await p.evaluate(() => window.__emit());
    await p.click('#n-requester'); await p.waitForTimeout(50);
    return [await p.inputValue('#n-testName'), await p.inputValue('#n-project')];
  });
  assert.deepEqual(v, ['새시험', '사업']);
});

test('I3: clicking a button right after editing a field still acts', { skip }, async () => {
  const d = await run(async p => {
    await p.click('#d-delayReason'); await p.keyboard.type('사유');
    await p.click('text=이 단계 완료');
    await p.waitForTimeout(500);
    return p.evaluate(() => window.__store.get('x'));
  });
  assert.equal(d.delayReason, '사유');
  assert.equal(d.stage, 2);
});

test('M1: delete waits for pending save and stays deleted', { skip }, async () => {
  const has = await run(async p => {
    await p.fill('#d-memo', 'M'); await p.click('text=시험 삭제');
    await p.click('.confirm button.danger');
    await p.waitForTimeout(500);
    return p.evaluate(() => window.__store.has('x'));
  });
  assert.equal(has, false);
});

test('summary shows document links for a test', { skip }, async () => {
  const hrefs = await run(async p => {
    await p.evaluate(() => {
      const t = window.__store.get('x');
      t.docs[0].url = 'https://drive.google.com/doc1';
      t.docs[1].url = 'javascript:alert(1)';
      t.driveUrl = 'https://drive.google.com/folder';
      window.__emit();
      location.hash = '#summary';
    });
    await p.waitForTimeout(100);
    await p.click('.prog summary');
    return p.$$eval('.prog .doclinks a', as => as.map(a => a.getAttribute('href')));
  });
  assert.deepEqual(hrefs, ['https://drive.google.com/folder', 'https://drive.google.com/doc1']);
});

async function onSettings(p) { await p.evaluate(() => { location.hash = '#preferences'; }); await p.waitForTimeout(100); }

test('B1: settings lists businesses and adds one with normalized code', { skip }, async () => {
  const [names, after] = await run(async p => {
    await onSettings(p);
    const names = await p.$$eval('.biz-row .biz-name', es => es.map(e => e.value));
    await p.fill('#b-new-name', '테스트사업'); await p.fill('#b-new-code', 'ts-t');
    await p.click('text=사업 추가'); await p.waitForTimeout(150);
    return [names, await p.evaluate(() => window.__settings().businesses.map(b => b.code))];
  });
  assert.deepEqual(names, ['KOREN R&D 사업', '6G시험검증사업']);
  assert.deepEqual(after, ['RNDT', '6GVT', 'TST']);
});

test('B2: duplicate code is refused with a message', { skip }, async () => {
  const [msg, n] = await run(async p => {
    await onSettings(p);
    await p.fill('#b-new-name', '중복'); await p.fill('#b-new-code', 'rndt');
    await p.click('text=사업 추가'); await p.waitForTimeout(100);
    return [await p.textContent('.form-error'), await p.evaluate(() => window.__settings().businesses.length)];
  });
  assert.match(msg, /이미 쓰고 있는 사업코드입니다: RNDT/);
  assert.equal(n, 2);
});

test('B3: a business used by a test cannot be deleted', { skip }, async () => {
  const [msg, n] = await run(async p => {
    await p.evaluate(() => { const t = window.__store.get('x'); t.businessId = 'b1'; window.__emit(); });
    await onSettings(p);
    await p.click('.biz-row >> nth=0 >> text=삭제'); await p.waitForTimeout(100);
    return [await p.textContent('.form-error'), await p.evaluate(() => window.__settings().businesses.length)];
  });
  assert.match(msg, /1건/);
  assert.equal(n, 2);
});

test('B4: new test picks a business from the list and the ID uses its code', { skip }, async () => {
  const [opts, t, ids] = await run(async p => {
    await p.click('text=새 시험 등록');
    const opts = await p.$$eval('#n-business option', os => os.map(o => o.textContent));
    await p.selectOption('#n-business', 'b2');
    await p.fill('#n-requester', 'A연구원'); await p.fill('#n-testName', '빔 시험'); await p.fill('#n-requestDate', '2026-03-02');
    await p.click('form.panel button[type=submit]'); await p.waitForTimeout(200);
    const t = await p.evaluate(() => [...window.__store.values()].find(x => x.testName === '빔 시험'));
    return [opts, t, await p.$$eval('.inbox-row .id', es => es.map(e => e.textContent))];
  });
  assert.deepEqual(opts.slice(1), ['KOREN R&D 사업 (RNDT)', '6G시험검증사업 (6GVT)']);
  assert.equal(t.businessId, 'b2');
  assert.equal(t.businessCode, '6GVT');
  assert.ok(ids.includes('2026-6GVT-A연구원-빔 시험'), ids.join(','));
});

test('B5: ID format can switch the business slot to the name', { skip }, async () => {
  const fmt = await run(async p => {
    await onSettings(p);
    await p.selectOption('#id-business-key', 'business'); await p.waitForTimeout(100);
    return p.evaluate(() => window.__settings().idFormat);
  });
  assert.deepEqual(fmt, ['year', 'business', 'requester', 'testName']);
});

test('C1: summary shows completed tests with dates and document links', { skip }, async () => {
  const r = await run(async p => {
    await p.evaluate(() => {
      const t = window.__store.get('x');
      t.done = true; t.stage = 9;
      t.completed = { '8': '2026-11-03', '9': '2026-11-10' };
      t.docs[0].url = 'https://drive.google.com/doc1';
      window.__emit();
      location.hash = '#summary';
    });
    await p.waitForTimeout(100);
    const cells = await p.$$eval('.done-section tbody tr td', es => es.map(e => e.textContent));
    await p.click('.done-section summary');
    const hrefs = await p.$$eval('.done-section .doclinks a', as => as.map(a => a.getAttribute('href')));
    return { cells, hrefs };
  });
  assert.ok(r.cells.includes('2026-11-03'), r.cells.join('|'));
  assert.ok(r.cells.includes('2026-11-10'), r.cells.join('|'));
  assert.deepEqual(r.hrefs, ['https://drive.google.com/doc1']);
});

test('E1: export buttons save CSV and JSON backup', { skip }, async () => {
  const saved = await run(async p => {
    await onSettings(p);
    await p.click('text=엑셀용 CSV 저장'); await p.waitForTimeout(50);
    await p.click('text=전체 백업(JSON) 저장'); await p.waitForTimeout(50);
    return p.evaluate(() => window.__saved);
  });
  assert.equal(saved.length, 2);
  assert.match(saved[0].filename, /^시험검증현황_\d{4}-\d{2}-\d{2}\.csv$/);
  assert.ok(saved[0].data.includes('고유번호,사업명'));
  assert.ok(saved[0].data.includes('2026-'), saved[0].data.slice(0, 300));
  assert.match(saved[1].filename, /^시험검증백업_\d{4}-\d{2}-\d{2}\.json$/);
  const b = JSON.parse(saved[1].data);
  assert.equal(b.tests.length, 1);
  assert.equal(b.settings.businesses.length, 2);
});

test('E2: declined save shows a message and keeps the page working', { skip }, async () => {
  const msg = await run(async p => {
    await onSettings(p);
    await p.evaluate(() => { window.__declineNext = true; });
    await p.click('text=엑셀용 CSV 저장'); await p.waitForTimeout(50);
    return p.textContent('.export-msg');
  });
  assert.match(msg, /저장을 취소했습니다/);
});

const LG = require('../logic.js');
function backupFile(tests, settings) {
  return { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(LG.backupJson(tests, settings, '2026-11-28T10:00:00Z')) };
}
const impTest = { ...LG.newTest({ businessId: 'b3', business: '새사업', businessCode: 'NEW', requester: 'Q', testName: '가져온 시험' }, '2026-02-01'), id: 'imp1' };
const impSettings = { idFormat: LG.DEFAULT_ID_FORMAT, businesses: [{ id: 'b3', name: '새사업', code: 'NEW' }] };

test('IM1: merge import adds tests and businesses, keeps existing', { skip }, async () => {
  const r = await run(async p => {
    await onSettings(p);
    await p.setInputFiles('#import-file', backupFile([impTest], impSettings));
    await p.waitForTimeout(100);
    const preview = await p.textContent('.import-preview');
    await p.click('text=합치기'); await p.waitForTimeout(400);
    return {
      preview,
      ids: await p.evaluate(() => [...window.__store.keys()].sort()),
      biz: await p.evaluate(() => window.__settings().businesses.map(b => b.code)),
      msg: await p.textContent('.import-msg'),
    };
  });
  assert.match(r.preview, /시험 1건/);
  assert.deepEqual(r.ids, ['imp1', 'x']);
  assert.deepEqual(r.biz, ['RNDT', '6GVT', 'NEW']);
  assert.match(r.msg, /추가 1/);
});

test('IM2: replace import asks first, then removes tests not in the backup', { skip }, async () => {
  const r = await run(async p => {
    await onSettings(p);
    await p.setInputFiles('#import-file', backupFile([impTest], impSettings));
    await p.waitForTimeout(100);
    await p.click('text=전체 교체');
    const ask = await p.textContent('.import-confirm');
    const before = await p.evaluate(() => [...window.__store.keys()].sort());
    await p.click('.import-confirm button.danger'); await p.waitForTimeout(400);
    return { ask, before, after: await p.evaluate(() => [...window.__store.keys()].sort()) };
  });
  assert.match(r.ask, /1건.*삭제/);
  assert.deepEqual(r.before, ['x']);
  assert.deepEqual(r.after, ['imp1']);
});

test('IM3: a bad file shows an error and writes nothing', { skip }, async () => {
  const r = await run(async p => {
    await onSettings(p);
    await p.setInputFiles('#import-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('oops') });
    await p.waitForTimeout(100);
    return { msg: await p.textContent('.import-msg'), writes: await p.evaluate(() => window.__writes.length) };
  });
  assert.match(r.msg, /읽을 수 없습니다/);
  assert.equal(r.writes, 0);
});

test('IM4: pasting backup text previews and merges without a file picker', { skip }, async () => {
  const r = await run(async p => {
    await onSettings(p);
    await p.click('text=파일 선택이 안 되면');
    await p.fill('#import-text', LG.backupJson([impTest], impSettings, '2026-11-28T10:00:00Z'));
    await p.click('text=붙여넣은 내용 확인'); await p.waitForTimeout(100);
    const preview = await p.textContent('.import-preview');
    await p.click('text=합치기'); await p.waitForTimeout(400);
    return { preview, ids: await p.evaluate(() => [...window.__store.keys()].sort()) };
  });
  assert.match(r.preview, /붙여넣은 내용/);
  assert.match(r.preview, /시험 1건/);
  assert.deepEqual(r.ids, ['imp1', 'x']);
});

test('IM5: dropping a backup file onto the import area previews it', { skip }, async () => {
  const preview = await run(async p => {
    await onSettings(p);
    const text = LG.backupJson([impTest], impSettings, '2026-11-28T10:00:00Z');
    await p.evaluate(text => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], 'dropped.json', { type: 'application/json' }));
      const zone = document.querySelector('.import-drop');
      zone.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
      zone.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, text);
    await p.waitForTimeout(150);
    return p.textContent('.import-preview');
  });
  assert.match(preview, /dropped\.json/);
});

test('N1: numbered docs get a number field that saves; others do not', { skip }, async () => {
  const r = await run(async p => {
    const other = await p.$('#d-num-5-5');
    await p.fill('#d-num-8-9', ' CERT-1 '); await p.focus('#d-memo'); await p.waitForTimeout(250);
    return { other: !!other, num: await p.evaluate(() => window.__store.get('x').docs.find(d => d.id === '8-9').number) };
  });
  assert.equal(r.other, false);
  assert.equal(r.num, 'CERT-1');
});

test('N2: a number already used by another test shows a warning', { skip }, async () => {
  const warn = await run(async p => {
    await p.evaluate(() => {
      const y = window.TestLogic.newTest({ business: 'B', requester: 'R', testName: '다른시험' }, '2026-01-01');
      y.docs = y.docs.map(d => d.id === '1-0' ? { ...d, number: 'DUP-1' } : d);
      window.__store.set('y', y); window.__emit();
    });
    await p.waitForTimeout(100);
    await p.fill('#d-num-1-0', 'dup-1'); await p.focus('#d-memo'); await p.waitForTimeout(250);
    return p.textContent('.num-dup');
  });
  assert.match(warn, /다른시험/);
});

test('N3: search by document number filters the list', { skip }, async () => {
  const rows = await run(async p => {
    await p.evaluate(() => {
      const y = window.TestLogic.newTest({ business: 'B', requester: 'R', testName: '다른시험' }, '2026-01-01');
      window.__store.set('y', y);
      const x = window.__store.get('x'); x.docs = x.docs.map(d => d.id === '3-2' ? { ...d, number: 'TP-2026-013' } : d);
      window.__emit();
    });
    await p.waitForTimeout(100);
    await p.fill('#f-search', 'tp-2026'); await p.waitForTimeout(100);
    await p.focus('#d-memo'); await p.waitForTimeout(100);
    return p.$$eval('.inbox-row .id', es => es.map(e => e.textContent));
  });
  assert.equal(rows.length, 1);
  assert.match(rows[0], /T$/);
});

test('N4: completed table shows the certificate number', { skip }, async () => {
  const text = await run(async p => {
    await p.evaluate(() => {
      const t = window.__store.get('x');
      t.done = true; t.stage = 9; t.completed = { '8': '2026-11-03', '9': '2026-11-10' };
      t.docs = t.docs.map(d => d.id === '8-9' ? { ...d, number: 'CERT-7' } : d);
      window.__emit(); location.hash = '#summary';
    });
    await p.waitForTimeout(100);
    return p.textContent('.done-section');
  });
  assert.match(text, /성적서 번호/);
  assert.match(text, /CERT-7/);
});

test('N5: an older test shows the approval and notice number fields', { skip }, async () => {
  const r = await run(async p => {
    await p.evaluate(() => {
      const t = window.__store.get('x');
      t.docs = t.docs.filter(d => d.kind !== 'notice').map(d => { const { kind, ...rest } = d; return d.id === '4-4' ? { ...rest, name: '승인 문서' } : rest; });
      window.__emit();
    });
    await p.waitForTimeout(150);
    const stage4 = await p.textContent('.stage:nth-child(4)');
    const stage8 = await p.textContent('.stage:nth-child(8)');
    const approvalField = !!(await p.$('#d-num-4-4'));
    const noticeField = !!(await p.$('.stage:nth-child(8) [aria-label="성적서발행공문 문서번호"]'));
    return { stage4, stage8, approvalField, noticeField };
  });
  assert.match(r.stage4, /시험계획승인기안문/);
  assert.doesNotMatch(r.stage4, /승인 문서/);
  assert.match(r.stage8, /성적서발행공문/);
  assert.equal(r.approvalField, true);
  assert.equal(r.noticeField, true);
});

async function toSummary(p, mutate) {
  await p.evaluate(m => { const t = window.__store.get('x'); if (m) Object.assign(t, m); window.__emit(); location.hash = '#summary'; }, mutate || null);
  await p.waitForTimeout(120);
}

test('P1: clicking a test on the summary opens an editor popup that saves', { skip }, async () => {
  const r = await run(async p => {
    await toSummary(p);
    await p.click('.prog');
    await p.waitForTimeout(80);
    const open = !!(await p.$('.modal [role="dialog"] #d-memo, .modal#test-modal #d-memo, [role="dialog"] #d-memo'));
    await p.fill('[role="dialog"] #d-memo', '팝업 메모'); await p.focus('[role="dialog"] #d-delayReason'); await p.waitForTimeout(250);
    return { open, memo: await p.evaluate(() => window.__store.get('x').memo), hash: await p.evaluate(() => location.hash) };
  });
  assert.equal(r.open, true);
  assert.equal(r.memo, '팝업 메모');
  assert.equal(r.hash, '#summary');
});

test('P2: delayed and completed rows open the popup; Escape and the close button close it', { skip }, async () => {
  const r = await run(async p => {
    await toSummary(p, { stage: 2, gates: { '3': '2026-01-05', '5': null, '8': null } });
    await p.click('.delayed-row');
    const a = !!(await p.$('[role="dialog"]'));
    await p.keyboard.press('Escape'); await p.waitForTimeout(60);
    const b = !!(await p.$('[role="dialog"]'));
    await toSummary(p, { done: true, stage: 9, completed: { '8': '2026-11-03', '9': '2026-11-10' } });
    await p.click('.done-row');
    const c = !!(await p.$('[role="dialog"]'));
    await p.click('[role="dialog"] .modal-close'); await p.waitForTimeout(60);
    const d = !!(await p.$('[role="dialog"]'));
    return [a, b, c, d];
  });
  assert.deepEqual(r, [true, false, true, false]);
});

test('P3: the document-links toggle inside a card does not open the popup', { skip }, async () => {
  const opened = await run(async p => {
    await p.evaluate(() => { const t = window.__store.get('x'); t.driveUrl = 'https://drive.google.com/f'; });
    await toSummary(p);
    await p.click('.prog .doclinks summary'); await p.waitForTimeout(60);
    return !!(await p.$('[role="dialog"]'));
  });
  assert.equal(opened, false);
});

test('P4: advancing a stage in the popup updates the summary behind it', { skip }, async () => {
  const label = await run(async p => {
    await toSummary(p);
    await p.click('.prog');
    await p.click('[role="dialog"] >> text=이 단계 완료'); await p.waitForTimeout(250);
    await p.keyboard.press('Escape'); await p.waitForTimeout(80);
    return p.textContent('.prog .name');
  });
  assert.match(label, /2\. 시험절차서 개발/);
});

test('P5: deleting from the popup closes it', { skip }, async () => {
  const r = await run(async p => {
    await toSummary(p);
    await p.click('.prog');
    await p.click('[role="dialog"] >> text=시험 삭제');
    await p.click('[role="dialog"] .confirm button.danger'); await p.waitForTimeout(300);
    return { dialog: !!(await p.$('[role="dialog"]')), has: await p.evaluate(() => window.__store.has('x')) };
  });
  assert.deepEqual(r, { dialog: false, has: false });
});

test('D1: an empty completion date can be picked and moves the test forward', { skip }, async () => {
  const r = await run(async p => {
    const enabled = await p.isEnabled('#d-c4');
    await p.fill('#d-c4', '2026-02-10'); await p.focus('#d-memo'); await p.waitForTimeout(250);
    const t = await p.evaluate(() => window.__store.get('x'));
    return { enabled, stage: t.stage, completed: t.completed };
  });
  assert.equal(r.enabled, true);
  assert.equal(r.stage, 5);
  assert.deepEqual(r.completed, { '1': '2026-02-10', '2': '2026-02-10', '3': '2026-02-10', '4': '2026-02-10' });
});

test('D2: picking a stage 9 date with unstored documents shows the blocking notice', { skip }, async () => {
  const r = await run(async p => {
    await p.fill('#d-c9', '2026-05-01'); await p.focus('#d-memo'); await p.waitForTimeout(250);
    return { notice: await p.textContent('.notice'), done: await p.evaluate(() => window.__store.get('x').done) };
  });
  assert.match(r.notice, /보관되지 않은 필수 문서/);
  assert.equal(r.done, false);
});

test('D3: the current stage label updates right after picking a date, while the date field keeps focus', { skip }, async () => {
  const r = await run(async p => {
    await p.click('#d-c3');
    await p.fill('#d-c3', '2026-02-10');
    await p.dispatchEvent('#d-c3', 'change');
    await p.waitForTimeout(150);
    return { label: await p.textContent('.stagectl .now'), focus: await p.evaluate(() => document.activeElement && document.activeElement.id) };
  });
  assert.match(r.label, /4\. 시험계획 승인/);
  assert.equal(r.focus, 'd-c3');
});

test('H1: summary and settings carry no descriptive notes next to headings', { skip }, async () => {
  const r = await run(async p => {
    await p.evaluate(() => { location.hash = '#summary'; }); await p.waitForTimeout(120);
    const summary = await p.textContent('#app');
    await onSettings(p);
    const settings = await p.textContent('#app');
    return { summary, settings, h2hints: await p.$$eval('section > h2 .hint', es => es.length) };
  });
  for (const t of ['다음 관문의 목표일이 지난 시험', '진행 중인 시험만', '결과물 정리까지 끝난 시험']) assert.ok(!r.summary.includes(t), t);
  for (const t of ['새 시험 등록에서 고를 사업입니다', '순서를 바꾸면 모든 시험의 번호', '시험 기록은 이 페이지 저장소에만', '가져오기 전에 내용을 먼저 보여줍니다']) assert.ok(!r.settings.includes(t), t);
  assert.equal(r.h2hints, 0);
});

test('H2: a manual tab explains how to use the dashboard', { skip }, async () => {
  const r = await run(async p => {
    const tabs = await p.$$eval('nav a', as => as.map(a => a.textContent));
    await onSettings(p);
    await p.click('a[href="#manual"]'); await p.waitForTimeout(100);
    return { tabs, text: await p.textContent('#app'), heads: await p.$$eval('#app h2', es => es.map(e => e.textContent)) };
  });
  assert.deepEqual(r.tabs, ['작업', '보고', '설정']);
  for (const t of ['다음 관문의 목표일이 지난 시험', '진행 중인 시험만', '결과물 정리까지 끝난 시험', '문서번호', '전체 교체', '붙여넣기']) assert.ok(r.text.includes(t), t);
  assert.ok(r.heads.length >= 5, r.heads.join(','));
});

test('F1: the number format section is renamed and optional parts can be unchecked', { skip }, async () => {
  const r = await run(async p => {
    await onSettings(p);
    const heads = await p.$$eval('section > h2', es => es.map(e => e.textContent));
    const boxes = await p.$$eval('.order input[type=checkbox]', es => es.map(e => e.id));
    await p.uncheck('#id-use-testName'); await p.waitForTimeout(120);
    const preview = await p.textContent('.id-preview');
    const off = await p.evaluate(() => window.__settings().idOff);
    await p.evaluate(() => { location.hash = '#manage'; }); await p.waitForTimeout(120);
    const ids = await p.$$eval('.inbox-row .id', es => es.map(e => e.textContent));
    return { heads, boxes, preview, off, ids };
  });
  assert.ok(r.heads.includes('시험관리 번호 형식'), r.heads.join(','));
  assert.ok(!r.heads.includes('고유번호 형식'));
  assert.deepEqual(r.boxes.sort(), ['id-use-requester', 'id-use-testName']);
  assert.ok(!r.preview.includes('시험명'), r.preview);
  assert.deepEqual(r.off, ['testName']);
  assert.deepEqual(r.ids, ['2026-R']);
});

test('T1: test numbers use the same Korean-capable font as the other columns', { skip }, async () => {
  const r = await run(async p => { await p.click('text=새 시험 등록'); return p.evaluate(() => {
    const id = document.querySelector('.inbox-row .id'), other = document.querySelector('.inbox-row b');
    const folders = document.querySelector('#n-folders');
    return { id: getComputedStyle(id).fontFamily, other: getComputedStyle(other).fontFamily, folders: getComputedStyle(folders).fontFamily };
  }); });
  assert.equal(r.id, r.other);
  assert.equal(r.folders, r.other);
});

test('G1: settings stores the Drive parent folder from a link', { skip }, async () => {
  const r = await run(async p => {
    await onSettings(p);
    await p.fill('#drive-parent', 'https://drive.google.com/drive/folders/PARENT123456?usp=sharing');
    await p.focus('#b-new-name'); await p.waitForTimeout(150);
    const saved = await p.evaluate(() => window.__settings().driveParent);
    await p.fill('#drive-parent', 'not a link'); await p.focus('#b-new-name'); await p.waitForTimeout(150);
    return { saved, err: await p.textContent('.drive-parent-error'), after: await p.evaluate(() => window.__settings().driveParent) };
  });
  assert.equal(r.saved, 'PARENT123456');
  assert.match(r.err, /폴더 링크/);
  assert.equal(r.after, 'PARENT123456');
});

async function setParent(p) {
  await p.evaluate(() => { location.hash = '#preferences'; }); await p.waitForTimeout(100);
  await p.fill('#drive-parent', 'PARENT123456'); await p.focus('#b-new-name'); await p.waitForTimeout(120);
  await p.evaluate(() => { location.hash = '#manage'; }); await p.waitForTimeout(100);
}

test('G6: without a parent folder the registration form offers no folder creation and Drive is never written', { skip }, async () => {
  const r = await run(async p => {
    await p.click('text=새 시험 등록');
    const box = !!(await p.$('#n-make-folder'));
    const note = await p.textContent('.reg-drive');
    await p.selectOption('#n-business', 'b1'); await p.fill('#n-requester', 'Q'); await p.fill('#n-testName', '부모없음');
    await p.click('form.panel button[type=submit]'); await p.waitForTimeout(300);
    return { box, note, calls: await p.evaluate(() => window.__mcpCalls.length) };
  });
  assert.equal(r.box, false);
  assert.match(r.note, /설정에서 상위 폴더를 지정하면/);
  assert.equal(r.calls, 0);
});

test('G2: registering with "Drive에 폴더 만들기" makes the folders and fills the link', { skip }, async () => {
  const r = await run(async p => {
    await p.evaluate(() => { location.hash = '#preferences'; }); await p.waitForTimeout(100);
    await p.fill('#drive-parent', 'PARENT123456'); await p.focus('#b-new-name'); await p.waitForTimeout(120);
    await p.evaluate(() => { location.hash = '#manage'; }); await p.waitForTimeout(100);
    await p.click('text=새 시험 등록');
    const checked = await p.isChecked('#n-make-folder');
    await p.selectOption('#n-business', 'b1'); await p.fill('#n-requester', 'Q'); await p.fill('#n-testName', '폴더시험'); await p.fill('#n-requestDate', '2026-03-02');
    await p.click('form.panel button[type=submit]'); await p.waitForTimeout(500);
    return {
      checked,
      calls: await p.evaluate(() => window.__mcpCalls.map(c => [c.tool, c.input.title, c.input.parentId || ''])),
      url: await p.evaluate(() => [...window.__store.values()].find(x => x.testName === '폴더시험').driveUrl),
      detailButton: !!(await p.$('#detail >> text=Drive에 폴더 만들기')),
    };
  });
  assert.equal(r.checked, true);
  assert.equal(r.calls.length, 10);
  assert.deepEqual(r.calls[0], ['create_file', '2026-RNDT-Q-폴더시험', 'PARENT123456']);
  assert.ok(r.calls.slice(1).every(c => c[2] === 'F0'));
  assert.equal(r.url, 'https://drive.google.com/drive/folders/F0');
  assert.equal(r.detailButton, false);
});

test('G3: a missing Google Drive connector still registers the test and explains why', { skip }, async () => {
  const r = await run(async p => {
    await setParent(p);
    await p.evaluate(() => { window.__mcpFail = { code: 'server_not_connected', message: 'x' }; });
    await p.click('text=새 시험 등록');
    await p.selectOption('#n-business', 'b1'); await p.fill('#n-requester', 'Q'); await p.fill('#n-testName', '실패시험');
    await p.click('form.panel button[type=submit]'); await p.waitForTimeout(400);
    const t = await p.evaluate(() => [...window.__store.values()].find(x => x.testName === '실패시험'));
    return { exists: !!t, url: t && t.driveUrl, msg: await p.textContent('.drive-msg') };
  });
  assert.equal(r.exists, true);
  assert.equal(r.url, '');
  assert.match(r.msg, /커넥터/);
});

test('G4: unticking folder creation lets you paste an existing folder link at registration', { skip }, async () => {
  const r = await run(async p => {
    await setParent(p);
    await p.click('text=새 시험 등록');
    await p.uncheck('#n-make-folder');
    await p.selectOption('#n-business', 'b1'); await p.fill('#n-requester', 'Q'); await p.fill('#n-testName', '링크시험');
    await p.fill('#n-driveUrl', 'https://drive.google.com/drive/folders/EXIST123456');
    await p.click('form.panel button[type=submit]'); await p.waitForTimeout(300);
    return { calls: await p.evaluate(() => window.__mcpCalls.length), url: await p.evaluate(() => [...window.__store.values()].find(x => x.testName === '링크시험').driveUrl) };
  });
  assert.equal(r.calls, 0);
  assert.equal(r.url, 'https://drive.google.com/drive/folders/EXIST123456');
});

test('G5: in the detail view a pasted folder link turns the box to 연결됨; a bad link says so', { skip }, async () => {
  const r = await run(async p => {
    const before = await p.textContent('details.drive-box > summary');
    if (!(await p.$eval('details.drive-box', d => d.open))) await p.click('details.drive-box > summary');
    await p.fill('#d-driveUrl', 'https://drive.google.com/drive/folders/GOOD123456'); await p.focus('#d-memo'); await p.waitForTimeout(250);
    const good = await p.textContent('details.drive-box > summary');
    await p.fill('#d-driveUrl', 'https://example.com/x'); await p.focus('#d-memo'); await p.waitForTimeout(250);
    return { before, good, bad: await p.textContent('details.drive-box > summary') };
  });
  assert.match(r.before, /미연결/);
  assert.match(r.good, /연결됨/);
  assert.match(r.bad, /링크 확인 필요/);
});

test('C2: the Drive folder box folds; it starts closed once a link exists and stays as the user left it', { skip }, async () => {
  const r = await run(async p => {
    const emptyOpen = await p.$eval('details.drive-box', d => d.open);
    await p.evaluate(() => { const t = window.__store.get('x'); t.driveUrl = 'https://drive.google.com/drive/folders/F0'; window.__emit(); });
    await p.waitForTimeout(120);
    const linkedOpen = await p.$eval('details.drive-box', d => d.open);
    const summary = await p.textContent('details.drive-box > summary');
    const hiddenInput = await p.isVisible('#d-driveUrl');
    await p.click('details.drive-box > summary'); await p.waitForTimeout(60);
    const afterClick = await p.isVisible('#d-driveUrl');
    await p.fill('#d-memo', 'm'); await p.focus('#d-delayReason'); await p.waitForTimeout(250);
    const keptOpen = await p.$eval('details.drive-box', d => d.open);
    return { emptyOpen, linkedOpen, summary, hiddenInput, afterClick, keptOpen };
  });
  assert.equal(r.emptyOpen, true);
  assert.equal(r.linkedOpen, false);
  assert.match(r.summary, /Drive 폴더/);
  assert.match(r.summary, /연결됨/);
  assert.equal(r.hiddenInput, false);
  assert.equal(r.afterClick, true);
  assert.equal(r.keptOpen, true);
});

test('R1: known document numbers can be entered at registration', { skip }, async () => {
  const num = await run(async p => {
    await p.click('text=새 시험 등록');
    await p.fill('#n-requester', 'Q'); await p.fill('#n-testName', '번호시험');
    await p.selectOption('#n-business', 'b1');
    await p.click('details.reg-numbers > summary');
    await p.fill('#n-num-request', 'ABC-1');
    await p.click('form.panel button[type=submit]'); await p.waitForTimeout(200);
    return p.evaluate(() => [...window.__store.values()].find(x => x.testName === '번호시험').docs.find(d => d.kind === 'request').number);
  });
  assert.equal(num, 'ABC-1');
});

const DFOLDER = 'application/vnd.google-apps.folder';
const ditem = (id, title, parentId, mimeType = 'application/pdf') => ({ id, title, parentId, mimeType, modifiedTime: '2026-11-01T00:00:00Z', viewUrl: 'https://drive.google.com/file/d/' + id + '/view' });
async function withDrive(p, items, mutate) {
  await p.evaluate(({ items, mutate }) => {
    const t = window.__store.get('x'); t.driveUrl = 'https://drive.google.com/drive/folders/TOPID123456';
    if (mutate) t.docs = t.docs.map(d => d.kind === mutate.kind ? { ...d, number: mutate.number } : d);
    window.__driveItems = items; window.__emit();
  }, { items, mutate: mutate || null });
  await p.waitForTimeout(120);
}
async function checkDrive(p) {
  if (!(await p.$eval('details.drive-box', d => d.open))) await p.click('details.drive-box > summary');
  await p.click('text=Drive 확인'); await p.waitForTimeout(300);
}

test('S1: documents have no hand-entered Drive link fields', { skip }, async () => {
  const n = await run(async p => p.$$eval('[id^="d-url-"]', es => es.length));
  assert.equal(n, 0);
});

test('S2: Drive check links a file, shows it as stored and records the time', { skip }, async () => {
  const r = await run(async p => {
    await withDrive(p, [ditem('s8', '08_성적서발행', 'TOPID123456', DFOLDER), ditem('c1', 'ABC-9 시험성적서.pdf', 's8')]);
    await checkDrive(p);
    const t = await p.evaluate(() => window.__store.get('x'));
    return {
      drive: t.docs.find(d => d.kind === 'certificate').drive, checked: t.driveCheckedAt,
      select: !!(await p.$('#d-doc-8-9')), link: await p.$eval('.stage:nth-child(8) .dn a', a => a.getAttribute('href')),
      chip: await p.textContent('.stage:nth-child(8)'), when: await p.textContent('.drive-checked'),
    };
  });
  assert.equal(r.drive.number, 'ABC-9');
  assert.ok(r.checked);
  assert.equal(r.select, false);
  assert.equal(r.link, 'https://drive.google.com/file/d/c1/view');
  assert.match(r.chip, /Drive 보관/);
  assert.match(r.chip, /파일 번호 ABC-9/);
  assert.match(r.when, /마지막 확인/);
});

test('S3: unknown files can be ignored or added as new documents', { skip }, async () => {
  const r = await run(async p => {
    await withDrive(p, [ditem('s4', '04_계획승인', 'TOPID123456', DFOLDER), ditem('u1', '회의록 초안.pdf', 's4'), ditem('u2', '기타.pdf', 'TOPID123456')]);
    await checkDrive(p);
    const listed = await p.textContent('.drive-alerts');
    await p.click('.alert-unmatched[data-file="u2"] button.ignore'); await p.waitForTimeout(250);
    await p.fill('#al-name-u1', '회의록'); await p.selectOption('#al-stage-u1', '4');
    await p.click('.alert-unmatched[data-file="u1"] button.add-doc'); await p.waitForTimeout(250);
    const t = await p.evaluate(() => window.__store.get('x'));
    return { listed, ignored: t.driveIgnored, added: t.docs.find(d => d.name === '회의록'), left: await p.$$eval('.alert-unmatched', es => es.length) };
  });
  assert.match(r.listed, /회의록 초안\.pdf/);
  assert.match(r.listed, /기타\.pdf/);
  assert.deepEqual(r.ignored, ['u2']);
  assert.equal(r.added.stage, 4);
  assert.equal(r.added.drive.fileId, 'u1');
  assert.equal(r.left, 0);
});

test('S4: a number mismatch names both numbers', { skip }, async () => {
  const text = await run(async p => {
    await withDrive(p, [ditem('s1', '01_의뢰접수', 'TOPID123456', DFOLDER), ditem('q', 'ABC-2 시험의뢰서.pdf', 's1')], { kind: 'request', number: 'ABC-1' });
    await checkDrive(p);
    return p.textContent('.drive-alerts');
  });
  assert.match(text, /ABC-1/);
  assert.match(text, /ABC-2/);
});

test('S5: manual "Drive 보관" is offered only before the first Drive check', { skip }, async () => {
  const r = await run(async p => {
    const before = await p.$$eval('#d-doc-1-0 option', os => os.map(o => o.value));
    await withDrive(p, []);
    await checkDrive(p);
    const after = await p.$$eval('#d-doc-1-0 option', os => os.map(o => o.value));
    return { before, after };
  });
  assert.deepEqual(r.before, ['none', 'wip', 'stored']);
  assert.deepEqual(r.after, ['none', 'wip']);
});

test('S6: Drive check is reachable while the Drive box is folded and does not unfold it', { skip }, async () => {
  const r = await run(async p => {
    await withDrive(p, []);
    await p.evaluate(() => { const t = window.__store.get('x'); t.driveCheckedAt = '2026-11-01T00:00:00Z'; t.driveFiles = []; window.__emit(); });
    await p.waitForTimeout(120);
    const folded = !(await p.$eval('details.drive-box', d => d.open));
    await p.click('details.drive-box > summary button.drive-check'); await p.waitForTimeout(250);
    return { folded, stillFolded: !(await p.$eval('details.drive-box', d => d.open)), checked: await p.evaluate(() => window.__store.get('x').driveCheckedAt) };
  });
  assert.equal(r.folded, true);
  assert.equal(r.stillFolded, true);
  assert.notEqual(r.checked, '2026-11-01T00:00:00Z');
});

test('FU2: a linked file can be moved to another document from the Drive box', { skip }, async () => {
  const r = await run(async p => {
    await withDrive(p, [ditem('s8', '08_성적서발행', 'TOPID123456', DFOLDER), ditem('c1', 'ABC-9 시험성적서.pdf', 's8')]);
    await checkDrive(p);
    if (!(await p.$eval('details.drive-box', d => d.open))) await p.click('details.drive-box > summary');
    await p.click('details.linked-files > summary');
    await p.selectOption('#lf-doc-c1', '8-10');
    await p.click('.linked-file[data-file="c1"] button.relink'); await p.waitForTimeout(250);
    const t = await p.evaluate(() => window.__store.get('x'));
    return { notice: t.docs.find(d => d.id === '8-10').drive, cert: t.docs.find(d => d.id === '8-9').drive };
  });
  assert.equal(r.notice.fileId, 'c1');
  assert.equal(r.cert, undefined);
});

test('FU3: an empty Drive result does not drop existing links without asking', { skip }, async () => {
  const r = await run(async p => {
    await withDrive(p, [ditem('s8', '08_성적서발행', 'TOPID123456', DFOLDER), ditem('c1', 'ABC-9 시험성적서.pdf', 's8')]);
    await checkDrive(p);
    await p.evaluate(() => { window.__driveItems = []; });
    await p.click('button.drive-check'); await p.waitForTimeout(250);
    const kept = await p.evaluate(() => !!window.__store.get('x').docs.find(d => d.id === '8-9').drive);
    const ask = await p.textContent('.drive-empty-confirm');
    await p.click('.drive-empty-confirm button.danger'); await p.waitForTimeout(250);
    return { kept, ask, after: await p.evaluate(() => !!window.__store.get('x').docs.find(d => d.id === '8-9').drive) };
  });
  assert.equal(r.kept, true);
  assert.match(r.ask, /하나도/);
  assert.equal(r.after, false);
});

test('K1: the folder structure and its copy button live in the registration form, not the detail view', { skip }, async () => {
  const r = await run(async p => {
    if (!(await p.$eval('details.drive-box', d => d.open))) await p.click('details.drive-box > summary');
    const inDetail = { pre: !!(await p.$('#detail .folders')), copy: !!(await p.$('#detail >> text=폴더 구조 복사')) };
    await p.click('text=새 시험 등록');
    await p.selectOption('#n-business', 'b1'); await p.fill('#n-requester', 'Q'); await p.fill('#n-testName', 'X'); await p.fill('#n-requestDate', '2026-03-02');
    await p.waitForTimeout(80);
    return { inDetail, text: await p.textContent('#n-folders'), copy: !!(await p.$('form.panel >> text=폴더 구조 복사')) };
  });
  assert.deepEqual(r.inDetail, { pre: false, copy: false });
  assert.ok(r.text.startsWith('2026-RNDT-Q-X/'), r.text);
  assert.match(r.text, /01_의뢰접수/);
  assert.match(r.text, /09_결과물정리/);
  assert.equal(r.copy, true);
});

test('V1: the registration form stands apart from the list with a thick amber top border', { skip }, async () => {
  const r = await run(async p => {
    await p.click('text=새 시험 등록');
    return p.$eval('form.panel', f => ({ cls: f.className, top: getComputedStyle(f).borderTopWidth, bg: getComputedStyle(f).backgroundColor, list: getComputedStyle(document.querySelector('.inbox-row')).backgroundColor }));
  });
  assert.match(r.cls, /regform/);
  assert.equal(r.top, '3px');
  assert.notEqual(r.bg, r.list);
});

test('V2: folder creation option is larger and the folder structure folds (closed by default)', { skip }, async () => {
  const r = await run(async p => {
    await setParent(p);
    await p.click('text=새 시험 등록');
    const size = await p.$eval('#n-make-folder', el => parseFloat(getComputedStyle(el.closest('label')).fontSize));
    const closed = !(await p.$eval('details.reg-folders', d => d.open));
    const preVisible = await p.isVisible('#n-folders');
    const copyVisible = await p.isVisible('details.reg-folders > summary >> text=폴더 구조 복사');
    await p.click('details.reg-folders > summary h3'); await p.waitForTimeout(60);
    return { size, closed, preVisible, copyVisible, opened: await p.isVisible('#n-folders') };
  });
  assert.ok(r.size >= 15, String(r.size));
  assert.equal(r.closed, true);
  assert.equal(r.preVisible, false);
  assert.equal(r.copyVisible, true);
  assert.equal(r.opened, true);
});

async function setFormats(p) {
  await p.evaluate(() => { location.hash = '#preferences'; }); await p.waitForTimeout(100);
  await p.fill('#nf-request', 'ABC-{YYYY}-4200-{NNN}'); await p.focus('#b-new-name'); await p.waitForTimeout(120);
  await p.fill('#nf-procedure', 'XYZ-{YY}-{CODE}-{NNNN}'); await p.focus('#b-new-name'); await p.waitForTimeout(120);
  await p.evaluate(() => { location.hash = '#manage'; }); await p.waitForTimeout(100);
}

test('NF1: number formats are set in settings with a live example', { skip }, async () => {
  const r = await run(async p => {
    await setFormats(p);
    await p.evaluate(() => { location.hash = '#preferences'; }); await p.waitForTimeout(100);
    return { saved: await p.evaluate(() => window.__settings().numberFormats), example: await p.textContent('#nf-ex-procedure') };
  });
  assert.deepEqual(r.saved, { request: 'ABC-{YYYY}-4200-{NNN}', procedure: 'XYZ-{YY}-{CODE}-{NNNN}' });
  assert.match(r.example, /XYZ-\d\d-RNDT-0001/);
});

test('NF2: registration prefills number prefixes and drops numbers left unfinished', { skip }, async () => {
  const r = await run(async p => {
    await setFormats(p);
    await p.click('text=새 시험 등록');
    await p.selectOption('#n-business', 'b2'); await p.fill('#n-requestDate', '2026-03-02');
    await p.fill('#n-requester', 'Q'); await p.fill('#n-testName', '형식시험');
    await p.click('details.reg-numbers > summary'); await p.waitForTimeout(60);
    const pre = { req: await p.inputValue('#n-num-request'), proc: await p.inputValue('#n-num-procedure') };
    await p.fill('#n-num-procedure', 'XYZ-26-6GVT-0012');
    await p.click('form.panel button[type=submit]'); await p.waitForTimeout(250);
    const t = await p.evaluate(() => [...window.__store.values()].find(x => x.testName === '형식시험'));
    return { pre, req: t.docs.find(d => d.kind === 'request').number, proc: t.docs.find(d => d.kind === 'procedure').number };
  });
  assert.deepEqual(r.pre, { req: 'ABC-2026-4200-', proc: 'XYZ-26-6GVT-' });
  assert.equal(r.req, '');
  assert.equal(r.proc, 'XYZ-26-6GVT-0012');
});

test('NF3: the detail view flags a number that does not fit its format', { skip }, async () => {
  const text = await run(async p => {
    await setFormats(p);
    await p.click('.inbox-row'); await p.waitForTimeout(80);
    await p.fill('#d-num-1-0', 'ABC-2026-4200-7'); await p.focus('#d-memo'); await p.waitForTimeout(250);
    return p.textContent('.stage:nth-child(1)');
  });
  assert.match(text, /형식과 다름/);
});

test('NF4: registration lists internal-memo numbers (approval, notice) on a second row', { skip }, async () => {
  const rows = await run(async p => {
    await p.click('text=새 시험 등록');
    await p.click('details.reg-numbers > summary');
    return p.$$eval('details.reg-numbers .num-row', rs => rs.map(r => [...r.querySelectorAll('input')].map(i => i.id)));
  });
  assert.deepEqual(rows, [['n-num-request', 'n-num-procedure', 'n-num-result', 'n-num-certificate'], ['n-num-approval', 'n-num-notice']]);
});

test('O1: the Google Drive settings sit right before data export/import', { skip }, async () => {
  const heads = await run(async p => { await onSettings(p); return p.$$eval('section > h2', es => es.map(e => e.textContent)); });
  const i = heads.indexOf('구글 드라이브');
  assert.ok(i > 0, heads.join(','));
  assert.equal(heads[i + 1], '데이터 내보내기·가져오기');
});

test('RQ6: optional documents are marked and do not block finishing stage 9', { skip }, async () => {
  const r = await run(async p => {
    await p.evaluate(() => { const t = window.__store.get('x'); t.stage = 9; t.docs = t.docs.map(d => ({ ...d, status: d.optional ? 'none' : 'stored' })); window.__emit(); });
    await p.waitForTimeout(120);
    const label = await p.textContent('.stage:nth-child(5)');
    await p.click('text=결과물 정리 완료'); await p.waitForTimeout(250);
    return { label, done: await p.evaluate(() => window.__store.get('x').done) };
  });
  assert.match(r.label, /측정 데이터\/로그\s*\(선택\)/);
  assert.equal(r.done, true);
});

// ---------- v2: 작업함 + 타임라인 ----------
test('W1: only the current stage is open by default; other stages open on click', { skip }, async () => {
  const r = await run(async p => {
    await p.click('#expand-all'); await p.waitForTimeout(60);   // 기본 상태로 되돌림
    const before = { cur: !!(await p.$('#d-c1')), other: !!(await p.$('#d-c4')), memo: await p.isVisible('#d-memo') };
    await p.click('.stage:nth-child(4) .sthead'); await p.waitForTimeout(60);
    return { before, after: !!(await p.$('#d-c4')) };
  });
  assert.deepEqual(r.before, { cur: true, other: false, memo: false });
  assert.equal(r.after, true);
});

test('W2: the inbox groups by urgency and shows the next action', { skip }, async () => {
  const r = await run(async p => {
    await p.evaluate(() => {
      const L = window.TestLogic;
      const late = L.newTest({ business: 'B', requester: 'R', testName: '늦은시험', gates: { '3': '2020-01-01' } }, '2026-01-01');
      const done = { ...L.newTest({ business: 'B', requester: 'R', testName: '끝난시험' }, '2026-01-01'), done: true, stage: 9, completed: { '9': '2026-01-05' } };
      window.__store.set('late', late); window.__store.set('done', done); window.__emit();
    });
    await p.waitForTimeout(120);
    return {
      heads: await p.$$eval('.inbox .gh', es => es.map(e => e.textContent)),
      first: await p.textContent('.inbox-row'),
      doneBox: await p.textContent('.done-box > summary'),
    };
  });
  assert.deepEqual(r.heads, ['먼저 처리할 것 1', '그 밖의 진행 중 1']);
  assert.match(r.first, /늦은시험/);
  assert.match(r.first, /다음: 시험의뢰서 올리기/);
  assert.match(r.first, /지연/);
  assert.match(r.doneBox, /완료된 시험 1건/);
});

test('W3: old addresses still open the new tabs and work is the default', { skip }, async () => {
  const r = await run(async p => {
    const cur = async () => p.$eval('nav a[aria-current="page"]', a => a.textContent);
    await p.evaluate(() => { location.hash = '#summary'; }); await p.waitForTimeout(80); const a = await cur();
    await p.evaluate(() => { location.hash = '#manage'; }); await p.waitForTimeout(80); const b = await cur();
    await p.evaluate(() => { location.hash = ''; }); await p.waitForTimeout(80); const c = await cur();
    return [a, b, c];
  });
  assert.deepEqual(r, ['보고', '작업', '작업']);
});

test('W4: on a phone the inbox shows first and a test opens over it with a way back', { skip }, async () => {
  const r = await run(async p => {
    await p.setViewportSize({ width: 400, height: 800 });
    const withSel = { inbox: await p.isVisible('.inbox'), detail: await p.isVisible('#detail') };
    await p.click('.back'); await p.waitForTimeout(80);
    return { withSel, afterBack: { inbox: await p.isVisible('.inbox'), detail: !!(await p.$('#detail')) }, width: await p.evaluate(() => document.documentElement.scrollWidth) };
  });
  assert.deepEqual(r.withSel, { inbox: false, detail: true });
  assert.deepEqual(r.afterBack, { inbox: true, detail: false });
  assert.equal(r.width, 400);
});
