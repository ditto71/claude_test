# Drive 문서 자동 연결 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Drive 확인" 버튼으로 시험 폴더의 파일 이름을 읽어 문서 체크리스트에 링크·Drive 보관·실제 문서번호를 반영하고, 어긋남을 알린다. 등록 때 기대 문서번호를 받는다.

**Architecture:** Drive 읽기·매칭·적용은 `dashboard/logic.js`의 순수 함수(Drive 호출은 주입된 `callTool`)로 만들고 `node:test`로 TDD한다. 마지막으로 읽은 파일 목록을 시험 문서에 `driveFiles`로 저장하고, 사용자 판단(`driveLinks`, `driveIgnored`)과 합쳐 `applyDriveScan`이 문서의 `drive`·`url`·`status`를 다시 계산한다(파생값). 화면은 `dashboard/index.html`.

**Tech Stack:** 바닐라 JS, Node 22 `node:test`, Playwright(UI 테스트), Artifact `db`·`mcp`(Google Drive `search_files`, `create_file`).

**Spec:** `docs/superpowers/specs/2026-11-30-drive-sync-design.md` · 원칙 `docs/superpowers/specs/2026-11-30-design-principle.md`

## Global Constraints
- 현황판은 Drive를 읽기만 한다. 예외는 기존 "Drive에 폴더 만들기"뿐.
- 파일 내용은 읽지 않는다. `search_files`의 `excludeContentSnippets: true`.
- 휴지통 파일 제외: 쿼리에 `trashed = false`.
- 문서 종류 단어(긴 것 먼저 비교): 성적서발행공문, 발행공문, 시험계획승인기안문, 승인기안문, 기안문, 시험의뢰서, 의뢰서, 시험절차서, 절차서, 시험결과서, 결과서, 시험성적서, 성적서, 공문.
  종류: 발행공문류→notice, 기안문류→approval, 의뢰서류→request, 절차서류→procedure, 결과서류→result, 성적서류→certificate, 공문→notice.
- 실제 문서번호 = 종류 단어 앞부분에서 앞뒤의 공백·`_`·`-` 제거.
- 단계 = 시험 폴더 바로 아래 하위 폴더 이름의 `^(\d{2})_` (1–9). 더 깊은 폴더의 파일도 그 1단계 폴더의 단계를 따른다. 시험 폴더 바로 아래 파일은 단계 없음(null).
- 같은 문서에 파일이 여럿이면 `modifiedTime`이 가장 늦은 파일.
- 문서별 Drive 링크 입력 칸 제거. 첫 Drive 확인 전까지는 기존 수동 링크·상태를 그대로 보여준다.
- 사용자 실제 데이터(문서번호·폴더 ID·기관명)는 테스트·문서에 넣지 않는다. 예시는 `ABC-2026-0001-0001` 같은 가짜 값.

## Review Focus
1. `…성적서발행공문.pdf` 가 시험성적서로 잘못 연결되지 않아야 한다 → Task 1 테스트.
2. 하위 폴더 안의 하위 폴더에 있는 파일도 1단계 폴더의 단계를 받아야 한다 → Task 3 테스트.
3. 파일이 100개를 넘으면 다음 페이지까지 읽어야 한다 → Task 3 테스트.
4. 연결됐던 파일이 Drive에서 지워지면 연결이 풀리고 "찾을 수 없음" 알림 → Task 2 테스트.
5. "새 문서로 추가" 후 다시 Drive 확인해도 같은 문서가 중복으로 생기지 않아야 한다 → Task 2 테스트.

---

### Task 1: 파일 이름 해석

**Files:** Modify `dashboard/logic.js` · Test `dashboard/test/drivesync.test.js`

**Interfaces — Produces:**
- `parseDocFileName(name: string) -> { kind: string|'', number: string, base: string }` — `base` = 확장자 뺀 이름.
- `folderStage(folderName: string) -> number|null`

