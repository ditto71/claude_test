// 로컬판(단일 HTML) 테스트: 빌드 → file://로 열기 → 등록 → 새로고침 후에도 남는지, 파일 저장이 되는지
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { /* skip */ }
const skip = !chromium && 'playwright not installed';
const OUT = path.join(__dirname, '..', '..', 'local', 'test-dashboard-local.html');

test('L1: the local build is one self-contained file that keeps data across reloads', { skip }, async () => {
  execFileSync('node', [path.join(__dirname, '..', 'build-local.js')]);
  const html = require('fs').readFileSync(OUT, 'utf8');
  assert.ok(html.startsWith('<!doctype html>'));
  assert.equal(/<script src=/.test(html), false);
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ acceptDownloads: true });
    const p = await ctx.newPage(); p.setDefaultTimeout(4000);
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('file://' + OUT); await p.waitForTimeout(300);
    await p.evaluate(() => { location.hash = '#preferences'; }); await p.waitForTimeout(100);
    await p.fill('#b-new-name', '예시사업'); await p.fill('#b-new-code', 'exa'); await p.click('text=사업 추가'); await p.waitForTimeout(150);
    await p.evaluate(() => { location.hash = '#work'; }); await p.waitForTimeout(100);
    await p.click('text=새 시험 등록');
    await p.selectOption('#n-business', { index: 1 }); await p.fill('#n-requester', 'Q'); await p.fill('#n-testName', '로컬시험'); await p.fill('#n-requestDate', '2026-03-02');
    await p.click('form.panel button[type=submit]'); await p.waitForTimeout(250);
    await p.click('.stage.is-cur >> text=이 단계 완료'); await p.waitForTimeout(250);
    await p.reload(); await p.waitForTimeout(300);
    const rows = await p.$$eval('.inbox-row', es => es.map(e => e.textContent));
    assert.equal(rows.length, 1);
    assert.match(rows[0], /로컬시험/);
    assert.match(rows[0], /2026-EXA-Q-로컬시험/);
    assert.match(rows[0], /2\/9/);
    await p.evaluate(() => { location.hash = '#preferences'; }); await p.waitForTimeout(100);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('text=전체 백업(JSON) 저장')]);
    // 이 시험 환경의 브라우저는 한글 파일 이름을 'download'로 바꿔 보고하므로, 이름 대신 내용을 확인한다
    const backup = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
    assert.equal(backup.format, 'test-dashboard-backup');
    assert.equal(backup.tests.length, 1);
    assert.equal(backup.tests[0].stage, 2);
    assert.equal(!!(await p.$('text=Drive 확인')), false);
    assert.deepEqual(errs, []);
  } finally { await b.close(); }
});
