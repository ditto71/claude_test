# 시험검증 진행현황 대시보드 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 시험 의뢰별 9단계 진행, 관문 지연, 과제/사업별 현황, Drive 문서 체크리스트를 관리하는 claude.ai Artifact 페이지를 만든다.

**Architecture:** 순수 로직은 `dashboard/logic.js`(브라우저 전역 `TestLogic` + Node `module.exports` 겸용)에 두고 `node:test`로 TDD한다. 화면은 `dashboard/index.html` 한 장(바닐라 JS)이며 `logic.js`를 Artifact `files`로 함께 게시해 `<script src="logic.js">`로 읽는다. 데이터는 Artifact `db` capability(`tests` 컬렉션, `settings/main` 문서)에 저장한다.

**Tech Stack:** HTML/CSS/바닐라 JS, Node 22 `node:test`, Artifact `db` + `user` capability. 외부 라이브러리 없음.

**Spec:** `docs/superpowers/specs/2026-11-28-test-dashboard-design.md`

**Artifact 유형 결정:** quickstart의 Dashboard("Data") 유형은 "읽는 데이터 페이지, 입력 도구 아님"으로 정의되어 있어, 입력·편집이 핵심인 이 페이지는 일반 HTML 페이지 + `db`로 만든다.

## Global Constraints

- 9단계 이름(정확히): 시험의뢰 접수, 시험절차서 개발, 시험절차서 확정, 시험계획 승인, 시험수행, 시험결과서 검토, 시험결과서 확정, 시험성적서 발행, 시험결과물 정리
- 관문 3개: 3단계 "절차서 확정", 5단계 "시험수행 완료", 8단계 "성적서 발행"
- 고유번호 기본 형식: `년도-사업명-의뢰기관명-시험명`, 구성 순서는 설정에서 변경 가능
- 폴더명 금지 문자 제거: `/ \ : * ? " < > |`; 중복 번호는 `-2`, `-3`
- 폴더 구조: `01_의뢰접수 02_절차서개발 03_절차서확정 04_계획승인 05_시험수행 06_결과서검토 07_결과서확정 08_성적서발행 09_결과물정리`
- 문서 상태 3가지: 미작성(`none`) / 작성중(`wip`) / Drive 보관(`stored`)
- 9단계 완료는 모든 문서가 `stored`일 때만
- 대시보드는 파일을 저장하지 않는다(링크만). 초기 데이터 없음(빈 상태 화면)
- 날짜는 로컬 `YYYY-MM-DD` 문자열로 저장·비교
- 쓰기 권한: 편집자(소유자)만. 링크 공유받은 사람은 읽기만

## Review Focus

1. 관문 목표일이 비어 있는 시험 → 지연으로 판정하지 않고 오류 없이 표시 (Task 2 테스트)
2. 목표일 당일 → 지연 아님, 다음날부터 1일 지연 (Task 2 테스트)
3. "다음 단계로"를 잘못 눌렀을 때 → "이전 단계로"로 되돌리면 해당 완료일도 지워짐 (Task 2 테스트)
4. 고유번호 구성 항목 일부가 비었거나 금지 문자 포함 → 빈 항목은 건너뛰고 금지 문자는 제거 (Task 1 테스트)
5. 성적서 발행이 월말·월초에 걸칠 때 → 완료일의 년-월로만 집계 (Task 3 테스트)

---

## 데이터 모델 (모든 Task 공통)

```js
// db collection "tests", doc id = 자동 생성 문자열
Test = {
  business, project, requester, testName,   // string
  requestDate,                               // 'YYYY-MM-DD'
  stage,                                     // 1..9 (현재 진행 중인 단계)
  done,                                      // boolean, 9단계까지 완료
  gates: { '3': date|null, '5': date|null, '8': date|null },  // 목표일
  completed: { '1'..'9': date },             // 단계 실제 완료일
  delayReason, memo, driveUrl,               // string
  docs: [{ id, stage, name, status: 'none'|'wip'|'stored', url }],
  createdAt                                  // ISO string, 번호 중복 순서 기준
}
// db doc "settings/main"
Settings = { idFormat: ['year','business','requester','testName'] }
```

