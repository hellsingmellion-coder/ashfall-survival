// Deterministic world generation. The exact same functions run on the server
// (authority) and on every client (rendering), so heights, biome layout and
// resource node placement always match without sending the world over the wire.
import { WORLD_HALF, WATER_LEVEL } from './config.js';

export function hash2(i, j, seed) {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

export function noise2(x, z, seed) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const a = hash2(xi, zi, seed);
  const b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed);
  const d = hash2(xi + 1, zi + 1, seed);
  const u = smooth(xf);
  const v = smooth(zf);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

export function fbm(x, z, seed, octaves = 4) {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    value += noise2(x * freq, z * freq, seed + i * 17) * amp;
    total += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return value / total;
}

export function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export const LANDMARKS = {
  city: { x: 152, z: 148, r: 78 },
  base: { x: -178, z: 126, r: 62 },
  cave: { x: -196, z: -158, r: 46 },
  spawn: { x: 0, z: 10, r: 34 },
};

function riverCenter(z) {
  return 74 + Math.sin(z * 0.0125) * 52 + Math.sin(z * 0.0041) * 26;
}

export function heightAt(x, z) {
  const n = fbm(x * 0.0062, z * 0.0062, 101, 4);
  let h = (n - 0.5) * 24;

  // Mountain range to the north (-z).
  const ridge = 1 - Math.abs(fbm(x * 0.0042 + 11, z * 0.0042 + 7, 202, 3) - 0.5) * 2;
  h += Math.pow(Math.max(0, ridge), 2.4) * 58 * smoothstep(-96, -250, z);

  // Lake basin south-east of the spawn.
  const lakeDist = Math.hypot(x - 150, z + 40);
  if (lakeDist < 96) h -= Math.pow(1 - lakeDist / 96, 2) * 26;

  // River winding north to south.
  const rd = Math.abs(x - riverCenter(z));
  if (rd < 26) h -= Math.pow(1 - rd / 26, 2) * 11;

  // Flattened plateaus for the landmarks.
  const cityD = Math.hypot(x - LANDMARKS.city.x, z - LANDMARKS.city.z);
  if (cityD < LANDMARKS.city.r + 30) {
    const t = smoothstep(LANDMARKS.city.r + 30, LANDMARKS.city.r - 30, cityD);
    h = h * (1 - t) + 4.2 * t;
  }
  const baseD = Math.hypot(x - LANDMARKS.base.x, z - LANDMARKS.base.z);
  if (baseD < LANDMARKS.base.r + 26) {
    const t = smoothstep(LANDMARKS.base.r + 26, LANDMARKS.base.r - 26, baseD);
    h = h * (1 - t) + 6.5 * t;
  }
  const spawnD = Math.hypot(x - LANDMARKS.spawn.x, z - LANDMARKS.spawn.z);
  if (spawnD < 46) {
    const t = smoothstep(46, 14, spawnD);
    h = h * (1 - t) + 1.6 * t;
  }
  return h;
}

export function rubbleNoise(x, z) {
  return noise2(x, z, 991);
}

export function slopeAt(x, z) {
  const d = 1.5;
  const dx = heightAt(x + d, z) - heightAt(x - d, z);
  const dz = heightAt(x, z + d) - heightAt(x, z - d);
  return Math.sqrt(dx * dx + dz * dz) / (2 * d);
}

export function inWater(x, z) {
  return heightAt(x, z) < WATER_LEVEL + 0.25;
}

export function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function randomSpawnNear(cx, cz, radius, seed) {
  for (let i = 0; i < 24; i++) {
    const a = hash2(Math.floor(cx * 7 + i), Math.floor(cz * 3 - i), seed) * Math.PI * 2;
    const r = radius * (0.35 + 0.65 * hash2(i, Math.floor(cx + cz), seed + 3));
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    if (Math.abs(x) > WORLD_HALF - 12 || Math.abs(z) > WORLD_HALF - 12) continue;
    if (heightAt(x, z) > WATER_LEVEL + 0.8) return { x, z };
  }
  return { x: cx, z: cz };
}

export function safeSpawn(seed = 1337) {
  const p = randomSpawnNear(LANDMARKS.spawn.x, LANDMARKS.spawn.z, LANDMARKS.spawn.r * 0.8, seed);
  return { x: p.x, z: p.z, y: heightAt(p.x, p.z) };
}

// ---------------------------------------------------------------------------
// Resource nodes: derived purely from coordinates so every peer agrees.
// ---------------------------------------------------------------------------
const NODE_GRID = 14;

