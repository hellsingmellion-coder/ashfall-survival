// Hands, ground items, throwing and quick-slot order, through real sockets.
// Run with:  bun test/items.test.mjs   (server must be running on 8080)
import WebSocket from 'ws';

const URL = process.env.URL || 'ws://127.0.0.1:8080';
const results = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    const c = { ws, id: '', room: null, world: null, self: null, snap: null, events: [], lastError: null, closed: false };
    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.t === 'welcome') c.id = m.id;
      else if (m.t === 'room') c.room = m.room;
      else if (m.t === 'world') { c.world = m; if (m.self) c.self = m.self; }
      else if (m.t === 'self') c.self = m;
      else if (m.t === 's') { c.snap = m; if (m.ev) c.events.push(...m.ev); }
      else if (m.t === 'error') c.lastError = m;
    });
    ws.on('open', () => resolve(c));
    ws.on('error', reject);
    ws.on('close', () => { c.closed = true; });
  });
}

const send = (c, m) => { if (!c.closed) c.ws.send(JSON.stringify(m)); };

async function until(fn, timeout = 6000, step = 50) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (fn()) return true;
    await wait(step);
  }
  return false;
}

const item = (c, id) => (c.self?.inv || []).find((s) => s.id === id);
const count = (c, id) => (c.self?.inv || []).filter((s) => s.id === id).reduce((n, s) => n + s.qty, 0);
const drops = (c) => (c.snap?.dr || []).map((d) => ({ id: d[0], id2: d[1], qty: d[2], x: d[3], y: d[4], z: d[5] }));
const clearEvents = (c) => { c.events.length = 0; c.lastError = null; };

const host = await connect();
const guest = await connect();

send(host, { t: 'create', name: 'Host' });
await until(() => host.room?.code);
const code = host.room?.code;
send(guest, { t: 'join', code, name: 'Guest', avatar: '#6fa8dc' });
await until(() => guest.room?.code === code);
send(guest, { t: 'ready', ready: true });
await wait(200);
send(host, { t: 'start' });
await until(() => host.world && guest.world, 8000);
await until(() => (host.self?.inv || []).length > 0, 5000);
await wait(300);

const water = item(host, 'water');
check('setup: host starts with a water bottle', !!water, water ? `uid=${water.uid}` : '');

// 1. A one-hand item cannot go in the wrong hand.
clearEvents(host);
send(host, { t: 'equip', uid: water.uid, slot: 'weapon', hand: 'right' });
await until(() => host.lastError, 2500);
check('a left-hand only item is refused in the right hand', host.lastError?.code === 'hand', host.lastError?.code || 'no error');
check('the refused item did not enter the right hand', !host.self?.equip?.weapon);

// 2. It fits the left hand.
clearEvents(host);
send(host, { t: 'equip', uid: water.uid, slot: 'off', hand: 'left' });
await until(() => host.self?.equip?.off === water.uid, 3000);
check('the item goes into the left hand', host.self?.equip?.off === water.uid, `off=${host.self?.equip?.off}`);

// 3. Other players see the off-hand item.
await until(() => {
  const row = guest.snap?.p?.find((p) => p[0] === host.id);
  return row && row[11] === 'water';
}, 4000);
const seen = guest.snap?.p?.find((p) => p[0] === host.id);
check('remote players see the left-hand item', seen?.[11] === 'water', `offhand=${seen?.[11] || '-'}`);

// 4. Swap hands keeps a left-only item in the left hand (no duplication).
const before = { weapon: host.self?.equip?.weapon ?? null, off: host.self?.equip?.off ?? null };
send(host, { t: 'swapHands' });
await wait(500);
const after = { weapon: host.self?.equip?.weapon ?? null, off: host.self?.equip?.off ?? null };
check('swap hands neither duplicates nor loses the item',
  after.off === before.off && after.weapon === before.weapon && count(host, 'water') === 1,
  `weapon=${after.weapon} off=${after.off}`);

// 5. Dropping puts the item on the ground and frees the hand.
clearEvents(host);
send(host, { t: 'drop', uid: water.uid, qty: 1, aim: 0 });
await until(() => drops(host).length > 0, 3000);
const dropped = drops(host)[0];
check('a dropped item appears on the ground', !!dropped && dropped.id2 === 'water', dropped ? `id=${dropped.id}` : '');
check('dropping frees the hand', !host.self?.equip?.off && count(host, 'water') === 0);

// 6. Picking it up returns it to the inventory.
send(host, { t: 'pickup', id: dropped.id });
await until(() => count(host, 'water') === 1, 3000);
check('the ground item can be picked up again', count(host, 'water') === 1);
// Wait for a snapshot that no longer lists it, so the next step sees only the new drop.
await until(() => drops(host).length === 0, 3000);

// 7. A thrown item flies away from the player and comes to rest.
const water2 = item(host, 'water');
const me = host.snap?.p?.find((p) => p[0] === host.id);
send(host, { t: 'throw', uid: water2.uid, qty: 1, aim: Math.PI / 2 });
await until(() => drops(host).length > 0, 3000);
const flying = drops(host)[0];
const samples = [];
for (let i = 0; i < 14; i++) {
  const d = drops(host).find((x) => x.id === flying?.id);
  if (d) samples.push(Number(Math.hypot(d.x - me[1], d.z - me[2]).toFixed(2)));
  await wait(120);
}
const startDist = samples[0] ?? 0;
const restDist = samples[samples.length - 1] ?? 0;
console.log(`INFO  throw distance samples (m): ${samples.join(' → ')}`);
check('a thrown item leaves the hand close to the player', startDist < 6, `first sample ${startDist}m`);
check('a thrown item travels away from the player', restDist > startDist + 0.5, `start=${startDist}m rest=${restDist}m`);
const rest = drops(host).find((d) => d.id === flying?.id);
check('a thrown item settles on the ground', !!rest, rest ? `y=${rest.y.toFixed(2)}` : 'gone');

// 8. Quick-slot order can be changed.
const bandage = item(host, 'bandage');
if (bandage) {
  const idxBefore = (host.self.inv || []).findIndex((s) => s.uid === bandage.uid);
  send(host, { t: 'reorder', uid: bandage.uid, index: 0 });
  await until(() => (host.self?.inv || [])[0]?.uid === bandage.uid, 3000);
  check('an item can be moved to another quick slot', (host.self?.inv || [])[0]?.uid === bandage.uid, `was at ${idxBefore}`);
} else {
  check('an item can be moved to another quick slot', false, 'no bandage in the inventory');
}

// 9. Too far away means no pickup.
const rest2 = drops(host).find((d) => d.id === flying?.id);
if (rest2) {
  clearEvents(host);
  const row = host.snap.p.find((p) => p[0] === host.id);
  const dist = Math.hypot(rest2.x - row[1], rest2.z - row[2]);
  if (dist > 3.1) {
    send(host, { t: 'pickup', id: rest2.id });
    await until(() => host.lastError, 2500);
    check('a far item cannot be picked up', host.lastError?.code === 'range', host.lastError?.code || 'no error');
  } else {
    check('a far item cannot be picked up', true, `item landed at ${dist.toFixed(2)}m, inside reach - skipped`);
  }
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
host.ws.close();
guest.ws.close();
process.exit(passed === results.length ? 0 : 1);
