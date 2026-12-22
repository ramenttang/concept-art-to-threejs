import { rng, modeling, group, part, blob, tube, finalize } from '../lib/kit.js';

export const styleControls = { radialSegments: 8 };

export function build({ seed = 1, variant = 0, palette = {}, style = {} } = {}) {
  const r = rng(seed);
  const { M, cyl } = modeling({ ...style, geometry: { ...styleControls, ...style.geometry } });
  const bark = M(palette.bark ?? '#6b4a32');
  const leaf = M(palette.leaf ?? '#5f9a4a');
  const leafLight = M(palette.leafLight ?? '#7fb85a');

  const root = group('tree_round');
  const trunkH = r.vary(2.4, 0.15);
  const lean = r.range(-0.12, 0.12);
  part(root, cyl(0.16, 0.26, trunkH), bark, 'trunk', { rot: [0, 0, lean] });

  // one branch
  const bx = Math.sin(-lean) * trunkH;
  part(root, tube([[bx * 0.5, trunkH * 0.55, 0], [0.6, trunkH * 0.8, 0.1], [0.9, trunkH * 0.95, 0.2]], 0.07, { seg: 8, radial: 5 }), bark, 'branch');

  // canopy: 4-6 lumpy clusters around the top, lighter ones on top
  const top = [Math.sin(-lean) * trunkH, trunkH, 0];
  const n = r.int(4, 6);
  part(root, blob(1.25, { seed: seed * 7, amount: 0.22, squash: [1, 0.85, 1] }), leaf, 'canopy_core', { pos: [top[0], top[1] + 0.8, 0] });
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r.range(-0.3, 0.3);
    const rad = r.range(0.55, 0.9), y = top[1] + 0.6 + r.range(0, 0.9);
    const m = y > top[1] + 1.1 ? leafLight : leaf;
    part(root, blob(r.range(0.55, 0.8), { seed: seed * 13 + i, amount: 0.25 }), m, 'canopy_lobe', {
      pos: [top[0] + Math.cos(a) * rad, y, Math.sin(a) * rad],
    });
  }
  return finalize(root);
}
