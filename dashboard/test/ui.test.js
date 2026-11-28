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
    window.claude = { use: async n => n === 'db' ? { collection: () => coll, doc: () => ({ onSnapshot() {}, set: async () => {} }) } : n === 'user' ? { canEdit: async () => true } : null };
    window.__seed = () => { const t = window.TestLogic.newTest({ business: 'B', requester: 'R', testName: 'T' }, '2026-01-01'); store.set('x', t); emit(); };
  });
  await p.goto('file://' + path.join(__dirname, '..', 'index.html') + '#manage');
  await p.waitForTimeout(100);
  await p.evaluate(() => window.__seed());
  await p.click('tr.row');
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
    await p.fill('#n-testName', '새시험'); await p.click('#n-business'); await p.keyboard.type('사업');
    await p.evaluate(() => window.__emit());
    await p.click('#n-requester'); await p.waitForTimeout(50);
    return [await p.inputValue('#n-testName'), await p.inputValue('#n-business')];
  });
  assert.deepEqual(v, ['새시험', '사업']);
});

test('I3: clicking a button right after editing a field still acts', { skip }, async () => {
  const d = await run(async p => {
    await p.click('#d-delayReason'); await p.keyboard.type('사유');
    await p.click('text=다음 단계로');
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
