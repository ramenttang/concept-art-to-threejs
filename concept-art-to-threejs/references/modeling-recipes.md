# three.js 모델링 레시피

모든 에셋은 `src/lib/kit.js`의 도우미로 만든다. `references/examples/`에 실제로 검사를 통과한 예시 모듈이 있다:

| 파일 | 보여 주는 기법 |
|---|---|
| `house_small.js` | 상자 매싱, 삼각형 `extrude`로 박공지붕, 정면(+Z)에 문·창, variant로 곁채 추가 |
| `tree_round.js` | 테이퍼 줄기 `cyl`, `tube` 가지, `blob` 수관 덩어리, 위쪽만 밝은 잎 재질 |
| `rock_cluster.js` | `scatter`로 배치, 납작한 `blob`, `gradient` 버텍스 컬러(이끼 → 돌) |
| `barrel.js` | 볼록한 `lathe` 프로파일, 고리 테 |
| `fence_segment.js` | 반복 배치용 모듈 한 칸, 약간의 기울기로 손맛 |

예시를 그대로 복사하지 말고, 컨셉 아트의 형태에 맞게 다시 짠다.

## kit.js 요약

단면 연결·굽은 기둥·곡선 배치나 공통 스타일이 필요할 때만 [추가 함수와 예제](forms.md)를 본다.

```js
import { rng, materials, mat, group, part, mesh, box, cyl, sphere, lathe, extrude, tube,
         blob, displace, terrain, gradient, scatter, onBase, finalize, stats, THREE } from '../lib/kit.js';
```

| 함수 | 용도 | 메모 |
|---|---|---|
| `rng(seed)` | `.next() .range(a,b) .int(a,b) .pick(arr) .chance(p) .vary(v, 0.1)` | 유일한 무작위 출처 |
| `materials(style)` | `M(color, opts)` 재질 팩토리. 프로젝트 `flatShading` 적용 | opts: roughness, metalness, emissive, emissiveIntensity, opacity, vertexColors, doubleSided |
| `group(name, t)` / `part(parent, geo, mat, name, t)` | 계층 만들기 | t = `{ pos:[x,y,z], rot:[x,y,z] 라디안, scale }` |
| `box(w,h,d,{r})` | 바닥 y=0 상자, r>0이면 둥근 모서리 | 벽, 판자, 기둥, 상자 |
| `cyl(rTop,rBot,h,seg)` | 바닥 y=0 원기둥/원뿔대 | 줄기, 기둥, 굴뚝, 원뿔 지붕(rTop=0) |
| `lathe([[r,y],…], seg)` | 회전체 | 통, 항아리, 등, 탑 지붕, 버섯 |
| `extrude([[x,y],…], depth, {bevel, holes})` | XY 외곽선을 Z로 밀기 (Z 중심) | 박공지붕, 아치, 간판, 문틀(holes) |
| `tube([[x,y,z],…], r)` | 곡선 관 | 가지, 덩굴, 파이프, 밧줄 |
| `blob(r, {amount, squash, detail, seed})` | 울퉁불퉁한 덩어리 | 바위, 수관, 덤불, 구름 |
| `displace(geo, {amount, freq, mode})` | 노이즈 변형 ('radial' / 'y') | 기존 형태를 손맛 있게 |
| `terrain(w,d,{height,seg})` | 높이맵 바닥 조각 | 언덕, 둔덕 |
| `gradient(geo, from, to, {axis})` | 버텍스 컬러 그라데이션 | 재질은 `M('#ffffff', { vertexColors: true })` |
| `scatter(n, {w,d,minDist,rand})` | 겹치지 않는 [x,z] 점들 | 돌무더기, 풀숲, 꽃 |
| `finalize(root, {merge})` | 피벗을 바닥 중심으로, 같은 재질 데이터 묶기(접합 표면을 새로 만드는 기능은 아님) | 접지형 `build()`의 마무리 |

