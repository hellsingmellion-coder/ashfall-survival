import * as THREE from 'three';
import type { Net } from './net';
import { audio } from './audio';
import { World, type Quality } from './world';
import {
  createHumanoid, setWeapon, setOffhand, updateRig, createQuadruped, updateQuadruped,
  createEnemyHumanoid, type Rig,
} from './character';
import { CHARACTERS, ITEMS, BUILDINGS, ENEMIES, NODE_LABEL, itemMeta, canHoldIn, DROP_PICKUP_RANGE } from './shared/gamedata.js';
import { heightAt } from './shared/terrain.js';
import { PLAYER, WATER_LEVEL } from './shared/config.js';
import { i18n, t } from './i18n';

export interface GameCallbacks {
  onHud: (data: any) => void;
  onToast: (text: string, kind?: string) => void;
  onDeath: (seconds: number | null) => void;
  onEscape: () => void;
  onOpen?: (kind: 'inventory' | 'craft') => void;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ease = (dt: number, rate: number) => 1 - Math.exp(-rate * dt);

export class Game {
  net: Net;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  world: World;
  quality: Quality;
  cb: GameCallbacks;

  local = { x: 0, z: 0, y: 0, vy: 0, onGround: true, ry: 0, anim: 'idle', crouch: false };
  yaw = 0;
  pitch = 0.18;
  sensitivity = 1;
  invertLook = false;
  keys = new Set<string>();
  touchMove = { x: 0, y: 0 };
  touchSprint = false;
  hotbarIndex = 0;

  private lookDrag = false;
  private lastPointer = { x: 0, y: 0 };
  private dropMeshes = new Map<string, THREE.Mesh>();
  private dropGeometry = new THREE.BoxGeometry(0.24, 0.24, 0.24);

  private selfRig: Rig | null = null;
  private rigs = new Map<string, { rig: Rig; lastX: number; lastZ: number; speed: number }>();
  private enemyRigs = new Map<number, { rig: Rig; kind: string; lastX: number; lastZ: number }>();
  private seenBuildings = new Map<string, boolean>();
  private attackTimer = 0;
  private gatherTimer = 0;
  private buildTimer = 0;
  private lastInputAt = 0;
  private lastRySent = 0;
  private hudTimer = 0;
  private frames = 0;
  private fpsTimer = 0;
  private fps = 60;
  private raf = 0;
  private lastFrame = 0;
  private paused = false;
  private disposed = false;
  private spawned = false;
  private deathAt = 0;
  private deathSent = false;
  private unsubscribe: Array<() => void> = [];
  private clockAccum = 0;

  prompt: string | null = null;
  promptAction: (() => void) | null = null;
  target: any = null;
  buildMode: string | null = null;
  private ghost: THREE.Mesh | null = null;
  private buildRot = 0;

  constructor(net: Net, quality: Quality, cb: GameCallbacks) {
    this.net = net;
    this.quality = quality;
    this.cb = cb;

    const canvas = document.getElementById('scene') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(quality === 'low' ? 0.85 : quality === 'medium' ? Math.min(1.4, devicePixelRatio) : Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 1200);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.world = new World(this.scene, quality);
    this.world.onThunder = () => audio.play('thunder');

    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    // Input is captured on the window: the HUD sits on top of the canvas, so a
    // click on empty screen space never reaches the canvas itself.
    document.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.unsubscribe.push(net.on('event', (ev: any) => this.onEvent(ev)));
    this.unsubscribe.push(net.on('snapshot', () => this.syncWorldMeshes()));
    this.unsubscribe.push(net.on('self', () => this.syncEquipment()));
  }

  // ------------------------------------------------------------------ setup
  start() {
    const me = this.net.players.get(this.net.id);
    const spawn = me ? { x: me.tx, z: me.tz } : { x: 0, z: 10 };
    this.local.x = spawn.x;
    this.local.z = spawn.z;
    this.local.y = heightAt(spawn.x, spawn.z);
    this.spawned = true;

    this.world.syncNodes(this.net.nodes.values());
    for (const b of this.net.buildings.values()) {
      this.world.addBuilding(b);
      this.seenBuildings.set(b.id, !!b.open);
    }

    const character = CHARACTERS.find((c) => c.id === (this.net.self?.character || 'scout')) || CHARACTERS[0];
    this.selfRig = createHumanoid({ skin: character.skin, hair: character.hair, shirt: character.shirt, pants: character.pants });
    this.scene.add(this.selfRig.root);

    this.lastFrame = performance.now();
    this.loop();
  }

