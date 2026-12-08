// Authoritative room: owns all player, enemy, resource and building state.
// Clients only send intents; every important action is validated here.
import {
  MAX_PLAYERS, DAY_LENGTH, START_TIME_OF_DAY, PLAYER, STATS, NODE_RESPAWN,
  ENEMY_RESPAWN, DEATH_RESPAWN, RECONNECT_GRACE, WATER_LEVEL, WORLD_HALF, TICK_HZ,
} from '../web/src/shared/config.js';
import { ITEMS, RECIPES, BUILDINGS, ENEMIES, NODE_LOOT, CHARACTERS, canHoldIn, throwSpeed, DROP_LIFETIME, DROP_PICKUP_RANGE } from '../web/src/shared/gamedata.js';
import { generateNodes, heightAt, safeSpawn, randomSpawnNear, inWater } from '../web/src/shared/terrain.js';

const INV_SIZE = 24;
const BOX_SIZE = 12;

let uidCounter = 1;
const rnd = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rnd(a, b + 1));
const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const round2 = (n) => Math.round(n * 100) / 100;

function countItem(inv, id) {
  let n = 0;
  for (const s of inv) if (s.id === id) n += s.qty;
  return n;
}

function addItem(inv, id, qty, extra = {}) {
  const def = ITEMS[id];
  if (!def || qty <= 0) return qty;
  const max = def.stack || 1;
  if (max > 1) {
    for (const s of inv) {
      if (s.id === id && s.qty < max) {
        const take = Math.min(max - s.qty, qty);
        s.qty += take;
        qty -= take;
        if (qty === 0) return 0;
      }
    }
  }
  while (qty > 0 && inv.length < INV_SIZE) {
    const take = Math.min(max, qty);
    inv.push({ uid: uidCounter++, id, qty: take, dur: def.durability || 0, ...extra });
    qty -= take;
  }
  return qty;
}

function removeItem(inv, id, qty) {
  if (countItem(inv, id) < qty) return false;
  let left = qty;
  for (let i = inv.length - 1; i >= 0 && left > 0; i--) {
    const s = inv[i];
    if (s.id !== id) continue;
    const take = Math.min(s.qty, left);
    s.qty -= take;
    left -= take;
    if (s.qty <= 0) inv.splice(i, 1);
  }
  return true;
}

function hasCost(inv, cost) {
  return Object.entries(cost).every(([id, qty]) => countItem(inv, id) >= qty);
}

function payCost(inv, cost) {
  for (const [id, qty] of Object.entries(cost)) removeItem(inv, id, qty);
}

function characterBonus(charId) {
  const c = CHARACTERS.find((x) => x.id === charId) || CHARACTERS[0];
  return c.bonus;
}

export class Room {
  constructor(code, onEmpty) {
    this.code = code;
    this.onEmpty = onEmpty;
    this.hostId = null;
    this.started = false;
    this.finished = false;
    this.time = 0;
    this.events = [];
    this.weather = 'clear';
    this.weatherTimer = 55;
    this.lastTick = Date.now();
    this.nodes = new Map();
    this.buildings = new Map();
    this.drops = new Map();
    this.nextDropId = 1;
    this.enemies = [];
    this.nextEnemyId = 1;
    this.players = new Map();
    this.spawnPoint = safeSpawn(1337);
    this.emptySince = Date.now();
    this.timer = setInterval(() => this.tick(), 1000 / TICK_HZ);
  }