## 분류별 접근

**건물**: 벽 상자 → 지붕(삼각형 `extrude`를 Y축 90° 회전) → 기단/굴뚝 → 문·창(벽 앞으로 0.03~0.05 m 튀어나온 얇은 상자). 처마는 벽보다 0.3~0.5 m 넓게. 스타일라이즈드면 지붕을 크게, 벽을 살짝 기울여(rot z ±0.03) 손맛을 준다.

**나무**: 아래가 넓은 줄기 프로파일 또는 이어지는 단면으로 첫 분기까지 형태를 잡는다. 둥근 수관은 `blob`을 초안으로 쓰되, 여러 구의 경계가 읽히면 외곽을 손보고 겉면을 이어 만든다. 층진 침엽수의 지붕형 층처럼 실제로 읽히는 단차는 남겨도 된다. 아래에서 잎이나 줄기가 허공에 떠 있지 않은지 확인한다.

**유기적 군체**: 산호 가지는 두께가 이어지는 스윕/블렌딩 표면으로, 해면은 실제 구멍을 남기는 연속형으로 만든다. 기준이 다른 조개 양쪽 껍데기와 그 안의 진주는 따로 모델링하되 접점은 맞춘다. 그룹으로 묶거나 병합만 한 결과를 접합 검수 통과로 취급하지 않는다.

**바위**: `blob` + `squash`로 납작하게 + flat shading. 큰 것 하나에 작은 것 2~4개를 붙인다. 아래쪽을 이끼색으로 `gradient`.

**소품(통·상자·수레·간판)**: `lathe` 또는 `box({ r })`. 테두리(테, 모서리 보강재)를 다른 재질로 넣으면 바로 읽힌다.

**울타리·난간·다리·성벽**: 한 칸만 에셋으로 만들고 scene.json에서 반복 배치. 칸마다 seed를 달리해 조금씩 기울인다.

**지형**: `terrain`. 길은 지형 위에 살짝 띄운 납작한 `extrude` 띠, 또는 지형 버텍스 컬러로.

**물**: 반투명 평면 `M('#4a8fb5', { opacity: 0.8, roughness: 0.1 })`. 파도가 필요하면 `displace(mode:'y')` 작게.

**빛나는 것(등불, 창 불빛, 수정)**: `emissive`를 같은 색으로, `emissiveIntensity` 1.5~3. 실제 조명(PointLight)은 GLB 호환을 위해 에셋 안에 넣지 않는다.

## 스타일 맞추기

| 컨셉 아트 | 설정 |
|---|---|
| 로우폴리, 면이 보임 | `style.flatShading: true`, 세그먼트 적게 (cyl 6~8, blob detail 0~1) |
| 스타일라이즈드, 부드러운 면 | flatShading false, `box({ r: 0.03~0.1 })`, 세그먼트 12~16, blob detail 2 |
| 사실적 비율, 디테일 많음 | 세그먼트 늘리고 파트를 잘게. 그래도 텍스처는 쓰지 않는다 (색 면 + 형태로 표현) |
| 수채화/페인터리 | 버텍스 컬러 `gradient`로 위아래 명도 변화, roughness 1 |
| 툰/셀 | flatShading false, 단순한 형태, 채도 높은 색. (툰 셰이딩은 뷰어 렌더링 문제라 에셋에는 넣지 않음) |

## 하지 말 것

- `Math.random()`, `Date.now()` → 결정성이 깨진다.
- `CanvasTexture`, `TextureLoader`, `document` → Node 검사·내보내기가 깨진다.
- `MeshToonMaterial`, `MeshLambertMaterial`, 셰이더 재질 → glTF로 제대로 안 나간다.
- 한 에셋에 PointLight/카메라 넣기.
- 컨셉 아트에 없는 디테일 추가하기.
- 예산을 크게 넘기는 세그먼트 (구 64×64 같은 것).