---

### Task 1: 상수, 고유번호, 폴더 구조

**Files:**
- Create: `dashboard/logic.js`
- Create: `dashboard/package.json` (`{"type":"commonjs","scripts":{"test":"node --test"}}`)
- Test: `dashboard/test/ids.test.js`

**Interfaces:**
- Produces: `STAGES: string[9]`, `FOLDERS: string[9]`, `GATES: [{stage:3,name:'절차서 확정'},{stage:5,name:'시험수행 완료'},{stage:8,name:'성적서 발행'}]`, `DEFAULT_DOCS: [{stage, name}]`, `DEFAULT_ID_FORMAT`, `sanitizeSegment(s) -> string`, `buildBaseId(test, format) -> string`, `assignDisplayIds(tests, format) -> Map<docId, string>`(각 test는 `id` 필드 보유), `newTest(fields, today) -> Test`
- `DEFAULT_DOCS` 값: 1 시험의뢰서 · 2 절차서 초안 · 3 시험절차서(확정본) · 4 시험계획서, 승인 문서 · 5 측정 데이터/로그, 시험 사진 · 6 결과서 초안, 검토 의견 · 7 시험결과서(확정본) · 8 시험성적서

- [ ] **Step 1: 실패하는 테스트 작성** — `ids.test.js`
  - `STAGES.length === 9`, `STAGES[0] === '시험의뢰 접수'`, `FOLDERS[8] === '09_결과물정리'`
  - `sanitizeSegment(' A/B:C*? ')` → `'ABC'`
  - `buildBaseId({requestDate:'2026-03-02',business:'AI-RAN고도화',requester:'OO연구원',testName:'빔포밍 시험'}, DEFAULT_ID_FORMAT)` → `'2026-AI-RAN고도화-OO연구원-빔포밍 시험'`
  - requester가 `''`이면 → `'2026-AI-RAN고도화-빔포밍 시험'` (빈 항목 건너뜀)
  - format `['business','year','testName']` → `'AI-RAN고도화-2026-빔포밍 시험'`
  - `assignDisplayIds` 같은 기본번호 3건(createdAt 순 a<b<c) → a:기본, b:`기본-2`, c:`기본-3`; 입력 배열 순서를 섞어도 결과 동일
  - `newTest({...}, '2026-11-28')` → `stage===1`, `done===false`, `docs.length===10`, 모든 `status==='none'`, 각 doc `id` 고유
- [ ] **Step 2: 실패 확인** — Run: `cd dashboard && node --test` / Expected: FAIL (모듈 없음)
- [ ] **Step 3: 구현** — `logic.js` 끝에 `(typeof module!=='undefined') ? module.exports=api : window.TestLogic=api`. year는 `requestDate.slice(0,4)`. doc id는 `stage + '-' + index`.
- [ ] **Step 4: 통과 확인** — Run: `cd dashboard && node --test` / Expected: PASS
- [ ] **Step 5: Commit** — `git add dashboard && git commit -m "feat(dashboard): stages, test IDs, folder names"`

### Task 2: 단계 진행·되돌리기·지연 판정

**Files:**
- Modify: `dashboard/logic.js`
- Test: `dashboard/test/stages.test.js`

**Interfaces:**
- Consumes: `GATES`, `newTest`
- Produces:
  - `missingDocs(test) -> Doc[]` (status !== 'stored')
  - `advance(test, today) -> {ok:true, test} | {ok:false, reason:'missing_docs', missing:Doc[]}` — 새 객체 반환(불변). 현재 단계 완료일 기록 후 stage+1; stage 9에서 성공하면 `done=true`, stage는 9 유지
  - `revert(test) -> test` — `done`이면 done=false·completed['9'] 삭제; 아니면 stage-1·completed[stage-1] 삭제; stage 1이면 그대로
  - `daysBetween(a, b) -> number` (b−a, 일 단위)
  - `currentDelay(test, today) -> null | {gate, target, days}` — 완료일이 없는 첫 관문 기준, 목표일 있고 `today > target`일 때만
  - `lateHistory(test) -> [{gate, target, actual, days}]` — completed > target 인 관문

