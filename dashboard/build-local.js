// 로컬판 만들기: index.html + logic.js + 로컬 저장 어댑터를 파일 하나로 묶는다.
// 실행: node dashboard/build-local.js  →  local/test-dashboard-local.html (더블클릭으로 열기)
const fs = require('fs');
const path = require('path');
const SRC = __dirname;
const OUT_DIR = path.join(__dirname, '..', 'local');
const OUT = path.join(OUT_DIR, 'test-dashboard-local.html');

// claude.ai가 주던 기능을 브라우저 기능으로 대신한다: 저장소 → localStorage, 파일 저장 → 브라우저 다운로드.
// 구글 드라이브 연결은 로컬에 없으므로 제공하지 않는다(화면에서 Drive 확인·폴더 만들기가 숨겨짐).
const adapter = `
(function () {
  'use strict';
  var KEY_T = 'tvd.tests.v1', KEY_S = 'tvd.settings.v1';
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  function read(key, fallback) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
  function write(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
  var tests = read(KEY_T, {}), settings = read(KEY_S, null);
  var subs = [], ssubs = [];
  function emit() { var docs = Object.keys(tests).map(function (id) { return { id: id, data: function () { return clone(tests[id]); } }; }); subs.forEach(function (f) { f({ docs: docs }); }); }
  function semit() { ssubs.forEach(function (f) { f({ exists: !!settings, data: function () { return settings ? clone(settings) : undefined; } }); }); }
  function saveTests() { write(KEY_T, tests); emit(); }
  // 같은 파일을 다른 탭에서도 열어 두었을 때 서로 맞춘다
  window.addEventListener('storage', function (e) {
    if (e.key === KEY_T) { tests = read(KEY_T, {}); emit(); }
    if (e.key === KEY_S) { settings = read(KEY_S, null); semit(); }
  });
  var db = {
    collection: function () { return {
      onSnapshot: function (f) { subs.push(f); setTimeout(emit, 0); },
      doc: function (id) { return {
        set: function (d) { return Promise.resolve().then(function () { tests[id] = clone(d); saveTests(); }); },
        delete: function () { return Promise.resolve().then(function () { delete tests[id]; saveTests(); }); } }; },
      add: function (d) { return Promise.resolve().then(function () { var id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); tests[id] = clone(d); saveTests(); return { id: id }; }); } }; },
    doc: function () { return {
      onSnapshot: function (f) { ssubs.push(f); setTimeout(semit, 0); },
      set: function (d) { return Promise.resolve().then(function () { settings = clone(d); write(KEY_S, settings); semit(); }); } }; },
  };
  var downloads = { save: function (r) { return Promise.resolve().then(function () {
    var blob = r.data instanceof Blob ? r.data : new Blob([r.data], { type: 'application/octet-stream' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = r.filename;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    return {}; }); } };
  window.__FAKE_CLAUDE__ = { use: function (name) {
    return Promise.resolve(name === 'db' ? db : name === 'user' ? { canEdit: function () { return Promise.resolve(true); } } : name === 'downloads' ? downloads : null); } };
})();
`;

const safe = js => js.replace(/<\/script/gi, '<\\/script');
let page = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const logic = fs.readFileSync(path.join(SRC, 'logic.js'), 'utf8');
const marker = '<script src="logic.js"></script>';
if (!page.includes(marker)) throw new Error('logic.js script tag not found in index.html');
page = page.replace(marker, () => '<script>' + safe(adapter) + '</script>\n<script>' + safe(logic) + '</script>');
page = page.replace(/<title>[^<]*<\/title>/, '<title>시험검증 현황판 (로컬)</title>');
page = page.replace(/(<h1>[^<]*)(<\/h1>)/, '$1 · 로컬$2');

// claude.ai가 게시할 때 붙여 주던 문서 뼈대를 직접 붙인다
const head = '<!doctype html>\n<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
  + '<style>:root{color-scheme:light;box-sizing:border-box}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style></head><body>\n';
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, head + page + '\n</body></html>\n');
console.log('wrote ' + path.relative(process.cwd(), OUT) + ' (' + Math.round(fs.statSync(OUT).size / 1024) + ' KB)');
