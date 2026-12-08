// WebSocket client for the authoritative game server.
export type Listener = (payload?: any) => void;

export class Net {
  ws: WebSocket | null = null;
  url: string;
  id = '';
  token = '';
  room: any = null;
  self: any = null;
  players = new Map<string, any>();
  enemies = new Map<number, any>();
  nodes = new Map<string, any>();
  buildings = new Map<string, any>();
  drops = new Map<string, any>();
  chat: { name: string; text: string; id: string }[] = [];
  time = 0;
  weather = 'clear';
  started = false;
  latency = 0;
  welcome = false;
  addresses: string[] = [];
  publicUrl = '';
  private listeners = new Map<string, Set<Listener>>();
  private pending: any[] = [];
  private lastPing = 0;

  constructor() {
    const env = (import.meta as any).env || {};
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.url = env.DEV ? `${proto}//${location.hostname}:8080` : `${proto}//${location.host}`;
    try { this.token = localStorage.getItem('ashfall_token') || ''; } catch { this.token = ''; }
  }

  on(type: string, fn: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
    return () => this.listeners.get(type)!.delete(fn);
  }

  emit(type: string, payload?: any) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of set) {
      try { fn(payload); } catch (err) { console.error('[net] listener error', type, err); }
    }
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(this.url);
      } catch (err) {
        reject(err);
        return;
      }
      const timer = setTimeout(() => reject(new Error('timeout')), 9000);
      this.ws.onopen = () => {
        clearTimeout(timer);
        for (const msg of this.pending) this.rawSend(msg);
        this.pending.length = 0;
        this.emit('open');
        resolve();
      };
      this.ws.onerror = () => {
        clearTimeout(timer);
        this.emit('socket-error');
        reject(new Error('socket error'));
      };
      this.ws.onclose = () => {
        this.emit('closed');
      };
      this.ws.onmessage = (ev) => {
        let msg: any;
        try { msg = JSON.parse(ev.data); } catch { return; }
        this.handle(msg);
      };
    });
  }

  private makeDrop(d: any[]) {
    return { id: d[0], itemId: d[1], qty: d[2], x: d[3], y: d[4], z: d[5], dur: d[6] || 0, tx: d[3], ty: d[4], tz: d[5] };
  }

  rawSend(msg: any) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  send(msg: any) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
    else if (this.ws && this.ws.readyState === 0) this.pending.push(msg);
  }

  private handle(msg: any) {
    switch (msg.t) {
      case 'welcome':
        this.id = msg.id;
        this.addresses = Array.isArray(msg.addresses) ? msg.addresses : [];
        this.publicUrl = msg.publicUrl || '';
        if (msg.token) {
          this.token = msg.token;
          try { localStorage.setItem('ashfall_token', msg.token); } catch { /* ignore */ }
        }
        this.welcome = true;
        this.emit('welcome', msg);
        break;
      case 'room':
        this.room = msg.room;
        this.started = !!msg.room.started;
        this.emit('room', msg.room);
        break;
      case 'world': {
        this.nodes.clear();
        for (const n of msg.nodes) {
          this.nodes.set(n[0], { id: n[0], type: n[1], x: n[2], z: n[3], charges: n[4] });
        }
        this.buildings.clear();
        for (const b of msg.buildings || []) {
          this.buildings.set(b[0], { id: b[0], type: b[1], x: b[2], z: b[3], rot: b[4], hp: b[5], open: !!b[6] });
        }
        this.players.clear();
        this.enemies.clear();
        this.drops.clear();
        for (const d of msg.drops || []) this.drops.set(d[0], this.makeDrop(d));
        this.time = msg.time || 0;
        this.weather = msg.weather || 'clear';
        this.started = true;
        this.self = msg.self || null;
        this.emit('world', msg);
        break;
      }
      case 's': {
        this.time = msg.tm;
        this.weather = msg.w;
        const seen = new Set<string>();
        for (const p of msg.p) {
          const [id, x, z, ry, anim, hp, character, dead, name, avatar, weapon, offhand] = p;
          seen.add(id);
          let entry = this.players.get(id);
          if (!entry) {
            entry = { id, x, z, ry, tx: x, tz: z, anim, hp, character, dead: !!dead, name, avatar, weapon };
            this.players.set(id, entry);
          }
          entry.tx = x;
          entry.tz = z;
          entry.ry = ry;
          entry.anim = anim;
          entry.hp = hp;
          entry.character = character;
          entry.dead = !!dead;
          entry.name = name;
          entry.avatar = avatar;
          entry.weapon = weapon;
          entry.offhand = offhand || '';
          entry.serverAt = performance.now();
        }
        for (const id of [...this.players.keys()]) if (!seen.has(id)) this.players.delete(id);
        const eSeen = new Set<number>();
        for (const e of msg.e || []) {
          const [id, type, x, z, ry, state, hp, dead] = e;
          eSeen.add(id);
          this.enemies.set(id, { id, type, x, z, tx: x, tz: z, ry, state, hp, dead: !!dead });
        }
        for (const id of [...this.enemies.keys()]) if (!eSeen.has(id)) this.enemies.delete(id);
        if (msg.b) {
          for (const [id, open] of msg.b) {
            const bld = this.buildings.get(id);
            if (bld) bld.open = !!open;
          }
        }
        if (msg.dr) {
          const drSeen = new Set<string>();
          for (const d of msg.dr) {
            drSeen.add(d[0]);
            const cur = this.drops.get(d[0]);
            if (cur) {
              cur.qty = d[2];
              cur.tx = d[3];
              cur.ty = d[4];
              cur.tz = d[5];
            } else {
              this.drops.set(d[0], this.makeDrop(d));
            }
          }
          for (const id of [...this.drops.keys()]) if (!drSeen.has(id)) this.drops.delete(id);
        }
        if (msg.ev) for (const ev of msg.ev) this.emit('event', ev);
        this.emit('snapshot', msg);
        break;
      }
      case 'self':
        this.self = msg;
        this.emit('self', msg);
        break;
      case 'box':
        this.emit('box', msg);
        break;
      case 'error':
        this.emit('error', msg);
        break;
      case 'chat':
        this.chat.push({ name: msg.from, text: msg.text, id: msg.id });
        if (this.chat.length > 40) this.chat.shift();
        this.emit('chat', msg);
        break;
      case 'pong':
        this.latency = Math.round(performance.now() - msg.ts);
        break;
      case 'left': {
        const p = this.players.get(msg.id || msg[1]);
        this.emit('left', msg);
        break;
      }
      default:
        break;
    }
  }

  ping() {
    const now = performance.now();
    if (now - this.lastPing < 2000) return;
    this.lastPing = now;
    this.rawSend({ t: 'ping', ts: now });
  }

  close() {
    if (this.ws) this.ws.close();
    this.ws = null;
  }
}
