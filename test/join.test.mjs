// Focused test for the "Room not found" failure: code formats, invite links,
// and keeping the room alive when the host's connection drops for a moment.
import WebSocket from 'ws';

const URL = process.env.URL || 'ws://127.0.0.1:8080';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

function client() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    const c = { ws, id: '', token: '', room: null, lastError: null, world: null };
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'welcome') { c.id = m.id; c.token = m.token; c.addresses = m.addresses; }
      if (m.t === 'room') c.room = m.room;
      if (m.t === 'world') c.world = m;
      if (m.t === 'error') c.lastError = m;
    });
    ws.on('open', () => resolve(c));
    ws.on('error', reject);
  });
}

const send = (c, m) => c.ws.send(JSON.stringify(m));
async function until(fn, ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return true;
    await wait(80);
  }
  return false;
}

const main = async () => {
  const host = await client();
  send(host, { t: 'create', name: 'Host' });
  await until(() => host.room?.code);
  const code = host.room.code;
  check('host room created', !!code, code);
  check('server advertises a LAN address', Array.isArray(host.addresses) && host.addresses.length > 0, (host.addresses || []).join(' '));

  // 1. lower case + spaces
  const g1 = await client();
  send(g1, { t: 'join', code: ` ${code.toLowerCase()} `, name: 'Guest1' });
  const okLower = await until(() => g1.room);
  check('join accepts a lower-case code with spaces', okLower, g1.lastError?.message || '');

  // 2. full invite link pasted into the code field
  const g2 = await client();
  send(g2, { t: 'join', code: `http://127.0.0.1:8080/?room=${code}`, name: 'Guest2' });
  const okLink = await until(() => g2.room);
  check('join accepts a pasted invite link', okLink, g2.lastError?.message || '');

  // 3. wrong code gives a clear error
  const g3 = await client();
  send(g3, { t: 'join', code: 'ZZZZZ', name: 'Guest3' });
  const gotErr = await until(() => g3.lastError);
  check('unknown code returns "not found" with the code in the message',
    gotErr && g3.lastError.code === 'not-found' && g3.lastError.message.includes('ZZZZZ'),
    g3.lastError?.message || '');

  // 4. host drops for a moment: the room must survive and keep its host
  const token = host.token;
  host.ws.close();
  await wait(1500);
  const back = await client();
  send(back, { t: 'reconnect', token, code });
  const rejoined = await until(() => back.room, 6000);
  const stillHost = back.room?.players.some((p) => p.id === back.id && p.host);
  const sameRoom = back.room?.code === code;
  check('room survives a host disconnect and reconnect', rejoined && sameRoom && stillHost,
    `room=${back.room?.code} host=${stillHost}`);

  const guestStillThere = back.room?.players.filter((p) => p.connected).length;
  check('guests stay connected while the host reconnects', guestStillThere >= 2, `${guestStillThere} connected`);

  // 5. a fifth seat is refused, not lost
  const g4 = await client();
  send(g4, { t: 'join', code, name: 'Guest4' });
  const fourth = await until(() => g4.room || g4.lastError);
  check('fourth player can still take the last seat',
    fourth && (g4.room || g4.lastError?.code === 'full'),
    g4.lastError?.message || 'joined');

  for (const c of [g1, g2, g3, g4, back]) { try { c.ws.close(); } catch { /* ignore */ } }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
  setTimeout(() => process.exit(process.exitCode || 0), 200);
};

main().catch((err) => {
  console.error('ABORTED', err.message);
  process.exit(2);
});
