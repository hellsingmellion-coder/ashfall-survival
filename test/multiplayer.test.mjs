// Four real WebSocket clients against the authoritative server.
// Run with:  bun test/multiplayer.test.mjs   (server must be running)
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
    const c = { ws, id: '', token: '', room: null, world: null, self: null, snap: null, events: [], lastError: null, closed: false };
    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      switch (m.t) {
        case 'welcome': c.id = m.id; c.token = m.token; break;
        case 'room': c.room = m.room; break;
        case 'world': c.world = m; break;
        case 'self': c.self = m; break;
        case 's':
          c.snap = m;
          if (m.ev) c.events.push(...m.ev);
          break;
        case 'error': c.lastError = m; break;
        default: break;
      }
    });
    ws.on('open', () => resolve(c));
    ws.on('error', (err) => reject(err));
    ws.on('close', () => { c.closed = true; });
  });
}

const send = (c, m) => { if (!c.closed) c.ws.send(JSON.stringify(m)); };

async function until(fn, timeout = 6000, step = 60) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (fn()) return true;
    await wait(step);
  }
  return false;
}

function selfPos(c) {
  if (!c.snap) return null;
  const entry = c.snap.p.find((p) => p[0] === c.id);
  return entry ? { x: entry[1], z: entry[2] } : null;
}

