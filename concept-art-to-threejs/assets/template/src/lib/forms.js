// Closed cross-sections with flat faces. No DOM, textures or implicit randomness.
import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, ShapeUtils, Vector2, Vector3 } from 'three';

function point(p, n) {
  if (!Array.isArray(p) || p.length !== n || !p.every(Number.isFinite)) throw new Error(`expected a finite ${n}D point`);
  return p;
}

function profile(points) {
  if (!Array.isArray(points) || points.length < 3) throw new Error('a profile needs at least three points');
  const ring = points.map((p) => new Vector2(...point(p, 2)));
  if (!ShapeUtils.area(ring) || ring.some((p, i) => p.equals(ring[(i + 1) % ring.length]))) {
    throw new Error('degenerate profile: use a simple polygon without repeating its first point');
  }
  return ring;
}

// Rings face the end of the path. Emit triangles independently for crisp edges.
function connect(rings, first, last, caps) {
  const vertices = [];
  const triangle = (a, b, c) => vertices.push(...a, ...b, ...c);
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i - 1], b = rings[i];
    for (let j = 0; j < a.length; j++) {
      const k = (j + 1) % a.length;
      triangle(a[j], a[k], b[k]);
      triangle(a[j], b[k], b[j]);
    }
  }
  if (caps) {
    for (const [ring, outline, start] of [[rings[0], first, true], [rings.at(-1), last, false]]) {
      const faces = ShapeUtils.triangulateShape(outline, []);
      if (faces.length !== ring.length - 2) throw new Error('cannot triangulate profile');
      // Earcut returns counterclockwise triangles in the 2D plane.
      const flip = start !== ShapeUtils.isClockWise(outline);
      for (const [a, b, c] of faces) triangle(ring[a], ring[flip ? c : b], ring[flip ? b : c]);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Corresponding [x,z] corners in sections ordered from bottom to top. */
export function loft(sections, { caps = true } = {}) {
  if (!Array.isArray(sections) || sections.length < 2) throw new Error('loft needs at least two sections');
  const outlines = sections.map(({ points }) => profile(points));
  const clockwise = ShapeUtils.isClockWise(outlines[0]);
  const rings = outlines.map((outline, i) => {
    const { y } = sections[i];
    if (!Number.isFinite(y) || (i && y <= sections[i - 1].y)) throw new Error('loft heights must increase');
    if (outline.length !== outlines[0].length || ShapeUtils.isClockWise(outline) !== clockwise) {
      throw new Error('loft profiles need matching point counts and winding');
    }
    return outline.map((p) => [p.x, y, p.y]);
  });
  // In XZ a clockwise profile faces +Y. Preserve input corner correspondence.
  if (!clockwise) {
    for (const ring of rings) ring.reverse();
    for (const outline of outlines) outline.reverse();
  }
  return connect(rings, outlines[0], outlines.at(-1), caps);
}

export function irregularPrism(points, height, { topScale = 1, offset = [0, 0] } = {}) {
  if (!Number.isFinite(topScale) || topScale <= 0) throw new Error('topScale must be positive');
  const [dx, dz] = point(offset, 2);
  const top = points.map(([x, z]) => [x * topScale + dx, z * topScale + dz]);
  return loft([{ y: 0, points }, { y: height, points: top }]);
}

export function taperedBox(w, h, d, options) {
  if (![w, h, d].every((n) => Number.isFinite(n) && n > 0)) throw new Error('box dimensions must be positive');
  const x = w / 2, z = d / 2;
  return irregularPrism([[-x, -z], [x, -z], [x, z], [-x, z]], h, options);
}

function path(points) {
  if (!Array.isArray(points) || points.length < 2) throw new Error('path needs at least two points');
  const vectors = points.map((p) => new Vector3(...point(p, 3)));
  if (vectors.some((p, i) => i && p.equals(vectors[i - 1]))) throw new Error('repeated path point');
  return new CatmullRomCurve3(vectors);
}

/** Extrude a 2D profile along an open centerline, optionally tapering at the end. */
export function sweep(points, section, { seg = 16, endScale = 1, caps = true } = {}) {
  if (!Number.isSafeInteger(seg) || seg < 1) throw new Error('seg must be a positive integer');
  if (!Number.isFinite(endScale) || endScale <= 0) throw new Error('endScale must be positive');
  const curve = path(points), outline = profile(section);
  if (ShapeUtils.isClockWise(outline)) outline.reverse();
  const { normals, binormals } = curve.computeFrenetFrames(seg, false);
  const rings = curve.getSpacedPoints(seg).map((center, i) => {
    const s = 1 + (endScale - 1) * i / seg;
    return outline.map(({ x, y }) => center.clone()
      .addScaledVector(normals[i], x * s).addScaledVector(binormals[i], y * s).toArray());
  });
  return connect(rings, outline, outline, caps);
}

export function bentCylinder(points, radius, { radial = 8, ...options } = {}) {
  if (!Number.isSafeInteger(radial) || radial < 3) throw new Error('radial must be an integer >= 3');
  if (!Number.isFinite(radius) || radius <= 0) throw new Error('radius must be positive');
  const outline = Array.from({ length: radial }, (_, i) => {
    const theta = i * 2 * Math.PI / radial;
    return [radius * Math.cos(theta), radius * Math.sin(theta)];
  });
  return sweep(points, outline, options);
}

/** Arc-length placement for part(..., transform). Local +Z follows the horizontal tangent. */
export function arrayAlongCurve(points, count) {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('count must be a positive integer');
  const curve = path(points);
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const { x, z } = curve.getTangentAt(t);
    return { pos: curve.getPointAt(t).toArray(), rot: [0, Math.atan2(x, z), 0] };
  });
}
