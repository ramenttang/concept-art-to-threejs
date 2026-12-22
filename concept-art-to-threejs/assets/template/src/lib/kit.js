// kit.js - procedural modeling helpers shared by every asset module.
// Runs unchanged in the browser (viewer) and in Node (tools/check, tools/export_glb).
// Rule: import only 'three', 'three/addons/...' and relative files. No DOM, no canvas textures.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export { THREE };
export { taperedBox, loft, irregularPrism, sweep, bentCylinder, arrayAlongCurve } from './forms.js';
export { displace as vertexNoise };

// ---------------------------------------------------------------- random
/** Seeded RNG (mulberry32). Same seed -> same asset, always. */
export function rng(seed = 1) {
  let a = (seed * 2654435761) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * next()),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
    /** symmetric jitter: v * (1 +- amount) */
    vary: (v, amount = 0.1) => v * (1 + (next() * 2 - 1) * amount),
  };
}

// ---------------------------------------------------------------- noise
function hash3(ix, iy, iz, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 1442695041) ^ Math.imul(seed, 1597334677);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const smooth = (t) => t * t * (3 - 2 * t);
/** Value noise in [-1, 1]. Depends on position only, so duplicated seam vertices move together (no cracks). */
export function noise3(x, y, z, seed = 1) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = smooth(x - ix), fy = smooth(y - iy), fz = smooth(z - iz);
  const l = (a, b, t) => a + (b - a) * t;
  const v = (dx, dy, dz) => hash3(ix + dx, iy + dy, iz + dz, seed);
  const x00 = l(v(0, 0, 0), v(1, 0, 0), fx), x10 = l(v(0, 1, 0), v(1, 1, 0), fx);
  const x01 = l(v(0, 0, 1), v(1, 0, 1), fx), x11 = l(v(0, 1, 1), v(1, 1, 1), fx);
  return l(l(x00, x10, fy), l(x01, x11, fy), fz) * 2 - 1;
}
export function fbm(x, y, z, seed = 1, octaves = 3) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3(x * f, y * f, z * f, seed + i * 17);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------- materials
const matCache = new Map();
/**
 * Export-safe material (MeshStandardMaterial). Cached: same args -> same instance,
 * which lets mergeByMaterial() collapse draw calls.
 * opts: roughness, metalness, flat (flatShading), emissive (hex), emissiveIntensity,
 *       opacity (<1 => transparent), vertexColors, doubleSided, name
 */
export function mat(color, opts = {}) {
  const key = JSON.stringify([color, opts]);
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: opts.roughness ?? 0.85,
    metalness: opts.metalness ?? 0,
    flatShading: !!opts.flat,
    vertexColors: !!opts.vertexColors,
    side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (opts.emissive) {
    m.emissive = new THREE.Color(opts.emissive);
    m.emissiveIntensity = opts.emissiveIntensity ?? 1;
  }
  if (opts.opacity !== undefined && opts.opacity < 1) {
    m.transparent = true;
    m.opacity = opts.opacity;
    m.depthWrite = false;
  }
  m.name = opts.name || 'mat_' + new THREE.Color(color).getHexString();
  matCache.set(key, m);
  return m;
}
/** Material factory bound to the project style (flatShading etc.). Use inside build(). */
export function materials(style = {}) {
  const { flatShading = style.flatShading, roughness, metalness } = style.material ?? {};
  for (const [name, value] of Object.entries({ roughness, metalness })) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 1)) {
      throw new Error(`style.material.${name} must be in [0,1]`);
    }
  }
  if (flatShading !== undefined && typeof flatShading !== 'boolean') throw new Error('flatShading must be boolean');
  return (color, opts = {}) => mat(color, { flat: flatShading, roughness, metalness, ...opts });
}

/** Opt in per asset. Explicit primitive options override project defaults. */
export function modeling(style = {}) {
  const { bevelRatio = 0, radialSegments = 12, exaggeration = 1 } = style.geometry ?? {};
  if (!Number.isFinite(bevelRatio) || bevelRatio < 0 || bevelRatio > 0.5) throw new Error('bevelRatio must be in [0,0.5]');
  if (!Number.isSafeInteger(radialSegments) || radialSegments < 3 || radialSegments > 128) throw new Error('radialSegments must be 3..128');
  if (!Number.isFinite(exaggeration) || exaggeration <= 0) throw new Error('exaggeration must be positive');
  return {
    M: materials(style), exaggeration, radialSegments,
    box: (w, h, d, opts) => box(w, h, d, { r: Math.min(w, h, d) * bevelRatio, ...opts }),
    cyl: (top, base, h, seg = radialSegments, opts) => cyl(top, base, h, seg, opts),
  };
}