- [ ] **Step 1: 실패하는 테스트** — `drivesync.test.js`
  - `parseDocFileName('ABC-2026-0001-0001 시험의뢰서.pdf')` → `{kind:'request', number:'ABC-2026-0001-0001', base:'ABC-2026-0001-0001 시험의뢰서'}`
  - `'ABC-0002_시험성적서발행공문_v2.hwp'` → kind `notice`, number `ABC-0002`
  - `'ABC-0003 성적서발행공문.pdf'` → kind `notice` (성적서 아님)
  - `'ABC-0004-시험계획승인기안문(최종).docx'` → kind `approval`, number `ABC-0004`
  - `'시험성적서.pdf'` → kind `certificate`, number `''`
  - `'측정 로그 2026-11-01.csv'` → kind `''`, number `''`
  - `folderStage('03_절차서확정')` → 3, `folderStage('기타')` → null, `folderStage('10_x')` → null
- [ ] **Step 2:** `cd dashboard && node --test test/drivesync.test.js` → FAIL
- [ ] **Step 3:** 구현 (종류 단어 목록은 Global Constraints 순서 그대로)
- [ ] **Step 4:** 같은 명령 → PASS
- [ ] **Step 5:** Commit `feat(dashboard): parse document kind and number from Drive file names`

### Task 2: 매칭·적용·알림·사용자 판단

**Files:** Modify `dashboard/logic.js` · Test `dashboard/test/drivesync.test.js`

**Interfaces — Consumes:** `parseDocFileName`, `folderStage`, `NUMBERED_DOCS`, `kindOf`(기존 내부 함수)
**Produces:**
- DriveFile = `{ id, name, url, modified, stage: number|null }`
- `matchDriveFiles(test, files) -> { byDoc: { [docId]: { file, number, extra } }, unmatched: DriveFile[] }`
  순서: ① `test.driveLinks[file.id]` ② 기대 문서번호(`doc.number`, 대소문자·공백 무시)가 파일 이름에 포함 ③ 종류 단어(파일 단계가 null이거나 종류 단계와 같을 때) ④ 같은 단계의 번호 없는 문서 이름(공백 무시)이 파일 이름에 포함 ⑤ ③의 종류가 있으나 단계가 달랐던 파일은 그 종류로 연결 ⑥ 나머지 unmatched (`test.driveIgnored`에 있으면 제외).
- `applyDriveScan(test, files, checkedAt) -> test` — 새 객체. `driveFiles=files`, `driveCheckedAt=checkedAt`. 각 문서: 연결되면 `drive={fileId,name,url,modified,number,stage,extra}`, `url=file.url`, `status='stored'`; 연결이 없으면 `drive` 삭제, `url=''`, 직전에 `drive`가 있었거나 `status==='stored'`였으면 `status='none'`. 직전 `drive.fileId`가 사라진 문서는 `driveLost`에 `{docId,name}`로 기록(이번 확인 기준으로 교체).
- `driveAlerts(test) -> Alert[]` — `{type:'number', docId, expected, actual}` (기대·실제 둘 다 있고 다를 때) · `{type:'folder', docId, fileStage}` (파일 단계가 있고 문서 단계와 다를 때) · `{type:'unmatched', file}` · `{type:'lost', docId, name}`. `driveFiles`가 없으면 `[]`.
- `linkDriveFile(test, fileId, docId) -> test` · `ignoreDriveFile(test, fileId) -> test` · `addDocFromDriveFile(test, fileId, name, stage) -> test` — 셋 다 판단을 저장한 뒤 `applyDriveScan(t, t.driveFiles, t.driveCheckedAt)`로 다시 계산.
- `docNumbers(test)`는 문서마다 `drive.number || number`.
- `normalizeTest`가 `drive`, `driveFiles`, `driveCheckedAt`, `driveLinks`, `driveIgnored`, `driveLost`를 보존(형식이 틀리면 버림).

