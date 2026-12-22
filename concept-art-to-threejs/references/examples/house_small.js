import { rng, modeling, group, part, extrude, finalize } from '../lib/kit.js';

export const styleControls = { bevelRatio: 0, exaggeration: 1 };

export function build({ seed = 1, variant = 0, palette = {}, style = {} } = {}) {
  const r = rng(seed);
  const { M, box, exaggeration } = modeling(style);
  const wall = M(palette.wall ?? '#e8d9b8');
  const trim = M(palette.trim ?? '#5c3a26');
  const roof = M(palette.roofRed ?? '#b5483a');
  const stone = M(palette.stone ?? '#9a958c');
  const glass = M('#2b3a4a', { roughness: 0.3 });

  const W = r.vary(4.2, 0.08), D = r.vary(3.6, 0.08), H = 2.8, base = 0.4;
  const root = group('house_small');

  // massing: stone plinth + walls
  part(root, box(W + 0.2, base, D + 0.2), stone, 'plinth');
  part(root, box(W, H, D), wall, 'walls', { pos: [0, base, 0] });

  // gable roof: extrude a triangle along X (outline in the ZY plane, rotated)
  const over = 0.35, rise = W * 0.45 * exaggeration;
  const half = D / 2 + over;
  const roofGeo = extrude([[-half, 0], [half, 0], [0, rise]], W + over * 2, { bevel: 0.03 });
  part(root, roofGeo, roof, 'roof', { pos: [0, base + H - 0.05, 0], rot: [0, Math.PI / 2, 0] });

  // door + windows on the +Z face
  part(root, box(0.95, 2.05, 0.08), trim, 'door', { pos: [-W * 0.18, base, D / 2] });
  for (const x of [W * 0.22]) {
    part(root, box(0.9, 0.9, 0.06), trim, 'window_frame', { pos: [x, base + 1.1, D / 2] });
    part(root, box(0.7, 0.7, 0.08), glass, 'window_glass', { pos: [x, base + 1.2, D / 2] });
  }
  // corner posts (timber frame)
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    part(root, box(0.16, H, 0.16), trim, 'post', { pos: [sx * (W / 2), base, sz * (D / 2)] });

  // chimney
  part(root, box(0.55, rise + 0.9, 0.55), stone, 'chimney', { pos: [W * 0.28, base + H, -D * 0.15] });

  // variant 1: side shed with a lean-to roof
  if (variant === 1) {
    part(root, box(1.6, 2.0, D * 0.7), wall, 'shed', { pos: [W / 2 + 0.8, base, 0] });
    part(root, box(1.9, 0.12, D * 0.8), roof, 'shed_roof', { pos: [W / 2 + 0.85, base + 2.1, 0], rot: [0, 0, -0.25] });
  }
  return finalize(root);
}