function nearestNode(c, type) {
  let best = null;
  let bestD = Infinity;
  const me = selfPos(c);
  if (!me) return null;
  for (const n of c.world.nodes) {
    if (n[1] !== type || n[4] <= 0) continue;
    const d = Math.hypot(n[2] - me.x, n[3] - me.z);
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

async function walkTo(c, x, z, radius = 2.2) {
  for (let i = 0; i < 400; i++) {
    const cur = selfPos(c);
    if (!cur) { await wait(100); continue; }
    const dx = x - cur.x;
    const dz = z - cur.z;
    const d = Math.hypot(dx, dz);
    if (d <= radius) return true;
    const step = Math.min(0.7, d);
    send(c, { t: 'in', x: cur.x + (dx / d) * step, z: cur.z + (dz / d) * step, ry: Math.atan2(dx, dz), anim: 'run', sp: true });
    await wait(70);
  }
  return false;
}

function invCount(c, id) {
  if (!c.self?.inv) return 0;
  return c.self.inv.filter((s) => s.id === id).reduce((n, s) => n + s.qty, 0);
}

const main = async () => {
  const clients = [];
  try {
    // 1. four players join one private room
    const host = await connect();
    clients.push(host);
    send(host, { t: 'create', name: 'Host' });
    const created = await until(() => host.room && host.room.code);
    check('room created with an invite code', created, host.room?.code || '');
    const code = host.room.code;

    for (let i = 2; i <= 4; i++) {
      const c = await connect();
      clients.push(c);
      send(c, { t: 'join', code, name: `Player${i}`, avatar: '#6fa8dc' });
      await until(() => c.room);
    }
    const allIn = await until(() => host.room?.players.length === 4);
    check('four players are in the same room', allIn, `${host.room?.players.length}/4`);

    // 2. room capacity
    const fifth = await connect();
    clients.push(fifth);
    send(fifth, { t: 'join', code, name: 'Fifth' });
    const rejected = await until(() => fifth.lastError);
    check('a fifth player is rejected (max 4)', rejected && fifth.lastError?.code === 'full', fifth.lastError?.code || '');

    // 3. host cannot start before others are ready
    send(host, { t: 'start' });
    await wait(400);
    check('host start is blocked while players are not ready', host.lastError?.code === 'not-ready', host.lastError?.code || 'no error');

    // 4. ready + start
    for (const c of clients.slice(1, 4)) send(c, { t: 'ready', ready: true });
    await until(() => host.room?.players.filter((p) => p.ready).length === 3);
    send(host, { t: 'start' });
    const allWorld = await until(() => clients.slice(0, 4).every((c) => c.world), 8000);
    check('all four clients receive the same world', allWorld, `${host.world?.nodes.length || 0} resource nodes`);

    const seeds = new Set(clients.slice(0, 4).map((c) => c.world?.seed));
    check('world is identical for every player', seeds.size === 1, `seeds=${[...seeds].join(',')}`);

    // 5. movement synchronisation
    const target = { x: 6, z: -4 };
    await walkTo(host, target.x, target.z);
    await wait(400);
    const seen = clients.slice(1, 4).every((c) => {
      const p = c.snap?.p.find((e) => e[0] === host.id);
      return p && Math.hypot(p[1] - target.x, p[2] - target.z) < 2.5;
    });
    const mine = selfPos(host);
    check('other players see the host move (server-authoritative)', seen, `host at ${mine?.x.toFixed(1)},${mine?.z.toFixed(1)}`);

    // 6. server rejects teleports
    const before = selfPos(host);
    send(host, { t: 'in', x: before.x + 60, z: before.z + 60, ry: 0, anim: 'run', sp: true });
    await wait(350);
    const after = selfPos(host);
    const jumped = after ? Math.hypot(after.x - before.x, after.z - before.z) : 999;
    check('server rejects out-of-range movement (60 m jump clamped)', jumped < 8,
      `moved ${jumped.toFixed(2)} m of the 60 m requested`);

    // 7. gather resources
    const tree = nearestNode(host, 'tree');
    const rock = nearestNode(host, 'rock');
    check('resource nodes exist in the world', !!tree && !!rock, `tree=${tree ? tree[0] : '-'} rock=${rock ? rock[0] : '-'}`);
    if (tree) {
      await walkTo(host, tree[2], tree[3], 2.4);
      for (let i = 0; i < 3; i++) {
        send(host, { t: 'gather', id: tree[0] });
        await wait(650);
      }
      check('harvesting adds wood to the inventory', invCount(host, 'wood') >= 3, `wood=${invCount(host, 'wood')}`);
    }
    if (rock) {
      await walkTo(host, rock[2], rock[3], 2.1);
      for (let i = 0; i < 3; i++) {
        send(host, { t: 'gather', id: rock[0] });
        await wait(650);
      }
      check('mining adds stone to the inventory', invCount(host, 'stone') >= 2, `stone=${invCount(host, 'stone')}`);
    }
    if (tree && invCount(host, 'wood') < 8) {
      await walkTo(host, tree[2], tree[3], 2.4);
      for (let i = 0; i < 3; i++) {
        send(host, { t: 'gather', id: tree[0] });
        await wait(650);
      }
    }

    // 8. crafting
    if (invCount(host, 'wood') >= 3 && invCount(host, 'stone') >= 2) {
      send(host, { t: 'craft', id: 'axe' });
      await until(() => invCount(host, 'axe') > 0, 3000);
      check('crafting an axe consumes materials and adds the tool', invCount(host, 'axe') === 1,
        `axe=${invCount(host, 'axe')} wood=${invCount(host, 'wood')} stone=${invCount(host, 'stone')}`);
    } else {
      check('crafting an axe consumes materials and adds the tool', false, 'not enough materials gathered');
    }

    // 9. building appears for everyone
    host.lastError = null;
    const pos = selfPos(host);
    send(host, { t: 'build', type: 'wall', x: pos.x + 2.5, z: pos.z, rot: 0 });
    const builtEverywhere = await until(
      () => clients.slice(0, 4).every((c) => c.events.some((ev) => ev[0] === 'build')),
      4000,
    );
    check('a completed construction is broadcast to all players', builtEverywhere,
      host.lastError ? host.lastError.message : `wall built with wood=${invCount(host, 'wood')}, stone=${invCount(host, 'stone')}`);

    // 10. private room protection
    const outsider = await connect();
    clients.push(outsider);
    send(outsider, { t: 'join', code: 'ZZZZZ', name: 'Outsider' });
    const denied = await until(() => outsider.lastError);
    check('joining a private room requires its code', denied && outsider.lastError?.code === 'not-found', outsider.lastError?.code || '');

    // 11. reconnection keeps the same character
    const drop = clients[3];
    const dropId = drop.id;
    drop.ws.close();
    await wait(600);
    const back = await connect();
    clients.push(back);
    send(back, { t: 'reconnect', token: drop.token, code });
    const rejoined = await until(() => back.world && back.id === dropId, 6000);
    check('a disconnected player can reconnect to the same character', rejoined, `id=${back.id}`);

    // 12. enemies have one shared state
    const enemyIds = clients.slice(0, 3).map((c) => (c.snap?.e || []).map((e) => e[0]).sort().join(','));
    await wait(500);
    const consistent = new Set(enemyIds).size === 1;
    check('every player sees the same enemy set', consistent, `${(host.snap?.e || []).length} enemies`);

    // 13. inventory is per player
    check('inventories are independent per player', invCount(clients[1], 'axe') === 0 && invCount(host, 'axe') === 1,
      `host axe=${invCount(host, 'axe')}, player2 axe=${invCount(clients[1], 'axe')}`);
  } catch (err) {
    check('test run completed without exceptions', false, String(err && err.message));
  } finally {
    for (const c of clients) { try { c.ws.close(); } catch { /* ignore */ } }
    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length) {
      console.log('failed:', failed.map((f) => f.name).join(' | '));
      process.exitCode = 1;
    }
    setTimeout(() => process.exit(process.exitCode || 0), 300);
  }
};

main();