// ---------------------------------------------------------------- meshes
/** Create a mesh. t: { pos:[x,y,z], rot:[x,y,z] (radians), scale: n | [x,y,z] } */
export function mesh(geometry, material, name, t = {}) {
  const m = new THREE.Mesh(geometry, material);
  m.name = name || 'part';
  if (t.pos) m.position.fromArray(t.pos);
  if (t.rot) m.rotation.set(t.rot[0], t.rot[1], t.rot[2]);
  if (t.scale !== undefined) Array.isArray(t.scale) ? m.scale.fromArray(t.scale) : m.scale.setScalar(t.scale);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
/** mesh() + parent.add(). Returns the mesh. */
export function part(parent, geometry, material, name, t) {
  const m = mesh(geometry, material, name, t);
  parent.add(m);
  return m;
}
export function group(name, t = {}) {
  const g = new THREE.Group();
  g.name = name;
  if (t.pos) g.position.fromArray(t.pos);
  if (t.rot) g.rotation.set(t.rot[0], t.rot[1], t.rot[2]);
  if (t.scale !== undefined) Array.isArray(t.scale) ? g.scale.fromArray(t.scale) : g.scale.setScalar(t.scale);
  return g;
}

// ---------------------------------------------------------------- geometry
/** Translate geometry so its lowest point sits at y = 0 (pivot at base). */
export function onBase(geo) {
  geo.computeBoundingBox();
  geo.translate(0, -geo.boundingBox.min.y, 0);
  return geo;
}
/** Box, base at y = 0. r > 0 gives rounded edges. */
export function box(w, h, d, { r = 0, seg = 2 } = {}) {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d);
  return onBase(g);
}
export function roundedBox(w, h, d, { radius = Math.min(w, h, d) * 0.1, seg = 2 } = {}) {
  return box(w, h, d, { r: radius, seg });
}
/** Cylinder / cone frustum, base at y = 0. */
export function cyl(rTop, rBottom, h, seg = 12, { open = false } = {}) {
  return onBase(new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open));
}
export function sphere(r, { w = 12, h = 8 } = {}) {
  return new THREE.SphereGeometry(r, w, h);
}
/** Lathe from a profile [[radius, y], ...] bottom -> top. Great for barrels, vases, lamps, towers. */
export function lathe(profile, seg = 16) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), seg);
}
/** Extrude a 2D outline [[x, y], ...] (XY plane) by depth along Z, centered on Z. Roofs, gables, signs, arches. */
export function extrude(points, depth, { bevel = 0, bevelSegments = 1, curveSegments = 8, holes = [] } = {}) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const hole of holes) shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, curveSegments,
    bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}
/** Tube along points [[x,y,z], ...]. Pipes, vines, cables, branches. */
export function tube(points, radius = 0.05, { seg = 24, radial = 6, closed = false } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
  return new THREE.TubeGeometry(curve, seg, radius, radial, closed);
}
/** Organic lump (rock, bush, foliage clump). Icosahedron + radial noise. */
export function blob(radius, { detail = 1, amount = 0.25, freq = 1.6, seed = 1, squash = [1, 1, 1] } = {}) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  g.scale(...squash);
  return displace(g, { amount: amount * radius, freq: freq / radius, seed });
}
/**
 * Push vertices with fbm noise. mode 'radial' (from geometry center) or 'y' (heightfield).
 * Position-only => crack-free on non-indexed geometry.
 */
export function displace(geo, { amount = 0.1, freq = 1, seed = 1, octaves = 2, mode = 'radial' } = {}) {
  geo.computeBoundingBox();
  const c = geo.boundingBox.getCenter(new THREE.Vector3());
  const p = geo.attributes.position, v = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * freq, v.y * freq, v.z * freq, seed, octaves) * amount;
    if (mode === 'y') v.y += n;
    else {
      dir.copy(v).sub(c);
      if (dir.lengthSq() > 1e-12) v.addScaledVector(dir.normalize(), n);
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}
/** Heightfield ground patch (w x d, base near y = 0). */
export function terrain(w, d, { seg = 24, height = 0.5, freq = 0.3, seed = 1 } = {}) {
  const g = new THREE.PlaneGeometry(w, d, seg, seg);
  g.rotateX(-Math.PI / 2);
  return displace(g, { amount: height, freq, seed, mode: 'y', octaves: 3 });
}
/**
 * Vertex-color gradient along an axis (painted-look shading, grass tips, moss on rock bottoms).
 * The material must be created with { vertexColors: true }; its color acts as a multiplier (use '#ffffff').
 */