  private onResize = () => {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight, false);
  };

  // ------------------------------------------------------------------ input
  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (document.activeElement as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.code === 'Escape') {
      if (this.buildMode) { this.cancelBuild(); return; }
      this.cb.onEscape();
      return;
    }
    this.keys.add(e.code);
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'KeyE') { this.interact(); return; }
    if (e.code === 'KeyI') { this.cb.onOpen?.('inventory'); return; }
    if (e.code === 'KeyC') { this.cb.onOpen?.('craft'); return; }
    if (/^Digit[1-6]$/.test(e.code)) {
      this.hotbarIndex = Number(e.code.slice(5)) - 1;
      this.equipHotbar();
      return;
    }
    if (e.code === 'KeyQ') { this.net.send({ t: 'swapHands' }); return; }
    if (e.code === 'KeyG') { this.dropHand(e.shiftKey); return; }
    if (e.code === 'ControlLeft' || e.code === 'KeyV') this.local.crouch = !this.local.crouch;
    if (e.code === 'KeyR') {
      if (this.buildMode) this.buildRot += Math.PI / 4;
      else this.net.send({ t: 'reload' });
    }
    if (e.code === 'KeyF') this.attack(true);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement !== this.renderer.domElement) return;
    this.look(e.movementX, e.movementY);
  };

  /** True when the event started on a button, panel or other game chrome. */
  private isUiEvent(e: Event) {
    const el = e.target as HTMLElement | null;
    if (!el?.closest) return false;
    return !!el.closest('button, input, textarea, select, a, .panel, .screen, .tbtn, .stick-base, .chat-holder, .death-screen, .toast, .hud-buttons, .hotbar');
  }

  private onPointerDown = (e: PointerEvent) => {
    if (this.paused || this.isUiEvent(e)) return;
    audio.init();
    audio.resume();
    if (e.pointerType !== 'mouse') return;
    if (document.pointerLockElement !== this.renderer.domElement) {
      try {
        const req = this.renderer.domElement.requestPointerLock?.() as any;
        req?.catch?.(() => { /* some browsers refuse without focus */ });
      } catch { /* pointer lock is optional: dragging still looks around */ }
      // The mouse also turns the camera while the button is held, so the player
      // never loses the ability to look when pointer lock is refused.
      this.lookDrag = true;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      try { this.renderer.domElement.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    if (e.button === 0) this.attack(false);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.paused || !this.lookDrag) return;
    if (document.pointerLockElement === this.renderer.domElement) return;
    this.look(e.clientX - this.lastPointer.x, e.clientY - this.lastPointer.y);
    this.lastPointer = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e?: PointerEvent) => {
    this.lookDrag = false;
    if (e && this.renderer.domElement.hasPointerCapture?.(e.pointerId)) {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (this.paused || this.isUiEvent(e)) return;
    const inv = this.net.self?.inv || [];
    const size = Math.min(6, inv.length);
    if (!size) return;
    e.preventDefault();
    this.hotbarIndex = (this.hotbarIndex + (e.deltaY > 0 ? 1 : -1) + size) % size;
    this.equipHotbar();
  };

  /** Direction the camera looks at, in the server's facing convention. */
  get aimAngle() {
    return this.yaw + Math.PI;
  }

  /** Uses the item in the selected quick slot, or puts it in the right hand. */
  equipHotbar() {
    const item = (this.net.self?.inv || [])[this.hotbarIndex];
    if (!item) return;
    const meta = itemMeta(item.id);
    if (!meta) return;
    if (meta.actions.includes('use')) this.net.send({ t: 'use', uid: item.uid });
    else if (canHoldIn(item.id, 'right')) this.net.send({ t: 'equip', uid: item.uid, slot: 'weapon' });
    else if (canHoldIn(item.id, 'left')) this.net.send({ t: 'equip', uid: item.uid, slot: 'off', hand: 'left' });
  }

  /** G drops what the right hand holds, Shift+G throws it. */
  dropHand(thrown = false) {
    const self = this.net.self;
    if (!self) return;
    const uid = self.equip?.weapon || (self.inv || [])[this.hotbarIndex]?.uid;
    if (!uid) return;
    this.net.send({ t: thrown ? 'throw' : 'drop', uid, qty: 1, aim: this.yaw + Math.PI });
  }

  look(dx: number, dy: number) {
    const s = 0.0022 * this.sensitivity;
    this.yaw -= dx * s;
    this.pitch = clamp(this.pitch + dy * (this.invertLook ? -s : s), -0.95, 1.3);
  }

  setTouchMove(x: number, y: number) {
    this.touchMove.x = x;
    this.touchMove.y = y;
  }

  setTouchSprint(v: boolean) {
    this.touchSprint = v;
  }

  action(name: string) {
    if (name === 'attack') this.attack(false);
    else if (name === 'interact') this.interact();
    else if (name === 'jump') this.keys.add('Space');
  }

  setPaused(v: boolean) {
    this.paused = v;
    if (v && document.pointerLockElement) document.exitPointerLock();
  }

  setSensitivity(v: number, invert: boolean) {
    this.sensitivity = v;
    this.invertLook = invert;
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.renderer.setPixelRatio(q === 'low' ? 0.85 : q === 'medium' ? Math.min(1.4, devicePixelRatio) : Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = q !== 'low';
    this.world.setQuality(q);
  }

  // -------------------------------------------------------------- interaction
  private equippedItem(): string | null {
    const self = this.net.self;
    if (!self) return null;
    const uid = self.equip?.weapon;
    if (!uid) return null;
    const item = (self.inv || []).find((s: any) => s.uid === uid);
    return item ? item.id : null;
  }

  private nearestDrop(maxDist = DROP_PICKUP_RANGE) {
    let best: any = null;
    let bestD = maxDist;
    for (const d of this.net.drops.values()) {
      const dd = Math.hypot(d.x - this.local.x, d.z - this.local.z);
      if (dd < bestD) { bestD = dd; best = d; }
    }
    return best;
  }

  private nearestNode(maxDist = 3.6) {
    let best: any = null;
    let bestD = maxDist;
    for (const n of this.net.nodes.values()) {
      if (n.charges <= 0) continue;
      const d = Math.hypot(n.x - this.local.x, n.z - this.local.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  private nearestBuilding(maxDist = 4.2) {
    let best: any = null;
    let bestD = maxDist;
    for (const b of this.net.buildings.values()) {
      const def = BUILDINGS[b.type];
      if (!def || !def.interact) continue;
      const d = Math.hypot(b.x - this.local.x, b.z - this.local.z);
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  private waterNearby() {
    return heightAt(this.local.x, this.local.z) < WATER_LEVEL + 1.2;
  }

  private updatePrompt() {
    if (this.buildMode) {
      this.prompt = null;
      return;
    }
    const drop = this.nearestDrop();
    if (drop) {
      const meta = itemMeta(drop.itemId);
      const name = meta ? meta.name[i18n.lang] || meta.name.en : drop.itemId;
      this.prompt = `${this.label('E')} · ${t('pickup')} ${name}${drop.qty > 1 ? ` ×${drop.qty}` : ''}`;
      this.promptAction = () => this.interact();
      return;
    }
    const node = this.nearestNode();
    if (node) {
      this.prompt = `${this.label('E')} · ${t('gather')} ${NODE_LABEL[node.type]?.[i18n.lang] || ''}`;
      this.promptAction = () => this.interact();
      return;
    }
    const b = this.nearestBuilding();
    if (b) {
      const def = BUILDINGS[b.type];
      this.prompt = `${this.label('E')} · ${(def.interact as any)?.[i18n.lang] || t('interact')}`;
      this.promptAction = () => this.interact();
      return;
    }
    if (this.waterNearby()) {
      this.prompt = `${this.label('E')} · ${t('drink')}`;
      this.promptAction = () => this.interact();
      return;
    }
    this.prompt = null;
    this.promptAction = null;
  }

  private label(key: string) {
    return this.net.self ? key : key;
  }

  interact() {
    if (this.paused || this.buildMode) return;
    const drop = this.nearestDrop();
    if (drop) {
      audio.init();
      this.animLock('gather');
      this.net.send({ t: 'pickup', id: drop.id });
      return;
    }
    const node = this.nearestNode();
    if (node) {
      this.gatherTimer = 0.55;
      this.animLock('gather');
      audio.play('gather');
      this.net.send({ t: 'gather', id: node.id });
      return;
    }
    const b = this.nearestBuilding();
    if (b) {
      if (b.type === 'storage_box') this.net.send({ t: 'box', id: b.id });
      else if (b.type === 'door') this.net.send({ t: 'door', id: b.id });
      else this.cb.onToast(`${BUILDINGS[b.type].name.en}`, 'good');
      return;
    }
    if (this.waterNearby()) {
      this.net.send({ t: 'drink' });
      return;
    }
  }

  private animLock(kind: string) {
    if (kind === 'attack') this.attackTimer = 0.35;
    if (kind === 'gather') this.gatherTimer = 0.55;
    if (kind === 'build') this.buildTimer = 0.4;
  }

  attack(force = false) {
    if (this.paused) return;
    if (this.buildMode && !force) { this.placeBuild(); return; }
    if (this.attackTimer > 0.2) return;
    audio.init();
    this.animLock('attack');
    const aim = this.yaw + Math.PI;
    this.local.ry = aim;
    this.attackTimer = 0.4;
    this.net.send({ t: 'atk', aim });
  }

  // ---------------------------------------------------------------- building
  beginBuild(type: string) {
    this.buildMode = type;
    this.buildRot = Math.round(this.local.ry / (Math.PI / 4)) * (Math.PI / 4);
    const def = BUILDINGS[type];
    if (!def) return;
    const geo = new THREE.BoxGeometry(def.radius * 1.6, 1.6, def.radius * 1.6);
    const mat = new THREE.MeshBasicMaterial({ color: 0x8fd18f, transparent: true, opacity: 0.32, wireframe: false });
    this.ghost = new THREE.Mesh(geo, mat);
    this.scene.add(this.ghost);
    this.cb.onToast(`Placing ${def.name.en} — click to build, R rotates, ESC cancels`, 'good');
  }

  cancelBuild() {
    this.buildMode = null;
    if (this.ghost) {
      this.scene.remove(this.ghost);
      (this.ghost.geometry as THREE.BufferGeometry).dispose();
      this.ghost = null;
    }
  }

  private buildTarget() {
    const dist = 4.2;
    const x = this.local.x - Math.sin(this.yaw) * dist;
    const z = this.local.z - Math.cos(this.yaw) * dist;
    return { x: Math.round(x * 2) / 2, z: Math.round(z * 2) / 2 };
  }

  private placeBuild() {
    if (!this.buildMode) return;
    const { x, z } = this.buildTarget();
    this.animLock('build');
    audio.play('build');
    this.net.send({ t: 'build', type: this.buildMode, x, z, rot: this.buildRot });
    this.cancelBuild();
  }

  // ------------------------------------------------------------------- loop
  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (!this.paused) this.update(dt);
    this.world.update(this.paused ? 0 : dt, this.net.time, this.camera, this.net.weather);
    this.renderer.render(this.scene, this.camera);

    this.frames++;
    this.fpsTimer += dt;
    if (this.fpsTimer > 1) {
      this.fps = Math.round(this.frames / this.fpsTimer);
      this.frames = 0;
      this.fpsTimer = 0;
    }
  };

  private update(dt: number) {
    const me = this.net.players.get(this.net.id);
    if (me) {
      if (!this.spawned) {
        this.local.x = me.tx;
        this.local.z = me.tz;
        this.local.y = heightAt(me.tx, me.tz);
        this.spawned = true;
      } else if (Math.hypot(me.tx - this.local.x, me.tz - this.local.z) > 4) {
        this.local.x = me.tx;
        this.local.z = me.tz;
        this.local.y = heightAt(me.tx, me.tz);
        this.local.vy = 0;
      }
    }

    const dead = (this.net.self?.stats?.hp ?? 100) <= 0;
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    this.gatherTimer = Math.max(0, this.gatherTimer - dt);
    this.buildTimer = Math.max(0, this.buildTimer - dt);

    let speed = 0;
    if (!dead) {
      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      let mx = 0;
      let mz = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) { mx += forward.x; mz += forward.z; }
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) { mx -= forward.x; mz -= forward.z; }
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) { mx -= right.x; mz -= right.z; }
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) { mx += right.x; mz += right.z; }
      if (Math.abs(this.touchMove.x) > 0.01 || Math.abs(this.touchMove.y) > 0.01) {
        // touch input is handled below with the same forward/right vectors
        mx += forward.x * -this.touchMove.y + right.x * this.touchMove.x;
        mz += forward.z * -this.touchMove.y + right.z * this.touchMove.x;
      }
      const len = Math.hypot(mx, mz);
      const moving = len > 0.02;
      const sprinting = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint)
        && moving && !this.local.crouch && (this.net.self?.stats?.stamina ?? 100) > 2;

      if (moving) {
        mx /= len;
        mz /= len;
        const base = this.local.crouch ? PLAYER.crouch : sprinting ? PLAYER.sprint : PLAYER.walk;
        const waterSlow = heightAt(this.local.x, this.local.z) < WATER_LEVEL ? 0.5 : 1;
        speed = base * waterSlow;
        const step = speed * dt;
        if (this.canStand(this.local.x + mx * step, this.local.z)) this.local.x += mx * step;
        if (this.canStand(this.local.x, this.local.z + mz * step)) this.local.z += mz * step;
        // While attacking, the body faces the aim direction, not the walk direction.
        const targetRy = this.attackTimer > 0 ? this.yaw + Math.PI : Math.atan2(mx, mz);
        this.local.ry = this.angleLerp(this.local.ry, targetRy, ease(dt, 14));
        audio.footstep(sprinting);
      }

      this.local.anim = this.attackTimer > 0 ? 'attack'
        : this.gatherTimer > 0 ? 'gather'
          : this.buildTimer > 0 ? 'build'
            : this.local.crouch ? 'crouch'
              : moving ? (sprinting ? 'run' : 'walk') : 'idle';

      // vertical motion
      const ground = heightAt(this.local.x, this.local.z);
      if (this.keys.has('Space') && this.local.onGround && !this.local.crouch) {
        this.local.vy = 6.0;
        this.local.onGround = false;
        this.keys.delete('Space');
      }
      this.local.vy -= 19 * dt;
      this.local.y += this.local.vy * dt;
      const floor = Math.max(ground, heightAt(this.local.x, this.local.z) < WATER_LEVEL ? WATER_LEVEL - 0.45 : ground);
      if (this.local.y <= floor) {
        this.local.y = floor;
        this.local.vy = 0;
        this.local.onGround = true;
      }

      const now = performance.now();
      if (now - this.lastInputAt > 80 || Math.abs(this.local.ry - this.lastRySent) > 0.4) {
        this.lastInputAt = now;
        this.lastRySent = this.local.ry;
        this.net.send({
          t: 'in', x: this.local.x, z: this.local.z, ry: this.local.ry,
          anim: this.local.anim, sp: sprinting && moving,
        });
      }
    }

    if (this.selfRig) {
      this.selfRig.root.position.set(this.local.x, this.local.y, this.local.z);
      this.selfRig.root.rotation.y = this.local.ry;
      this.selfRig.root.visible = !dead;
      setWeapon(this.selfRig, this.equippedItem());
      setOffhand(this.selfRig, this.offhandItem());
      if (!dead) updateRig(this.selfRig, this.local.anim, dt, speed);
    }

    this.updateRemotePlayers(dt);
    this.updateEnemies(dt);
    this.updateDrops(dt);
    this.syncWorldMeshes();

    if (this.ghost && this.buildMode) {
      const { x, z } = this.buildTarget();
      this.ghost.position.set(x, heightAt(x, z) + 0.8, z);
      this.ghost.rotation.y = this.buildRot;
      const ok = heightAt(x, z) > WATER_LEVEL + 0.4;
      (this.ghost.material as THREE.MeshBasicMaterial).color.set(ok ? 0x8fd18f : 0xd16a5a);
    }

    this.updateCamera();

    this.updatePrompt();
    this.updateTarget();
    this.updateDeath(dead);
    this.updateHud(dt, dead);
    audio.setAmbience({
      rain: this.net.weather === 'storm' ? 1 : this.net.weather === 'rain' ? 0.6 : 0,
      wind: 0.35 + (this.net.weather === 'clear' ? 0.15 : 0.5),
    });
    this.net.ping();
  }

  /** Item in the left hand, or null. */
  private offhandItem(): string | null {
    const self = this.net.self;
    if (!self?.equip?.off) return null;
    const item = (self.inv || []).find((s: any) => s.uid === self.equip.off);
    return item ? item.id : null;
  }

  /** Third-person orbit camera: yaw turns, pitch looks up and down. */
  private updateCamera() {
    const eyeY = this.local.y + 1.45;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const fx = -Math.sin(this.yaw) * cp;
    const fy = -sp;
    const fz = -Math.cos(this.yaw) * cp;
    let dist = 4.6;
    // Pull the camera in when the ground is behind the player, so looking up
    // or standing next to a slope never puts the camera under the terrain.
    for (let i = 0; i < 6; i++) {
      const cx = this.local.x - fx * dist;
      const cz = this.local.z - fz * dist;
      const cy = eyeY - fy * dist;
      if (cy > heightAt(cx, cz) + 0.55) break;
      dist *= 0.78;
    }
    const camX = this.local.x - fx * dist;
    const camZ = this.local.z - fz * dist;
    const camY = Math.max(eyeY - fy * dist, heightAt(camX, camZ) + 0.55);
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.local.x + fx * 30, eyeY + fy * 30, this.local.z + fz * 30);
  }

  /** Items on the ground: a small crate that spins and can be picked up. */
  private updateDrops(dt: number) {
    const seen = new Set<string>();
    for (const d of this.net.drops.values()) {
      seen.add(d.id);
      let mesh = this.dropMeshes.get(d.id);
      if (!mesh) {
        const meta = itemMeta(d.itemId);
        const color = meta?.kind === 'weapon' || meta?.kind === 'tool' ? 0xb9bec4 : meta?.kind === 'food' ? 0x9fbf6a : 0xb98548;
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.75, emissive: 0x221a0e, emissiveIntensity: 0.6 });
        mesh = new THREE.Mesh(this.dropGeometry, mat);
        mesh.position.set(d.x, d.y + 0.28, d.z);
        mesh.rotation.y = Math.random() * Math.PI;
        this.scene.add(mesh);
        this.dropMeshes.set(d.id, mesh);
      }
      const k = ease(dt, 12);
      mesh.position.x += (d.x - mesh.position.x) * k;
      mesh.position.y += (d.y + 0.28 - mesh.position.y) * k;
      mesh.position.z += (d.z - mesh.position.z) * k;
      mesh.rotation.y += dt * 1.5;
    }
    for (const [id, mesh] of this.dropMeshes) {
      if (seen.has(id)) continue;
      this.scene.remove(mesh);
      (mesh.material as THREE.Material).dispose();
      this.dropMeshes.delete(id);
    }
  }

  private angleLerp(a: number, b: number, t: number) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  private canStand(x: number, z: number) {
    if (x < -315 || x > 315 || z < -315 || z > 315) return false;
    if (heightAt(x, z) < WATER_LEVEL - 0.6) return false;
    for (const b of this.net.buildings.values()) {
      const def = BUILDINGS[b.type];
      if (!def || !def.solid) continue;
      if (b.type === 'door' && b.open) continue;
      if (Math.hypot(b.x - x, b.z - z) < def.radius * 0.85) return false;
    }
    for (const n of this.net.nodes.values()) {
      if (n.charges <= 0) continue;
      if (n.type !== 'tree' && n.type !== 'rock' && n.type !== 'crate') continue;
      if (Math.hypot(n.x - x, n.z - z) < (n.type === 'tree' ? 0.55 : 0.8)) return false;
    }
    return true;
  }

  // -------------------------------------------------------------- replication
  private updateRemotePlayers(dt: number) {
    const seen = new Set<string>();
    for (const [id, p] of this.net.players) {
      if (id === this.net.id) continue;
      seen.add(id);
      let entry = this.rigs.get(id);
      if (!entry) {
        const ch = CHARACTERS.find((c) => c.id === p.character) || CHARACTERS[0];
        const rig = createHumanoid({ skin: ch.skin, hair: ch.hair, shirt: ch.shirt, pants: ch.pants });
        rig.root.position.set(p.tx, heightAt(p.tx, p.tz), p.tz);
        this.scene.add(rig.root);
        entry = { rig, lastX: p.tx, lastZ: p.tz, speed: 0 };
        this.rigs.set(id, entry);
      }
      const k = ease(dt, 11);
      const px = entry.rig.root.position.x + (p.tx - entry.rig.root.position.x) * k;
      const pz = entry.rig.root.position.z + (p.tz - entry.rig.root.position.z) * k;
      const moved = Math.hypot(px - entry.rig.root.position.x, pz - entry.rig.root.position.z) / Math.max(dt, 0.001);
      entry.rig.root.position.set(px, heightAt(px, pz), pz);
      entry.rig.root.rotation.y = this.angleLerp(entry.rig.root.rotation.y, p.ry, ease(dt, 14));
      entry.rig.root.visible = !p.dead;
      setWeapon(entry.rig, p.weapon || null);
      setOffhand(entry.rig, p.offhand || null);
      updateRig(entry.rig, p.anim, dt, moved);
      if (entry.rig.light) entry.rig.light.intensity = 1.4;
    }
    for (const [id, entry] of this.rigs) {
      if (seen.has(id)) continue;
      this.scene.remove(entry.rig.root);
      this.rigs.delete(id);
    }
  }

  private updateEnemies(dt: number) {
    const seen = new Set<number>();
    for (const [id, e] of this.net.enemies) {
      seen.add(id);
      let entry = this.enemyRigs.get(id);
      if (!entry) {
        const kind = e.type as string;
        const rig = kind === 'wolf' || kind === 'bear'
          ? createQuadruped(kind as 'wolf' | 'bear')
          : createEnemyHumanoid(kind as 'zombie' | 'soldier');
        rig.root.scale.setScalar(ENEMIES[kind]?.scale || 1);
        rig.root.position.set(e.tx, heightAt(e.tx, e.tz), e.tz);
        this.scene.add(rig.root);
        entry = { rig, kind, lastX: e.tx, lastZ: e.tz };
        this.enemyRigs.set(id, entry);
      }
      const k = ease(dt, 8);
      const nx = entry.rig.root.position.x + (e.tx - entry.rig.root.position.x) * k;
      const nz = entry.rig.root.position.z + (e.tz - entry.rig.root.position.z) * k;
      const moved = Math.hypot(nx - entry.rig.root.position.x, nz - entry.rig.root.position.z) / Math.max(dt, 0.001);
      entry.rig.root.position.set(nx, heightAt(nx, nz), nz);
      const targetRot = e.ry;
      entry.rig.root.rotation.y = this.angleLerp(entry.rig.root.rotation.y, targetRot, ease(dt, 8));
      if (e.dead) {
        entry.rig.root.rotation.z = Math.min(Math.PI / 2, entry.rig.root.rotation.z + dt * 4);
        entry.rig.root.position.y -= dt * 0.4;
      } else {
        entry.rig.root.rotation.z = 0;
        if (entry.kind === 'wolf' || entry.kind === 'bear') updateQuadruped(entry.rig, dt, moved > 0.4);
        else updateRig(entry.rig, moved > 0.4 ? (e.state === 'chase' ? 'run' : 'walk') : 'idle', dt, moved);
      }
    }
    for (const [id, entry] of this.enemyRigs) {
      if (seen.has(id)) continue;
      this.scene.remove(entry.rig.root);
      this.enemyRigs.delete(id);
    }
  }

  private syncWorldMeshes() {
    for (const b of this.net.buildings.values()) {
      if (!this.world.hasBuilding(b.id)) {
        this.world.addBuilding(b);
        this.seenBuildings.set(b.id, !!b.open);
      } else if (this.seenBuildings.get(b.id) !== !!b.open) {
        this.world.setDoorOpen(b.id, !!b.open);
        this.seenBuildings.set(b.id, !!b.open);
      }
    }
    for (const [id] of this.seenBuildings) {
      if (!this.net.buildings.has(id)) {
        this.world.removeBuilding(id);
        this.seenBuildings.delete(id);
      }
    }
    for (const n of this.net.nodes.values()) this.world.setNodeCharges(n.id, n.charges);
  }

  private syncEquipment() {
    const item = this.equippedItem();
    if (this.selfRig) setWeapon(this.selfRig, item);
  }

  private updateTarget() {
    let best: any = null;
    let bestScore = -1;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    for (const e of this.net.enemies.values()) {
      if (e.dead) continue;
      const dx = e.x - this.local.x;
      const dz = e.z - this.local.z;
      const d = Math.hypot(dx, dz);
      if (d > 34) continue;
      const dot = d > 0.01 ? (dx / d) * fx + (dz / d) * fz : 1;
      if (dot < 0.86) continue;
      const score = dot - d / 100;
      if (score > bestScore) { bestScore = score; best = { ...e, distance: d }; }
    }
    this.target = best;
  }

  private updateDeath(dead: boolean) {
    if (dead && !this.deathSent) {
      this.deathSent = true;
      this.deathAt = performance.now();
      this.cb.onDeath(8);
    } else if (!dead && this.deathSent) {
      this.deathSent = false;
      this.cb.onDeath(null);
    }
    if (this.deathSent) {
      const remaining = Math.max(0, 8 - (performance.now() - this.deathAt) / 1000);
      this.cb.onDeath(remaining);
    }
  }

  private updateHud(dt: number, dead: boolean) {
    this.hudTimer += dt;
    if (this.hudTimer < 0.12) return;
    this.hudTimer = 0;
    this.cb.onHud({
      stats: this.net.self?.stats || null,
      time: this.net.time,
      weather: this.net.weather,
      prompt: this.prompt,
      target: this.target,
      players: [...this.net.players.values()],
      fps: this.fps,
      latency: this.net.latency,
      dead,
      buildMode: this.buildMode,
      hotbarIndex: this.hotbarIndex,
      kills: this.net.self?.kills || 0,
      mag: this.net.self?.mag || 0,
    });
  }

  // ------------------------------------------------------------------ events
  private onEvent(ev: any[]) {
    if (!Array.isArray(ev)) return;
    const [kind] = ev;
    const posDist = (x?: number, z?: number) =>
      typeof x === 'number' && typeof z === 'number'
        ? Math.hypot(x - this.local.x, z - this.local.z)
        : 0;
    switch (kind) {
      case 'gather': {
        const [, , , nodeId, charges] = ev;
        const n = this.net.nodes.get(nodeId);
        if (n) { n.charges = charges; this.world.setNodeCharges(nodeId, charges); }
        break;
      }
      case 'loot': {
        if (ev[1] !== this.net.id) break;
        const list = (ev[2] || []).map(([id, qty]: [string, number]) => `+${qty} ${ITEMS[id]?.name.en || id}`);
        if (list.length) this.cb.onToast(list.join(' · '), 'good');
        audio.play('gather');
        break;
      }
      case 'craft': {
        if (ev[1] === this.net.id) {
          this.cb.onToast(`Crafted ${ITEMS[ev[2]]?.name.en || ev[2]}`, 'good');
          audio.play('craft');
        }
        break;
      }
      case 'build': {
        const [, id, type, x, z, rot, hp] = ev;
        const b = { id, type, x, z, rot, hp, open: false };
        this.net.buildings.set(id, b);
        this.world.addBuilding(b);
        audio.play('build', posDist(x, z));
        if (ev[7] === this.net.id) this.cb.onToast(`Built ${BUILDINGS[type]?.name.en || type}`, 'good');
        break;
      }
      case 'dmg': {
        const [, targetId, amount, fromId] = ev;
        if (targetId === this.net.id) {
          audio.play('damage');
          this.cb.onToast(`-${amount} health`, 'bad');
        }
        break;
      }
      case 'death': {
        if (ev[1] === this.net.id) audio.play('death');
        break;
      }
      case 'respawn': {
        if (ev[1] === this.net.id) {
          this.deathSent = false;
          this.cb.onDeath(null);
          this.local.x = 0;
          this.local.z = 10;
        }
        break;
      }
      case 'swing': audio.play('swing', posDist(ev[2], ev[3])); break;
      case 'shot': audio.play(ev[2] === 'bow' ? 'bow' : 'rifle', posDist(ev[3], ev[4])); break;
      case 'ehit': audio.play('enemy_hit', posDist(ev[3], ev[4])); break;
      case 'ekill': audio.play('kill', posDist(ev[2], ev[3])); break;
      case 'eatk': audio.play('damage'); break;
      case 'node': {
        const n = this.net.nodes.get(ev[1]);
        if (n) { n.charges = ev[2]; this.world.setNodeCharges(ev[1], ev[2]); }
        break;
      }
      case 'weather': {
        const label = ev[1] === 'storm' ? 'Thunderstorm rising' : ev[1] === 'rain' ? 'Rain is coming' : 'Skies clearing';
        this.cb.onToast(label);
        break;
      }
      case 'broken': if (ev[1] === this.net.id) this.cb.onToast('Your tool broke', 'bad'); audio.play('broken'); break;
      case 'invfull': if (ev[1] === this.net.id) this.cb.onToast('Inventory is full', 'bad'); break;
      case 'invdrops': if (ev[1] === this.net.id) this.cb.onToast('Some items were left behind (inventory full)', 'bad'); break;
      case 'door': {
        const b = this.net.buildings.get(ev[1]);
        if (b) b.open = !!ev[2];
        this.world.setDoorOpen(ev[1], !!ev[2]);
        audio.play('box', posDist(b?.x, b?.z));
        break;
      }
      case 'sfx': audio.play(ev[1] || 'gather', posDist(ev[2], ev[3])); break;
      case 'transfer': if (ev[2] === this.net.id) this.cb.onToast('Received an item', 'good'); break;
      default: break;
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const off of this.unsubscribe) off?.();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('wheel', this.onWheel);
    for (const [id, mesh] of this.dropMeshes) {
      this.scene.remove(mesh);
      (mesh.material as THREE.Material).dispose();
      this.dropMeshes.delete(id);
    }
    this.dropGeometry.dispose();
    this.renderer.dispose();
  }
}
