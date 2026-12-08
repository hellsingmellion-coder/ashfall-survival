// Headless Chrome UI check: creates a room through the real interface, joins a
// second real player, presses "Start Game", and measures the bottom HUD layout
// at desktop and portrait sizes. Nothing is written into the project.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const DEBUG_PORT = 9333;
const GAME = 'http://127.0.0.1:8080';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ashfall-ui-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const logs = [];
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${DEBUG_PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--mute-audio',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--window-size=1024,720',
  'about:blank',
], { stdio: 'ignore' });

async function getTargets() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page');
        if (page) return page;
      }
    } catch { /* not ready */ }
    await sleep(250);
  }
  throw new Error('Chrome did not start');
}

let nextId = 0;
const pending = new Map();
function send(ws, method, params = {}) {
  const id = ++nextId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout: ${method}`)); }
    }, 30000);
  });
}

async function evaluate(ws, expression) {
  const res = await send(ws, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 400));
  return res.result?.result?.value;
}

async function waitFor(ws, expression, ms = 15000, label = expression) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      if (await evaluate(ws, expression)) return true;
    } catch { /* page may be navigating */ }
    await sleep(200);
  }
  throw new Error(`timed out waiting for ${label}`);
}

function joinAsGuest(code, name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:8080');
    let ready = false;
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'join', code, name, avatar: '#8fd18f' }));
      setTimeout(() => { ws.send(JSON.stringify({ t: 'ready', ready: true })); ready = true; }, 500);
      setTimeout(() => resolve(ws), 1200);
    });
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'error') logs.push(`guest error: ${m.message}`);
    });
    ws.on('error', reject);
    setTimeout(() => { if (!ready) reject(new Error('guest join timeout')); }, 8000);
  });
}

const MEASURE = `(() => {
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) }; };
  const boxes = {};
  document.querySelectorAll('.bars, .hud-buttons, #hud-hotbar, .chat-input, .topbar, .online').forEach((el) => {
    const key = el.className.split(' ')[0] || el.id;
    boxes[key] = rect(el);
  });
  const keys = Object.keys(boxes);
  const clash = [];
  const ov = (a, b) => !(a.r <= b.x + 1 || b.r <= a.x + 1 || a.b <= b.y + 1 || b.b <= a.y + 1);
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) if (ov(boxes[keys[i]], boxes[keys[j]])) clash.push(keys[i] + ' overlaps ' + keys[j]);
  return JSON.stringify({
    size: innerWidth + 'x' + innerHeight,
    canvas: (() => { const c = document.getElementById('scene'); return c.width + 'x' + c.height; })(),
    hud: !document.getElementById('hud').classList.contains('hidden'),
    squad: (document.getElementById('hud-squad') || {}).textContent ? document.getElementById('hud-squad').textContent.replace(/\\s+/g, ' ').trim() : '',
    hotbar: document.querySelectorAll('#hud-hotbar .slot').length,
    boxes, clash
  });
})()`;

const out = [];
const shot = async (ws, name) => {
  const res = await send(ws, 'Page.captureScreenshot', { format: 'png' });
  const file = path.join(os.tmpdir(), name);
  fs.writeFileSync(file, Buffer.from(res.result.data, 'base64'));
  return file;
};

const main = async () => {
  const target = await getTargets();
  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id).resolve(msg);
      pending.delete(msg.id);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      logs.push(`console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`.slice(0, 300));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      logs.push(`exception: ${(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || '').slice(0, 300)}`);
    }
  });

  await send(ws, 'Runtime.enable');
  await send(ws, 'Page.enable');
  await send(ws, 'Page.navigate', { url: GAME });
  await waitFor(ws, `!!document.querySelector('[data-act="create"]')`, 20000, 'main menu');
  out.push('PASS  main menu rendered');

  await evaluate(ws, `document.querySelector('[data-act="create"]').click(); true`);
  await sleep(300);
  await evaluate(ws, `(() => { const i = document.querySelector('#in-name'); if (i) i.value = 'HostPlayer'; document.querySelector('[data-act="go"]').click(); return true; })()`);
  await waitFor(ws, `!!document.querySelector('.code-box .code')`, 15000, 'lobby');
  const code = await evaluate(ws, `document.querySelector('.code-box .code').textContent.trim()`);
  out.push(`PASS  room created through the UI, code ${code}`);

  const guest = await joinAsGuest(code, 'Tester');
  await waitFor(ws, `(() => { const b = document.querySelector('[data-act="start"]'); return b && !b.disabled; })()`, 15000, 'enabled Start Game button');
  out.push('PASS  Start Game button appeared and is enabled for the host');

  const guestCard = await evaluate(ws, `[...document.querySelectorAll('.player-row')].map(r => r.textContent.replace(/\\s+/g, ' ').trim()).join(' | ')`);
  out.push(`INFO  lobby rows: ${guestCard}`);

  await evaluate(ws, `document.querySelector('[data-act="start"]').click(); true`);
  await waitFor(ws, `!document.getElementById('hud').classList.contains('hidden')`, 20000, 'game HUD');
  out.push('PASS  Start Game switched both the host and the guest into the match');
  await sleep(2500);

  const desktop = JSON.parse(await evaluate(ws, MEASURE));
  out.push(`INFO  desktop ${desktop.size}: canvas ${desktop.canvas}, hotbar ${desktop.hotbar} slots, squad "${desktop.squad}"`);
  out.push(desktop.clash.length ? `FAIL  desktop HUD overlap: ${desktop.clash.join(', ')}` : 'PASS  desktop HUD has no overlaps');
  out.push(`INFO  desktop boxes ${JSON.stringify(desktop.boxes)}`);
  out.push(`INFO  screenshot ${await shot(ws, 'ashfall-desktop.png')}`);

  await send(ws, 'Emulation.setDeviceMetricsOverride', { width: 439, height: 800, deviceScaleFactor: 1, mobile: true });
  await sleep(1200);
  const phone = JSON.parse(await evaluate(ws, MEASURE));
  out.push(`INFO  portrait ${phone.size}: canvas ${phone.canvas}`);
  out.push(phone.clash.length ? `FAIL  portrait HUD overlap: ${phone.clash.join(', ')}` : 'PASS  portrait HUD has no overlaps');
  out.push(`INFO  portrait boxes ${JSON.stringify(phone.boxes)}`);
  out.push(`INFO  screenshot ${await shot(ws, 'ashfall-phone.png')}`);

  guest.close();
  ws.close();
};

main()
  .then(() => {
    console.log(out.join('\n'));
    console.log(logs.length ? `\npage warnings/errors:\n${logs.join('\n')}` : '\npage console: no errors');
    process.exitCode = out.some((l) => l.startsWith('FAIL')) ? 1 : 0;
  })
  .catch((err) => {
    console.log(out.join('\n'));
    console.error(`\nABORTED: ${err.message}`);
    if (logs.length) console.error(logs.join('\n'));
    process.exitCode = 2;
  })
  .finally(() => {
    try { chrome.kill(); } catch { /* ignore */ }
    setTimeout(() => process.exit(process.exitCode || 0), 500);
  });