export function gradient(geo, from, to, { axis = 'y', power = 1 } = {}) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox, a = new THREE.Color(from), b = new THREE.Color(to), c = new THREE.Color();
  const lo = bb.min[axis], span = bb.max[axis] - lo || 1;
  const p = geo.attributes.position, col = new Float32Array(p.count * 3);
  const idx = { x: 0, y: 1, z: 2 }[axis];
  for (let i = 0; i < p.count; i++) {
    const t = Math.pow((p.array[i * 3 + idx] - lo) / span, power);
    c.copy(a).lerp(b, t).toArray(col, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ---------------------------------------------------------------- layout
/** Rejection-sampled points in a w x d rectangle centered at origin, at least minDist apart. */
export function scatter(count, { w = 4, d = 4, minDist = 0.5, rand = rng(1), tries = 30 } = {}) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    for (let t = 0; t < tries; t++) {
      const x = rand.range(-w / 2, w / 2), z = rand.range(-d / 2, d / 2);
      if (pts.every((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 >= minDist * minDist)) { pts.push([x, z]); break; }
    }
  }
  return pts;
}

// ---------------------------------------------------------------- finishing
/** Merge non-kept meshes that share a material into one mesh each (fewer draw calls, smaller GLB). */
export function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const victims = [];
  const isKept = (o) => { for (let p = o; p && p !== root; p = p.parent) if (p.userData.keep) return true; return false; };
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || isKept(o)) return;
    const m4 = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    let g = o.geometry.clone().applyMatrix4(m4);
    if (m4.determinant() < 0) g = flipWinding(g);
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
    victims.push(o);
  });
  for (const o of victims) {
    for (const child of [...o.children]) root.attach(child); // keep kept children alive
    o.parent.remove(o);
  }
  pruneEmpty(root);
  for (const [material, geos] of buckets) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(normalizeForMerge(geos), false);
    if (!merged) throw new Error(`mergeByMaterial: could not merge geometries for ${material.name}`);
    const m = mesh(merged, material, `${root.name}_${material.name}`);
    root.add(m);
  }
  return root;
}
function flipWinding(g) {
  if (g.index) {
    const a = g.index.array;
    for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
  } else {
    for (const attr of Object.values(g.attributes)) {
      const s = attr.itemSize, arr = attr.array;
      for (let i = 0; i < attr.count; i += 3) for (let k = 0; k < s; k++) {
        const t = arr[(i + 1) * s + k]; arr[(i + 1) * s + k] = arr[(i + 2) * s + k]; arr[(i + 2) * s + k] = t;
      }
    }
  }
  return g;
}
function normalizeForMerge(geos) {
  if (geos.some((g) => !g.index)) geos = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of geos) if (!g.attributes.normal) g.computeVertexNormals();
  const keep = ['position', 'normal', 'uv', 'color'].filter((n) => geos.every((g) => g.attributes[n]));
  for (const g of geos) {
    for (const n of Object.keys(g.attributes)) if (!keep.includes(n)) g.deleteAttribute(n);
    g.morphAttributes = {};
    g.clearGroups();
  }
  return geos;
}
function pruneEmpty(root) {
  const empties = [];
  root.traverse((o) => { if (o !== root && !o.isMesh && o.children.length === 0 && !o.userData.keep) empties.push(o); });
  for (const o of empties) o.parent?.remove(o);
  if (empties.length) pruneEmpty(root);
}
/**
 * Call at the end of every build():
 *  - pivot at base center (min y = 0, x/z centered)  - optional merge by material
 */
export function finalize(root, { name, merge = true, center = true } = {}) {
  if (name) root.name = name;
  if (merge) mergeByMaterial(root);
  root.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(root);
  if (!bb.isEmpty()) {
    const off = new THREE.Vector3(center ? -(bb.min.x + bb.max.x) / 2 : 0, -bb.min.y, center ? -(bb.min.z + bb.max.z) / 2 : 0);
    for (const c of root.children) c.position.add(off);
  }
  root.updateMatrixWorld(true);
  return root;
}

// ---------------------------------------------------------------- stats
export function stats(obj) {
  obj.updateMatrixWorld(true);
  let triangles = 0, meshes = 0;
  const mats = new Set(), types = new Set();
  let textures = 0;
  obj.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    triangles += tris * (o.isInstancedMesh ? o.count : 1);
    for (const m of [].concat(o.material)) {
      mats.add(m); types.add(m.type);
      for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'gradientMap']) if (m[k]) textures++;
    }
  });
  const bb = new THREE.Box3().setFromObject(obj);
  const size = bb.isEmpty() ? [0, 0, 0] : bb.getSize(new THREE.Vector3()).toArray();
  const min = bb.isEmpty() ? [0, 0, 0] : bb.min.toArray();
  const max = bb.isEmpty() ? [0, 0, 0] : bb.max.toArray();
  return { triangles: Math.round(triangles), meshes, materials: mats.size, materialTypes: [...types], textures, size, min, max };
}
