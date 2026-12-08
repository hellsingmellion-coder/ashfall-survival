import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room } from './room.js';
import { AVATARS } from '../web/src/shared/gamedata.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 8080);
// 0.0.0.0 lets other devices on the same Wi-Fi join. Use HOST=127.0.0.1 to keep it local only.
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');

/** Addresses a friend on the same network can open. */
function lanUrls() {
  const list = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) list.push(`http://${net.address}:${PORT}`);
    }
  }
  return list;
}

/** Accepts "ABCDE", "abc de", "http://host/?room=ABCDE" or a full invite link. */
function normalizeCode(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.includes('/') || s.includes('?')) {
    const fromQuery = s.match(/[?&]room=([A-Za-z0-9]+)/i);
    if (fromQuery) s = fromQuery[1];
    else {
      const cleaned = s.split(/[?#]/)[0];
      s = cleaned.split('/').filter(Boolean).pop() || '';
    }
  }
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function welcomeMessage(ws, id, token) {
  return { t: 'welcome', id, token, avatars: AVATARS, addresses: lanUrls(), publicUrl: PUBLIC_URL };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function serveStatic(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: countPlayers() }));
    return;
  }
  let filePath = path.join(DIST, decodeURIComponent(url.pathname));
  if (!filePath.startsWith(DIST)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Client build not found. Run: npm run build');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(serveStatic);
const wss = new WebSocketServer({ server });

/** @type {Map<string, Room>} */
const rooms = new Map();
/** @type {Map<string, {room: Room, playerId: string}>} */
const tokens = new Map();

let nextPlayerId = 1;

function countPlayers() {
  let n = 0;
  for (const room of rooms.values()) n += room.players.size;
  return n;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newRoomCode() {
  for (let attempt = 0; attempt < 500; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
  return 'R' + Date.now().toString(36).toUpperCase().slice(-4);
}

function newToken() {
  return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

function sanitizeName(raw) {
  const s = String(raw || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  return s || 'Survivor';
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function fail(ws, message, code) {
  send(ws, { t: 'error', message, code });
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.playerId = 'p' + nextPlayerId++;
  ws.token = newToken();
  ws.room = null;
  ws.on('pong', () => { ws.isAlive = true; });
  send(ws, welcomeMessage(ws, ws.playerId, ws.token));

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return fail(ws, 'Malformed message');
    }
    if (!msg || typeof msg.t !== 'string') return fail(ws, 'Malformed message');

    switch (msg.t) {
      case 'create': {
        if (ws.room) return fail(ws, 'Already in a room');
        const code = newRoomCode();
        const room = new Room(code, (r) => {
          if (r.players.size === 0) rooms.delete(code);
        });
        rooms.set(code, room);
        const p = room.addPlayer(ws, sanitizeName(msg.name), msg.avatar, msg.token || ws.token);
        if (!p) return fail(ws, 'Could not create the room', 'create-failed');
        tokens.set(msg.token || ws.token, { room, playerId: p.id });
        room.setHost(p.id);
        send(ws, welcomeMessage(ws, p.id, msg.token || ws.token));
        room.broadcastLobby();
        break;
      }
      case 'join': {
        if (ws.room) return fail(ws, 'Already in a room');
        const code = normalizeCode(msg.code);
        if (code.length < 4) return fail(ws, 'That room code is too short.', 'bad-code');
        const room = rooms.get(code);
        if (!room) {
          return fail(ws, `Room ${code} is not on this server. Open the exact invite link the host sent, or check the code and the server address.`, 'not-found');
        }
        if (room.started) return fail(ws, 'This match already started.', 'started');
        if (room.players.size >= 4) return fail(ws, 'This room is full (4/4).', 'full');
        const p = room.addPlayer(ws, sanitizeName(msg.name), msg.avatar, msg.token || ws.token);
        if (!p) return fail(ws, 'Could not join the room', 'join-failed');
        tokens.set(msg.token || ws.token, { room, playerId: p.id });
        send(ws, welcomeMessage(ws, p.id, msg.token || ws.token));
        room.broadcastLobby();
        break;
      }
      case 'reconnect': {
        const token = String(msg.token || '');
        const rec = tokens.get(token);
        if (!rec) return fail(ws, 'No saved session', 'no-session');
        const room = rooms.get(rec.room.code);
        if (!room) return fail(ws, 'Room closed', 'closed');
        const p = room.rebind(ws, rec.playerId, normalizeCode(msg.code));
        if (!p) return fail(ws, 'Session expired', 'expired');
        ws.token = token;
        send(ws, welcomeMessage(ws, p.id, token));
        room.broadcastLobby();
        if (room.started) room.sendWorld(p);
        break;
      }
      case 'leave': {
        if (!ws.room) return;
        const room = ws.room;
        room.removePlayer(ws.playerId, 'left');
        ws.room = null;
        if (room.players.size === 0) rooms.delete(room.code);
        break;
      }
      default: {
        const room = ws.room;
        if (!room) return fail(ws, 'Not in a room');
        room.handle(ws.playerId, msg);
      }
    }
  });

  ws.on('close', () => {
    if (ws.room) ws.room.markDisconnected(ws.playerId);
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
}, 25000);

setInterval(() => {
  for (const [code, room] of rooms) {
    if (room.isFinished()) rooms.delete(code);
  }
}, 10000);

server.listen(PORT, HOST, () => {
  console.log(`[ashfall] authoritative server listening on ${HOST}:${PORT}`);
  console.log(`[ashfall] this PC:            http://127.0.0.1:${PORT}`);
  for (const url of lanUrls()) console.log(`[ashfall] same Wi-Fi network: ${url}`);
  if (PUBLIC_URL) console.log(`[ashfall] public address:    ${PUBLIC_URL}`);
  console.log('[ashfall] a friend on another network needs a tunnel: cloudflared tunnel --url http://127.0.0.1:' + PORT);
});
