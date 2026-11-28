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
  const DEFAULT_DOCS = [
    { stage: 1, name: '시험의뢰서' },
    { stage: 2, name: '절차서 초안' },
    { stage: 3, name: '시험절차서(확정본)' },
    { stage: 4, name: '시험계획서' },
    { stage: 4, name: '승인 문서' },
    { stage: 5, name: '측정 데이터/로그' },
    { stage: 5, name: '시험 사진' },
    { stage: 6, name: '결과서 초안, 검토 의견' },
    { stage: 7, name: '시험결과서(확정본)' },
    { stage: 8, name: '시험성적서' },
  ];
  const ID_FIELDS = { year: '년도', business: '사업명', businessCode: '사업코드', requester: '의뢰기관명', testName: '시험명' };
  const DEFAULT_ID_FORMAT = ['year', 'businessCode', 'requester', 'testName'];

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
      docs: DEFAULT_DOCS.map((d, i) => ({ id: d.stage + '-' + i, stage: d.stage, name: d.name, status: 'none', url: '' })),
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
    return (test.docs || []).filter(d => d.status !== 'stored');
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

  function isHttps(url) { return /^https:\/\//i.test(String(url || '')); }

  // ---------- 내보내기 ----------
  function csvCell(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;          // 엑셀 수식으로 실행되지 않도록
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function testsToCsv(tests, idMap, today) {
    const header = ['고유번호', '사업명', '사업코드', '과제명', '의뢰기관', '시험명', '의뢰일', '현재 단계', '상태', '지연일',
      ...GATES.map(g => '목표일: ' + g.name), ...STAGES.map(s => '완료일: ' + s), '지연 사유', '메모', '문서 보관', 'Drive 폴더'];
    const rows = tests.map(t => {
      const delay = currentDelay(t, today);
      const docs = t.docs || [];
      return [
        idMap.get(t.id) || '', t.business, t.businessCode, t.project, t.requester, t.testName, t.requestDate,
        t.done ? '완료' : t.stage + '. ' + STAGES[t.stage - 1],
        t.done ? '완료' : delay ? '지연' : '진행 중',
        delay ? delay.days : '',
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

  function completedList(tests) {
    return tests.filter(t => t.done).sort((a, b) =>
      String((b.completed || {})['9'] || '').localeCompare(String((a.completed || {})['9'] || '')) || String(a.id).localeCompare(String(b.id)));
  }

  function linkedDocs(test) {
    return (test.docs || []).filter(d => isHttps(d.url)).sort((a, b) => a.stage - b.stage);
  }

  const api = {
    isHttps, linkedDocs, completedList, testsToCsv, backupJson, normalizeCode, validateBusiness, resolveBusiness, businessUsage,
    STAGES, FOLDERS, GATES, DEFAULT_DOCS, ID_FIELDS, DEFAULT_ID_FORMAT, UNNAMED,
    sanitizeSegment, buildBaseId, assignDisplayIds, newTest,
    daysBetween, missingDocs, advance, revert, currentDelay, lateHistory,
    summarize, delayedList, groupBy, businessPerformance,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.TestLogic = api;
})();
