// viewer.js - gallery / single-asset / scene viewer with reference overlay and GLB export.
// URL params: view=gallery|asset|scene  id=<assetId>  cam=3q|front|side|top|bottom|back  overlay=0..1
//             variants=1  human=0  shot=1 (hide UI, set window.__ready when rendered)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { stats } from './lib/kit.js';
import { parseScene, buildOptions, place, requireVisibleMesh } from './lib/scene-definition.js';

const params = new URLSearchParams(location.search);
const SHOT = params.has('shot');
const INSPECT = SHOT && params.get('inspect') === '1' && params.get('view') === 'asset';
const inspectVariant = Number(params.get('variant') ?? 0);
const savedFrame = params.get('frame')?.split(',').map(Number);
const inspectFrame = savedFrame?.length === 4 && savedFrame.every(Number.isFinite) && savedFrame[3] > 0 ? savedFrame : null;
if (SHOT) document.body.classList.add('shot');
const $ = (id) => document.getElementById(id);
const errors = [];
let reloadError = '';
window.__errors = errors;
window.__ready = false;

const state = {
  mode: params.get('view') || 'gallery',
  id: params.get('id'),
  cam: params.get('cam') || '3q',
  overlay: parseFloat(params.get('overlay') ?? '0'),
  human: params.get('human') !== '0',
  variants: params.get('variants') === '1',
  bbox: false, wire: false,
  stamp: Date.now(),
};

// ------------------------------------------------------------ three setup
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(SHOT ? 1 : Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 2000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = !SHOT;
const content = new THREE.Group();
const helpers = new THREE.Group();
scene.add(content, helpers);

let manifest, sceneDef, refAspect = null;
let review;
let current = null; // object exported by "GLB (current)"

async function loadJSON(path, { missing, parse = JSON.parse } = {}) {
  const r = await fetch(`${path}?t=${Date.now()}`);
  if (r.status === 404 && missing !== undefined) return missing;
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  const text = (await r.text()).replace(/^\uFEFF/, '');
  try { return parse(text); } catch (e) { throw new Error(`${path}: ${e.message}`); }
}
const loadSceneDefinition = (data) => loadJSON('scene.json', { missing: { instances: [] }, parse: (text) => parseScene(text, data) });

function setupLights() {
  if (INSPECT) {
    scene.background = new THREE.Color('#e6e9ee');
    scene.fog = null;
    scene.children.filter((o) => o.isLight).forEach((o) => scene.remove(o));
    scene.add(new THREE.HemisphereLight('#fbfcff', '#b1b6be', 1.65));
    const key = new THREE.DirectionalLight('#fff8ee', 2.0);
    key.position.set(-3, 6, 5);
    const rim = new THREE.DirectionalLight('#edf5ff', 1.0);
    rim.position.set(4, 4, -4);
    scene.add(key, rim);
    return;
  }
  const L = manifest.lighting || {};
  scene.background = new THREE.Color(L.background ?? '#a9c6e8');
  scene.fog = L.fog ? new THREE.Fog(L.fog.color ?? L.background, L.fog.near ?? 30, L.fog.far ?? 150) : null;
  scene.children.filter((o) => o.isLight).forEach((o) => scene.remove(o));
  scene.add(new THREE.HemisphereLight(L.sky ?? '#dbe8ff', L.ground ?? '#5b4a3a', L.hemiIntensity ?? 1.1));
  const s = L.sun || {};
  const sun = new THREE.DirectionalLight(s.color ?? '#fff1d6', s.intensity ?? 2.6);
  sun.position.fromArray(s.dir ?? [0.6, 1, 0.4]).normalize().multiplyScalar(60);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
}

// ------------------------------------------------------------ asset loading
const assetById = (id) => manifest.assets.find((a) => a.id === id);
const paletteFor = (a) => ({ ...(manifest.palette || {}), ...(a.colors || {}) });
async function buildAsset(asset, options = {}, style = manifest.style || {}) {
  try {
    const { seed, variant } = buildOptions(asset, options);
    const path = asset.module || `src/assets/${asset.id}.js`;
    const mod = await import(new URL(`../${path}`, import.meta.url).href + `?v=${state.stamp}`);
    if (typeof mod.build !== 'function') throw new Error('module has no build() export');
    const obj = await mod.build({ seed, variant, palette: paletteFor(asset), style, asset });
    if (!obj?.isObject3D) throw new Error('build() did not return an Object3D');
    requireVisibleMesh(obj, asset.id);
    obj.name ||= asset.id;
    obj.userData.assetId = asset.id;
    review?.register(obj, mod.styleControls);
    return obj;
  } catch (e) {
    errors.push(`${asset.id}: ${e.message}`);
    console.error(e);
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xff00ff, wireframe: true }));
    m.position.y = 0.5;
    const g = new THREE.Group(); g.name = `${asset.id}_ERROR`; g.add(m);
    return g;
  }
}