- [ ] **Step 1: 실패하는 테스트**
  - 기대번호 매칭: 의뢰서 `number:'ABC-1'`, 파일 `'ABC-1 접수자료.pdf'`(stage 1) → request 문서에 연결
  - 종류 매칭 + 실제 번호: 파일 `'ABC-9 시험성적서.pdf'`(stage 8) → certificate, `drive.number==='ABC-9'`, `status==='stored'`, `url===file.url`
  - 최신 파일 선택: 같은 종류 2개 → `modified` 늦은 쪽, `extra===1`
  - 단계 다름: 성적서 파일이 stage 3 → certificate로 연결, `driveAlerts`에 `{type:'folder'}`
  - 번호 다름: 기대 `ABC-1`, 파일 `'ABC-2 시험의뢰서.pdf'` → 연결되고 `{type:'number', expected:'ABC-1', actual:'ABC-2'}`
  - 추가 문서 이름 매칭: stage 5에 `{name:'장비 교정성적서'}` 추가 문서, 파일 `'장비교정성적서.pdf'`(stage 5) → 그 문서
  - unmatched·ignore: 모르는 파일 → `{type:'unmatched'}`; `ignoreDriveFile` 후 사라짐
  - 사라진 파일(Review Focus 4): 연결 후 빈 목록으로 다시 적용 → `drive` 없음, `status==='none'`, `{type:'lost'}`
  - 중복 방지(Review Focus 5): `addDocFromDriveFile(t,'f9','회의록',4)` 후 같은 files로 `applyDriveScan` 두 번 → '회의록' 문서 1개, 그 파일에 연결
  - `linkDriveFile`로 unmatched 파일을 지정 문서에 연결
  - `docNumbers`가 실제 번호 우선, `normalizeTest`가 drive 필드 보존
- [ ] **Step 2:** `node --test test/drivesync.test.js` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** 전체 `node --test` → PASS (기존 테스트 포함)
- [ ] **Step 5:** Commit `feat(dashboard): match Drive files to the checklist and derive document state`

### Task 3: Drive 폴더 읽기

**Files:** Modify `dashboard/logic.js` · Test `dashboard/test/drivesync.test.js`

**Interfaces — Consumes:** `folderStage`, `DRIVE_SERVER`
**Produces:** `readDriveTree(callTool, topId) -> Promise<{ok:true, files: DriveFile[]} | {ok:false, code, message}>`
- 호출: `callTool('Google Drive', 'search_files', { query: "'<topId>' in ancestors and trashed = false", pageSize: 100, excludeContentSnippets: true, pageToken? })`. 결과 `payload.files`(각 `id,title,mimeType,parentId,modifiedTime,viewUrl`), `payload.nextPageToken`. 최대 20페이지.
- 폴더(`application/vnd.google-apps.folder`)로 id→{title,parentId} 지도를 만들고, 파일마다 부모를 따라 올라가 topId 바로 아래 폴더의 `folderStage`를 단계로.

- [ ] **Step 1: 실패하는 테스트** (가짜 callTool)
  - 하위 폴더 `03_절차서확정` 안 파일 → stage 3; 그 안의 하위 폴더 `참고` 안 파일 → stage 3 (Review Focus 2)
  - top 바로 아래 파일 → stage null
  - 첫 페이지 `nextPageToken` 있으면 두 번째 호출에 `pageToken` 전달, 두 페이지 파일 합침 (Review Focus 3)
  - 호출 입력에 `excludeContentSnippets:true`와 `trashed = false` 포함
  - 호출 거부 `{code:'needs_reauth'}` → `{ok:false, code:'needs_reauth'}`
- [ ] **Step 2–4:** FAIL → 구현 → 전체 PASS
- [ ] **Step 5:** Commit `feat(dashboard): read a test's Drive folder tree`

### Task 4: 등록 때 기대 문서번호

**Files:** Modify `dashboard/logic.js`, `dashboard/index.html` · Test `dashboard/test/numbers.test.js`, `dashboard/test/ui.test.js`

**Interfaces — Produces:** `newTest(fields, today)`가 `fields.numbers: {[kind]: string}`를 해당 kind 문서의 `number`에 넣음(trim).

