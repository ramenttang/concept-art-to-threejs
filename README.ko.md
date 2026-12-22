# Concept Art to Three.js · 배경 원화에서 3D 에셋까지

[English](README.md) · [스킬 본문](concept-art-to-threejs/SKILL.md) · [변경 이력](CHANGELOG.md)

배경 원화 한 장으로 **다시 꺼내 쓸 수 있는 Three.js 모델과 GLB**를 만듭니다. 씬에 배치하기 전에 에셋을 하나씩 검수하고, 조립이 끝나면 실제 플레이 시야와 원화를 확인합니다.

![사물의 정체를 먼저 분석한 후 단독 형태를 검수하고 장면과 GLB를 만드는 흐름](docs/workflow.svg)

**Three.js r188** · **Node.js 20 이상** · **편집 가능한 소스 + 단품·조립 GLB**

[MIT 라이선스](LICENSE) · Copyright © 2026 ramenttang · [외부 자료 고지](THIRD_PARTY_NOTICES.md)

## 바로 쓰기

1. Codex에서 `$concept-art-to-threejs`, Claude Code에서 `/concept-art-to-threejs`를 호출합니다.
2. PNG/JPEG 원화와 원하는 형태 방향, 유지할 버전의 색감, 비워둘 플레이 공간을 같이 알려주세요.
3. 새 스타일이라면 대표 모델 한 종을 먼저 봅니다. 이미 승인한 샘플이 있으면 그 기준으로 확장합니다.

> **예시:** “이 길의 가로등부터 한 종만 만들어줘. 둥근 큰 면은 살리되 지지대와 유리 등갓이 뚜렷했으면 좋겠어. 원화 색감은 그대로, 플레이 거리와 확대 및 네 방향을 먼저 보여줘. 승인 후 주변 모델을 만들고 길은 비워줘.”

[샘플 승인·형태 수정·한 에셋 원복 프롬프트](concept-art-to-threejs/references/prompt-examples.md)

## 설치

**Node.js 20 이상**, npm 의존성을 받을 연결 또는 준비된 npm 캐시가 필요합니다. 이미지 캡처에는 WebGL을 지원하는 Chrome/Edge가 필요합니다. Chromium은 `BROWSER_PATH`에 실행 파일 경로를 지정할 수 있습니다.

저장소를 복제하거나 [ZIP 파일](https://github.com/ramenttang/concept-art-to-threejs/archive/refs/heads/main.zip)을 받아 압축을 푸세요. 최상위 폴더에서 원하는 환경에 맞는 명령 하나를 실행하세요.

```sh
node concept-art-to-threejs/scripts/install.mjs --target codex
# 또는
node concept-art-to-threejs/scripts/install.mjs --target claude
# 프로젝트 전용 예시
node concept-art-to-threejs/scripts/install.mjs --target codex --project "/path/to/project"
```

Codex는 `~/.agents/skills/`, Claude Code는 `~/.claude/skills/`를 사용합니다. 프로젝트 전용 설치는 그 프로젝트의 `.agents/skills/` 또는 `.claude/skills/`를 사용합니다. 같은 이름이 있으면 설치가 멈추며 **기존 파일을 삭제하거나 덮어쓰지 않아요.** 수동으로 설치할 때는 내부 `concept-art-to-threejs/` 폴더만 복사하세요. 참고 문서 5개는 따로 설치하지 않습니다.

초기 템플릿만 필요하면:

```sh
node concept-art-to-threejs/scripts/init_project.mjs my-scene --image ./concept.png
cd my-scene
npm ci --ignore-scripts
node tools/serve.mjs
```

생성 직후에는 빈 목록입니다. `src/assets/`, `assets.json`, `scene.json`을 채운 뒤 검수와 출력을 진행합니다. 바로 써볼 수 있는 [자체 예제 모듈 5종](concept-art-to-threejs/references/examples)이 들어 있어요.

## 결과물과 검수

| 결과물 | 확인할 것 |
|---|---|
| `src/assets/`, `assets.json`, `scene.json` | 재사용 가능한 모델 소스와 크기·피벗·장면 배치 |
| `shots/inspect/` | 단독 사선·측면·아래·뒤. 수정 작업은 같은 카메라·스케일·중립 재질에서 실제 형태 차이를 비교 |
| `shots/scene_overlay.png` | 접지와 플레이 여백 검수 뒤 원화 구도와 색감을 비교 |
| `exports/` | 기본·변형 단품과 조립 GLB |

```sh
node tools/check.mjs
node tools/shots.mjs --inspect --id <asset_id>
node tools/shots.mjs --scene
node tools/export_glb.mjs --scene --variants
```

형태만 바꾸면 원화나 승인판의 색을 유지합니다. 플레이 크기에서 읽히는 비례·실루엣과 사물 고유의 구조를 같이 확인하고, 바닥 연결형처럼 변경하지 않은 에셋은 이유를 적습니다. 검사기가 에셋 계약·크기·피벗·삼각형 예산·결정성을 확인하지만, 미술 판단이나 전체 무교차를 자동으로 보장하진 않아요. [상세 검수 기준](concept-art-to-threejs/references/review-checklist.md)

## 선택 기능: 로컬 검수

뷰어 없이도 기존 CLI를 쓸 수 있습니다. `node tools/check.mjs --brief`는 요약과 문제만, `--spatial`은 경계 상자 겹침·지정한 지면과의 높이 차이·비워 둘 영역을 추가로 확인합니다. 실제 메시 충돌 판정은 아닙니다. [장면 설정](concept-art-to-threejs/references/manifest-schema.md)

기존 장면의 변형 모양을 유지하려면 생략했던 seed를 `1`로 명시하세요. 새 기본값은 단독 검수와 같은 `variant + 1`입니다. `scene`과 자동 생성되는 변형 이름은 내보내기용으로 비워 두세요.

직접 보려면 `node tools/serve.mjs`로 뷰어를 열고 **Review**를 누르세요. 씬에서 모델을 선택하고 **Pin current**로 고정한 다음, 스타일을 조절하거나 코드 수정 후 **Rebuild**로 비교합니다. 모델에서 지점을 찍고 의견을 `review.json`으로 내려받아 필요한 경우에만 에이전트에게 전달하세요. 미리보기는 현재 GLB 다운로드에 반영되지만 소스 파일을 수정하거나 AI를 호출하지 않습니다.

[추가 모델링 함수](concept-art-to-threejs/references/forms.md) · [검수와 피드백](concept-art-to-threejs/references/review.md)

## 범위와 출처

캐릭터·리깅·기존 GLB 직접 편집·FBX 변환·게임 엔진 통합용은 아닙니다. 원화는 생성 프로젝트에서 기본 Git 제외 대상이고, 뷰어는 공개 서버가 아닙니다. 뷰어 조명과 효과는 GLB에서 똑같이 보장되지 않으므로 사용할 엔진에서 따로 확인하세요.

[단계별 Three.js 참고표](concept-art-to-threejs/references/threejs-reference-map.md)의 5개 문서는 **CloudAI-X**의 MIT 문서를 `208aaaf983468db1eb9d110ad3cb53afbd0039eb`에 고정해 함께 넣었습니다. [외부 자료 고지](THIRD_PARTY_NOTICES.md) · [스모크 테스트](tests/README.md)
