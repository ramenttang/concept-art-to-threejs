# 스모크 테스트

Node.js 20 이상 및 npm 레지스트리 접근(또는 로컬 npm 캐시)이 필요합니다. 브라우저 테스트만 Chrome/Edge 또는 `BROWSER_PATH`로 지정한 호환 Chromium이 필요합니다.

```sh
node tests/smoke.mjs
BROWSER_PATH=/path/to/chromium node tests/smoke.mjs --browser
```

Windows PowerShell에서는 두 번째 명령 전에 `$env:BROWSER_PATH = "C:\path\to\chrome.exe"`처럼 설정합니다. 임시 폴더의 모의 Codex·Claude 설치, 덮어쓰기 방지, 템플릿 초기화, 예제 5종, 기본형·변형·조립 GLB 로드, 장면 JSON 누락/손상 구분, 색·정점·변환 재현성 및 변형 예산·크기 회귀를 확인합니다. `--browser`는 추가로 화면 전환과 독립 검수·원화 비교 스크린샷을 실행합니다. 실제 사용자 환경의 Codex/Claude 앱을 실행하거나 스킬을 등록하지 않습니다. 이 테스트에 실제 사용자 원화를 넣지 않습니다.

단면·곡선 도형은 닫힌 모서리와 부피, 스타일은 병합해서 내보낸 GLB 재질까지 확인합니다.

`--browser`는 Review를 누르기 전 모듈 미로드, 씬 선택과 seed, 핀·슬라이더 비교, 지점과 메모 JSON, GLB에서 비교용 표시 제외, 좁은 화면과 기본 뷰어 복귀도 검사합니다.

기본 실행에는 씬 필드와 변형 범위, seed를 생략하거나 0으로 지정한 GLB의 실제 너비, 선택적 공간 경고, 파일명 충돌과 빌드 실패 시 기존 출력 보존 검사도 포함됩니다.
