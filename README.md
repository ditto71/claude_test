# 시험검증 현황판

5G·AI-RAN·6G 등 통신 R&D 결과물의 시험검증 의뢰를 9단계로 관리하는 대시보드입니다.
claude.ai의 Artifact(웹 페이지)로 동작하고, 데이터는 페이지에 딸린 저장소에 보관됩니다.

- 보고: 진행 중·지연·이번 달 성적서 발행 건수, 지연 시험, 과제별/사업별 진행현황, 완료된 시험, 사업별 실적 (시험을 누르면 팝업에서 바로 수정)
- 작업(작업함 + 시험 상세 타임라인): 등록, 단계 진행/되돌리기, 관문 목표일, 단계별 문서 체크리스트(구글 드라이브 링크), Drive 폴더 자동 생성·Drive 확인(파일 이름으로 문서 자동 연결, Google Drive 커넥터 필요), 의뢰서·절차서·계획승인기안문·결과서·성적서·성적서발행공문 문서번호(공통 엑셀에서 받은 번호 기록), 번호·시험명 검색
- 매뉴얼(설정에서 열기): 화면별 사용법, 지연 판정 규칙, 문서번호, 백업 방법, 자주 묻는 질문
- 설정: 사업(실적 사업) 목록과 코드, 시험관리 번호 형식(의뢰기관명·시험명 포함 여부 선택), 데이터 내보내기(엑셀용 CSV, 전체 백업 JSON)와 백업 가져오기

9단계: 시험의뢰 접수 → 시험절차서 개발 → 시험절차서 확정 → 시험계획 승인 → 시험수행 → 시험결과서 검토 → 시험결과서 확정 → 시험성적서 발행 → 시험결과물 정리

## 내 현황판 만들기 (팀원용)

각자 자기 계정에 자기 현황판을 만듭니다. 데이터는 사람마다 따로 저장되고 서로 보이지 않습니다.

1. [claude.ai/code](https://claude.ai/code)에서 새 세션을 열고 저장소로 `ditto71/claude_test`를 선택합니다.
   - GitHub 연결을 요청하면 연결합니다. 공개 저장소라 따로 권한을 받을 필요는 없습니다.
2. 아래 문장을 그대로 붙여넣어 보냅니다. 사업 목록은 자기 사업에 맞게 고칩니다.

   ```
   dashboard/index.html 을 새 Artifact로 게시해줘.
   - files: {"logic.js": "dashboard/logic.js"}
   - capabilities: {"db": {"rules": [{"path": "tests", "read": "view", "write": "admin"}, {"path": "settings", "read": "view", "write": "admin"}]}, "user": {}, "downloads": true, "mcp": {"servers": [{"server": "Google Drive", "tools": ["create_file", "search_files"]}]}}
   - icon: checklist
   게시가 끝나면 그 Artifact 저장소의 settings/main 문서에 아래 사업 목록을 넣어줘.
   idFormat은 ["year","businessCode","requester","testName"]로 해줘.
   - KOREN R&D 사업 / RNDT
   - 6G시험검증사업 / 6GVT
   ```

3. 게시된 링크를 즐겨찾기에 넣어 둡니다. 같은 claude.ai 계정으로 로그인하면 어느 PC에서든 같은 데이터가 보입니다.

### 알아둘 점

- 새로 만든 현황판은 비공개입니다. 상급자에게 보여주려면 페이지의 Share 메뉴에서 보기 권한으로 공유합니다.
- 페이지 제목을 바꾸려면 `dashboard/index.html` 맨 위의 `<title>`을 고치거나 Claude에게 요청합니다.
- 문서 파일은 현황판에 저장되지 않습니다. 구글 드라이브에 두고 링크만 기록합니다.

## 개발

- `dashboard/logic.js`: 단계·지연·집계 등 계산 로직(브라우저와 Node 겸용)
- `dashboard/index.html`: 화면
- 테스트: `cd dashboard && node --test` (화면 테스트는 Playwright가 있을 때만 실행)
- 설계: `docs/superpowers/specs/2026-11-28-test-dashboard-design.md`

## 로컬에서 쓰기 (설치 없음)

`local/test-dashboard-local.html` 파일을 내려받아 크롬·엣지에서 열면 됩니다.

- 데이터는 그 PC의 그 브라우저에만 저장됩니다. 다른 PC로 옮기거나 보관하려면 설정 → 전체 백업(JSON) 저장 / 백업에서 가져오기를 씁니다.
- 구글 드라이브 연결(Drive 확인, 폴더 만들기)은 로컬판에 없습니다. 문서 상태는 직접 고릅니다.
- 파일 위치를 옮기거나 이름을 바꾸면 브라우저에 따라 저장된 데이터가 보이지 않을 수 있으니, 옮기기 전에 백업합니다.
- 다시 만들기: `node dashboard/build-local.js`
