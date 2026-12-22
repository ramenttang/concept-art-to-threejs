// Broad phase only: boxes can overlap even when the actual meshes do not.
import { Box3, Vector3 } from 'three';

function overlaps(a, b) {
  return ['x', 'y', 'z'].every((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) > 0.001);
}

export function spatialWarnings(scene, objects) {
  const warnings = [];
  const zones = (scene.keepClear ?? []).map(({ min, max }) => new Box3(new Vector3(...min), new Vector3(...max)));
  const entries = [];
  for (const [i, obj] of objects.entries()) {
    const inst = scene.instances[i];
    if (inst.skipSpatial) continue;
    const box = new Box3().setFromObject(obj);
    const name = `instances[${i}] ${inst.asset}`;
    if (box.isEmpty()) { warnings.push(`${name}: empty bounds`); continue; }
    if (Number.isFinite(inst.groundY)) {
      const gap = box.min.y - inst.groundY;
      if (Math.abs(gap) > 0.01) warnings.push(`${name}: base ${gap.toFixed(3)} m from groundY`);
    }
    zones.forEach((zone, j) => {
      if (overlaps(box, zone)) warnings.push(`${name}: bounds enter keepClear[${j}]`);
    });
    entries.push({ box, name });
  }
  entries.sort((a, b) => a.box.min.x - b.box.min.x);
  for (const [i, a] of entries.entries()) {
    for (let j = i + 1; j < entries.length && entries[j].box.min.x < a.box.max.x; j++) {
      const b = entries[j];
      if (overlaps(a.box, b.box)) warnings.push(`${a.name} and ${b.name}: bounds overlap`);
    }
  }
  return warnings;
}