- [ ] **Step 1: 실패하는 테스트 작성** — `stages.test.js`
  - stage 1 시험 `advance(t,'2026-01-10')` → stage 2, `completed['1']==='2026-01-10'`, 원본 t.stage는 1 그대로
  - stage 9, 문서 1건 `wip` → `{ok:false, reason:'missing_docs'}`, missing 길이 1
  - stage 9, 전부 `stored` → `done===true`, `completed['9']` 기록
  - stage 4에서 `revert` → stage 3, `completed['3']` 없음; done 시험 `revert` → done false, stage 9
  - gates 모두 null → `currentDelay === null`
  - gates['3']='2026-02-01', stage 2: today `'2026-02-01'` → null; `'2026-02-02'` → days 1, gate.stage 3
  - completed['3'] 있음, gates['5']='2026-03-01', today '2026-03-11' → gate.stage 5, days 10
  - gates['3']='2026-02-01', completed['3']='2026-02-06' → lateHistory `[{gate:{stage:3,...}, days:5, ...}]`
  - `daysBetween('2026-02-28','2026-03-01') === 1` (윤년 아님)
- [ ] **Step 2: 실패 확인** — Run: `cd dashboard && node --test` / Expected: FAIL
- [ ] **Step 3: 구현** — 날짜는 `Date.UTC(y,m-1,d)`로 변환해 일 차이 계산(시간대 영향 제거)
- [ ] **Step 4: 통과 확인** — Expected: PASS
- [ ] **Step 5: Commit** — `feat(dashboard): stage advance/revert and gate delays`

### Task 3: 보고용 집계

**Files:**
- Modify: `dashboard/logic.js`
- Test: `dashboard/test/summary.test.js`

**Interfaces:**
- Consumes: `currentDelay`
- Produces:
  - `summarize(tests, today) -> {active, delayed, issuedThisMonth}` — active = !done; issuedThisMonth = completed['8']의 앞 7자 === today 앞 7자
  - `delayedList(tests, today) -> [{test, delay}]` 지연일 내림차순
  - `groupBy(tests, key:'project'|'business') -> [{name, tests}]` 이름 오름차순(ko 로캘), 빈 이름은 `'(미지정)'`
  - `businessPerformance(tests, from, to) -> [{business, issued, active}]` — issued = completed['8']가 from..to(양끝 포함)

- [ ] **Step 1: 실패하는 테스트 작성** — `summary.test.js`
  - completed['8']='2026-10-31' 1건, '2026-11-01' 1건, today '2026-11-28' → issuedThisMonth 1
  - done 1건 + 진행 2건 → active 2
  - 지연 3일·10일 2건 → delayedList 순서 [10, 3]
  - business '' 시험 → groupBy name `'(미지정)'`
  - businessPerformance(from '2026-11-01', to '2026-11-30') → 10/31 발행은 제외
- [ ] **Step 2: 실패 확인** — Expected: FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — Expected: PASS
- [ ] **Step 5: Commit** — `feat(dashboard): summary aggregations`

### Task 4: 페이지 골격, 저장 계층, 관리 화면

**Files:**
- Create: `dashboard/index.html`

**Interfaces:**
- Consumes: `window.TestLogic` 전체(Task 1–3)
- Produces: 내부 함수 `saveTest(test)`, `deleteTest(id)`, `render()`; 해시 라우팅 `#summary`(기본) / `#manage`