// ------------------------------------------------------------ helpers
function resetView() {
  // Live sliders can replace many meshes. Release old GPU buffers, not shared kit materials.
  content.traverse((o) => o.geometry?.dispose());
  helpers.traverse((o) => {
    o.geometry?.dispose();
    for (const mat of [].concat(o.material ?? [])) mat.dispose();
  });
  content.clear();
  helpers.clear();
  // Gallery and variant view offset the shared parent to center their row.
  // Scene instances are already in world coordinates from scene.json.
  content.position.set(0, 0, 0);
  content.quaternion.identity();
  content.scale.set(1, 1, 1);
}
function addGround(size = 60, color = '#7d7f84', grid = true) {
  const ground = new THREE.Mesh(new THREE.CircleGeometry(size / 2, 64), new THREE.MeshStandardMaterial({ color, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.name = '__ground';
  helpers.add(ground);
  if (grid) {
    const gs = Math.max(2, Math.round(size * 0.6)); // square grid stays inside the round ground
    const gh = new THREE.GridHelper(gs, gs, 0x444444, 0x555555);
    gh.position.y = 0.002;
    gh.material.transparent = true; gh.material.opacity = 0.35;
    helpers.add(gh);
  }
}
function addHuman(x) {
  const h = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.26, 4, 12), new THREE.MeshStandardMaterial({ color: '#c9c9c9', roughness: 0.9 }));
  h.position.set(x, 0.85, 0); // 1.7 m tall
  h.castShadow = true;
  h.name = '__human';
  helpers.add(h);
}
function frame(obj, view = state.cam) {
  const bb = new THREE.Box3().setFromObject(obj);
  if (bb.isEmpty()) return;
  const size = bb.getSize(new THREE.Vector3()), center = bb.getCenter(new THREE.Vector3());
  let radius = size.length() / 2;
  if (INSPECT && inspectFrame) {
    center.fromArray(inspectFrame);
    radius = inspectFrame[3];
  }
  const dirs = { '3q': [1, 0.55, 1], front: [0, 0.18, 1], back: [0, INSPECT ? 0 : 0.18, -1], side: [1, INSPECT ? 0 : 0.18, 0], top: [0, 1, 0.0001], bottom: [0.38, -1, 0.52] };
  const dir = new THREE.Vector3(...(dirs[view] || dirs['3q'])).normalize();
  camera.fov = 35;
  const halfAngle = THREE.MathUtils.degToRad(camera.fov / 2);
  const fitAngle = (INSPECT || review?.active) ? Math.min(halfAngle, Math.atan(Math.tan(halfAngle) * camera.aspect)) : halfAngle;
  const dist = (radius / Math.sin(fitAngle)) * 1.05;
  camera.position.copy(center).addScaledVector(dir, dist);
  camera.near = dist / 100; camera.far = dist * 20;
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
}
function applyViewOptions() {
  content.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) m.wireframe = !review?.active && state.wire; });
  helpers.children.filter((o) => o.name === '__bbox').forEach((o) => helpers.remove(o));
  if (state.bbox && !review?.active) content.children.forEach((c) => { const b = new THREE.BoxHelper(c, 0xffd43b); b.name = '__bbox'; helpers.add(b); });
}
function fmt(n) { return Number(n).toFixed(2); }
function describe(asset, obj) {
  const s = stats(obj);
  const lines = [
    `${asset.id}  (${asset.category ?? '-'})`,
    `size  ${s.size.map(fmt).join(' x ')} m`,
    asset.dims ? `plan  ${asset.dims.map(fmt).join(' x ')} m` : null,
    `tris  ${s.triangles}${asset.triBudget ? ' / ' + asset.triBudget : ''}`,
    `meshes ${s.meshes}  materials ${s.materials}`,
    `min.y ${fmt(s.min[1])}`,
  ];
  return lines.filter(Boolean).join('\n');
}

// ------------------------------------------------------------ modes
async function showGallery() {
  resetView();
  addGround(200);
  let x = 0;
  const infos = [];
  for (const a of manifest.assets) {
    const obj = await buildAsset(a);
    const s = stats(obj);
    const w = Math.max(s.size[0], 0.5);
    obj.position.x = x + w / 2;
    x += w + Math.max(0.6, w * 0.25);
    content.add(obj);
    infos.push(`${a.id.padEnd(18)} ${String(s.triangles).padStart(6)} tris`);
  }
  if (!manifest.assets.length) infos.push('assets.json has no assets yet');
  content.position.x = -x / 2;
  if (state.human && manifest.assets.length) addHuman(-x / 2 - 0.8);
  current = content;
  $('info').textContent = infos.join('\n');
  frame(content, state.cam === '3q' ? 'front' : state.cam);
}