function zoneOf(x, z) {
  if (Math.hypot(x - LANDMARKS.city.x, z - LANDMARKS.city.z) < LANDMARKS.city.r) return 'city';
  if (Math.hypot(x - LANDMARKS.base.x, z - LANDMARKS.base.z) < LANDMARKS.base.r) return 'base';
  if (Math.hypot(x - LANDMARKS.cave.x, z - LANDMARKS.cave.z) < LANDMARKS.cave.r) return 'cave';
  return 'wild';
}

export function generateNodes() {
  const nodes = [];
  const max = Math.floor(WORLD_HALF / NODE_GRID) - 1;
  for (let i = -max; i <= max; i++) {
    for (let j = -max; j <= max; j++) {
      const r = hash2(i, j, 4242);
      const zone = zoneOf(i * NODE_GRID, j * NODE_GRID);
      let type = null;

      if (zone === 'city' || zone === 'base') {
        if (r > 0.86) type = 'crate';
        else if (r > 0.68) type = 'scrap';
        else if (r > 0.6) type = 'bush';
      } else if (zone === 'cave') {
        if (r > 0.93) type = 'crystal';
        else if (r > 0.72) type = 'rock';
        else if (r > 0.66) type = 'crate';
      } else {
        if (r > 0.9) type = 'rock';
        else if (r > 0.58) type = 'tree';
        else if (r > 0.5) type = 'bush';
      }
      if (!type) continue;

      const seed = hash2(i, j, 777);
      const x = i * NODE_GRID + (seed - 0.5) * NODE_GRID * 0.8;
      const z = j * NODE_GRID + (hash2(j, i, 991) - 0.5) * NODE_GRID * 0.8;
      const h = heightAt(x, z);
      if (h < WATER_LEVEL + 0.7) continue;
      const slope = slopeAt(x, z);
      if (slope > 0.85) continue;
      nodes.push({
        id: `${i}:${j}`,
        type,
        x: Math.round(x * 100) / 100,
        z: Math.round(z * 100) / 100,
        charges: type === 'tree' ? 5 : type === 'rock' ? 4 : type === 'crate' ? 1 : 3,
      });
    }
  }
  return nodes;
}

// Static scenery (ruined city blocks, base structures, cave mouth) - client only.
export function generateScenery() {
  const out = [];
  // Abandoned city grid.
  const c = LANDMARKS.city;
  for (let gx = -3; gx <= 3; gx++) {
    for (let gz = -3; gz <= 3; gz++) {
      const r = hash2(gx, gz, 5566);
      if (r < 0.32) continue;
      const x = c.x + gx * 19 + (r - 0.5) * 5;
      const z = c.z + gz * 19;
      const h = heightAt(x, z);
      if (h < WATER_LEVEL + 1) continue;
      out.push({
        kind: 'ruin',
        x,
        z,
        y: h,
        w: 7 + r * 9,
        d: 6 + hash2(gz, gx, 55) * 9,
        h: 6 + r * 20,
        rot: Math.floor(r * 4) * 0.25,
      });
    }
  }
  // Military base: hangars, antennas, shipping containers.
  const b = LANDMARKS.base;
  for (let k = 0; k < 9; k++) {
    const x = b.x + (hash2(k, 1, 808) - 0.5) * 92;
    const z = b.z + (hash2(k, 2, 809) - 0.5) * 92;
    const h = heightAt(x, z);
    if (h < WATER_LEVEL + 1) continue;
    out.push({
      kind: k % 3 === 0 ? 'hangar' : k % 3 === 1 ? 'container' : 'antenna',
      x,
      z,
      y: h,
      w: 10 + hash2(k, 3, 810) * 8,
      d: 7 + hash2(k, 4, 811) * 6,
      h: k % 3 === 0 ? 5.5 : k % 3 === 1 ? 2.6 : 12,
      rot: hash2(k, 5, 812) * Math.PI,
    });
  }
  // Cave mouth and boulders.
  const cv = LANDMARKS.cave;
  out.push({ kind: 'cavemouth', x: cv.x, z: cv.z, y: heightAt(cv.x, cv.z), w: 14, d: 10, h: 8, rot: 0.4 });
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    const x = cv.x + Math.cos(a) * (30 + hash2(k, 7, 1) * 12);
    const z = cv.z + Math.sin(a) * (30 + hash2(k, 8, 2) * 12);
    const h = heightAt(x, z);
    if (h < WATER_LEVEL + 0.6) continue;
    out.push({ kind: 'boulder', x, z, y: h, w: 3 + hash2(k, 9, 3) * 5, d: 3, h: 3.5, rot: a });
  }
  return out;
}