  // ---------------------------------------------------------------- players
  addPlayer(ws, name, avatar, token) {
    if (this.players.size >= MAX_PLAYERS) return null;
    if (this.started) return null;
    const spawn = safeSpawn(1337 + this.players.size * 31);
    const p = {
      id: ws.playerId,
      token,
      name,
      avatar: typeof avatar === 'string' ? avatar.slice(0, 9) : '#d97757',
      character: 'scout',
      ready: false,
      connected: true,
      ws,
      x: spawn.x,
      z: spawn.z,
      ry: 0,
      anim: 'idle',
      moving: false,
      sprinting: false,
      dead: false,
      deadAt: 0,
      hp: STATS.maxHealth,
      hunger: STATS.maxHunger,
      thirst: STATS.maxThirst,
      stamina: STATS.maxStamina,
      temp: STATS.maxTemp,
      inv: [],
      equip: { weapon: null, off: null, light: null },
      mag: 0,
      lastAttack: 0,
      lastGather: 0,
      reloadUntil: 0,
      kills: 0,
      gathers: 0,
      built: 0,
      lastInputAt: Date.now(),
      joinedAt: Date.now(),
    };
    p.send = (m) => { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(m)); };
    if (this.players.size === 0) addItem(p.inv, 'berries', 2);
    addItem(p.inv, 'bandage', 1);
    addItem(p.inv, 'water', 1);
    this.players.set(p.id, p);
    ws.room = this;
    this.emptySince = 0;
    return p;
  }

  rebind(ws, playerId, code) {
    if (code && String(code).toUpperCase() !== this.code) return null;
    const p = this.players.get(playerId);
    if (!p) return null;
    if (p.connected && p.ws && p.ws !== ws) return null;
    p.ws = ws;
    p.connected = true;
    ws.playerId = playerId;
    ws.room = this;
    this.emptySince = 0;
    return p;
  }

  setHost(id) {
    this.hostId = id;
  }

  markDisconnected(playerId) {
    const p = this.players.get(playerId);
    if (!p) return;
    // Keep the seat for a while so a short network drop (common on phones)
    // does not destroy the room or lose the host.
    p.connected = false;
    p.ws = null;
    p.ready = false;
    p.disconnectedAt = Date.now();
    this.broadcastLobby();
    if (this.players.size === 0) this.emptySince = Date.now();
  }

  /** Removes lobby players whose reconnect grace ran out. */
  sweepLobby() {
    let changed = false;
    for (const p of [...this.players.values()]) {
      if (p.connected) continue;
      if (!p.disconnectedAt || Date.now() - p.disconnectedAt < 30000) continue;
      this.players.delete(p.id);
      if (this.hostId === p.id) this.promoteHost();
      changed = true;
    }
    if (changed) this.broadcastLobby();
    if (this.players.size === 0 && !this.emptySince) this.emptySince = Date.now();
  }

  removePlayer(playerId, reason) {
    const p = this.players.get(playerId);
    if (!p) return;
    this.players.delete(playerId);
    if (this.hostId === playerId) this.promoteHost();
    this.push(['left', p.id, p.name, reason]);
    if (this.started) this.push(['sfx', 'leave', p.x, p.z]);
    this.broadcastLobby();
    if (this.players.size === 0) this.emptySince = Date.now();
  }

  promoteHost() {
    const next = [...this.players.values()].find((p) => p.connected) || this.players.values().next().value;
    this.hostId = next ? next.id : null;
  }

  lobbyInfo() {
    return {
      t: 'room',
      room: {
        code: this.code,
        hostId: this.hostId,
        started: this.started,
        maxPlayers: MAX_PLAYERS,
        players: [...this.players.values()].map((p) => ({
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          character: p.character,
          ready: p.ready,
          connected: p.connected,
          host: p.id === this.hostId,
          hp: Math.round(p.hp),
        })),
      },
    };
  }

  broadcastLobby() {
    for (const p of this.players.values()) if (p.ws) p.send(this.lobbyInfo());
  }

  isFinished() {
    return this.players.size === 0 && this.emptySince && Date.now() - this.emptySince > 120000;
  }

  // ------------------------------------------------------------------ world
  start(byId) {
    if (this.started) return;
    if (byId !== this.hostId) return;
    const connected = [...this.players.values()].filter((p) => p.connected);
    if (connected.length < 2) {
      this.sendTo(byId, { t: 'error', message: 'You need at least 2 players to start.', code: 'need-players' });
      return;
    }
    if (connected.some((p) => p.id !== this.hostId && !p.ready)) {
      this.sendTo(byId, { t: 'error', message: 'All other players must be ready.', code: 'not-ready' });
      return;
    }
    this.started = true;
    this.time = 0;
    this.lastTick = Date.now();
    const list = generateNodes();
    for (const n of list) {
      this.nodes.set(n.id, { ...n, depleted: false, respawnAt: 0 });
    }
    for (const [i, p] of connected.entries()) {
      const sp = safeSpawn(1337 + i * 31);
      p.x = sp.x;
      p.z = sp.z;
      p.hp = STATS.maxHealth;
      p.dead = false;
    }
    this.spawnInitialEnemies();
    this.broadcastLobby();
    for (const p of this.players.values()) if (p.ws) this.sendWorld(p);
  }

  sendWorld(p) {
    const nodes = [...this.nodes.values()].map((n) => [n.id, n.type, n.x, n.z, n.depleted ? 0 : n.charges]);
    const buildings = [...this.buildings.values()].map((b) => [b.id, b.type, b.x, b.z, b.rot, b.hp, b.open ? 1 : 0]);
    this.sendTo(p.id, {
      t: 'world',
      seed: 1337,
      code: this.code,
      time: this.time,
      weather: this.weather,
      nodes,
      buildings,
      drops: [...this.drops.values()].map((d) => [d.id, d.itemId, d.qty, round2(d.x), round2(d.y), round2(d.z), d.dur || 0]),
      self: this.selfState(p),
    });
  }

  selfState(p) {
    return {
      t: 'self',
      id: p.id,
      stats: {
        hp: Math.round(p.hp),
        hunger: Math.round(p.hunger),
        thirst: Math.round(p.thirst),
        stamina: Math.round(p.stamina),
        temp: Math.round(p.temp),
      },
      inv: p.inv,
      equip: p.equip,
      mag: p.mag,
      character: p.character,
      kills: p.kills,
    };
  }

  sendTo(id, msg) {
    const p = this.players.get(id);
    if (p && p.ws) p.send(msg);
  }

  push(ev) {
    this.events.push(ev);
  }

  // -------------------------------------------------------------- messages
  handle(playerId, msg) {
    const p = this.players.get(playerId);
    if (!p) return;
    if (!this.started) {
      switch (msg.t) {
        case 'ready':
          p.ready = !!msg.ready;
          this.broadcastLobby();
          return;
        case 'char': {
          const ok = CHARACTERS.find((c) => c.id === msg.character);
          if (ok) p.character = ok.id;
          this.broadcastLobby();
          return;
        }
        case 'start':
          this.start(playerId);
          return;
        case 'chat':
          this.broadcastChat(p, msg.text);
          return;
        default:
          return;
      }
    }

    switch (msg.t) {
      case 'in': this.applyInput(p, msg); break;
      case 'gather': this.gather(p, msg.id); break;
      case 'craft': this.craft(p, msg.id); break;
      case 'build': this.build(p, msg); break;
      case 'atk': this.attack(p, msg); break;
      case 'equip': this.equip(p, msg.uid, msg.slot, msg.hand); break;
      case 'swapHands': this.swapHands(p); break;
      case 'drop': this.dropItem(p, msg.uid, msg.qty, false, msg.aim); break;
      case 'throw': this.dropItem(p, msg.uid, msg.qty, true, msg.aim); break;
      case 'pickup': this.pickup(p, msg.id); break;
      case 'reorder': this.reorder(p, msg.uid, msg.index); break;
      case 'use': this.useItem(p, msg.uid); break;
      case 'give': this.giveItem(p, msg.toId, msg.uid); break;
      case 'reload': this.reload(p); break;
      case 'box': this.openBox(p, msg.id); break;
      case 'store': this.storeItem(p, msg.id, msg.uid); break;
      case 'take': this.takeItem(p, msg.id, msg.index); break;
      case 'drink': this.drink(p); break;
      case 'door': this.toggleDoor(p, msg.id); break;
      case 'ping': this.sendTo(p.id, { t: 'pong', ts: msg.ts }); break;
      case 'chat': this.broadcastChat(p, msg.text); break;
      case 'ready': break;
      default: break;
    }
  }

  broadcastChat(p, text) {
    const clean = String(text || '').slice(0, 120).replace(/[\u0000-\u001f]/g, '');
    if (!clean.trim()) return;
    for (const other of this.players.values()) {
      if (other.ws) other.ws.send({ t: 'chat', from: p.name, id: p.id, text: clean });
    }
  }

  // --------------------------------------------------------------- movement
  applyInput(p, msg) {
    if (p.dead) return;
    const now = Date.now();
    const dt = Math.min(0.3, (now - p.lastInputAt) / 1000) || 0.08;
    p.lastInputAt = now;

    const nx = Number(msg.x);
    const nz = Number(msg.z);
    if (!Number.isFinite(nx) || !Number.isFinite(nz)) return;

    const anim = ['idle', 'walk', 'run', 'crouch', 'gather', 'build', 'attack'].includes(msg.anim) ? msg.anim : 'walk';
    const sprinting = !!msg.sp && anim === 'run';
    const speed = anim === 'crouch' ? PLAYER.crouch : sprinting ? PLAYER.sprint : anim === 'run' ? PLAYER.sprint * 0.85 : PLAYER.walk;

    let dx = nx - p.x;
    let dz = nz - p.z;
    if (inWater(p.x, p.z)) { dx *= 0.5; dz *= 0.5; }
    let dist = Math.hypot(dx, dz);
    const maxDist = speed * dt * PLAYER.maxSpeedTolerance + 0.15;
    if (dist > maxDist) {
      const s = maxDist / dist;
      dx *= s;
      dz *= s;
      dist = maxDist;
    }
    let tx = Math.max(-WORLD_HALF + 6, Math.min(WORLD_HALF - 6, p.x + dx));
    let tz = Math.max(-WORLD_HALF + 6, Math.min(WORLD_HALF - 6, p.z + dz));

    if (!this.blockedByBuilding(tx, tz)) {
      p.x = round2(tx);
      p.z = round2(tz);
    }
    if (Number.isFinite(msg.ry)) p.ry = round2(Math.atan2(Math.sin(msg.ry), Math.cos(msg.ry)));
    p.anim = anim;
    p.moving = dist > 0.01;
    p.sprinting = sprinting;
    p.stamina = Math.max(0, Math.min(STATS.maxStamina, p.stamina + (p.sprinting && p.moving ? -STATS.staminaDrain : STATS.staminaRegen * 0.6) * dt));
  }

  blockedByBuilding(x, z) {
    for (const b of this.buildings.values()) {
      if (!BUILDINGS[b.type] || !BUILDINGS[b.type].solid) continue;
      if (b.type === 'door' && b.open) continue;
      const r = BUILDINGS[b.type].radius * 0.85;
      if (dist2(x, z, b.x, b.z) < r) return true;
    }
    return false;
  }

  // --------------------------------------------------------------- survival
  updateSurvival(dt) {
    const phase = (START_TIME_OF_DAY + this.time / DAY_LENGTH) % 1;
    const night = phase < 0.2 || phase > 0.82;
    const raining = this.weather !== 'clear';

    for (const p of this.players.values()) {
      if (!p.connected && p.disconnectedAt && Date.now() - p.disconnectedAt > RECONNECT_GRACE * 1000) {
        this.players.delete(p.id);
        if (this.hostId === p.id) this.promoteHost();
        this.broadcastLobby();
        continue;
      }
      if (p.dead) {
        if (Date.now() - p.deadAt > DEATH_RESPAWN * 1000) {
          const sp = safeSpawn(1337 + this.players.size * 7);
          p.dead = false;
          p.hp = 55;
          p.hunger = Math.max(25, p.hunger);
          p.thirst = Math.max(25, p.thirst);
          p.stamina = 60;
          p.temp = 70;
          p.x = sp.x;
          p.z = sp.z;
          this.push(['respawn', p.id]);
        }
        continue;
      }

      const moveMult = p.sprinting && p.moving ? 1.5 : p.moving ? 1.1 : 0.8;
      p.hunger = Math.max(0, p.hunger - STATS.hungerRate * moveMult * dt);
      p.thirst = Math.max(0, p.thirst - STATS.thirstRate * moveMult * dt);

      let cold = (night ? 1.9 : 0.35) + (raining ? 1.2 : 0) + (heightAt(p.x, p.z) > 26 ? 1.1 : 0);
      if (inWater(p.x, p.z)) cold += 3;
      let heat = 0;
      for (const b of this.buildings.values()) {
        const def = BUILDINGS[b.type];
        if (!def || !def.heat) continue;
        if (dist2(p.x, p.z, b.x, b.z) < 7) heat += def.heat;
      }
      if (p.equip.light) heat += 1.2;
      const target = heat > 0 ? Math.min(100, 70 + heat * 4) : 100;
      if (heat > 0) {
        p.temp = Math.min(target, p.temp + STATS.warmRate * heat * 0.12 * dt);
      } else {
        p.temp = Math.max(0, p.temp - STATS.coldRate * cold * dt);
      }

      if (p.hunger <= 0) p.hp -= 0.7 * dt;
      if (p.thirst <= 0) p.hp -= 0.9 * dt;
      if (p.temp < 30) p.hp -= 0.5 * dt;
      if (p.hunger > 55 && p.thirst > 55 && p.hp < STATS.maxHealth) p.hp += STATS.regenRate * dt;

      p.hp = Math.max(0, Math.min(STATS.maxHealth, p.hp));
      if (p.hp <= 0) this.killPlayer(p);
    }
  }

  killPlayer(p) {
    if (p.dead) return;
    p.dead = true;
    p.deadAt = Date.now();
    p.anim = 'idle';
    this.push(['death', p.id]);
  }

  damagePlayer(p, amount, sourceId) {
    if (p.dead) return;
    p.hp = Math.max(0, p.hp - amount);
    this.push(['dmg', p.id, Math.round(amount), sourceId || 0]);
    if (p.hp <= 0) this.killPlayer(p);
  }

  // ------------------------------------------------------------------ nodes
  updateNodes() {
    for (const n of this.nodes.values()) {
      if (n.depleted && Date.now() >= n.respawnAt) {
        n.depleted = false;
        n.charges = n.type === 'tree' ? 5 : n.type === 'rock' ? 4 : n.type === 'crate' ? 1 : 3;
        this.push(['node', n.id, n.charges]);
      }
    }
  }

  gather(p, nodeId) {
    const now = Date.now();
    if (p.dead || now - p.lastGather < 550) return;
    const n = this.nodes.get(String(nodeId));
    if (!n || n.depleted) return;
    if (dist2(p.x, p.z, n.x, n.z) > PLAYER.interact + 0.9) return;
    p.lastGather = now;
    const weapon = p.inv.find((s) => s.uid === p.equip.weapon);
    const tool = weapon ? ITEMS[weapon.id] : null;
    const bonus = tool && tool.tool === 'wood' ? 1 : 0;
    const table = NODE_LOOT[n.type] || [];
    let gained = false;
    const gainedList = [];
    for (const entry of table) {
      if (entry.chance !== undefined && Math.random() > entry.chance) continue;
      let qty = randInt(entry.min, entry.max) + (bonus && entry.id === 'wood' ? bonus : 0);
      if (qty <= 0) continue;
      const left = addItem(p.inv, entry.id, qty);
      const real = qty - left;
      if (real > 0) { gained = true; gainedList.push([entry.id, real]); }
    }
    if (weapon && ITEMS[weapon.id] && ITEMS[weapon.id].durability) {
      weapon.dur = Math.max(0, (weapon.dur ?? ITEMS[weapon.id].durability) - 1);
      if (weapon.dur === 0) this.breakEquipped(p, weapon);
    }
    n.charges -= 1;
    p.gathers++;
    if (n.charges <= 0) {
      n.depleted = true;
      n.respawnAt = Date.now() + NODE_RESPAWN * 1000;
    }
    this.push(['gather', p.id, n.type, n.id, n.depleted ? 0 : n.charges]);
    if (gained) this.push(['loot', p.id, gainedList]);
    else this.push(['invfull', p.id]);
    this.sendTo(p.id, this.selfState(p));
  }

  breakEquipped(p, item) {
    this.clearHands(p, item.uid);
    const idx = p.inv.findIndex((s) => s.uid === item.uid);
    if (idx >= 0) p.inv.splice(idx, 1);
    this.push(['broken', p.id, item.id]);
    this.sendTo(p.id, this.selfState(p));
  }

  // --------------------------------------------------------------- crafting
  craft(p, recipeId) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    if (!recipe || p.dead) return;
    if (recipe.build) {
      this.sendTo(p.id, { t: 'error', message: 'Use the building placement mode for that.', code: 'use-build' });
      return;
    }
    if (recipe.station) {
      let ok = false;
      for (const b of this.buildings.values()) {
        const def = BUILDINGS[b.type];
        if (def && def.station === recipe.station && dist2(p.x, p.z, b.x, b.z) < 7) { ok = true; break; }
      }
      if (!ok) {
        this.sendTo(p.id, { t: 'error', message: `Requires a ${recipe.station === 'bench' ? 'crafting bench' : 'campfire'} nearby.`, code: 'station' });
        return;
      }
    }
    if (!hasCost(p.inv, recipe.cost)) {
      this.sendTo(p.id, { t: 'error', message: 'Not enough materials.', code: 'cost' });
      return;
    }
    payCost(p.inv, recipe.cost);
    const def = ITEMS[recipe.out.id];
    const left = addItem(p.inv, recipe.out.id, recipe.out.qty, { dur: def.durability || 0 });
    if (left > 0) this.push(['invdrops', p.id, left]);
    this.push(['craft', p.id, recipe.out.id, recipe.out.qty - left]);
    this.sendTo(p.id, this.selfState(p));
  }

  // --------------------------------------------------------------- building
  build(p, msg) {
    const type = String(msg.type || '');
    const def = BUILDINGS[type];
    if (!def || p.dead) return;
    const x = Number(msg.x);
    const z = Number(msg.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (dist2(p.x, p.z, x, z) > 9) {
      this.sendTo(p.id, { t: 'error', message: 'Too far away to build there.', code: 'range' });
      return;
    }
    if (heightAt(x, z) < WATER_LEVEL + 0.4) {
      this.sendTo(p.id, { t: 'error', message: 'You cannot build in deep water.', code: 'water' });
      return;
    }
    const recipe = RECIPES.find((r) => r.build === type);
    if (!recipe) return;
    const cost = { ...recipe.cost };
    if (characterBonus(p.character) === 'build') {
      for (const k of Object.keys(cost)) cost[k] = Math.max(1, Math.round(cost[k] * 0.85));
    }
    if (!hasCost(p.inv, cost)) {
      this.sendTo(p.id, { t: 'error', message: 'Not enough materials to build.', code: 'cost' });
      return;
    }
    for (const b of this.buildings.values()) {
      const bd = BUILDINGS[b.type];
      if (!bd) continue;
      if (dist2(x, z, b.x, b.z) < (bd.radius + def.radius) * 0.75) {
        this.sendTo(p.id, { t: 'error', message: 'Too close to another structure.', code: 'overlap' });
        return;
      }
    }
    payCost(p.inv, cost);
    const id = 'b' + (uidCounter++);
    const rot = Number.isFinite(msg.rot) ? msg.rot : 0;
    const b = {
      id, type, x: round2(x), z: round2(z), rot: round2(rot), hp: def.hp, owner: p.id,
      open: false, items: [], y: round2(heightAt(x, z)),
    };
    this.buildings.set(id, b);
    p.built++;
    this.push(['build', id, type, b.x, b.z, b.rot, def.hp, p.id]);
    this.sendTo(p.id, this.selfState(p));
  }

  toggleDoor(p, id) {
    const b = this.buildings.get(String(id));
    if (!b || b.type !== 'door') return;
    if (dist2(p.x, p.z, b.x, b.z) > PLAYER.interact + 1.5) return;
    b.open = !b.open;
    this.push(['door', b.id, b.open ? 1 : 0]);
    this.push(['sfx', 'box', b.x, b.z]);
  }

  openBox(p, id) {
    const b = this.buildings.get(String(id));
    if (!b || b.type !== 'storage_box') return;
    if (dist2(p.x, p.z, b.x, b.z) > PLAYER.interact + 1.5) return;
    this.sendTo(p.id, { t: 'box', id: b.id, items: b.items });
  }

  storeItem(p, id, uid) {
    const b = this.buildings.get(String(id));
    if (!b || b.type !== 'storage_box') return;
    if (dist2(p.x, p.z, b.x, b.z) > PLAYER.interact + 1.5) return;
    if (b.items.length >= BOX_SIZE) {
      this.sendTo(p.id, { t: 'error', message: 'Storage box is full.', code: 'boxfull' });
      return;
    }
    const idx = p.inv.findIndex((s) => s.uid === Number(uid));
    if (idx < 0) return;
    const [item] = p.inv.splice(idx, 1);
    this.clearHands(p, item.uid);
    b.items.push(item);
    this.sendTo(p.id, this.selfState(p));
    this.sendTo(p.id, { t: 'box', id: b.id, items: b.items });
    this.push(['sfx', 'box', b.x, b.z]);
  }

  takeItem(p, id, index) {
    const b = this.buildings.get(String(id));
    if (!b || b.type !== 'storage_box') return;
    if (dist2(p.x, p.z, b.x, b.z) > PLAYER.interact + 1.5) return;
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i >= b.items.length) return;
    const item = b.items[i];
    if (p.inv.length >= INV_SIZE) {
      this.sendTo(p.id, { t: 'error', message: 'Your inventory is full.', code: 'invfull' });
      return;
    }
    b.items.splice(i, 1);
    p.inv.push(item);
    this.sendTo(p.id, this.selfState(p));
    this.sendTo(p.id, { t: 'box', id: b.id, items: b.items });
  }

  // ------------------------------------------------------------------ items
  clearHands(p, uid) {
    if (p.equip.weapon === uid) { p.equip.weapon = null; p.mag = 0; }
    if (p.equip.off === uid) p.equip.off = null;
    if (p.equip.light === uid) p.equip.light = null;
  }

  equip(p, uid, slot, hand) {
    const wanted = slot === 'light' ? 'light' : hand === 'left' ? 'off' : 'weapon';
    if (uid === null || uid === undefined || uid === 0) {
      p.equip[wanted] = null;
      if (wanted === 'weapon') p.mag = 0;
      this.sendTo(p.id, this.selfState(p));
      return;
    }
    const item = p.inv.find((s) => s.uid === Number(uid));
    if (!item) return;
    const def = ITEMS[item.id];
    if (!def) return;
    const fits = wanted === 'light'
      ? !!(def.light && (def.kind === 'tool' || def.kind === 'weapon'))
      : canHoldIn(item.id, wanted === 'off' ? 'left' : 'right');
    if (!fits) {
      this.sendTo(p.id, { t: 'error', message: 'That item does not fit in that hand.', code: 'hand' });
      return;
    }
    if (wanted === 'off' && p.equip.weapon === item.uid) { p.equip.weapon = null; p.mag = 0; }
    if (wanted === 'weapon' && p.equip.off === item.uid) p.equip.off = null;
    p.equip[wanted] = item.uid;
    if (wanted === 'weapon') p.mag = 0;
    this.push(['sfx', 'equip', p.x, p.z]);
    this.sendTo(p.id, this.selfState(p));
  }

  swapHands(p) {
    const right = p.inv.find((s) => s.uid === p.equip.weapon);
    const left = p.inv.find((s) => s.uid === p.equip.off);
    if (!right && !left) return;
    let weapon = p.equip.weapon;
    let off = p.equip.off;
    if (right && left) {
      if (canHoldIn(right.id, 'left') && canHoldIn(left.id, 'right')) { weapon = left.uid; off = right.uid; }
    } else if (right) {
      if (canHoldIn(right.id, 'left')) { off = right.uid; weapon = null; }
    } else if (left) {
      if (canHoldIn(left.id, 'right')) { weapon = left.uid; off = null; }
    }
    if (weapon === p.equip.weapon && off === p.equip.off) return;
    p.equip.weapon = weapon;
    p.equip.off = off;
    p.mag = 0;
    this.push(['sfx', 'equip', p.x, p.z]);
    this.sendTo(p.id, this.selfState(p));
  }

  /** Places or throws an item: it becomes a physical drop in the world. */
  dropItem(p, uid, qty, thrown, aim) {
    if (p.dead) return;
    const idx = p.inv.findIndex((s) => s.uid === Number(uid));
    if (idx < 0) return;
    const item = p.inv[idx];
    const def = ITEMS[item.id];
    if (!def) return;
    const n = Math.max(1, Math.min(item.qty, Number(qty) || 1));
    const facing = Number.isFinite(aim) ? aim : p.ry;
    const speed = thrown ? throwSpeed(item.id) : 1.8;
    const x = p.x + Math.sin(facing) * 0.85;
    const z = p.z + Math.cos(facing) * 0.85;
    const drop = {
      id: 'd' + this.nextDropId++,
      itemId: item.id,
      qty: n,
      dur: item.dur || 0,
      x, z,
      y: heightAt(x, z) + (thrown ? 1.5 : 1.1),
      vx: Math.sin(facing) * speed,
      vz: Math.cos(facing) * speed,
      vy: thrown ? 3.4 : 1.0,
      born: Date.now(),
    };
    this.drops.set(drop.id, drop);
    item.qty -= n;
    if (item.qty <= 0) {
      p.inv.splice(idx, 1);
      this.clearHands(p, item.uid);
    }
    this.push(['drop', drop.id, drop.itemId, drop.qty, round2(drop.x), round2(drop.z)]);
    this.push(['sfx', thrown ? 'swing' : 'box', drop.x, drop.z]);
    this.sendTo(p.id, this.selfState(p));
  }

  /** Moves an inventory entry to another slot, so quick slots can be arranged. */
  reorder(p, uid, index) {
    const from = p.inv.findIndex((s) => s.uid === Number(uid));
    const to = Number(index);
    if (from < 0 || !Number.isInteger(to)) return;
    if (to < 0 || to >= p.inv.length) return;
    const [item] = p.inv.splice(from, 1);
    p.inv.splice(to, 0, item);
    this.sendTo(p.id, this.selfState(p));
  }

  pickup(p, id) {
    const d = this.drops.get(String(id));
    if (!d || p.dead) return;
    if (dist2(p.x, p.z, d.x, d.z) > DROP_PICKUP_RANGE) {
      this.sendTo(p.id, { t: 'error', message: 'That item is too far away.', code: 'range' });
      return;
    }
    const left = addItem(p.inv, d.itemId, d.qty, { dur: d.dur });
    if (left === d.qty) {
      this.sendTo(p.id, { t: 'error', message: 'Your inventory is full.', code: 'invfull' });
      return;
    }
    if (left > 0) d.qty = left;
    else this.drops.delete(d.id);
    this.push(['pickup', p.id, d.itemId, d.qty - left]);
    this.push(['sfx', 'gather', d.x, d.z]);
    this.sendTo(p.id, this.selfState(p));
  }

  updateDrops(dt) {
    const now = Date.now();
    for (const d of [...this.drops.values()]) {
      if (now - d.born > DROP_LIFETIME * 1000) { this.drops.delete(d.id); continue; }
      const speed = Math.abs(d.vx) + Math.abs(d.vz) + Math.abs(d.vy);
      if (speed < 0.06) { d.vx = 0; d.vz = 0; d.vy = 0; continue; }
      d.vy -= 20 * dt;
      d.x += d.vx * dt;
      d.z += d.vz * dt;
      d.y += d.vy * dt;
      if (Math.abs(d.x) > WORLD_HALF - 6) { d.x = Math.sign(d.x) * (WORLD_HALF - 6); d.vx = 0; }
      if (Math.abs(d.z) > WORLD_HALF - 6) { d.z = Math.sign(d.z) * (WORLD_HALF - 6); d.vz = 0; }
      const floor = heightAt(d.x, d.z) + 0.16;
      if (d.y <= floor) {
        d.y = floor;
        if (Math.abs(d.vy) > 2.4) {
          d.vy = -d.vy * 0.26;
          d.vx *= 0.55;
          d.vz *= 0.55;
        } else {
          d.vy = 0;
          d.vx *= 0.45;
          d.vz *= 0.45;
          if (Math.hypot(d.vx, d.vz) < 0.3) { d.vx = 0; d.vz = 0; }
        }
      }
      if (heightAt(d.x, d.z) < WATER_LEVEL - 0.4) { d.vx = 0; d.vz = 0; }
    }
  }

  useItem(p, uid) {
    const idx = p.inv.findIndex((s) => s.uid === Number(uid));
    if (idx < 0 || p.dead) return;
    const item = p.inv[idx];
    const def = ITEMS[item.id];
    if (!def) return;
    if (def.kind !== 'food' && def.kind !== 'drink' && def.kind !== 'medicine') return;
    if (item.qty <= 0) return;
    const healBonus = characterBonus(p.character) === 'heal' ? 1.3 : 1;
    let used = false;
    if (def.food) { p.hunger = Math.min(STATS.maxHunger, p.hunger + def.food); used = true; }
    if (def.thirst) { p.thirst = Math.min(STATS.maxThirst, p.thirst + def.thirst); used = true; }
    if (def.health) { p.hp = Math.max(0, Math.min(STATS.maxHealth, p.hp + def.health * healBonus)); used = true; }
    if (!used) return;
    item.qty -= 1;
    if (item.qty <= 0) {
      p.inv.splice(idx, 1);
      if (p.equip.weapon === item.uid) p.equip.weapon = null;
    }
    this.push(['sfx', def.kind === 'medicine' ? 'heal' : 'consume', p.x, p.z]);
    this.sendTo(p.id, this.selfState(p));
  }

  drink(p) {
    if (p.dead) return;
    if (!inWater(p.x, p.z) && heightAt(p.x, p.z) > WATER_LEVEL + 0.6) {
      this.sendTo(p.id, { t: 'error', message: 'No water nearby.', code: 'nowater' });
      return;
    }
    p.thirst = Math.min(STATS.maxThirst, p.thirst + 28);
    p.temp = Math.max(0, p.temp - 6);
    if (Math.random() < 0.12) this.damagePlayer(p, 6, 0);
    this.push(['sfx', 'drink', p.x, p.z]);
    this.sendTo(p.id, this.selfState(p));
  }

  giveItem(p, toId, uid) {
    const target = this.players.get(toId);
    if (!target || target.id === p.id || !target.connected) return;
    if (dist2(p.x, p.z, target.x, target.z) > 6) {
      this.sendTo(p.id, { t: 'error', message: 'Too far from that player.', code: 'range' });
      return;
    }
    const idx = p.inv.findIndex((s) => s.uid === Number(uid));
    if (idx < 0) return;
    const item = p.inv[idx];
    const left = addItem(target.inv, item.id, item.qty, { dur: item.dur });
    if (left === item.qty) {
      this.sendTo(p.id, { t: 'error', message: 'Their inventory is full.', code: 'invfull' });
      return;
    }
    if (left > 0) item.qty = left;
    else {
      p.inv.splice(idx, 1);
      this.clearHands(p, item.uid);
    }
    this.push(['transfer', p.id, target.id, item.id, item.qty - left]);
    this.sendTo(p.id, this.selfState(p));
    this.sendTo(target.id, this.selfState(target));
  }

  reload(p) {
    const weapon = p.inv.find((s) => s.uid === p.equip.weapon);
    if (!weapon) return;
    const def = ITEMS[weapon.id];
    if (!def || !def.mag || def.ammo !== 'ammo762') return;
    if (Date.now() < p.reloadUntil) return;
    if (countItem(p.inv, 'ammo762') <= 0) {
      this.sendTo(p.id, { t: 'error', message: 'No ammo.', code: 'noammo' });
      return;
    }
    p.reloadUntil = Date.now() + def.reload * 1000;
    setTimeout(() => {
      const still = this.players.get(p.id);
      if (!still) return;
      const w = still.inv.find((s) => s.uid === still.equip.weapon);
      if (!w || ITEMS[w.id] !== def) return;
      const need = def.mag - still.mag;
      const have = countItem(still.inv, 'ammo762');
      const take = Math.min(need, have);
      if (take > 0) {
        removeItem(still.inv, 'ammo762', take);
        still.mag += take;
      }
      this.push(['sfx', 'reload', still.x, still.z]);
      this.sendTo(still.id, this.selfState(still));
    }, def.reload * 1000);
    this.push(['sfx', 'reload', p.x, p.z]);
  }

  // ----------------------------------------------------------------- combat
  attack(p, msg) {
    if (p.dead) return;
    const now = Date.now();
    const weapon = p.inv.find((s) => s.uid === p.equip.weapon);
    const def = weapon ? ITEMS[weapon.id] : null;
    const cooldown = (def && def.cooldown ? def.cooldown : 0.55) * 1000;
    if (now - p.lastAttack < cooldown) return;
    p.lastAttack = now;
    const facing = Number.isFinite(msg.aim) ? msg.aim : p.ry;
    const dmgBase = def ? def.dmg : 8;
    const dmgMul = characterBonus(p.character) === 'damage' ? 1.15 : 1;

    if (def && def.ranged) {
      if (def.ammo === 'ammo762') {
        if (p.mag <= 0) {
          this.push(['sfx', 'empty', p.x, p.z]);
          this.sendTo(p.id, { t: 'error', message: 'Magazine empty - press R to reload.', code: 'empty' });
          return;
        }
        p.mag -= 1;
      } else if (def.ammo) {
        if (countItem(p.inv, def.ammo) <= 0) {
          this.push(['sfx', 'empty', p.x, p.z]);
          this.sendTo(p.id, { t: 'error', message: 'Out of arrows.', code: 'empty' });
          return;
        }
        removeItem(p.inv, def.ammo, 1);
      }
      const range = def.range || 40;
      const target = this.findTargetInCone(p.x, p.z, facing, range, 0.3);
      this.push(['shot', p.id, def.ranged ? (def.id === 'bow' ? 'bow' : 'rifle') : 'melee', p.x, p.z, facing]);
      if (target) {
        this.hitEnemy(target, dmgBase * dmgMul, p);
      }
      if (weapon && def.durability) weapon.dur = Math.max(0, (weapon.dur ?? def.durability) - 1);
      if (weapon && weapon.dur === 0) this.breakEquipped(p, weapon);
      this.sendTo(p.id, this.selfState(p));
      return;
    }

    // Melee
    const reach = def && def.reach ? def.reach : 2.2;
    const target = this.findTargetInCone(p.x, p.z, facing, reach, 0.65);
    this.push(['swing', p.id, p.x, p.z, facing]);
    if (target) this.hitEnemy(target, dmgBase * dmgMul, p);
    if (weapon && def && def.durability) {
      weapon.dur = Math.max(0, (weapon.dur ?? def.durability) - 2);
      if (weapon.dur === 0) this.breakEquipped(p, weapon);
    }
  }

  findTargetInCone(x, z, facing, range, tolerance) {
    let best = null;
    let bestDist = Infinity;
    const fx = Math.sin(facing);
    const fz = Math.cos(facing);
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x - x;
      const dz = e.z - z;
      const d = Math.hypot(dx, dz);
      if (d > range + (ENEMIES[e.type]?.scale || 1) * 0.6) continue;
      if (d > 0.001) {
        const dot = (dx / d) * fx + (dz / d) * fz;
        if (dot < Math.cos(tolerance + 0.4)) continue;
      }
      if (d < bestDist) { bestDist = d; best = e; }
    }
    return best;
  }

  hitEnemy(enemy, dmg, player) {
    const def = ENEMIES[enemy.type];
    if (!def) return;
    enemy.hp -= dmg;
    this.push(['ehit', enemy.id, Math.round(dmg), round2(enemy.x), round2(enemy.z)]);
    if (enemy.hp <= 0 && !enemy.dead) {
      enemy.dead = true;
      enemy.deadAt = Date.now();
      player.kills++;
      const loot = [];
      for (const entry of def.loot) {
        if (entry.chance !== undefined && Math.random() > entry.chance) continue;
        const qty = randInt(entry.min, entry.max);
        const left = addItem(player.inv, entry.id, qty);
        if (qty - left > 0) loot.push([entry.id, qty - left]);
      }
      this.push(['ekill', enemy.id, enemy.type, player.id, loot]);
      this.sendTo(player.id, this.selfState(player));
    }
  }

  // ---------------------------------------------------------------- enemies
  updateEnemies(dt) {
    const players = [...this.players.values()].filter((p) => p.connected && !p.dead);
    for (const e of this.enemies) {
      if (e.dead) continue;
      const def = ENEMIES[e.type];
      if (!def) continue;

      let target = null;
      let bestD = Infinity;
      for (const p of players) {
        const d = dist2(e.x, e.z, p.x, p.z);
        if (d < def.detect && d < bestD) { bestD = d; target = p; }
      }
      if (target) {
        e.state = bestD <= def.attackRange ? 'attack' : 'chase';
        e.target = target.id;
        const dx = target.x - e.x;
        const dz = target.z - e.z;
        e.ry = Math.atan2(dx, dz);
        if (bestD > def.attackRange * 0.85) {
          const step = def.speed * dt;
          const nx = e.x + (dx / (bestD || 1)) * step;
          const nz = e.z + (dz / (bestD || 1)) * step;
          if (heightAt(nx, nz) > WATER_LEVEL + 0.15) {
            e.x = nx;
            e.z = nz;
          }
        }
        e.cool = (e.cool || 0) - dt;
        if (bestD <= def.attackRange && e.cool <= 0) {
          e.cool = def.cooldown;
          this.damagePlayer(target, def.dmg, e.id);
          this.push(['eatk', e.id, target.id]);
        }
      } else {
        e.state = 'idle';
        e.cool = 0.4;
        e.wander = (e.wander || 0) - dt;
        if (e.wander <= 0) {
          e.wander = rnd(2.5, 6);
          e.dir = rnd(-Math.PI, Math.PI);
        }
        const step = def.speed * 0.22 * dt;
        const nx = e.x + Math.sin(e.dir || 0) * step;
        const nz = e.z + Math.cos(e.dir || 0) * step;
        if (heightAt(nx, nz) > WATER_LEVEL + 0.15 && dist2(nx, nz, e.homeX, e.homeZ) < 45) {
          e.x = nx;
          e.z = nz;
          e.ry = e.dir;
        }
      }
    }
    // remove corpses
    this.enemies = this.enemies.filter((e) => !(e.dead && Date.now() - e.deadAt > 6000));

    const phase = (START_TIME_OF_DAY + this.time / DAY_LENGTH) % 1;
    const night = phase < 0.2 || phase > 0.82;
    const counts = { wolf: 0, zombie: 0, soldier: 0, bear: 0 };
    for (const e of this.enemies) if (!e.dead) counts[e.type] = (counts[e.type] || 0) + 1;

    const anchors = players.length ? players : [];
    if (!anchors.length) return;
    const targets = { wolf: 7, zombie: night ? 9 : 0, soldier: 5, bear: 2 };
    this.spawnTimer = (this.spawnTimer || 0) - dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = 2;

    for (const type of Object.keys(targets)) {
      if (counts[type] >= targets[type]) continue;
      const anchor = anchors[Math.floor(Math.random() * anchors.length)];
      let pos;
      if (type === 'soldier') pos = randomSpawnNear(-178, 126, 42, Math.floor(Math.random() * 9999));
      else if (type === 'bear') pos = randomSpawnNear(-150, -120, 50, Math.floor(Math.random() * 9999));
      else pos = randomSpawnNear(anchor.x, anchor.z, type === 'zombie' ? 55 : 90, Math.floor(Math.random() * 9999));
      if (dist2(pos.x, pos.z, anchor.x, anchor.z) < 18) continue;
      if (heightAt(pos.x, pos.z) < WATER_LEVEL + 0.5) continue;
      this.enemies.push({
        id: this.nextEnemyId++, type, x: pos.x, z: pos.z, ry: rnd(-3, 3),
        hp: ENEMIES[type].hp, state: 'idle', target: 0, cool: 0, dead: false,
        homeX: pos.x, homeZ: pos.z, dir: rnd(-3, 3),
      });
    }
  }

  spawnInitialEnemies() {
    for (let i = 0; i < 5; i++) {
      const pos = randomSpawnNear(-178, 126, 40, i + 1);
      this.enemies.push({ id: this.nextEnemyId++, type: 'soldier', x: pos.x, z: pos.z, ry: 0, hp: ENEMIES.soldier.hp, state: 'idle', target: 0, cool: 0, dead: false, homeX: pos.x, homeZ: pos.z, dir: 0 });
    }
  }

  // ------------------------------------------------------------------ loop
  updateWeather(dt) {
    this.weatherTimer -= dt;
    if (this.weatherTimer > 0) return;
    this.weatherTimer = rnd(70, 140);
    const r = Math.random();
    this.weather = r < 0.55 ? 'clear' : r < 0.85 ? 'rain' : 'storm';
    this.push(['weather', this.weather]);
  }

  tick() {
    if (this.players.size === 0) {
      if (!this.emptySince) this.emptySince = Date.now();
      if (Date.now() - this.emptySince > 60000) {
        clearInterval(this.timer);
        return;
      }
    }
    const now = Date.now();
    const dt = Math.min(0.4, (now - this.lastTick) / 1000);
    this.lastTick = now;
    if (this.started) {
      this.time += dt;
      this.updateSurvival(dt);
      this.updateEnemies(dt);
      this.updateNodes();
      this.updateDrops(dt);
      this.updateWeather(dt);
      this.sendSnapshot();
    } else {
      this.sweepLobby();
      this.events.length = 0;
    }
    this.selfTimer = (this.selfTimer || 0) + 1;
  }

  sendSnapshot() {
    const p = [];
    for (const pl of this.players.values()) {
      if (!pl.connected) continue;
      const hand = (uid) => (uid ? (pl.inv.find((s) => s.uid === uid) || {}).id || '' : '');
      p.push([pl.id, round2(pl.x), round2(pl.z), round2(pl.ry), pl.anim, Math.round(pl.hp), pl.character, pl.dead ? 1 : 0, pl.name, pl.avatar, hand(pl.equip.weapon), hand(pl.equip.off)]);
    }
    const e = this.enemies.map((en) => [en.id, en.type, round2(en.x), round2(en.z), round2(en.ry), en.state, Math.round(en.hp), en.dead ? 1 : 0]);
    const b = [];
    for (const bl of this.buildings.values()) if (bl.open !== undefined) b.push([bl.id, bl.open ? 1 : 0]);
    const snap = {
      t: 's',
      tm: round2(this.time),
      w: this.weather,
      p,
      e,
      ev: this.events.length ? this.events : undefined,
    };
    if (b.length) snap.b = b;
    if (this.drops.size) {
      snap.dr = [...this.drops.values()].map((d) => [d.id, d.itemId, d.qty, round2(d.x), round2(d.y), round2(d.z), d.dur || 0]);
    }
    const raw = JSON.stringify(snap);
    this.events = [];
    for (const pl of this.players.values()) {
      if (pl.ws) pl.ws.send(raw);
    }
    // Periodic private state (survival bars, inventory authority refresh).
    if ((this.selfTimer || 0) % 15 === 0) {
      for (const pl of this.players.values()) {
        if (pl.ws) this.sendTo(pl.id, this.selfState(pl));
      }
    }
  }
}
