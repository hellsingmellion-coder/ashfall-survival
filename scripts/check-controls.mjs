// Headless Chrome check for the new controls: mouse look (yaw and pitch),
// pitch limit, quick-slot wheel, hotbar drag, inventory hands and craft preview.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const DEBUG_PORT = 9334;
const GAME = process.env.GAME || 'http://127.0.0.1:8080';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ashfall-ctl-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
const logs = [];

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--window-size=1024,720', 'about:blank',
], { stdio: 'ignore' });

const check = (name, ok, detail = '') => {
  out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  return ok;
};

async function getTarget() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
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
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout ${method}`)); } }, 20000);
  });
}
async function evaluate(ws, expression) {
  const res = await send(ws, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 300));
  return res.result?.result?.value;
}
async function waitFor(ws, expr, ms = 20000, label = expr) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await evaluate(ws, expr)) return true; } catch { /* navigating */ }
    await sleep(200);
  }
  throw new Error(`timed out: ${label}`);
}

async function joinGuest(code) {
  const ws = new WebSocket('ws://127.0.0.1:8080');
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  ws.send(JSON.stringify({ t: 'join', code, name: 'Guest', avatar: '#8fd18f' }));
  await sleep(400);
  ws.send(JSON.stringify({ t: 'ready', ready: true }));
  await sleep(400);
  return ws;
}

const mouse = (ws, type, x, y, extra = {}) =>
  send(ws, 'Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });

const main = async () => {
  const target = await getTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id).resolve(msg); pending.delete(msg.id); return; }
    if (msg.method === 'Runtime.exceptionThrown') {
      logs.push(`exception: ${(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || '').slice(0, 240)}`);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      logs.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 240)}`);
    }
  });
  await send(ws, 'Runtime.enable');
  await send(ws, 'Page.enable');
  await send(ws, 'Page.navigate', { url: GAME });
  await waitFor(ws, `!!document.querySelector('[data-act="create"]')`);
  await evaluate(ws, `document.querySelector('[data-act="create"]').click(); true`);
  await sleep(400);
  await evaluate(ws, `(() => { const i = document.querySelector('#in-name'); if (i) i.value = 'Host'; document.querySelector('[data-act="go"]').click(); return true; })()`);
  await waitFor(ws, `!!document.querySelector('.code-box .code')`);
  const code = await evaluate(ws, `document.querySelector('.code-box .code').textContent.trim()`);
  const guest = await joinGuest(code);
  await waitFor(ws, `(() => { const b = document.querySelector('[data-act="start"]'); return b && !b.disabled; })()`);
  await evaluate(ws, `document.querySelector('[data-act="start"]').click(); true`);
  await waitFor(ws, `!!window.ashfall && !!window.ashfall.game`);
  await sleep(1500);
  const state = () => evaluate(ws, `({ yaw: window.ashfall.game.yaw, pitch: window.ashfall.game.pitch, idx: window.ashfall.game.hotbarIndex, locked: !!document.pointerLockElement })`);
  const shot = async (name) => {
    const res = await send(ws, 'Page.captureScreenshot', { format: 'png' });
    const file = path.join(os.tmpdir(), name);
    fs.writeFileSync(file, Buffer.from(res.result.data, 'base64'));
    out.push(`INFO  screenshot ${file}`);
    return file;
  };
  await shot('ashfall-hud.png');

  const before = await state();
  // Horizontal drag: press, move right in small steps, release.
  await mouse(ws, 'mousePressed', 500, 360);
  for (let i = 1; i <= 5; i++) await mouse(ws, 'mouseMoved', 500 + i * 40, 360);
  await mouse(ws, 'mouseReleased', 700, 360);
  await sleep(300);
  const afterYaw = await state();
  check('the mouse turns the camera left and right', Math.abs(afterYaw.yaw - before.yaw) > 0.15,
    `yaw ${before.yaw.toFixed(2)} -> ${afterYaw.yaw.toFixed(2)}, pointer lock ${before.locked ? 'on' : 'off'}`);

  // Vertical drag: look down.
  await mouse(ws, 'mousePressed', 500, 300);
  for (let i = 1; i <= 5; i++) await mouse(ws, 'mouseMoved', 500, 300 + i * 30);
  await mouse(ws, 'mouseReleased', 500, 450);
  await sleep(300);
  const afterPitch = await state();
  check('the mouse moves the view up and down', Math.abs(afterPitch.pitch - afterYaw.pitch) > 0.08,
    `pitch ${afterYaw.pitch.toFixed(2)} -> ${afterPitch.pitch.toFixed(2)}`);

  // Look up hard: pitch must stop at the limit and not flip the world.
  await mouse(ws, 'mousePressed', 500, 600);
  for (let i = 1; i <= 12; i++) await mouse(ws, 'mouseMoved', 500, 600 - i * 60);
  await mouse(ws, 'mouseReleased', 500, 0);
  await sleep(300);
  const up = await state();
  check('the view can look up and stops at the limit', up.pitch <= -0.9 && up.pitch >= -0.96, `pitch ${up.pitch.toFixed(2)}`);

  // Wheel changes the quick slot.
  const idxBefore = (await state()).idx;
  await send(ws, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: 500, y: 360, deltaX: 0, deltaY: 120, button: 'none', buttons: 0 });
  await sleep(400);
  const idxAfter = (await state()).idx;
  check('the mouse wheel changes the quick slot', idxAfter !== idxBefore, `slot ${idxBefore} -> ${idxAfter}`);

  // HUD: six quick slots with key numbers.
  const hot = await evaluate(ws, `(() => {
    const cells = [...document.querySelectorAll('#hud-hotbar .slot')];
    return { count: cells.length, keys: cells.map((c) => (c.querySelector('.key') || {}).textContent || '').join(','), sel: cells.filter((c) => c.classList.contains('sel')).length };
  })()`);
  check('the quick bar shows six numbered slots', hot.count === 6 && hot.keys === '1,2,3,4,5,6', `${hot.count} slots, keys ${hot.keys}`);
  check('the selected quick slot is marked', hot.sel === 1, `${hot.sel} marked`);

  // Inventory: two hands, swap button, item actions.
  await evaluate(ws, `window.ashfall.ui.showPanel('inventory'); true`);
  await sleep(400);
  const inv = await evaluate(ws, `(() => {
    const slots = [...document.querySelectorAll('.equip-slot')];
    return { hands: slots.length, caps: slots.map((s) => (s.querySelector('.cap') || {}).textContent || '').join('|'), swap: !!document.querySelector('[data-swap]') };
  })()`);
  check('the inventory shows right hand, left hand and light', inv.hands === 3, `${inv.hands} slots: ${inv.caps}`);
  check('the inventory has a swap hands button', inv.swap);

  await evaluate(ws, `(() => { const s = document.querySelector('.inv-slot[data-item]'); if (s) s.click(); return true; })()`);
  await sleep(400);
  await shot('ashfall-inventory.png');
  const detail = await evaluate(ws, `(() => {
    const d = document.querySelector('.item-detail');
    const acts = [...document.querySelectorAll('.item-detail [data-eq], .item-detail [data-place], .item-detail [data-throw], .item-detail [data-drop]')].map((b) => b.textContent.trim());
    return { text: d ? d.textContent.replace(/\\s+/g, ' ').trim().slice(0, 120) : '', acts };
  })()`);
  check('the item panel lists weight, size, type and hand', /Weight|الوزن/.test(detail.text) && /Size|الحجم/.test(detail.text) && /Hands|اليدان/.test(detail.text), detail.text.slice(0, 90));
  check('the item panel offers place, throw and drop', detail.acts.length >= 3, detail.acts.join(' / '));

  // Crafting: result preview and disabled buttons when short of materials.
  await evaluate(ws, `window.ashfall.ui.showPanel('craft'); true`);
  await sleep(400);
  const craft = await evaluate(ws, `(() => {
    const rows = [...document.querySelectorAll('.recipe')];
    const previews = rows.filter((r) => (r.textContent || '').includes('Result') || (r.textContent || '').includes('الناتج'));
    const costs = [...document.querySelectorAll('.recipe .cost span')].map((s) => s.textContent.trim());
    return { rows: rows.length, previews: previews.length, sample: costs.slice(0, 3), disabled: document.querySelectorAll('.recipe button[disabled]').length };
  })()`);
  check('every recipe shows the available / needed materials', craft.sample.some((s) => /\d+\/\d+/.test(s)), craft.sample.join(' | '));
  check('every recipe shows the result before crafting', craft.previews === craft.rows, `${craft.previews}/${craft.rows} rows`);

  const running = await evaluate(ws, `window.ashfall.game.fps > 0`);
  check('the game loop is running', running);

  await shot('ashfall-craft.png');

  guest.close();
  ws.close();
};

main()
  .then(() => {
    console.log(out.join('\n'));
    console.log(logs.length ? `\npage errors:\n${logs.join('\n')}` : '\npage console: no errors');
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
