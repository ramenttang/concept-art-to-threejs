# 단면, 곡선과 공통 스타일

`../lib/kit.js`에서 필요한 함수만 가져온다. 단위는 m, +Y가 위다. 기본 도형에는 기존 `box`, `cyl`, `tube`를 그대로 써도 된다.

```js
import { modeling, part, group, finalize, taperedBox, irregularPrism, loft,
  roundedBox, vertexNoise, sweep, bentCylinder, arrayAlongCurve } from '../lib/kit.js';

export const styleControls = { bevelRatio: 0, exaggeration: 1 };

export function build({ style, palette }) {
  const { M, box, exaggeration } = modeling(style);
  const root = group('rail');
  const wood = M(palette.wood ?? '#855439');
  const path = [[0, 0, 0], [1, 0, 2], [1, 0, 4]];
  for (const t of arrayAlongCurve(path, 5)) {
    part(root, box(0.14, exaggeration, 0.14), wood, 'post', t);
  }
  part(root, bentCylinder(path, 0.06, { radial: 8, seg: 16 }), wood, 'rail', { pos: [0, exaggeration, 0] });
  return finalize(root);
}
```

- `arrayAlongCurve(path, n)`: 호 길이 기준으로 양 끝 포함, 하나면 중점. 로컬 +Z를 수평 진행 방향으로 돌리는 `{pos,rot}` 배열이다. 면적 배치는 `scatter(n,{rand:rng(seed)})`를 쓴다.
- `roundedBox(1, 2, 1, {radius:0.1})`: `box`의 반경을 m로 지정한다. `vertexNoise(geo, {seed, amount:0.02})`는 `displace`처럼 원본을 바꾼다.
- `taperedBox(2,3,2,{topScale:0.7,offset:[0.1,0]})`: 바닥에서 위로 좁아지는 기둥. 임의의 XZ 단면은 `irregularPrism([[-1,-1],[1,-1],[0.8,1],[-1,0.6]], 2)`.
- `loft([{y:0,points:base},{y:1,points:rim}])`: 높이 순으로 XZ 단면을 연결한다. 각 단면은 같은 수의 꼭짓점, 같은 시작 모서리와 회전 방향을 써야 한다.
- `sweep(path, [[-0.1,-0.04],[0.1,-0.04],[0,0.1]], {endScale:0.8})`: 열린 곡선을 따라 단면을 늘인다. 원형은 `bentCylinder(path,radius,{endScale:0.6})`. 단면에 첫 점을 반복하지 않는다. 기본은 뚜껑 포함, 평면 법선. 구부러진 부분의 자기 교차는 따로 확인한다.

## assets.json의 선택 필드

```json
{
  "style": {
    "geometry": { "bevelRatio": 0.05, "radialSegments": 10, "exaggeration": 1.1 },
    "material": { "roughness": 0.85, "metalness": 0, "flatShading": false }
  }
}
```

`modeling(style)`의 `box`는 최단 변 × bevelRatio(0~0.5), `cyl`은 radialSegments(3~128)를 기본값으로 쓴다. 직접 준 반경이나 분할 수가 우선한다. exaggeration은 양수이며 강조할 비례에만 곱한다. `styleControls`에는 실제 사용하는 형태 값과 기본값만 노출한다. `M`은 `materials(style)`과 같다. 재질별 옵션 > style.material > 기존 style.flatShading 순으로 적용한다. roughness와 metalness는 0~1이다. 형태와 재질 설정은 팔레트를 변경하지 않는다.