async function showAsset(id, keepCamera) {
  const a = assetById(id);
  if (!a) {
    errors.push(`unknown asset id: ${id}`);
    state.mode = 'gallery';
    return showGallery();
  }
  resetView();
  if (INSPECT) {
    if (!Number.isSafeInteger(inspectVariant) || inspectVariant < 0 || inspectVariant >= (a.variants ?? 1)) {
      errors.push(`invalid variant ${inspectVariant} for ${a.id}`);
      return;
    }
    const obj = await buildAsset(a, { variant: inspectVariant });
    content.add(obj);
    current = obj;
    $('info').textContent = describe(a, obj);
    frame(content);
    return;
  }
  if (review?.active) {
    addGround(60, '#7d7f84', false);
    current = await buildAsset(a, review.options, review.style());
    content.add(current);
    if (!keepCamera) frame(content);
    return;
  }
  addGround(60);
  const count = state.variants ? Math.max(1, a.variants ?? 1) : 1;
  let x = 0, first = null;
  for (let v = 0; v < count; v++) {
    const obj = await buildAsset(a, { variant: v });
    const w = Math.max(stats(obj).size[0], 0.5);
    obj.position.x = x + w / 2; x += w * 1.3;
    content.add(obj);
    first ||= obj;
  }
  content.position.x = -x / 2 + (x / count) * 0.15;
  if (count === 1) content.position.x = 0, first.position.x = 0;
  const s = stats(first);
  if (state.human) addHuman(-(count === 1 ? s.size[0] / 2 : x / 2) - 0.6);
  current = first;
  $('info').textContent = describe(a, first);
  frame(content);
}

async function showScene() {
  resetView();
  const g = sceneDef.ground;
  if (g) addGround(g.size ?? 80, g.color ?? '#6f7f55', false);
  for (const inst of sceneDef.instances || []) {
    const a = assetById(inst.asset);
    content.add(place(await buildAsset(a, inst), inst));
  }
  const c = sceneDef.camera || {};
  camera.fov = c.fov ?? 40;
  camera.near = 0.1; camera.far = 2000;
  camera.position.fromArray(c.pos ?? [0, 1.7, 12]);
  controls.target.fromArray(c.target ?? [0, 1, 0]);
  camera.updateProjectionMatrix();
  controls.update();
  current = content;
  $('info').textContent = `instances ${content.children.length}\ntris ${stats(content).triangles}\n\ncamera pos ${camera.position.toArray().map(fmt).join(', ')}\ntarget ${controls.target.toArray().map(fmt).join(', ')}`;
}

// ------------------------------------------------------------ layout
function resize() {
  const st = $('stage');
  let w = st.clientWidth, h = st.clientHeight;
  if (state.mode === 'scene' && refAspect) {
    if (w / h > refAspect) w = Math.round(h * refAspect); else h = Math.round(w / refAspect);
  }
  $('frame').style.width = w + 'px';
  $('frame').style.height = h + 'px';
  renderer.setSize(w, h);
  camera.aspect = w / h / (review?.split ? 2 : 1);
  camera.updateProjectionMatrix();
}

function syncUI() {
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === state.mode));
  document.querySelectorAll('#list button').forEach((b) => b.classList.toggle('on', state.mode === 'asset' && b.dataset.id === state.id));
  $('sceneCtl').style.display = state.mode === 'scene' ? '' : 'none';
  $('overlay').style.opacity = state.mode === 'scene' && !review?.active ? state.overlay : 0;
  $('opacity').value = state.overlay;
  $('errors').textContent = errors.length ? 'Errors:\n' + errors.join('\n') : '';
  if (!SHOT) {
    const p = new URLSearchParams({ view: state.mode });
    if (state.mode === 'asset') p.set('id', state.id);
    history.replaceState(null, '', '?' + p);
  }
}

let pendingView = Promise.resolve();
let viewRequest = 0;
function show(keepCamera = false) {
  const request = ++viewRequest;
  $('expOne').disabled = $('expAll').disabled = true;
  review?.busy();
  window.__ready = false;
  pendingView = pendingView.catch(() => {}).then(() => {
    // An earlier async import must never add objects to a newer view's group.
    if (request === viewRequest) return renderView(request, keepCamera);
  });
  return pendingView;
}

function draw() {
  if (!review?.render()) renderer.render(scene, camera);
}

