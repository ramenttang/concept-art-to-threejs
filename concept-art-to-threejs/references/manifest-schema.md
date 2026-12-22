# assets.json / scene.json 스키마

## assets.json

```json
{
  "project": "harbor_village",
  "reference": "reference/concept.png",
  "units": "meters",
  "style": {
    "look": "stylized low-poly, saturated, chunky silhouettes",
    "flatShading": true,
    "notes": "edges slightly bevelled on wood; stone is lumpy"
  },
  "palette": {
    "wood": "#8a5a3b",
    "woodDark": "#5c3a26",
    "stone": "#9a958c",
    "roofRed": "#b5483a",
    "leaf": "#5f9a4a",
    "metal": "#3a3d44",
    "glow": "#ffcf73"
  },
  "lighting": {
    "background": "#9fc3e6",
    "sky": "#d6e8ff",
    "ground": "#6b5a45",
    "hemiIntensity": 1.1,
    "sun": { "color": "#ffe6c2", "intensity": 2.8, "dir": [-0.6, 1.0, 0.5] },
    "fog": { "color": "#b9d2ea", "near": 25, "far": 120 }
  },
  "assets": [
    {
      "id": "house_small",
      "name": "작은 목조 주택",
      "category": "building",
      "dims": [5, 6.5, 4.5],
      "triBudget": 4000,
      "variants": 2,
      "priority": 1,
      "colors": { "wall": "#e8d9b8", "trim": "#5c3a26" },
      "parts": ["stone base", "plaster walls", "timber frame", "steep roof", "chimney", "door", "2 windows"],
      "identity": {
        "kind": "건물",
        "subtype": "작은 박공지붕 목조 주택",
        "role": "독립 배치하는 배경 건물",
        "observed": ["정면 문과 목재 프레임", "가파른 박공지붕"],
        "cues": ["지붕이 벽으로 이어짐", "문과 바닥의 높이 관계"],
        "inferred": ["가려진 뒤쪽에도 지붕 경사와 벽체가 연속된다"],
        "styleIntent": ["원화의 과장된 지붕 높이", "둥근 나무 모서리"],
        "confidence": "medium",
        "checks": ["측면·뒤에서 지붕과 벽이 이어지고 앞면만 붙인 구조가 아닌지 확인"]
      },
      "region": [0.05, 0.30, 0.38, 0.82],
      "notes": "roof overhang ~0.4 m, leans slightly; variant 1 has a side shed"
    }
  ]
}
```

| 필드 | 필수 | 설명 |
|---|---|---|
| `id` | O | lower_snake_case. 파일 `src/assets/<id>.js`와 같아야 한다 |
| `name` | | 사람이 읽는 이름 (한국어 가능) |
| `category` | | building, prop, vegetation, rock, terrain, structure, vehicle, water, light … |
| `dims` | O | [폭 x, 높이 y, 깊이 z] m. check.mjs가 ±20% 경고, ±50% 실패 |
| `triBudget` | O | 삼각형 예산. 초과는 경고, 10% 초과는 실패. 소품 300~2,000 / 나무 1,000~5,000 / 건물 2,000~10,000 / 지형 2,000~20,000 |
| `variants` | | 기본 1. `build({ variant })`가 0..n-1을 처리해야 한다. 각 variant에 크기·피벗·예산 등 동일한 검사 적용 |
| `colors` | | 이 에셋 전용 색. `palette`와 합쳐져 `build({ palette })`로 들어온다 (에셋 값 우선) |
| `parts` | | 만들 파트 목록 (계획용) |
| `region` | | 컨셉 아트에서의 위치 x0,y0,x1,y1 (0~1) |
| `module` | | 기본 `src/assets/<id>.js`가 아닐 때만 |
| `pivotMinY` | | 실제 부착/부유 피벗 기준의 설계상 아랫면 Y(m). 기본은 0. 지정할 때 부착 이유와 접점을 `notes`에 남긴다. 파묻힘·본체 부유 면제 옵션이 아니다. |
| `notes` | | 형태 특징, 실제 접점과 의도적인 겹침 등 |
| `identity` | 호환상 선택 | 새 작업에서 에셋별 구조 계획을 기록하는 메타데이터. 오래된 프로젝트에는 없어도 되며, 스크립트는 읽지 않는다. |

`analysis.md`의 [식별 계획](analysis-guide.md#에셋-식별과-구조-정의)을 검수에 필요한 만큼만 옮긴다. `kind`·`subtype`·`role`은 문자열, `observed`·`cues`·`inferred`·`styleIntent`·`checks`는 문자열 배열이다. `confidence`는 `high` / `medium` / `low` 중 하나를 쓴다. 가정이 낮은 확신으로 타입이나 기능을 바꾸는 경우에만 `alternatives`(문자열 배열) 또는 `openQuestion`(문자열)을 추가한다. 식별은 문서/눈으로 수행하고, `check.mjs` 통과는 이 필드를 확인했다는 뜻이 아니다.

## scene.json

파일이 없으면 빈 장면으로 시작한다. 파일이 있지만 JSON이 깨졌거나 장면 구조가 잘못됐으면 오류로 표시한다.

```json
{
  "camera": { "pos": [0, 1.6, 14], "target": [0, 2.2, 0], "fov": 42 },
  "ground": { "size": 120, "color": "#7a8a55" },
  "instances": [
    { "asset": "house_small", "pos": [-4.5, 0, -2], "rotY": 20, "scale": 1, "seed": 1, "variant": 0 },
    { "asset": "house_small", "pos": [6, 0, -9], "rotY": -15, "seed": 2, "variant": 1 },
    { "asset": "tree_round", "pos": [2.5, 0, -5], "seed": 3 },
    { "asset": "fence_segment", "pos": [-1, 0, 3], "rotY": 90 },
    { "asset": "fence_segment", "pos": [-1, 0, 5], "rotY": 90 }
  ]
}
```

- `pos`: m. 지형 에셋이 있으면 그 높이에 맞게 y를 올린다.
- `rotY`: 도(degree). `scale`: 숫자 또는 [x,y,z].
- `variant`: 0부터 `variants - 1`까지의 정수. `seed`는 안전한 정수(0 포함), 생략하면 단독 검수처럼 `variant + 1`이다. 기존 장면에서 seed를 생략한 변형의 예전 모양을 유지하려면 `"seed": 1`을 명시한다.
- `scale`의 각 성분은 0이 아닌 유한수, `camera.fov`는 0도 초과 180도 미만. 카메라와 목표점은 달라야 한다.
- 선택 검사: `node tools/check.mjs --spatial`은 월드 축 기준 경계 상자의 겹침을 경고한다. 인스턴스에 `"groundY": 0`을 주면 바닥 높이 차이도 확인한다. 의도적으로 겹치는 지형 등은 `"skipSpatial": true`로 제외한다. 장면 최상위의 `"keepClear": [{"min":[-1,0,-5],"max":[1,2,5]}]`는 비워 둘 영역(m)이다. 실제 메시 충돌이나 길찾기 판정은 아니다.
- 출력 파일 충돌을 막기 위해 `scene`과 기존 변형 이름(예: `tree_v1`)은 에셋 ID로 쓰지 않는다. `--scene`으로 내보내려면 인스턴스가 하나 이상 필요하다.
- `ground`: 지형 에셋을 따로 만들었으면 생략(null)하거나 지형 아래에 숨긴다.
- 카메라 맞추는 법은 `analysis-guide.md`의 "카메라 맞추기".
