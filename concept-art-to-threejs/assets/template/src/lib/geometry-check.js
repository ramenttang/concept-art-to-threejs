// Geometry-only checks shared by the CLI and the optional live inspector.
import { stats } from './kit.js';

const EXPORT_SAFE = new Set(['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshBasicMaterial']);

export function checkGeometry(a, obj, r) {
  const s = (r.stats = stats(obj));

  let invalid = false;
  obj.traverse((o) => {
    if (!o.isMesh || invalid) return;
    const p = o.geometry.getAttribute('position');
    if (!p || p.itemSize < 3) { invalid = true; return; }
    for (let i = 0; i < p.count; i++) {
      if (![p.getX(i), p.getY(i), p.getZ(i)].every(Number.isFinite)) { invalid = true; break; }
    }
  });
  if (invalid) r.fail.push('missing position attribute or NaN/Infinity in vertex positions');
  if (s.triangles === 0) r.fail.push('no triangles');
  if (![...s.min, ...s.max, ...s.size].every(Number.isFinite)) r.fail.push('invalid bounding box');

  const h = s.size[1] || 1;
  const pivotY = a.pivotMinY ?? 0;
  if (!Number.isFinite(pivotY)) r.fail.push('pivotMinY must be a finite number in meters');
  else if (Math.abs(s.min[1] - pivotY) > Math.max(0.01, h * 0.01)) {
    const hint = a.pivotMinY === undefined ? 'should be 0, call finalize()' : `expected ${pivotY.toFixed(3)} m from the anchor`;
    r.fail.push(`pivot: min.y = ${s.min[1].toFixed(3)} (${hint})`);
  }
  const cx = (s.min[0] + s.max[0]) / 2, cz = (s.min[2] + s.max[2]) / 2;
  if (Math.hypot(cx, cz) > Math.max(0.05, Math.max(s.size[0], s.size[2]) * 0.1)) r.warn.push(`pivot not centered in x/z (${cx.toFixed(2)}, ${cz.toFixed(2)})`);

  if (Array.isArray(a.dims)) {
    const axes = ['w', 'h', 'd'];
    a.dims.forEach((want, i) => {
      if (!want) return;
      const ratio = s.size[i] / want;
      const msg = `${axes[i]} ${s.size[i].toFixed(2)} m vs planned ${want} m (${Math.round(ratio * 100)}%)`;
      if (ratio < 0.5 || ratio > 1.5) r.fail.push('size ' + msg);
      else if (ratio < 0.8 || ratio > 1.2) r.warn.push('size ' + msg);
    });
  } else r.warn.push('no dims in assets.json');

  if (a.triBudget) {
    const msg = `triangles ${s.triangles} > budget ${a.triBudget}`;
    if (s.triangles > a.triBudget * 1.1) r.fail.push(msg);
    else if (s.triangles > a.triBudget) r.warn.push(msg);
    else if (s.triangles < a.triBudget * 0.05) r.warn.push(`triangles ${s.triangles} is under 5% of budget ${a.triBudget} - probably too crude`);
  }

  for (const t of s.materialTypes) if (!EXPORT_SAFE.has(t)) r.warn.push(`material ${t} is not glTF-safe (use mat())`);
  if (s.textures) r.warn.push(`${s.textures} texture map(s): Node GLB export cannot encode canvas images`);
  if (s.meshes > 40) r.warn.push(`${s.meshes} meshes - call finalize() (merge) or merge parts`);
  const names = [];
  obj.traverse((o) => { if (o.isMesh) names.push(o.name); });
  if (names.some((n) => !n || n === 'part')) r.warn.push('unnamed meshes (pass a name to part()/mesh())');
}