- [ ] **Step 1: 실패하는 테스트**
  - logic: `newTest({numbers:{request:' ABC-1 ', certificate:'ABC-9'}})` → request·certificate 문서 number가 `'ABC-1'`, `'ABC-9'`, 나머지 `''`
  - UI `R1`: 새 시험 등록 → `details.reg-numbers` 펼쳐 `#n-num-request`에 `ABC-1` 입력 후 등록 → 저장된 시험의 request 문서 number `'ABC-1'`
- [ ] **Step 2–4:** FAIL → 구현(등록 폼에 접힌 `<details class="reg-numbers">` "문서번호 (아는 것만)", 입력 6개 `#n-num-<kind>`, 초안 유지) → 전체 PASS
- [ ] **Step 5:** Commit `feat(dashboard): enter known document numbers at registration`

### Task 5: 화면 — Drive 확인, 알림, 상태·링크 변경

**Files:** Modify `dashboard/index.html`, `README.md` · Test `dashboard/test/ui.test.js`

**Interfaces — Consumes:** `parseFolderId`, `readDriveTree`, `applyDriveScan`, `driveAlerts`, `linkDriveFile`, `ignoreDriveFile`, `addDocFromDriveFile`

- [ ] **Step 1: 실패하는 테스트** (ui fake mcp에 `search_files` 응답 추가)
  - `S1`: 문서별 `#d-url-*` 입력이 없다
  - `S2`: Drive 폴더 링크가 있는 시험에서 "Drive 확인" → 파일 `'ABC-9 시험성적서.pdf'`(08 폴더) → 저장된 certificate 문서 `drive.number==='ABC-9'`, 화면 문서 이름이 링크, 상태 칸이 "Drive 보관" 고정 표시(select 없음), "마지막 확인" 문구
  - `S3`: unmatched 파일 알림 `.drive-alerts`에 파일 이름 표시 → "무시" 누르면 사라지고 `driveIgnored`에 저장; 다른 파일 "새 문서로 추가"(이름 입력·단계 선택) → 해당 단계 체크리스트에 생기고 연결됨
  - `S4`: 번호 다름 알림 문구에 기대·실제 번호 둘 다
  - `S5`: 첫 확인 전에는 기존 수동 상태 select(미작성/작성중/Drive 보관), 확인 후 연결 안 된 문서는 미작성/작성중만
- [ ] **Step 2:** FAIL
- [ ] **Step 3:** 구현
  - Drive 상자: "Drive 확인" 버튼(`S.mcp`·`driveUrl` 있을 때, 진행 중 비활성), "마지막 확인: YYYY-MM-DD HH:MM", 오류 문구는 기존 `driveErrorText` 재사용, 알림이 있으면 상자를 펼친 상태로 시작.
  - 알림 목록 `.drive-alerts`: number / folder / lost는 문구만, unmatched는 [새 문서로 추가(이름·단계)] [이 문서에 연결(문서 선택)] [무시].
  - 문서 줄: `#d-url-*` 제거, `drive`가 있으면 상태 대신 `Drive 보관` 칩 + 파일 이름 링크 + (실제 번호가 있으면) `파일 번호 X`; 없으면 select(`driveCheckedAt` 있으면 none/wip만).
  - 매니페스트에 `search_files` 추가. 매뉴얼의 문서 절을 원칙·Drive 확인 사용법으로 갱신. README 팀원 요청문 capabilities 갱신.
- [ ] **Step 4:** 전체 PASS
- [ ] **Step 5:** Commit `feat(dashboard): Drive check button, alerts, read-only document links`

### Task 6: 시험용 페이지로 확인

- [ ] **Step 1:** 시험용 페이지 생성 스크립트(scratchpad): 실제 `index.html` + 메모리 db(가짜 예시 시험 2건, 실제 데이터 없음). 실제 Google Drive 연결은 `search_files`만 선언(폴더 만들기 제외).
- [ ] **Step 2:** 별도 Artifact로 게시(실제 현황판 URL에 게시하지 않음), 사용자에게 시험 폴더 링크를 넣어 "Drive 확인"을 눌러 보도록 안내.
- [ ] **Step 3:** 브랜치 `claude/drive-sync` 푸시.
