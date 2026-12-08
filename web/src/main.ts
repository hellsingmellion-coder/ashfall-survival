import { Net } from './net';
import { UI } from './ui';
import { Game } from './game';
import { audio } from './audio';
import { i18n } from './i18n';

const net = new Net();
let game: Game | null = null;
let ui: UI;
const urlCode = (new URLSearchParams(location.search).get('room') || '').toUpperCase();

async function ensureConnection() {
  if (net.ws && net.ws.readyState === 1) return;
  ui.setLoading(true);
  try {
    await net.connect();
  } catch {
    ui.toast('Cannot reach the game server. Start it with "npm start".', 'bad');
    throw new Error('offline');
  } finally {
    ui.setLoading(false);
  }
}

function nearestOtherPlayer() {
  let best: any = null;
  let bestD = 6;
  for (const p of net.players.values()) {
    if (p.id === net.id) continue;
    const d = Math.hypot(p.x - (net.players.get(net.id)?.x ?? 0), p.z - (net.players.get(net.id)?.z ?? 0));
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function togglePause() {
  if (!game) return;
  if (ui.panel) {
    ui.closePanels();
    game.setPaused(false);
  } else {
    game.setPaused(true);
    ui.showPanel('pause');
  }
}

function startGame() {
  if (game) {
    game.dispose();
    game = null;
  }
  ui.showGame();
  ui.setSelf(net.self);
  game = new Game(net, ui.settings.quality, {
    onHud: (data) => ui.setHud(data),
    onToast: (text, kind) => ui.toast(text, kind),
    onDeath: (seconds) => ui.setDeath(seconds),
    onEscape: togglePause,
    onOpen: (kind) => {
      if (ui.panel === kind) { ui.closePanels(); game?.setPaused(false); return; }
      ui.showPanel(kind);
    },
  });
  game.setSensitivity(ui.settings.sensitivity, ui.settings.invert);
  // Debug handle used by the automated checks in scripts/.
  (window as any).ashfall = { game, net, ui };
  game.start();
  audio.init();
  audio.resume();
  audio.setVolumes({ master: ui.settings.master, sfx: ui.settings.sfx, amb: ui.settings.amb });
}

function leaveMatch() {
  try { net.send({ t: 'leave' }); } catch { /* ignore */ }
  if (game) {
    game.dispose();
    game = null;
  }
  ui.hideTouch();
  ui.setDeath(null);
  ui.closePanels();
  ui.showMenu();
}

const actions = {
  createRoom: async (name: string, avatar: string) => {
    await ensureConnection();
    net.send({ t: 'create', name, avatar });
  },
  joinRoom: async (code: string, name: string, avatar: string) => {
    await ensureConnection();
    net.send({ t: 'join', code, name, avatar });
  },
  ready: (v: boolean) => net.send({ t: 'ready', ready: v }),
  start: () => net.send({ t: 'start' }),
  leave: () => leaveMatch(),
  selectCharacter: (id: string) => net.send({ t: 'char', character: id }),
  chat: (text: string) => net.send({ t: 'chat', text }),
  useItem: (uid: number) => net.send({ t: 'use', uid }),
  equipItem: (uid: number, slot: string) => net.send({ t: 'equip', uid, slot }),
  equipHand: (uid: number, hand: 'right' | 'left') => net.send({ t: 'equip', uid, hand, slot: hand === 'left' ? 'off' : 'weapon' }),
  swapHands: () => net.send({ t: 'swapHands' }),
  dropItem: (uid: number, thrown: boolean, qty = 1) => net.send({ t: thrown ? 'throw' : 'drop', uid, qty, aim: game ? game.aimAngle : undefined }),
  reorder: (uid: number, index: number) => net.send({ t: 'reorder', uid, index }),
  selectSlot: (index: number) => { if (game) { game.hotbarIndex = index; game.equipHotbar(); } },
  unequip: (slot: string) => net.send({ t: 'equip', uid: null, slot }),
  giveItem: (uid: number) => {
    const target = nearestOtherPlayer();
    if (!target) { ui.toast(i18n.lang === 'ar' ? 'لا يوجد لاعب قريب' : 'No player nearby', 'bad'); return; }
    net.send({ t: 'give', toId: target.id, uid });
  },
  storeItem: (uid: number) => {
    if (!ui.box) return;
    net.send({ t: 'store', id: ui.box.id, uid });
  },
  takeItem: (index: number) => {
    if (!ui.box) return;
    net.send({ t: 'take', id: ui.box.id, index });
  },
  craft: (id: string) => net.send({ t: 'craft', id }),
  beginBuild: (type: string) => {
    if (!game) return;
    game.setPaused(false);
    game.beginBuild(type);
  },
  closePanels: () => {
    ui.closePanels();
    game?.setPaused(false);
  },
  resume: () => {
    ui.closePanels();
    game?.setPaused(false);
  },
  quitToMenu: () => leaveMatch(),
  setSettings: (s: any) => {
    audio.setVolumes({ master: s.master, sfx: s.sfx, amb: s.amb });
    game?.setSensitivity(s.sensitivity, s.invert);
    game?.setQuality(s.quality);
  },
  touchMove: (x: number, y: number) => game?.setTouchMove(x, y),
  touchLook: (dx: number, dy: number) => game?.look(dx, dy),
  touchSprint: (v: boolean) => game?.setTouchSprint(v),
  gameAction: (name: string) => game?.action(name),
} as any;

ui = new UI(actions);

net.on('welcome', () => {
  ui.myId = net.id;
  ui.addresses = net.addresses;
  ui.publicUrl = net.publicUrl;
});
net.on('room', (room: any) => {
  ui.myId = net.id;
  ui.setRoom(room);
  if (game && room.players.every((p: any) => !p.connected)) leaveMatch();
});
net.on('world', () => {
  ui.setLoading(false);
  startGame();
});
net.on('self', (self: any) => ui.setSelf(self));
net.on('error', (msg: any) => {
  ui.setLoading(false);
  ui.toast(msg.message || 'Error', 'bad');
});
net.on('box', (box: any) => ui.setBox(box));
net.on('chat', () => ui.setChat(net.chat));
let reconnectBusy = false;
let reconnectTries = 0;

async function attemptReconnect() {
  if (reconnectBusy || !net.token) return;
  reconnectBusy = true;
  try {
    await net.connect();
    reconnectTries = 0;
    net.send({ t: 'reconnect', token: net.token, code: net.room?.code || urlCode });
  } catch {
    reconnectTries += 1;
    if (reconnectTries <= 4) setTimeout(attemptReconnect, 1500);
    else {
      ui.toast(i18n.t('conn_lost'), 'bad');
      if (game) {
        game.setPaused(true);
        ui.showPanel('pause');
      } else {
        ui.showMenu();
      }
    }
  } finally {
    reconnectBusy = false;
  }
}

net.on('closed', () => {
  ui.toast(i18n.lang === 'ar' ? 'انقطع الاتصال. جارٍ إعادة المحاولة…' : 'Connection lost. Reconnecting…', 'bad');
  if (game) game.setPaused(true);
  attemptReconnect();
});

if (urlCode) {
  ui.showJoin(urlCode);
  if (net.token) {
    ensureConnection()
      .then(() => net.send({ t: 'reconnect', token: net.token, code: urlCode }))
      .catch(() => { /* stay on the join screen */ });
  }
}

window.addEventListener('beforeunload', () => {
  try { net.rawSend({ t: 'leave' }); } catch { /* ignore */ }
});

document.addEventListener('pointerdown', () => {
  audio.init();
  audio.resume();
}, { once: true });

window.addEventListener('pointerdown', () => audio.resume());
