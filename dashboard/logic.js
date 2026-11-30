// 시험검증 현황판 — 순수 로직 (브라우저: window.TestLogic, Node: module.exports)
(function () {
  'use strict';

  const STAGES = [
    '시험의뢰 접수', '시험절차서 개발', '시험절차서 확정', '시험계획 승인', '시험수행',
    '시험결과서 검토', '시험결과서 확정', '시험성적서 발행', '시험결과물 정리',
  ];
  const FOLDERS = [
    '01_의뢰접수', '02_절차서개발', '03_절차서확정', '04_계획승인', '05_시험수행',
    '06_결과서검토', '07_결과서확정', '08_성적서발행', '09_결과물정리',
  ];
  const GATES = [
    { stage: 3, name: '절차서 확정' },
    { stage: 5, name: '시험수행 완료' },
    { stage: 8, name: '성적서 발행' },
  ];
  // 순서를 바꾸지 말 것: 문서 id(단계-순번)가 이 순번을 쓴다. 새 문서는 끝에 추가한다.
  const DEFAULT_DOCS = [
    { stage: 1, name: '시험의뢰서', kind: 'request' },
    { stage: 2, name: '절차서 초안', optional: true },
    { stage: 3, name: '시험절차서(확정본)', kind: 'procedure' },
    { stage: 4, name: '시험계획서', retired: true },   // 쓰지 않음(시험계획승인기안문이 대신). id 순번 유지를 위해 자리만 남김
    { stage: 4, name: '시험계획승인기안문', kind: 'approval' },
    { stage: 5, name: '측정 데이터/로그', optional: true, noDrive: true },
    { stage: 5, name: '시험 사진', optional: true, noDrive: true },
    { stage: 6, name: '결과서 초안, 검토 의견', optional: true },
    { stage: 7, name: '시험결과서(확정본)', kind: 'result' },
    { stage: 8, name: '시험성적서', kind: 'certificate' },
    { stage: 8, name: '성적서발행공문', kind: 'notice' },
  ];
  // 공통 엑셀(번호 대장)에서 받은 번호를 기록하는 문서
  const NUMBER_LABELS = { request: '의뢰서 번호', procedure: '절차서 번호', approval: '승인기안문 번호', result: '결과서 번호', certificate: '성적서 번호', notice: '발행공문 번호' };
  const NUMBERED_DOCS = DEFAULT_DOCS.filter(d => d.kind).map(d => ({ key: d.kind, stage: d.stage, name: d.name, label: NUMBER_LABELS[d.kind] }));
  // 예전 이름(종류 표시 없이 저장된 문서)
  const LEGACY_NAMES = { approval: ['승인 문서'] };
  function kindOf(doc) {
    if (doc.kind && NUMBER_LABELS[doc.kind]) return doc.kind;
    const n = NUMBERED_DOCS.find(x => x.stage === doc.stage && (x.name === doc.name || (LEGACY_NAMES[x.key] || []).includes(doc.name)));
    return n ? n.key : '';
  }
  function isNumberedDoc(doc) { return !!kindOf(doc); }
  function docNumbers(test) {
    const out = {};
    for (const n of NUMBERED_DOCS) {
      const d = (test.docs || []).find(x => kindOf(x) === n.key);
      out[n.key] = d ? String((d.drive && d.drive.number) || d.number || '') : '';
    }
    return out;
  }
  // 예전 시험의 문서 목록을 지금 기본값에 맞춘다: 종류 표시, 옛 이름 변경, 빠진 번호 문서 추가
  function migrateDocs(test) {
    const docs = (test.docs || []).filter(d => {
      // 쓰지 않게 된 기본 문서는 손대지 않은 경우에만 지운다
      const def = DEFAULT_DOCS.find(x => x.retired && x.stage === d.stage && x.name === d.name);
      return !(def && !d.drive && !String(d.number || '').trim() && !d.url && d.status !== 'stored');
    }).map(d => {
      const def = DEFAULT_DOCS.find(x => !x.retired && !x.kind && x.stage === d.stage && x.name === d.name);
      return def ? { ...d, ...(def.optional ? { optional: true } : {}), ...(def.noDrive ? { noDrive: true } : {}) } : d;
    }).map(d => {
      const k = kindOf(d);
      if (!k) return d;
      const legacy = (LEGACY_NAMES[k] || []).includes(d.name);
      return { ...d, kind: k, name: legacy ? NUMBERED_DOCS.find(n => n.key === k).name : d.name };
    });
    DEFAULT_DOCS.forEach((dd, i) => {
      if (dd.kind && !docs.some(d => d.kind === dd.kind)) {
        let id = dd.stage + '-' + i;
        if (docs.some(d => d.id === id)) id = dd.kind;
        docs.push({ id, stage: dd.stage, name: dd.name, status: 'none', url: '', number: '', kind: dd.kind });
      }
    });
    return { ...test, docs };
  }
  // ---------- 문서번호 형식: {YYYY} {YY} {CODE} {N…}(일련번호 자릿수) ----------
  const FORMAT_TOKEN = /\{(YYYY|YY|CODE|N+)\}/g;
  function numberContext(test) {
    return { year: String((test && test.requestDate) || '').slice(0, 4), code: String((test && test.businessCode) || '') };
  }
  function numberPrefix(format, ctx) {
    const f = String(format || '');
    if (!f) return '';
    // 일련번호나 값을 모르는 항목(예: 사업 미선택)이 나오면 그 앞까지만 채운다
    let out = '', last = 0, m;
    FORMAT_TOKEN.lastIndex = 0;
    while ((m = FORMAT_TOKEN.exec(f))) {
      const t = m[1];
      const val = t === 'YYYY' ? ctx.year : t === 'YY' ? String(ctx.year || '').slice(2) : t === 'CODE' ? ctx.code : '';
      out += f.slice(last, m.index);
      if (!val) return out;
      out += val; last = m.index + m[0].length;
    }
    return out + f.slice(last);
  }
  function checkNumber(number, format, ctx) {
    const n = String(number || '').trim();
    if (!n) return 'empty';
    if (!String(format || '').trim()) return 'ok';
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let re = '', last = 0, m;
    FORMAT_TOKEN.lastIndex = 0;
    while ((m = FORMAT_TOKEN.exec(format))) {
      re += esc(format.slice(last, m.index));
      const t = m[1];
      re += t === 'YYYY' ? esc(ctx.year) : t === 'YY' ? esc(String(ctx.year).slice(2)) : t === 'CODE' ? esc(ctx.code) : '\\d{' + t.length + '}';
      last = m.index + m[0].length;
    }
    re += esc(format.slice(last));
    return new RegExp('^' + re + '$', 'i').test(n) ? 'ok' : 'mismatch';
  }

  const numKey = v => String(v == null ? '' : v).trim().toUpperCase();
  function findDuplicateNumber(tests, testId, docId, number) {
    const k = numKey(number);
    if (!k) return [];
    const out = [];
    for (const t of tests) for (const d of t.docs || []) {
      if (t.id === testId && d.id === docId) continue;
      if (numKey(d.number) === k) out.push({ test: t, doc: d });
    }
    return out;
  }
  function matchesSearch(test, q, displayId) {
    const k = String(q || '').trim().toLowerCase();
    if (!k) return true;
    const hay = [displayId, test.testName, test.project, test.requester, ...(test.docs || []).map(d => d.number)]
      .map(v => String(v || '').toLowerCase());
    return hay.some(v => v.includes(k));
  }

  const ID_FIELDS = { year: '년도', business: '사업명', businessCode: '사업코드', requester: '의뢰기관명', testName: '시험명' };
  const DEFAULT_ID_FORMAT = ['year', 'businessCode', 'requester', 'testName'];
  // 번호에서 뺄 수 있는 항목(설정의 체크박스)
  const ID_OPTIONAL = ['requester', 'testName'];
  function effectiveIdFormat(settings) {
    const s = settings || {};
    const fmt = Array.isArray(s.idFormat) && s.idFormat.length ? s.idFormat : DEFAULT_ID_FORMAT;
    const off = (Array.isArray(s.idOff) ? s.idOff : []).filter(k => ID_OPTIONAL.includes(k));
    return fmt.filter(k => !off.includes(k));
  }

  // ---------- 사업(실적 사업) 목록 ----------
  function normalizeCode(code) {
    return String(code == null ? '' : code).toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function validateBusiness(list, item) {
    const name = String(item.name || '').trim();
    const code = normalizeCode(item.code);
    if (!name) return '사업명을 입력하세요.';
    if (!code) return '사업코드를 입력하세요.';
    const others = (list || []).filter(b => b.id !== item.id);
    if (others.some(b => normalizeCode(b.code) === code)) return '이미 쓰고 있는 사업코드입니다: ' + code;
    if (others.some(b => String(b.name).trim() === name)) return '이미 있는 사업명입니다: ' + name;
    return null;
  }

  function resolveBusiness(test, list) {
    const b = test.businessId && (list || []).find(x => x.id === test.businessId);
    if (b) return { business: b.name, businessCode: b.code };
    return { business: test.business || '', businessCode: test.businessCode || '' };
  }

  function businessUsage(tests, id) {
    return tests.filter(t => t.businessId === id).length;
  }

  function sanitizeSegment(s) {
    return String(s == null ? '' : s).replace(/[\/\\:*?"<>|]/g, '').trim();
  }

  function segmentValue(test, key) {
    if (key === 'year') return String(test.requestDate || '').slice(0, 4);
    return test[key];
  }

  function buildBaseId(test, format) {
    return (format || DEFAULT_ID_FORMAT)
      .map(k => sanitizeSegment(segmentValue(test, k)))
      .filter(Boolean)
      .join('-');
  }

  function assignDisplayIds(tests, format) {
    const sorted = [...tests].sort((a, b) =>
      String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id)));
    const seen = new Map();
    const out = new Map();
    for (const t of sorted) {
      const baseId = buildBaseId(t, format);
      const n = (seen.get(baseId) || 0) + 1;
      seen.set(baseId, n);
      out.set(t.id, n === 1 ? baseId : baseId + '-' + n);
    }
    return out;
  }

  function newTest(fields, today) {
    const f = fields || {};
    const g = f.gates || {};
    return {
      businessId: f.businessId || '', business: f.business || '', businessCode: f.businessCode || '', project: f.project || '', requester: f.requester || '',
      testName: f.testName || '', requestDate: f.requestDate || today,
      stage: 1, done: false,
      gates: { '3': g['3'] || null, '5': g['5'] || null, '8': g['8'] || null },
      completed: {},
      delayReason: '', memo: '', driveUrl: '',
      docs: DEFAULT_DOCS.map((d, i) => d.retired ? null : ({ id: d.stage + '-' + i, stage: d.stage, name: d.name, status: 'none', url: '',
        number: d.kind && f.numbers && f.numbers[d.kind] ? String(f.numbers[d.kind]).trim() : '', ...(d.kind ? { kind: d.kind } : {}),
        ...(d.optional ? { optional: true } : {}), ...(d.noDrive ? { noDrive: true } : {}) })).filter(Boolean),
      createdAt: new Date().toISOString(),
    };
  }

  function toUTC(d) {
    const [y, m, day] = String(d).split('-').map(Number);
    return Date.UTC(y, m - 1, day);
  }

  function daysBetween(a, b) {
    return Math.round((toUTC(b) - toUTC(a)) / 86400000);
  }

  function missingDocs(test) {
    return (test.docs || []).filter(d => !d.optional && d.status !== 'stored');
  }

  function advance(test, today) {
    if (test.done) return { ok: true, test };
    if (test.stage === 9) {
      const missing = missingDocs(test);
      if (missing.length) return { ok: false, reason: 'missing_docs', missing };
    }
    const completed = { ...test.completed, [String(test.stage)]: today };
    if (test.stage === 9) return { ok: true, test: { ...test, completed, done: true } };
    return { ok: true, test: { ...test, completed, stage: test.stage + 1 } };
  }

  // 단계 n의 실제 완료일을 직접 넣는다. 지난 단계면 날짜만, 현재·이후 단계면 그 단계까지 진행한다.
  function completeThrough(test, n, date) {
    if (!date) return { ok: true, test };
    const completed = { ...test.completed };
    if (test.done || n < test.stage) {
      completed[String(n)] = date;
      return { ok: true, test: { ...test, completed } };
    }
    if (n === 9) {
      const missing = missingDocs(test);
      if (missing.length) return { ok: false, reason: 'missing_docs', missing };
    }
    for (let k = test.stage; k < n; k++) if (!completed[String(k)]) completed[String(k)] = date;
    completed[String(n)] = date;
    if (n === 9) return { ok: true, test: { ...test, completed, stage: 9, done: true } };
    return { ok: true, test: { ...test, completed, stage: n + 1 } };
  }

  function revert(test) {
    const completed = { ...test.completed };
    if (test.done) {
      delete completed['9'];
      return { ...test, completed, done: false };
    }
    if (test.stage <= 1) return { ...test, completed };
    delete completed[String(test.stage - 1)];
    return { ...test, completed, stage: test.stage - 1 };
  }

  function currentDelay(test, today) {
    if (test.done) return null;
    const gate = GATES.find(g => !(test.completed || {})[String(g.stage)]);
    if (!gate) return null;
    const target = (test.gates || {})[String(gate.stage)];
    if (!target) return null;
    const days = daysBetween(target, today);
    return days > 0 ? { gate, target, days } : null;
  }

  // ---------- 작업함: 다음 관문, 다음 할 일, 급한 순서 ----------
  function nextGate(test) {
    if (test.done) return null;
    const gate = GATES.find(g => !(test.completed || {})[String(g.stage)]);
    return gate ? { gate, target: (test.gates || {})[String(gate.stage)] || null } : null;
  }
  const STAGE_ACTION = { 2: '절차서 작성', 5: '시험 수행', 6: '결과서 검토' };
  function nextAction(test) {
    if (test.done) return '완료';
    if (test.stage === 9) { const n = missingDocs(test).length; return n ? '필수 문서 ' + n + '개 보관' : '결과물 정리 확인'; }
    const need = (test.docs || []).find(d => d.stage === test.stage && !d.optional && d.status !== 'stored');
    if (need) return need.name + ' 올리기';
    return STAGE_ACTION[test.stage] || '이 단계 완료';
  }
  function workGroups(tests, today) {
    const left = t => { const g = nextGate(t); return g && g.target ? daysBetween(today, g.target) : Infinity; };
    const active = tests.filter(t => !t.done).map(t => ({ t, d: left(t) }))
      .sort((a, b) => a.d - b.d || String(a.t.createdAt).localeCompare(String(b.t.createdAt)));
    return { urgent: active.filter(x => x.d <= 7).map(x => x.t), rest: active.filter(x => x.d > 7).map(x => x.t), done: completedList(tests) };
  }

  function lateHistory(test) {
    const out = [];
    for (const gate of GATES) {
      const target = (test.gates || {})[String(gate.stage)];
      const actual = (test.completed || {})[String(gate.stage)];
      if (target && actual) {
        const days = daysBetween(target, actual);
        if (days > 0) out.push({ gate, target, actual, days });
      }
    }
    return out;
  }

  function summarize(tests, today) {
    const month = today.slice(0, 7);
    return {
      active: tests.filter(t => !t.done).length,
      delayed: tests.filter(t => currentDelay(t, today)).length,
      issuedThisMonth: tests.filter(t => String((t.completed || {})['8'] || '').slice(0, 7) === month).length,
    };
  }

  function delayedList(tests, today) {
    return tests
      .map(test => ({ test, delay: currentDelay(test, today) }))
      .filter(x => x.delay)
      .sort((a, b) => b.delay.days - a.delay.days);
  }

  const UNNAMED = '(미지정)';
  function groupBy(tests, key) {
    const m = new Map();
    for (const t of tests) {
      const name = String(t[key] || '').trim() || UNNAMED;
      if (!m.has(name)) m.set(name, []);
      m.get(name).push(t);
    }
    return [...m.entries()]
      .map(([name, ts]) => ({ name, tests: ts }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }

  function businessPerformance(tests, from, to) {
    return groupBy(tests, 'business').map(g => ({
      business: g.name,
      issued: g.tests.filter(t => {
        const d = (t.completed || {})['8'];
        return d && d >= from && d <= to;
      }).length,
      active: g.tests.filter(t => !t.done).length,
    }));
  }

  // ---------- 구글 드라이브 폴더 만들기 (보는 사람의 Google Drive 연결 사용) ----------
  const DRIVE_SERVER = 'Google Drive';
  const FOLDER_MIME = 'application/vnd.google-apps.folder';
  function parseFolderId(v) {
    const t = String(v == null ? '' : v).trim();
    if (!t) return '';
    const m = t.match(/\/folders\/([A-Za-z0-9_-]+)/);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{10,}$/.test(t) ? t : null;
  }
  async function makeFolder(callTool, title, parentId) {
    const input = { title, contentMimeType: FOLDER_MIME };
    if (parentId) input.parentId = parentId;
    const res = await callTool(DRIVE_SERVER, 'create_file', input);
    const f = res && res.payload;
    if (!f || !f.id || (f.mimeType && f.mimeType !== FOLDER_MIME)) throw { code: 'not_folder', message: '폴더가 아닌 결과가 돌아왔습니다.' };
    return { id: f.id, url: isHttps(f.viewUrl) ? f.viewUrl : 'https://drive.google.com/drive/folders/' + f.id };
  }
  // 시험 폴더 1개와 단계별 하위 폴더 9개를 순서대로 만든다. 쓰기는 재시도하지 않는다.
  async function createTestFolders(callTool, { name, parentId } = {}) {
    // 보안: 상위 폴더를 지정하지 않으면 Drive에 쓰지 않는다(내 드라이브 최상위에 만들지 않음)
    if (!String(parentId || '').trim()) return { ok: false, code: 'no_parent', message: '' };
    let top;
    try { top = await makeFolder(callTool, name, parentId); }
    catch (e) { return { ok: false, code: (e && e.code) || 'upstream_error', message: (e && e.message) || '' }; }
    for (let i = 0; i < FOLDERS.length; i++) {
      try { await makeFolder(callTool, FOLDERS[i], top.id); }
      catch (e) { return { ok: true, url: top.url, missing: FOLDERS.slice(i), code: (e && e.code) || 'upstream_error', message: (e && e.message) || '' }; }
    }
    return { ok: true, url: top.url, missing: [] };
  }

  // ---------- Drive 파일 이름 해석 (관례: <문서번호> <문서 종류>) ----------
  const KIND_WORDS = [
    ['시험성적서발행공문', 'notice'], ['성적서발행공문', 'notice'], ['발행공문', 'notice'],
    ['시험계획승인기안문', 'approval'], ['승인기안문', 'approval'], ['기안문', 'approval'],
    ['시험의뢰서', 'request'], ['의뢰서', 'request'],
    ['시험절차서', 'procedure'], ['절차서', 'procedure'],
    ['시험결과서', 'result'], ['결과서', 'result'],
    ['시험성적서', 'certificate'], ['성적서', 'certificate'],
    ['공문', 'notice'],
  ];
  // 종류 단어 글자 사이의 띄어쓰기·밑줄은 허용한다(예: "성적서 발행공문", "시험_성적서")
  const KIND_RES = KIND_WORDS.map(([word, kind]) => [new RegExp(word.split('').join('[\\s_]*')), kind]);
  function parseDocFileName(name) {
    const base = String(name || '').replace(/\.[A-Za-z0-9]{1,6}$/, '');
    for (const [re, kind] of KIND_RES) {
      const m = re.exec(base);
      if (m) {
        // 관례: <문서번호> <설명> <종류> — 종류 단어 앞부분의 첫 덩어리(공백·_ 앞)가 번호
        const before = base.slice(0, m.index).replace(/^[\s_\-]+|[\s_\-]+$/g, '');
        return { kind, number: before.split(/[\s_]+/)[0] || '', base };
      }
    }
    return { kind: '', number: '', base };
  }
  function folderStage(folderName) {
    const m = String(folderName || '').match(/^(\d{2})_/);
    const n = m ? parseInt(m[1], 10) : 0;
    return n >= 1 && n <= 9 ? n : null;
  }

  // ---------- Drive 폴더 읽기: 이름·위치·수정 시각·링크만 (내용은 읽지 않음) ----------
  async function readDriveTree(callTool, topId) {
    const items = [];
    let pageToken;
    try {
      for (let page = 0; page < 20; page++) {
        const input = { query: "'" + topId + "' in ancestors and trashed = false", pageSize: 100, excludeContentSnippets: true };
        if (pageToken) input.pageToken = pageToken;
        const res = await callTool(DRIVE_SERVER, 'search_files', input);
        const p = (res && res.payload) || {};
        items.push(...(Array.isArray(p.files) ? p.files : []));
        pageToken = p.nextPageToken;
        if (!pageToken) break;
      }
    } catch (e) { return { ok: false, code: (e && e.code) || 'upstream_error', message: (e && e.message) || '' }; }
    const folders = new Map(items.filter(f => f.mimeType === FOLDER_MIME).map(f => [f.id, f]));
    const stageOf = parentId => {
      let id = parentId, guard = 0;
      while (id && id !== topId && guard++ < 50) {
        const f = folders.get(id);
        if (!f) return null;
        if (f.parentId === topId) return folderStage(f.title);
        id = f.parentId;
      }
      return null;
    };
    const seen = new Set();
    const files = items.filter(f => f.mimeType !== FOLDER_MIME && f.id && !seen.has(f.id) && seen.add(f.id)).map(f => ({
      id: f.id, name: String(f.title || ''), url: isHttps(f.viewUrl) ? f.viewUrl : 'https://drive.google.com/file/d/' + f.id + '/view',
      modified: String(f.modifiedTime || ''), stage: stageOf(f.parentId),
    }));
    return { ok: true, files, truncated: !!pageToken };
  }

  // ---------- Drive 확인 결과를 문서에 반영 (원칙: Drive가 정본, 현황판은 읽기만) ----------
  const squash = v => String(v == null ? '' : v).replace(/[\s_\-]/g, '').toLowerCase();
  // 번호가 파일 이름에 "독립된 덩어리"로 있을 때만 일치(ABC-1이 ABC-12 안에서 잡히지 않게)
  function numberIn(name, number) {
    const parts = String(number).trim().split(/[\s_\-]+/).filter(Boolean).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!parts.length) return false;
    return new RegExp('(^|[^A-Za-z0-9])' + parts.join('[\\s_\\-]*') + '(?![A-Za-z0-9])', 'i').test(String(name));
  }
  // 추가 문서 이름은 쉼표·빗금·괄호로 나눈 덩어리 중 하나만 들어 있어도 일치
  function nameTokens(name) { return String(name).split(/[,/()·]/).map(squash).filter(x => x.length >= 2); }
  function kindStage(kind) { const n = NUMBERED_DOCS.find(x => x.key === kind); return n ? n.stage : null; }

  // 파일마다 연결할 문서를 정한다. 순서: 사용자 연결 → 기대 문서번호 → 종류 단어(같은 단계) → 추가 문서 이름 → 종류 단어(다른 단계)
  function matchDriveFiles(test, files) {
    const docs = (test.docs || []).filter(d => !d.noDrive);   // Drive와 연결하지 않는 문서(측정 데이터 등)는 제외
    const links = test.driveLinks || {};
    const ignored = new Set(test.driveIgnored || []);
    const hits = {};
    const unmatched = [];
    const assign = (d, file, number) => { (hits[d.id] = hits[d.id] || []).push({ file, number }); };
    for (const file of files || []) {
      const p = parseDocFileName(file.name);
      const nameKey = squash(file.name);
      if (links[file.id] === '') { unmatched.push(file); continue; }   // 사용자가 연결을 끊은 파일
      const linked = links[file.id] && docs.find(d => d.id === links[file.id]);
      if (linked) { assign(linked, file, p.number); continue; }
      if (ignored.has(file.id)) continue;
      const byNumber = docs.find(d => d.number && p.number && squash(d.number) === squash(p.number))
        || docs.filter(d => d.number && numberIn(file.name, d.number)).sort((a, b) => squash(b.number).length - squash(a.number).length)[0];
      if (byNumber) { assign(byNumber, file, p.number || String(byNumber.number).trim()); continue; }
      const byKind = p.kind ? docs.find(d => kindOf(d) === p.kind) : null;
      if (byKind && (file.stage == null || file.stage === kindStage(p.kind))) { assign(byKind, file, p.number); continue; }
      const byName = docs.filter(d => !kindOf(d) && d.name && d.stage === file.stage && nameTokens(d.name).some(tk => nameKey.includes(tk)))
        .sort((a, b) => squash(b.name).length - squash(a.name).length)[0];
      if (byName) { assign(byName, file, ''); continue; }
      if (byKind) { assign(byKind, file, p.number); continue; }
      unmatched.push(file);
    }
    const byDoc = {};
    for (const [id, list] of Object.entries(hits)) {
      list.sort((a, b) => String(b.file.modified || '').localeCompare(String(a.file.modified || '')));
      byDoc[id] = { file: list[0].file, number: list[0].number, extra: list.length - 1 };
    }
    return { byDoc, unmatched };
  }

  function applyDriveScan(test, files, checkedAt) {
    const list = Array.isArray(files) ? files : [];
    const m = matchDriveFiles(test, list);
    const ids = new Set(list.map(f => f.id));
    const reapply = checkedAt === test.driveCheckedAt;
    const lost = reapply ? (test.driveLost || []).slice() : [];
    const docs = (test.docs || []).map(d => {
      const a = m.byDoc[d.id];
      if (a) {
        const f = a.file;
        return { ...d, drive: { fileId: f.id, name: f.name, url: f.url, modified: f.modified || '', number: a.number || '', stage: f.stage == null ? null : f.stage, extra: a.extra }, url: f.url, status: 'stored' };
      }
      if (d.noDrive) return d;
      const { drive, ...rest } = d;
      if (drive && !ids.has(drive.fileId) && !lost.some(x => x.docId === d.id)) lost.push({ docId: d.id, name: d.name });
      const wasLinked = !!drive || d.status === 'stored';
      return { ...rest, url: '', status: wasLinked ? 'none' : d.status };
    });
    const stillLost = lost.filter(x => docs.some(d => d.id === x.docId && !d.drive));
    return { ...test, docs, driveFiles: list, driveCheckedAt: checkedAt, driveLost: stillLost };
  }

  function driveAlerts(test) {
    if (!Array.isArray(test.driveFiles)) return [];
    const out = [];
    for (const d of test.docs || []) {
      if (!d.drive) continue;
      const exp = String(d.number || '').trim(), act = String(d.drive.number || '').trim();
      if (exp && act && squash(exp) !== squash(act)) out.push({ type: 'number', docId: d.id, expected: exp, actual: act });
      if (d.drive.stage != null && d.drive.stage !== d.stage) out.push({ type: 'folder', docId: d.id, fileStage: d.drive.stage });
    }
    for (const file of matchDriveFiles(test, test.driveFiles).unmatched) out.push({ type: 'unmatched', file });
    for (const x of test.driveLost || []) if ((test.docs || []).some(d => d.id === x.docId && !d.drive)) out.push({ type: 'lost', docId: x.docId, name: x.name });
    return out;
  }

  const rescan = t => applyDriveScan(t, t.driveFiles || [], t.driveCheckedAt);
  function linkDriveFile(test, fileId, docId) {
    return rescan({ ...test, driveLinks: { ...(test.driveLinks || {}), [fileId]: docId }, driveIgnored: (test.driveIgnored || []).filter(x => x !== fileId) });
  }
  function unlinkDriveFile(test, fileId) {
    return rescan({ ...test, driveLinks: { ...(test.driveLinks || {}), [fileId]: '' } });
  }
  function ignoreDriveFile(test, fileId) {
    const ig = test.driveIgnored || [];
    return rescan({ ...test, driveIgnored: ig.includes(fileId) ? ig : [...ig, fileId] });
  }
  function addDocFromDriveFile(test, fileId, name, stage) {
    const id = 'f-' + fileId;
    const docs = (test.docs || []).some(d => d.id === id) ? test.docs
      : [...(test.docs || []), { id, stage: Math.min(9, Math.max(1, parseInt(stage, 10) || 1)), name: String(name || '').trim() || '추가 문서', status: 'none', url: '', number: '' }];
    return linkDriveFile({ ...test, docs }, fileId, id);
  }

  function isHttps(url) { return /^https:\/\//i.test(String(url || '')); }

  // ---------- 내보내기 ----------
  function csvCell(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;          // 엑셀 수식으로 실행되지 않도록
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function testsToCsv(tests, idMap, today) {
    const header = ['고유번호', '사업명', '사업코드', '과제명', '의뢰기관', '시험명', '의뢰일', '현재 단계', '상태', '지연일',
      ...NUMBERED_DOCS.map(n => n.label),
      ...GATES.map(g => '목표일: ' + g.name), ...STAGES.map(s => '완료일: ' + s), '지연 사유', '메모', '문서 보관', 'Drive 폴더'];
    const rows = tests.map(t => {
      const delay = currentDelay(t, today);
      const docs = t.docs || [];
      return [
        idMap.get(t.id) || '', t.business, t.businessCode, t.project, t.requester, t.testName, t.requestDate,
        t.done ? '완료' : t.stage + '. ' + STAGES[t.stage - 1],
        t.done ? '완료' : delay ? '지연' : '진행 중',
        delay ? delay.days : '',
        ...NUMBERED_DOCS.map(n => docNumbers(t)[n.key]),
        ...GATES.map(g => (t.gates || {})[g.stage] || ''),
        ...STAGES.map((_, i) => (t.completed || {})[i + 1] || ''),
        t.delayReason, t.memo,
        docs.filter(d => d.status === 'stored').length + '/' + docs.length,
        t.driveUrl,
      ];
    });
    return '﻿' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
  }

  function backupJson(tests, settings, exportedAt) {
    return JSON.stringify({ format: 'test-dashboard-backup', version: 1, exportedAt, settings, tests }, null, 2);
  }

  // ---------- 가져오기 ----------
  const DOC_ID = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const str = v => (v == null ? '' : String(v));
  const dateOrNull = v => (DATE.test(str(v)) ? str(v) : null);

  function normalizeTest(raw) {
    const r = raw || {};
    const stage = Math.min(9, Math.max(1, parseInt(r.stage, 10) || 1));
    const g = r.gates || {};
    const completed = {};
    for (const [k, v] of Object.entries(r.completed || {})) if (/^[1-9]$/.test(k) && DATE.test(str(v))) completed[k] = str(v);
    const docs = (Array.isArray(r.docs) ? r.docs : []).filter(d => d && typeof d === 'object').map((d, i) => ({
      id: DOC_ID.test(str(d.id)) ? str(d.id) : 'd' + i,
      stage: Math.min(9, Math.max(1, parseInt(d.stage, 10) || 1)),
      name: str(d.name),
      status: ['none', 'wip', 'stored'].includes(d.status) ? d.status : 'none',
      url: str(d.url),
      number: str(d.number).trim(),
      ...(NUMBER_LABELS[d.kind] ? { kind: d.kind } : {}),
      ...(d.optional === true ? { optional: true } : {}), ...(d.noDrive === true ? { noDrive: true } : {}),
      ...(d.drive && typeof d.drive === 'object' && str(d.drive.fileId) ? { drive: {
        fileId: str(d.drive.fileId), name: str(d.drive.name), url: isHttps(d.drive.url) ? str(d.drive.url) : '',
        modified: str(d.drive.modified), number: str(d.drive.number).trim(),
        stage: d.drive.stage >= 1 && d.drive.stage <= 9 ? Number(d.drive.stage) : null, extra: Math.max(0, parseInt(d.drive.extra, 10) || 0) } } : {}),
    }));
    const driveExtra = {};
    if (Array.isArray(r.driveFiles)) driveExtra.driveFiles = r.driveFiles.filter(f => f && str(f.id)).map(f => ({
      id: str(f.id), name: str(f.name), url: isHttps(f.url) ? str(f.url) : '', modified: str(f.modified), stage: f.stage >= 1 && f.stage <= 9 ? Number(f.stage) : null }));
    if (str(r.driveCheckedAt)) driveExtra.driveCheckedAt = str(r.driveCheckedAt);
    if (r.driveLinks && typeof r.driveLinks === 'object') driveExtra.driveLinks = Object.fromEntries(Object.entries(r.driveLinks).filter(([k, v]) => k && typeof v === 'string'));
    if (Array.isArray(r.driveIgnored)) driveExtra.driveIgnored = r.driveIgnored.filter(x => typeof x === 'string');
    if (Array.isArray(r.driveLost)) driveExtra.driveLost = r.driveLost.filter(x => x && typeof x.docId === 'string').map(x => ({ docId: x.docId, name: str(x.name) }));
    return {
      id: str(r.id),
      businessId: str(r.businessId), business: str(r.business), businessCode: str(r.businessCode),
      project: str(r.project), requester: str(r.requester), testName: str(r.testName),
      requestDate: dateOrNull(r.requestDate) || '',
      stage, done: r.done === true,
      gates: { '3': dateOrNull(g['3']), '5': dateOrNull(g['5']), '8': dateOrNull(g['8']) },
      completed, delayReason: str(r.delayReason), memo: str(r.memo), driveUrl: str(r.driveUrl), docs,
      createdAt: str(r.createdAt) || new Date().toISOString(),
      ...driveExtra,
    };
  }

  function normalizeSettings(raw) {
    const r = raw || {};
    const fmt = Array.isArray(r.idFormat) ? r.idFormat.filter(k => k in ID_FIELDS) : [];
    const businesses = (Array.isArray(r.businesses) ? r.businesses : [])
      .filter(b => b && DOC_ID.test(str(b.id)) && str(b.name).trim() && normalizeCode(b.code))
      .map(b => ({ id: str(b.id), name: str(b.name).trim(), code: normalizeCode(b.code) }));
    const idOff = (Array.isArray(r.idOff) ? r.idOff : []).filter((k, i, a) => ID_OPTIONAL.includes(k) && a.indexOf(k) === i);
    const driveParent = parseFolderId(r.driveParent) || '';
    const numberFormats = {};
    for (const [k, v] of Object.entries(r.numberFormats && typeof r.numberFormats === 'object' ? r.numberFormats : {}))
      if (NUMBER_LABELS[k] && typeof v === 'string' && v.trim()) numberFormats[k] = v.trim();
    return { idFormat: fmt.length ? fmt : DEFAULT_ID_FORMAT.slice(), idOff, driveParent, numberFormats, businesses };
  }

  function parseBackup(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { return { ok: false, error: '파일을 읽을 수 없습니다. JSON 백업 파일인지 확인하세요.' }; }
    if (!o || o.format !== 'test-dashboard-backup' || !Array.isArray(o.tests)) return { ok: false, error: '이 현황판에서 저장한 백업 파일이 아닙니다.' };
    if (o.version !== 1) return { ok: false, error: '지원하지 않는 백업 버전입니다: ' + o.version };
    const bad = o.tests.find(t => !t || !DOC_ID.test(str(t.id)));
    if (bad) return { ok: false, error: '시험 ID가 올바르지 않은 항목이 있습니다: ' + str(bad && bad.id) };
    return { ok: true, backup: { exportedAt: str(o.exportedAt), settings: normalizeSettings(o.settings), tests: o.tests.map(t => normalizeTest(migrateDocs(t))) } };
  }

  function canonical(v) {
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }
  const strip = t => { const { id, ...rest } = t; return rest; };

  function planImport(current, currentSettings, backup, mode) {
    const cur = new Map(current.map(t => [t.id, t]));
    const cs = normalizeSettings(currentSettings);
    const bs = normalizeSettings(backup.settings);
    let settings;
    if (mode === 'replace') settings = bs;
    else {
      const byId = new Map(cs.businesses.map(b => [b.id, b]));
      for (const b of bs.businesses) {
        const clash = cs.businesses.find(x => x.id !== b.id && x.code === b.code);
        if (clash) return { error: '백업의 사업코드 ' + b.code + '가 지금 다른 사업("' + clash.name + '")에 쓰이고 있습니다. 설정에서 코드를 맞춘 뒤 다시 가져오세요.' };
        byId.set(b.id, b);
      }
      settings = { idFormat: cs.idFormat, idOff: cs.idOff, driveParent: cs.driveParent, numberFormats: cs.numberFormats, businesses: [...byId.values()] };
    }
    const summary = { added: 0, updated: 0, unchanged: 0, deleted: 0 };
    const writes = [];
    for (const t of backup.tests) {
      const old = cur.get(t.id);
      if (!old) summary.added++;
      else if (canonical(strip(normalizeTest(old))) === canonical(strip(t))) { summary.unchanged++; continue; }
      else summary.updated++;
      writes.push({ id: t.id, data: strip(t) });
    }
    const inBackup = new Set(backup.tests.map(t => t.id));
    const deletes = mode === 'replace' ? current.map(t => t.id).filter(id => !inBackup.has(id)) : [];
    summary.deleted = deletes.length;
    return { writes, deletes, settings, summary };
  }

  function completedList(tests) {
    return tests.filter(t => t.done).sort((a, b) =>
      String((b.completed || {})['9'] || '').localeCompare(String((a.completed || {})['9'] || '')) || String(a.id).localeCompare(String(b.id)));
  }

  function linkedDocs(test) {
    return (test.docs || []).filter(d => isHttps(d.url)).sort((a, b) => a.stage - b.stage);
  }

  const api = {
    DRIVE_SERVER, parseFolderId, createTestFolders, parseDocFileName, folderStage,
    readDriveTree, matchDriveFiles, applyDriveScan, driveAlerts, linkDriveFile, unlinkDriveFile, ignoreDriveFile, addDocFromDriveFile,
    numberContext, numberPrefix, checkNumber,
    NUMBERED_DOCS, isNumberedDoc, docNumbers, migrateDocs, findDuplicateNumber, matchesSearch,
    isHttps, linkedDocs, completedList, testsToCsv, backupJson, parseBackup, normalizeTest, normalizeSettings, planImport, normalizeCode, validateBusiness, resolveBusiness, businessUsage,
    STAGES, FOLDERS, GATES, DEFAULT_DOCS, ID_FIELDS, DEFAULT_ID_FORMAT, ID_OPTIONAL, effectiveIdFormat, UNNAMED,
    sanitizeSegment, buildBaseId, assignDisplayIds, newTest,
    nextGate, nextAction, workGroups,
    daysBetween, missingDocs, advance, completeThrough, revert, currentDelay, lateHistory,
    summarize, delayedList, groupBy, businessPerformance,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.TestLogic = api;
})();
