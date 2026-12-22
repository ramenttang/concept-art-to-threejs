// Imported only after the user opens Review. No file writes, network services or AI calls.
import { Raycaster, Vector2, Vector3 } from 'three';
import { buildOptions } from './lib/scene-definition.js';
import { checkGeometry } from './lib/geometry-check.js';
import { spatialWarnings } from './lib/spatial.js';
import { comparison } from './lib/compare.js';

const $ = (id) => document.getElementById(id);
const fmt = (v) => v.map((n) => n.toFixed(2)).join(' × ');
const geometrySliders = {
  bevelRatio: ['Bevel ratio', 0, 0.5, 0.01],
  radialSegments: ['Radial segments', 3, 128, 1],
  exaggeration: ['Exaggeration', 0.1, 3, 0.05],
};

export function createReview(viewer) {
  const { state, camera, content, canvas, show, resize, frame, download } = viewer;
  const compare = comparison(viewer);
  const controls = new WeakMap();
  const ray = new Raycaster(), marker = $('pointMarker'), projection = new Vector3();
  let active = false, ready = false, options = {}, overrides = {}, origin = null;
  let current, summary, pinned, point, press, lastId, tuningKey;
  const single = () => active && state.mode === 'asset';
  const asset = () => viewer.manifest.assets.find((a) => a.id === state.id);
  const mode = () => single() && pinned ? $('compareMode').value : 'off';
  const fraction = () => Number($('wipe').value) / 100;

  function style() {
    const base = viewer.manifest.style ?? {};
    const result = { ...base };
    for (const key of Object.keys(overrides)) result[key] = { ...base[key], ...overrides[key] };
    return result;
  }

  function setPoint(value) {
    point = value;
    marker.hidden = !point;
    $('clearPoint').hidden = !point;
    $('anchor').textContent = point ? `${point.part} · ${fmt(point.position)} m`
      : 'Click a part to attach a point, or review the whole asset.';
  }

  function projectPoint() {
    if (!point) return;
    projection.fromArray(point.position).applyMatrix4(current.matrixWorld).project(camera);
    const { x, y, z } = projection;
    const u = (x + 1) / 2;
    marker.hidden = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 1 || (mode() === 'wipe' && u < fraction());
    marker.style.left = 100 * (mode() === 'split' ? (1 + u) / 2 : u) + '%';
    marker.style.top = 50 * (1 - y) + '%';
  }

  function resetFeedback() {
    invalidateDecision();
    $('feedback').value = '';
  }

  function invalidateDecision() {
    setPoint(null);
    $('decision').value = 'revision_requested';
    $('reviewMessage').textContent = '';
  }

  function clearPin() {
    compare.clear();
    pinned = null;
    $('comparison').hidden = $('unpin').hidden = true;
    $('pin').textContent = 'Pin current';
  }

  function select(id, instance = null, index = null) {
    state.mode = 'asset';
    state.id = id;
    origin = instance && { index, pos: instance.pos, rotY: instance.rotY, scale: instance.scale };
    options = buildOptions(asset(), instance ?? {});
    overrides = {};
    tuningKey = null;
    clearPin();
    resetFeedback();
    show();
  }

  function toggle() {
    active = !active;
    $('reviewToggle').classList.toggle('on', active);
    $('reviewToggle').setAttribute('aria-pressed', String(active));
    $('browse').hidden = active;
    $('inspector').hidden = !active;
    $('infoSection').hidden = active;
    $('expAll').hidden = active;
    if (single() && lastId !== state.id) return select(state.id);
    show();
  }

  function rebuild() {
    tuningKey = null;
    invalidateDecision();
    if (state.mode === 'asset' && options.variant >= (asset().variants ?? 1)) options = buildOptions(asset());
    origin = null;
  }

  function setPreview(group, key, value) {
    (overrides[group] ??= {})[key] = value;
    invalidateDecision();
    show(true);
  }

  function slider(group, key, config, value) {
    const [name, min, max, step] = config;
    const label = document.createElement('label');
    const control = document.createElement('input');
    const output = document.createElement('output');
    Object.assign(control, { type: 'range', id: key, min: Math.min(min, value), max: Math.max(max, value), step, value });
    control.setAttribute('aria-label', name);
    output.value = value;
    control.oninput = () => {
      output.value = control.value;
      setPreview(group, key, control.valueAsNumber);
    };
    label.append(name, output, control);
    $('tuning').append(label);
  }

  function tuning() {
    const defaults = controls.get(current) ?? {};
    const key = JSON.stringify([state.id, defaults, viewer.manifest.style]);
    if (key === tuningKey) return; // Don't replace a slider underneath a drag.
    tuningKey = key;
    $('tuning').replaceChildren();
    const s = style(), material = s.material ?? {};
    for (const [name, config] of Object.entries(geometrySliders)) {
      if (Object.hasOwn(defaults, name)) slider('geometry', name, config, s.geometry?.[name] ?? defaults[name]);
    }
    slider('material', 'roughness', ['Roughness', 0, 1, 0.01], material.roughness ?? 0.85);
    slider('material', 'metalness', ['Metalness', 0, 1, 0.01], material.metalness ?? 0);
    const label = document.createElement('label'), flat = document.createElement('input');
    flat.type = 'checkbox';
    flat.checked = material.flatShading ?? s.flatShading ?? false;
    flat.onchange = () => setPreview('material', 'flatShading', flat.checked);
    label.append(flat, ' Flat shading');
    $('tuning').append(label);
  }

  function comparisonUI() {
    const comparing = mode() !== 'off';
    $('compareLabels').hidden = $('divider').hidden = !comparing;
    $('wipe').hidden = mode() !== 'wipe';
    $('divider').style.left = (mode() === 'wipe' ? $('wipe').value : 50) + '%';
    if (single() && pinned && summary) {
      const { triangles, materials } = pinned;
      $('delta').textContent = `Triangles ${triangles} → ${summary.triangles}\nMaterials ${materials} → ${summary.materials}`;
    }
  }

  function reframe() {
    comparisonUI();
    resize();
    frame(content);
    viewer.draw();
  }

  function busy() {
    ready = false;
    marker.hidden = true;
    $('saveReview').disabled = $('pin').disabled = true;
  }

  function update(object, errors) {
    current = object;
    $('cameraBar').hidden = !single();
    comparisonUI();
    if (!active) return;
    $('singleReview').hidden = !single();
    $('pickHint').hidden = single();
    const selectAsset = $('reviewAsset');
    const ids = viewer.manifest.assets.map((a) => a.id);
    if (selectAsset.options.length !== ids.length + 1 || ids.some((id, i) => selectAsset.options[i + 1].value !== id)) {
      selectAsset.replaceChildren(new Option('Choose…', ''), ...ids.map((id) => new Option(id, id)));
      selectAsset.options[0].disabled = true;
    }
    selectAsset.value = single() ? state.id : '';
    if (!single()) {
      const warnings = state.mode === 'scene' && !errors.length ? spatialWarnings(viewer.sceneDef, content.children) : [];
      $('pickHint').textContent = ['Click a model or choose an asset.', ...warnings.slice(0, 8),
        ...(warnings.length > 8 ? [`+${warnings.length - 8} more. Run check.mjs --spatial.`] : [])].join('\n');
      ready = !errors.length;
      return;
    }
    lastId = state.id;
    const a = asset();
    const variant = $('variant');
    const count = a.variants ?? 1;
    if (variant.options.length !== count) {
      variant.replaceChildren(...Array.from({ length: count }, (_, i) => new Option(String(i), i)));
    }
    variant.value = options.variant;
    $('seed').value = options.seed;
    $('origin').textContent = [a.module ?? `src/assets/${a.id}.js`,
      origin && `Scene #${origin.index + 1} · ${fmt(origin.pos ?? [0, 0, 0])} m`].filter(Boolean).join('\n');
    const report = { fail: [...errors], warn: [] };
    if (!errors.length) {
      try { checkGeometry(a, object, report); }
      catch (e) { report.fail.push(e.message); }
    }
    const s = report.stats;
    const status = report.fail.length ? 'Fail' : report.warn.length ? 'Warning' : 'Pass';
    $('validation').className = report.fail.length ? 'fail' : report.warn.length ? 'warn' : '';
    $('validation').textContent = [status, ...report.fail, ...report.warn].join('\n');
    $('metrics').textContent = s ? `${fmt(s.size)} m\n${s.triangles} tris · ${s.meshes} meshes · ${s.materials} materials` : '';
    summary = s && { ...options, style: style(), geometryCheck: status, triangles: s.triangles, materials: s.materials, size: s.size };
    tuning();
    comparisonUI();
    ready = !!s;
    $('pin').disabled = $('saveReview').disabled = !ready;
  }

  $('reviewAsset').onchange = (e) => select(e.target.value);
  $('variant').onchange = () => {
    options = buildOptions(asset(), { variant: Number($('variant').value) });
    origin = null;
    resetFeedback();
    show();
  };
  $('seed').onchange = () => {
    const input = $('seed');
    if (!Number.isSafeInteger(input.valueAsNumber)) {
      input.value = options.seed;
      $('reviewMessage').textContent = 'Seed must be a safe integer. Kept the previous value.';
      return;
    }
    options.seed = input.valueAsNumber;
    origin = null;
    resetFeedback();
    show(true);
  };
  $('resetStyle').onclick = () => {
    overrides = {};
    tuningKey = null;
    invalidateDecision();
    show(true);
  };
  $('pin').onclick = () => {
    if (!ready) return;
    compare.pin(current);
    pinned = structuredClone(summary);
    $('comparison').hidden = $('unpin').hidden = false;
    $('pin').textContent = 'Replace pin';
    $('compareMode').value = 'split';
    reframe();
  };
  $('unpin').onclick = () => { clearPin(); reframe(); };
  $('compareMode').onchange = reframe;
  $('wipe').oninput = () => { comparisonUI(); viewer.draw(); };
  $('clay').onchange = viewer.draw;
  $('clearPoint').onclick = () => setPoint(null);
  for (const b of document.querySelectorAll('[data-cam]')) {
    b.onclick = () => { state.cam = b.dataset.cam; frame(content); };
  }

  canvas.addEventListener('pointerdown', (e) => { press = [e.clientX, e.clientY]; });
  canvas.addEventListener('click', (e) => {
    if (!active || !ready || !press || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 4) return;
    const rect = canvas.getBoundingClientRect();
    let x = (e.clientX - rect.left) / rect.width;
    if ((mode() === 'split' && x < 0.5) || (mode() === 'wipe' && x < fraction())) {
      $('reviewMessage').textContent = 'Pick a point on the current model, not the pin.';
      return;
    }
    if (mode() === 'split') x = 2 * x - 1;
    ray.setFromCamera(new Vector2(2 * x - 1, 1 - 2 * (e.clientY - rect.top) / rect.height), camera);
    const hit = ray.intersectObjects(content.children, true)[0];
    if (!hit) return;
    let root = hit.object;
    while (root.parent !== content) root = root.parent;
    const index = content.children.indexOf(root);
    if (!single()) {
      const instance = state.mode === 'scene' ? viewer.sceneDef.instances[index] : null;
      select(root.userData.assetId, instance, index);
      return;
    }
    setPoint({ part: hit.object.name, position: root.worldToLocal(hit.point).toArray() });
    $('reviewMessage').textContent = '';
    $('feedback').focus();
  });

  $('saveReview').onclick = () => {
    if (!ready) return;
    const message = $('feedback').value.trim(), status = $('decision').value;
    if (!message && status === 'revision_requested') {
      $('reviewMessage').textContent = 'Describe the change before downloading.';
      $('feedback').focus();
      return;
    }
    const record = {
      asset: state.id, ...summary, status, origin, pinned,
      comments: message ? [{ ...point, message }] : [],
    };
    download(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }), 'review.json');
    $('reviewMessage').textContent = 'Download requested. Project files are unchanged.';
  };

  return {
    get active() { return active; },
    get split() { return mode() === 'split'; },
    get options() { return options; },
    register(obj, defaults) { if (defaults) controls.set(obj, defaults); },
    toggle, busy, style, update, rebuild,
    render() {
      if (!single() || !ready) return false;
      projectPoint();
      return compare.draw(mode(), fraction(), $('clay').checked);
    },
  };
}