async function renderView(request, keepCamera) {
  errors.length = 0;
  if (reloadError) errors.push(reloadError);
  resize();
  if (state.mode === 'scene') await showScene();
  else if (state.mode === 'asset' && state.id) await showAsset(state.id, keepCamera);
  else { state.mode = 'gallery'; await showGallery(); }
  if (request !== viewRequest) return;
  applyViewOptions();
  syncUI();
  $('expOne').disabled = !current || errors.length > 0;
  $('expAll').disabled = errors.length > 0;
  review?.update(current, errors);
  draw();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (request === viewRequest) window.__ready = true;
  }));
}

// ------------------------------------------------------------ export
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function exportGLB(obj, name) {
  if (errors.length) { syncUI(); return; }
  const clone = obj.clone(true);
  // The review object is unplaced: its root transform belongs to the asset.
  if (obj === content || !review?.active) clone.position.set(0, 0, 0);
  const buf = await new GLTFExporter().parseAsync(clone, { binary: true, onlyVisible: true });
  download(new Blob([buf], { type: 'model/gltf-binary' }), `${name}.glb`);
}

function listAssets() {
  $('list').innerHTML = '';
  for (const a of manifest.assets) {
    const b = document.createElement('button');
    b.dataset.id = a.id;
    const category = document.createElement('small');
    category.textContent = a.category ?? '';
    b.append(a.name || a.id, ' ', category);
    b.onclick = () => { state.mode = 'asset'; state.id = a.id; show(); };
    $('list').appendChild(b);
  }
}

// ------------------------------------------------------------ boot
async function boot() {
  try {
    manifest = await loadJSON('assets.json');
    manifest.assets ||= [];
    sceneDef = INSPECT ? { instances: [] } : await loadSceneDefinition(manifest);
  } catch (e) {
    errors.push(e.message);
    $('errors').textContent = e.message;
    window.__ready = true;
    return;
  }
  $('title').textContent = manifest.project || 'Concept → 3D';
  if (!INSPECT && manifest.reference) {
    const img = $('overlay');
    img.src = manifest.reference;
    await img.decode().then(() => { refAspect = img.naturalWidth / img.naturalHeight; }).catch(() => errors.push(`reference image not found: ${manifest.reference}`));
  }
  setupLights();

  listAssets();
  $('reviewToggle').onclick = async () => {
    $('reviewToggle').disabled = true;
    try {
      if (!review) {
        const { createReview } = await import('./review.js');
        review = createReview({
          state, canvas, scene, renderer, camera, content, show, frame, resize, draw, download,
          get manifest() { return manifest; }, get sceneDef() { return sceneDef; },
        });
      }
      review.toggle();
    } catch (e) { $('errors').textContent = e.message; }
    finally { $('reviewToggle').disabled = false; }
  };
  document.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => {
    state.mode = b.dataset.mode;
    show();
  }));
  $('rebuild').onclick = async () => {
    try {
      const nextManifest = await loadJSON('assets.json');
      nextManifest.assets ||= [];
      const nextScene = await loadSceneDefinition(nextManifest);
      manifest = nextManifest;
      sceneDef = nextScene;
      state.stamp = Date.now();
      if (state.mode === 'asset' && !assetById(state.id)) state.mode = 'gallery';
      listAssets();
      review?.rebuild();
      setupLights();
      reloadError = '';
      await show();
    } catch (e) {
      reloadError = e.message;
      errors.length = 0;
      errors.push(reloadError);
      $('errors').textContent = reloadError;
      $('expOne').disabled = $('expAll').disabled = true;
      review?.busy();
    }
  };
  $('opacity').oninput = (e) => { state.overlay = +e.target.value; $('overlay').style.opacity = state.overlay; };
  $('optHuman').checked = state.human;
  $('optHuman').onchange = (e) => { state.human = e.target.checked; show(); };
  $('optBox').onchange = (e) => { state.bbox = e.target.checked; applyViewOptions(); };
  $('optWire').onchange = (e) => { state.wire = e.target.checked; applyViewOptions(); };
  $('optVariants').checked = state.variants;
  $('optVariants').onchange = (e) => { state.variants = e.target.checked; show(); };
  $('expOne').onclick = () => current && exportGLB(current, state.mode === 'asset' ? state.id : state.mode);
  $('expAll').onclick = async () => {
    for (const a of manifest.assets) {
      const obj = await buildAsset(a);
      if (errors.length) { syncUI(); break; }
      await exportGLB(obj, a.id);
    }
  };
  $('png').onclick = () => canvas.toBlob((b) => download(b, `${state.mode}${state.id ? '_' + state.id : ''}.png`));
  addEventListener('resize', resize);

  await show();
  renderer.setAnimationLoop(() => { controls.update(); draw(); });
}
boot();