- [ ] **Step 1: 골격** — `<title>시험검증 현황판</title>`, 테마 토큰(:root + 다크 두 블록), 상단 탭(보고용 요약 / 시험 관리 / 설정), `<script src="logic.js">` 후 인라인 스크립트
- [ ] **Step 2: 저장 계층** — `claude.use('db')`; `null`이면 "데이터 저장소에 연결할 수 없습니다" 안내. `db.collection('tests')` onSnapshot 1회 구독, 10초 로딩 타이머. `claude.use('user')`의 `canEdit()`가 false면 입력 UI 숨김(읽기 전용)
- [ ] **Step 3: 관리 화면** — 목록(필터: 사업·과제·상태 진행/완료/지연), 빈 상태 문구 "아직 등록된 시험이 없습니다. '새 시험 등록'으로 첫 시험을 추가하세요."
  - 신규 등록 폼: 사업명, 과제명, 의뢰기관, 시험명, 의뢰일, 관문 목표일 3개 → `newTest`
  - 상세 패널: 기본 정보 편집, 고유번호와 폴더 구조 표시(복사 버튼), Drive 폴더 링크, 단계 표시 + "다음 단계로"/"이전 단계로", 단계별 실제 완료일 편집, 지연 사유·메모, 문서 체크리스트(상태 3단 토글, 링크, 항목 추가/삭제), 삭제(페이지 내 확인 단계; `confirm()` 금지)
  - 9단계에서 `advance`가 `missing_docs`면 미보관 문서 목록을 패널에 표시
  - 사용자 입력 값은 전부 `textContent`로 출력; 링크는 `https://`로 시작할 때만 `<a>`
- [ ] **Step 4: Commit** — `feat(dashboard): page shell, db layer, management view`

### Task 5: 보고용 요약 화면과 설정

**Files:**
- Modify: `dashboard/index.html`

**Interfaces:**
- Consumes: `summarize`, `delayedList`, `groupBy`, `businessPerformance`, `lateHistory`, `assignDisplayIds`, `STAGES`
- Produces: `settings/main` 문서 읽기/쓰기

- [ ] **Step 1: 요약 화면** — 지표 타일 3개(진행 중, 지연, 이번 달 성적서 발행); 지연 시험 표(고유번호·과제·멈춘 단계·지연 일수·사유); 진행현황(과제별/사업별 전환, 시험마다 9칸 진행 막대 — 완료 칸·현재 칸·지연 표시 구분, 늦은 완료 이력은 칸에 표시); 사업별 실적 표(기간 선택 기본: 올해 1월 1일~오늘)
- [ ] **Step 2: 설정 화면** — 고유번호 구성 순서 변경(4항목 위/아래 이동, 미리보기), 저장 시 `settings/main` 갱신, "이미 만든 Drive 폴더 이름은 바뀌지 않습니다" 안내
- [ ] **Step 3: Commit** — `feat(dashboard): summary view and ID format settings`

### Task 6: 게시와 검증

- [ ] **Step 1: 로직 테스트 전체 실행** — Run: `cd dashboard && node --test` / Expected: 모두 PASS
- [ ] **Step 2: 미리보기 1회** — 로컬 파일을 Playwright로 열어 데스크톱/폰 폭 스크린샷 1회(db 없음 상태 화면 확인), 보이는 문제 1회 수정
- [ ] **Step 3: 게시** — Artifact publish `file_path: dashboard/index.html`, `files: {"logic.js": "dashboard/logic.js"}`, `capabilities: {db:{rules:[{path:"tests",read:"view",write:"admin"},{path:"settings",read:"view",write:"admin"}]}, user:{}}`, `icon: "checklist"`, description 한 문장
- [ ] **Step 4: 기능 확인 1회** — `ArtifactData`로 `tests`에 예시 문서 1건 쓰고 `list`로 읽은 뒤 삭제(if_version 사용). 사용자에게 확인한 것과 못 한 것 한 줄 보고
- [ ] **Step 5: Commit & push** — `git push -u origin claude/pensive-maxwell-m319nx`
