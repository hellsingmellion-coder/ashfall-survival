// Development helper used by the testing docs: connects one extra real client
// to a private room and marks it ready. It does not play or simulate a player.
//   bun scripts/join-lobby.mjs <ROOM_CODE> [name] [seconds]
import WebSocket from 'ws';

const code = (process.argv[2] || '').toUpperCase();
const name = process.argv[3] || 'Tester';
const seconds = Number(process.argv[4] || 120);
const URL = process.env.URL || 'ws://127.0.0.1:8080';

if (!code) {
  console.error('usage: bun scripts/join-lobby.mjs <ROOM_CODE> [name] [seconds]');
  process.exit(1);
}

const ws = new WebSocket(URL);
ws.on('open', () => {
  ws.send(JSON.stringify({ t: 'join', code, name, avatar: '#8fd18f' }));
  console.log(`[helper] joining ${code} as ${name}`);
});
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString());
  if (m.t === 'welcome') {
    setTimeout(() => {
      ws.send(JSON.stringify({ t: 'ready', ready: true }));
      console.log('[helper] ready');
    }, 400);
  }
  if (m.t === 'room') {
    const names = m.room.players.map((p) => `${p.name}${p.ready ? '*' : ''}`).join(', ');
    console.log(`[helper] lobby ${m.room.players.length}/4 -> ${names}`);
  }
  if (m.t === 'world') console.log('[helper] match started; staying connected');
  if (m.t === 'error') console.error('[helper] server error:', m.message);
});
ws.on('close', () => console.log('[helper] disconnected'));
setTimeout(() => { ws.close(); process.exit(0); }, seconds * 1000);
