import { i18n, t, type Lang } from './i18n';
import { ITEMS, RECIPES, BUILDINGS, CHARACTERS, AVATARS, ENEMIES, itemMeta } from './shared/gamedata.js';
import { DAY_LENGTH, START_TIME_OF_DAY } from './shared/config.js';

export interface UIActions {
  createRoom(name: string, avatar: string): void;
  joinRoom(code: string, name: string, avatar: string): void;
  ready(v: boolean): void;
  start(): void;
  leave(): void;
  selectCharacter(id: string): void;
  chat(text: string): void;
  useItem(uid: number): void;
  equipItem(uid: number, slot: string): void;
  equipHand(uid: number, hand: 'right' | 'left'): void;
  swapHands(): void;
  dropItem(uid: number, thrown: boolean, qty?: number): void;
  reorder(uid: number, index: number): void;
  selectSlot(index: number): void;
  unequip(slot: string): void;
  giveItem(uid: number): void;
  storeItem(uid: number): void;
  takeItem(index: number): void;
  craft(id: string): void;
  beginBuild(type: string): void;
  closePanels(): void;
  resume(): void;
  quitToMenu(): void;
  setSettings(s: any): void;
  touchMove(x: number, y: number): void;
  touchLook(dx: number, dy: number): void;
  touchSprint(v: boolean): void;
  gameAction(name: string): void;
}

type PanelName = 'inventory' | 'craft' | 'settings' | 'pause' | 'help' | null;

export class UI {
  a: UIActions;
  root: HTMLElement;
  private screenEl: HTMLElement;
  private hudEl: HTMLElement;
  private panelEl: HTMLElement;
  private touchEl: HTMLElement;
  private toastEl: HTMLElement;
  private deathEl: HTMLElement;
  private loadingEl: HTMLElement;

  name = 'Survivor';
  avatar = AVATARS[0];
  character = CHARACTERS[0].id;
  settings = {
    quality: 'medium' as 'low' | 'medium' | 'high',
    master: 0.8, sfx: 0.8, amb: 0.55, sensitivity: 1, invert: false,
  };
  room: any = null;
  self: any = null;
  myId = '';
  panel: PanelName = null;
  selectedUid: number | null = null;
  hotbarIndex = 0;
  box: any = null;
  chatTimer = 0;
  ready = false;
  addresses: string[] = [];
  publicUrl = '';
  isTouch = matchMedia('(pointer: coarse)').matches;

  constructor(actions: UIActions) {
    this.a = actions;
    this.root = document.getElementById('ui') as HTMLElement;
    this.root.innerHTML = `
      <div id="screens"></div>
      <div id="hud" class="hud hidden"></div>
      <div id="panels"></div>
      <div id="touch" class="touch hidden"></div>
      <div id="toasts" class="toast-wrap"></div>
      <div id="death" class="death-screen hidden"></div>
      <div id="loading" class="loading hidden"><div class="inner"><div class="tiny">${t('loading')}</div><div class="bar"><i></i></div></div></div>
    `;
    this.screenEl = document.getElementById('screens') as HTMLElement;
    this.hudEl = document.getElementById('hud') as HTMLElement;
    this.panelEl = document.getElementById('panels') as HTMLElement;
    this.touchEl = document.getElementById('touch') as HTMLElement;
    this.toastEl = document.getElementById('toasts') as HTMLElement;
    this.deathEl = document.getElementById('death') as HTMLElement;
    this.loadingEl = document.getElementById('loading') as HTMLElement;

    try {
      const saved = JSON.parse(localStorage.getItem('ashfall_settings') || '{}');
      Object.assign(this.settings, saved.settings || {});
      if (saved.name) this.name = saved.name;
      if (saved.avatar) this.avatar = saved.avatar;
      if (saved.character) this.character = saved.character;
    } catch { /* ignore */ }

    i18n.set(i18n.lang);
    this.buildTouch();
    this.showMenu();
  }

  persist() {
    try {
      localStorage.setItem('ashfall_settings', JSON.stringify({
        settings: this.settings, name: this.name, avatar: this.avatar, character: this.character,
      }));
    } catch { /* ignore */ }
  }

  // ------------------------------------------------------------------ screens
  private setScreen(html: string, cls = 'screen center') {
    this.screenEl.className = '';
    this.screenEl.innerHTML = `<div class="${cls}">${html}</div>`;
    this.hudEl.classList.add('hidden');
    this.touchEl.classList.add('hidden');
  }

  showMenu() {
    this.closePanels();
    this.deathEl.classList.add('hidden');
    this.loadingEl.classList.add('hidden');
    this.setScreen(`
      <div class="brand">
        <h1>${t('title')}</h1>
        <p>${t('subtitle')} · 4 ${t('players_count')}</p>
      </div>
      <div class="menu-grid">
        <button class="primary" data-act="create">${t('create_room')}</button>
        <button data-act="join">${t('join_room')}</button>
        <button data-act="settings">${t('settings')}</button>
        <button class="ghost" data-act="lang">${i18n.lang === 'en' ? 'العربية' : 'English'}</button>
      </div>
      <p class="muted" style="margin-top:26px;max-width:520px;text-align:center;z-index:1">
        ${this.isTouch ? t('touch_hint') : t('controls_hint')}
      </p>
    `);
    this.screenEl.querySelectorAll('[data-act]').forEach((el) => {
      el.addEventListener('click', () => {
        const act = (el as HTMLElement).dataset.act;
        if (act === 'create') this.showCreate();
        if (act === 'join') this.showJoin();
        if (act === 'settings') this.openSettings();
        if (act === 'lang') this.toggleLang();
      });
    });
  }

  private nameField(value: string) {
    return `<div class="field"><label>${t('your_name')}</label><input type="text" id="in-name" maxlength="16" value="${value || ''}" /></div>`;
  }

  private avatarPicker() {
    return `<div class="field"><label>${t('avatar_color')}</label>
      <div class="swatches">${AVATARS.map((c) => `<div class="swatch ${c === this.avatar ? 'on' : ''}" data-color="${c}" style="background:${c}"></div>`).join('')}</div>
    </div>`;
  }

  private wireAvatarPicker() {
    this.screenEl.querySelectorAll('[data-color]').forEach((el) => {
      el.addEventListener('click', () => {
        this.avatar = (el as HTMLElement).dataset.color!;
        this.screenEl.querySelectorAll('[data-color]').forEach((s) => s.classList.remove('on'));
        el.classList.add('on');
        this.persist();
      });
    });
  }

  showCreate() {
    this.setScreen(`
      <div class="card wide">
        <h2>${t('create_room')}</h2>
        <p class="muted">${t('players')}: 2 – 4</p>
        ${this.nameField(this.name)}
        ${this.avatarPicker()}
        <div class="row">
          <button class="ghost" data-act="back">${t('back')}</button>
          <div class="spacer"></div>
          <button class="primary" data-act="go">${t('create')}</button>
        </div>
      </div>
    `);
    this.wireAvatarPicker();
    this.bindScreen('go', () => {
      const name = (this.screenEl.querySelector('#in-name') as HTMLInputElement).value.trim() || 'Survivor';
      this.name = name;
      this.persist();
      this.a.createRoom(name, this.avatar);
    });
    this.bindScreen('back', () => this.showMenu());
  }

  showJoin(prefill = '') {
    this.setScreen(`
      <div class="card wide">
        <h2>${t('join_room')}</h2>
        <div class="field"><label>${t('room_code')}</label>
          <input class="code" type="text" id="in-code" maxlength="120" value="${prefill}" placeholder="ABCDE" />
          <span class="tiny">${i18n.lang === 'ar' ? 'يمكنك لصق رابط الدعوة كاملًا هنا' : 'You can paste the whole invite link here'}</span></div>
        ${this.nameField(this.name)}
        ${this.avatarPicker()}
        <div class="row">
          <button class="ghost" data-act="back">${t('back')}</button>
          <div class="spacer"></div>
          <button class="primary" data-act="go">${t('join')}</button>
        </div>
      </div>
    `);
    this.wireAvatarPicker();
    this.bindScreen('go', () => {
      const code = this.normalizeCode((this.screenEl.querySelector('#in-code') as HTMLInputElement).value);
      const name = (this.screenEl.querySelector('#in-name') as HTMLInputElement).value.trim() || 'Survivor';
      if (code.length < 4) { this.toast('Enter a valid room code', 'bad'); return; }
      this.name = name;
      this.persist();
      this.a.joinRoom(code, name, this.avatar);
    });
    this.bindScreen('back', () => this.showMenu());
  }

  /** Accepts "ABCDE", "abc de" or a complete invite link. */
  private normalizeCode(raw: string): string {
    let s = (raw || '').trim();
    if (s.includes('/') || s.includes('?')) {
      const query = s.match(/[?&]room=([A-Za-z0-9]+)/i);
      if (query) s = query[1];
      else s = s.split(/[?#]/)[0].split('/').filter(Boolean).pop() || '';
    }
    return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  }

  /** The link other devices can really open (LAN address or tunnel, not 127.0.0.1). */
  private inviteLink(code: string): string {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const base = this.publicUrl || (local && this.addresses.length ? this.addresses[0] : location.origin);
    return `${base}/${'?room='}${code}`;
  }

  private bindScreen(act: string, fn: () => void) {
    this.screenEl.querySelectorAll(`[data-act="${act}"]`).forEach((el) => el.addEventListener('click', fn));
  }

  // -------------------------------------------------------------------- lobby
  showLobby(room: any) {
    this.room = room;
    const host = room.players.some((p: any) => p.id === this.myId && p.host);
    const connected = room.players.filter((p: any) => p.connected);
    const othersReady = connected.filter((p: any) => !p.host).every((p: any) => p.ready);
    const canStart = connected.length >= 2 && othersReady;
    const me = room.players.find((p: any) => p.id === this.myId);
    const link = this.inviteLink(room.code);
    const onLocalhost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const linkNote = onLocalhost && !this.publicUrl && this.addresses.length
      ? (i18n.lang === 'ar'
        ? 'هذا عنوان الشبكة المحلية. صديق خارج بيتك يحتاج رابط نفق (انظر القسم العربي في README).'
        : 'This is the local network address. A friend outside your home needs a tunnel link (see README).')
      : '';

    this.setScreen(`
      <div class="lobby-wrap">
        <div class="card">
          <div class="row between">
            <h2>${t('invite_link')}</h2>
            <span class="badge">${room.players.length}/4</span>
          </div>
          <div class="code-box">
            <div class="code">${room.code}</div>
            <div class="spacer"></div>
            <button class="sm" data-act="copy-code">${t('copy')}</button>
          </div>
          <div class="link-row">
            <input type="text" readonly value="${link}" id="invite-link" />
            <button class="sm" data-act="copy-link">${t('copy')}</button>
          </div>
          ${linkNote ? `<p class="tiny" style="margin-top:6px">${linkNote}</p>` : ''}
          <h3>${t('players')}</h3>
          <div class="player-list">
            ${[0, 1, 2, 3].map((i) => {
              const p = room.players[i];
              if (!p) return `<div class="player-row empty"><div class="avatar" style="background:#2b302a"></div><div class="meta"><b>${t('empty_slot')}</b></div></div>`;
              return `<div class="player-row">
                <div class="avatar" style="background:${p.avatar}">${(p.name || '?').slice(0, 1).toUpperCase()}</div>
                <div class="meta"><b>${p.name}${p.id === this.myId ? ` (${t('you')})` : ''}</b>
                  <span>${CHARACTERS.find((c) => c.id === p.character)?.name[i18n.lang] || p.character}</span></div>
                <div class="spacer"></div>
                ${p.host ? `<span class="badge host">${t('host')}</span>` : ''}
                ${!p.connected ? `<span class="badge off">${t('offline')}</span>` : p.ready ? `<span class="badge ready">${t('ready')}</span>` : `<span class="badge">${t('not_ready')}</span>`}
              </div>`;
            }).join('')}
          </div>
          <div class="row" style="margin-top:16px">
            <button class="ghost" data-act="leave">${t('leave')}</button>
            <div class="spacer"></div>
            ${host
              ? `<button class="primary" data-act="start" ${canStart ? '' : 'disabled'}>${t('start_game')}</button>`
              : `<button class="${me?.ready ? 'primary' : ''}" data-act="ready">${me?.ready ? t('ready') : t('not_ready')}</button>`}
          </div>
          ${host && !canStart ? `<p class="muted" style="margin-top:8px">${t('need_players')}</p>` : ''}
          ${!host ? `<p class="muted" style="margin-top:8px">${t('waiting_host')}</p>` : ''}
        </div>
        <div class="card">
          <h2>${t('choose_survivor')}</h2>
          <div class="char-grid">
            ${CHARACTERS.map((c) => `
              <div class="char-card ${c.id === this.character ? 'on' : ''}" data-char="${c.id}">
                <div class="face">🧍</div>
                <b>${c.name[i18n.lang]}</b>
                <span>${c.bonus}</span>
              </div>`).join('')}
          </div>
          <p class="muted" style="margin-top:14px">${t('players_count')}: ${room.players.filter((p: any) => p.connected).length}/4</p>
        </div>
      </div>
    `);
    this.screenEl.querySelectorAll('[data-char]').forEach((el) => {
      el.addEventListener('click', () => {
        this.character = (el as HTMLElement).dataset.char!;
        this.persist();
        this.a.selectCharacter(this.character);
        this.screenEl.querySelectorAll('[data-char]').forEach((c) => c.classList.remove('on'));
        el.classList.add('on');
      });
    });
    const copy = async (text: string) => {
      try { await navigator.clipboard.writeText(text); this.toast(t('copied'), 'good'); }
      catch { this.toast(text, 'good'); }
    };
    this.bindScreen('copy-code', () => copy(room.code));
    this.bindScreen('copy-link', () => copy(link));
    this.bindScreen('leave', () => { this.a.leave(); this.showMenu(); });
    this.bindScreen('ready', () => { this.ready = !this.ready; this.a.ready(this.ready); });
    this.bindScreen('start', () => this.a.start());
  }

  // --------------------------------------------------------------------- game
  showGame() {
    this.setScreen('', 'hidden');
    this.screenEl.innerHTML = '';
    document.body.classList.toggle('touch-mode', this.isTouch);
    this.hudEl.classList.remove('hidden');
    this.loadingEl.classList.add('hidden');
    this.deathEl.classList.add('hidden');
    this.buildHud();
    if (this.isTouch) this.touchEl.classList.remove('hidden');
  }

  private buildHud() {
    const bar = (id: string, label: string) => `
      <div class="bar ${id}" id="bar-${id}"><div class="fill" style="width:100%"></div><div class="label">${label}</div></div>`;
    this.hudEl.innerHTML = `
      <div class="topbar">
        <span id="hud-day">${t('day_label')} 1</span><span class="sep"></span>
        <span id="hud-clock">08:00</span><span class="sep"></span>
        <span id="hud-weather">${t('clear')}</span>
      </div>
      <div class="online" id="hud-squad"></div>
      <div class="bars">
        ${bar('health', t('health'))}${bar('hunger', t('hunger'))}${bar('thirst', t('thirst'))}
        ${bar('stamina', t('stamina'))}${bar('temp', t('temp'))}
      </div>
      <div class="crosshair"></div>
      <div class="prompt hidden" id="hud-prompt"></div>
      <div class="prompt hidden" id="hud-target" style="bottom:38%"></div>
      <div class="chat" id="hud-chat"></div>
      <div class="build-hint hidden" id="hud-build"></div>
      <div class="hotbar" id="hud-hotbar"></div>
      <div class="hud-buttons desktop-only">
        <button class="sm" data-hud="inventory">${t('inventory')} (I)</button>
        <button class="sm" data-hud="craft">${t('crafting')} (C)</button>
        <button class="sm" data-hud="pause">ESC</button>
      </div>
      <div class="chat-holder">
        <input type="text" id="chat-input" class="chat-input" maxlength="90" placeholder="${t('chat_hint')}" />
      </div>
    `;
    this.hudEl.querySelectorAll('[data-hud]').forEach((el) => {
      el.addEventListener('click', () => {
        const name = (el as HTMLElement).dataset.hud;
        if (name === 'inventory') this.showPanel('inventory');
        if (name === 'craft') this.showPanel('craft');
        if (name === 'pause') this.showPanel('pause');
      });
    });
    const chatInput = this.hudEl.querySelector('#chat-input') as HTMLInputElement;
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const text = chatInput.value.trim();
        if (text) this.a.chat(text);
        chatInput.value = '';
        chatInput.blur();
      }
      e.stopPropagation();
    });
    const hotbar = this.hudEl.querySelector('#hud-hotbar')!;
    hotbar.addEventListener('click', (e) => {
      const slot = (e.target as HTMLElement).closest('[data-index]') as HTMLElement;
      if (!slot) return;
      this.a.selectSlot(Number(slot.dataset.index));
    });
    // Drag a slot onto another slot to rearrange the quick bar.
    let dragUid: number | null = null;
    hotbar.addEventListener('dragstart', (e) => {
      const slot = (e.target as HTMLElement).closest('[data-uid]') as HTMLElement;
      dragUid = slot ? Number(slot.dataset.uid) : null;
      const dt = (e as DragEvent).dataTransfer;
      if (dt) dt.effectAllowed = 'move';
    });
    hotbar.addEventListener('dragend', () => { dragUid = null; });
    hotbar.addEventListener('dragover', (e) => e.preventDefault());
    hotbar.addEventListener('drop', (e) => {
      e.preventDefault();
      const slot = (e.target as HTMLElement).closest('[data-index]') as HTMLElement;
      if (!slot || dragUid === null) return;
      this.a.reorder(dragUid, Number(slot.dataset.index));
      dragUid = null;
    });
  }

  setHud(data: any) {
    if (!this.hudEl || this.hudEl.classList.contains('hidden')) return;
    const s = data.stats;
    if (s) {
      const set = (id: string, v: number) => {
        const el = this.hudEl.querySelector(`#bar-${id} .fill`) as HTMLElement;
        if (el) el.style.width = `${Math.max(0, Math.min(100, v))}%`;
      };
      set('health', s.hp);
      set('hunger', s.hunger);
      set('thirst', s.thirst);
      set('stamina', s.stamina);
      set('temp', s.temp);
    }
    const phase = ((START_TIME_OF_DAY + data.time / DAY_LENGTH) % 1);
    const hours = Math.floor(((phase + 0.5) % 1) * 24);
    const minutes = Math.floor((((phase + 0.5) % 1) * 24 - hours) * 60);
    const clock = this.hudEl.querySelector('#hud-clock');
    if (clock) clock.textContent = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    const dayEl = this.hudEl.querySelector('#hud-day');
    if (dayEl) dayEl.textContent = `${t('day_label')} ${Math.floor(data.time / DAY_LENGTH) + 1}`;
    const weatherEl = this.hudEl.querySelector('#hud-weather');
    if (weatherEl) weatherEl.textContent = t(data.weather);

    const promptEl = this.hudEl.querySelector('#hud-prompt') as HTMLElement;
    if (promptEl) {
      promptEl.classList.toggle('hidden', !data.prompt);
      if (data.prompt) promptEl.innerHTML = data.prompt.replace('E', `<b>${this.isTouch ? t('interact') : 'E'}</b>`);
    }
    const targetEl = this.hudEl.querySelector('#hud-target') as HTMLElement;
    if (targetEl) {
      if (data.target) {
        const def = ENEMIES[data.target.type];
        const pct = Math.max(0, Math.min(100, (data.target.hp / (def?.hp || 100)) * 100));
        targetEl.classList.remove('hidden');
        targetEl.innerHTML = `<div style="min-width:180px"><b>${def?.name[i18n.lang] || data.target.type}</b>
          <div class="meter"><i style="width:${pct}%;background:var(--danger)"></i></div>
          <span class="tiny">${Math.round(data.target.hp)} / ${def?.hp || 100}</span></div>`;
      } else targetEl.classList.add('hidden');
    }
    const buildEl = this.hudEl.querySelector('#hud-build') as HTMLElement;
    if (buildEl) {
      buildEl.classList.toggle('hidden', !data.buildMode);
      if (data.buildMode) buildEl.innerHTML = `<b>${BUILDINGS[data.buildMode]?.name[i18n.lang]}</b> — ${t('build_hint')}`;
    }
    const squad = this.hudEl.querySelector('#hud-squad') as HTMLElement;
    if (squad) {
      squad.innerHTML = data.players
        .filter((p: any) => p.id !== this.myId)
        .map((p: any) => `<div class="pill" style="display:flex;gap:6px;align-items:center">
            <span style="width:8px;height:8px;border-radius:50%;background:${p.avatar};display:inline-block"></span>
            ${p.name} ${Math.round(p.hp)}<span style="width:34px;height:4px;background:rgba(255,255,255,.15);border-radius:2px;overflow:hidden">
            <i style="display:block;height:100%;width:${Math.max(0, p.hp)}%;background:var(--ok)"></i></span>
          </div>`).join('') + `<div class="pill">${data.fps} FPS · ${data.latency}ms</div>`;
    }
    if (typeof data.hotbarIndex === 'number') this.hotbarIndex = data.hotbarIndex;
    this.renderHotbar();
  }

  private renderHotbar() {
    const hot = this.hudEl.querySelector('#hud-hotbar');
    if (!hot || !this.self) return;
    const inv = this.self.inv || [];
    const equipped = this.self.equip || {};
    const cells: string[] = [];
    for (let i = 0; i < Math.max(6, Math.min(6, inv.length)); i++) {
      const item = inv[i];
      if (!item) { cells.push(`<div class="slot empty-slot" data-index="${i}"><span class="key">${i + 1}</span></div>`); continue; }
      const def = ITEMS[item.id];
      if (!def) { cells.push('<div class="slot empty-slot"></div>'); continue; }
      const isEq = equipped.weapon === item.uid || equipped.off === item.uid || equipped.light === item.uid;
      const durPct = def.durability ? Math.max(0, Math.min(100, ((item.dur ?? def.durability) / def.durability) * 100)) : 0;
      cells.push(`<div class="slot ${isEq ? 'equipped' : ''} ${i === this.hotbarIndex ? 'sel' : ''}" data-uid="${item.uid}" data-index="${i}" draggable="true" title="${def.name[i18n.lang]}">
        <span class="key">${i + 1}</span>
        ${def.glyph}
        ${item.qty > 1 ? `<span class="qty">${item.qty}</span>` : ''}
        ${def.durability ? `<div class="dur"><i style="width:${durPct}%"></i></div>` : ''}
      </div>`);
    }
    hot.innerHTML = cells.join('');
  }

  setPrompt() { /* reserved: prompts travel with the HUD tick */ }

  setDeath(seconds: number | null) {
    if (seconds === null) {
      this.deathEl.classList.add('hidden');
      return;
    }
    this.deathEl.classList.remove('hidden');
    this.deathEl.innerHTML = `<div>
      <h1>${t('game_over')}</h1>
      <p>${t('respawn_in')} <b style="color:#d9a05b;font-size:22px">${Math.ceil(seconds)}</b> ${t('seconds')}</p>
    </div>`;
  }

  setLoading(v: boolean) {
    this.loadingEl.classList.toggle('hidden', !v);
    if (v) this.loadingEl.querySelector('.tiny')!.textContent = t('loading');
  }

  toast(text: string, kind = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    this.toastEl.appendChild(el);
    setTimeout(() => el.remove(), 3600);
    while (this.toastEl.children.length > 5) this.toastEl.firstElementChild?.remove();
  }

  setChat(lines: { name: string; text: string }[]) {
    const el = this.hudEl.querySelector('#hud-chat');
    if (!el) return;
    el.innerHTML = lines.slice(-5).map((l) => `<div class="line"><b>${l.name}:</b> ${l.text}</div>`).join('');
  }

  setSelf(self: any) {
    this.self = self;
    if (this.panel === 'inventory' || this.panel === 'craft') this.renderPanel();
    this.renderHotbar();
  }

  setRoom(room: any) {
    this.room = room;
    if (!room.started) this.showLobby(room);
  }

  setBox(box: any) {
    this.box = box;
    if (box) this.showPanel('inventory');
    else if (this.panel === 'inventory') this.renderPanel();
  }

  // -------------------------------------------------------------------- panels
  showPanel(name: PanelName) {
    this.panel = name;
    this.renderPanel();
  }

  closePanels() {
    this.panel = null;
    this.box = null;
    this.panelEl.innerHTML = '';
  }

  private renderPanel() {
    if (!this.panel) { this.panelEl.innerHTML = ''; return; }
    if (this.panel === 'inventory') return this.renderInventory();
    if (this.panel === 'craft') return this.renderCraft();
    if (this.panel === 'settings') return this.renderSettings(true);
    if (this.panel === 'pause') return this.renderPause();
    if (this.panel === 'help') return this.renderHelp();
  }

  private panelShell(title: string, body: string, closable = true) {
    this.panelEl.innerHTML = `<div class="panel"><div class="panel-inner">
      <div class="panel-head"><h2>${title}</h2>
        ${closable ? `<button class="sm ghost" data-panel-close>${t('close')}</button>` : ''}
      </div>${body}</div></div>`;
    this.panelEl.querySelectorAll('[data-panel-close]').forEach((el) => el.addEventListener('click', () => {
      this.closePanels();
      this.a.closePanels();
    }));
  }

  private renderInventory() {
    const inv = this.self?.inv || [];
    const equip = this.self?.equip || {};
    const slots: string[] = [];
    for (let i = 0; i < 24; i++) {
      const item = inv[i];
      if (!item) { slots.push(`<div class="inv-slot"></div>`); continue; }
      const def = ITEMS[item.id];
      if (!def) { slots.push(`<div class="inv-slot"></div>`); continue; }
      const isEq = equip.weapon === item.uid || equip.off === item.uid || equip.light === item.uid;
      const durPct = def.durability ? Math.max(0, Math.min(100, ((item.dur ?? def.durability) / def.durability) * 100)) : 0;
      slots.push(`<div class="inv-slot ${item.uid === this.selectedUid ? 'on' : ''} ${isEq ? 'dim' : ''}" data-item="${item.uid}">
        ${def.glyph}${item.qty > 1 ? `<span class="qty">${item.qty}</span>` : ''}
        ${def.durability ? `<div class="dur"><i style="width:${durPct}%"></i></div>` : ''}
      </div>`);
    }
    const equipSlot = (slot: string, cap: string) => {
      const uid = equip[slot];
      const item = inv.find((s: any) => s.uid === uid);
      const def = item ? ITEMS[item.id] : null;
      return `<div class="equip-slot ${def ? 'filled' : ''}" ${def ? `data-unequip="${slot}"` : ''}>
        ${def ? def.glyph : '—'}<span class="cap">${cap}</span></div>`;
    };
    const sel = inv.find((s: any) => s.uid === this.selectedUid);
    const selDef = sel ? ITEMS[sel.id] : null;
    const selMeta = sel ? itemMeta(sel.id) : null;
    const handText = !selMeta ? '—'
      : selMeta.hand === 'none' ? '—'
        : selMeta.twoHanded ? t('equip_right')
          : selMeta.hand === 'left' ? t('equip_left')
            : selMeta.hand === 'right' ? t('equip_right')
              : `${t('equip_right')} / ${t('equip_left')}`;
    const detail = sel && selDef && selMeta ? `
      <div class="item-detail">
        <h4>${selDef.glyph} ${selDef.name[i18n.lang]} ${sel.qty > 1 ? `×${sel.qty}` : ''}</h4>
        <p class="tiny">${selMeta.kindLabel[i18n.lang]} · ${t('weight')} ${selMeta.weight.toFixed(2)} · ${t('size')} ${selMeta.size} · ${t('hands')}: ${handText}</p>
        <p class="tiny">${selDef.dmg ? `${selDef.dmg} dmg` : ''}${selDef.reach ? ` · ${selDef.reach} m` : ''}${selDef.range ? ` · ${selDef.range} m` : ''}${selDef.food ? ` · +${selDef.food} food` : ''}${selDef.thirst ? ` · +${selDef.thirst} water` : ''}${selDef.health ? ` · ${selDef.health > 0 ? '+' : ''}${selDef.health} hp` : ''}</p>
        ${selDef.durability ? `<p class="tiny">${t('durability')}: ${Math.round(sel.dur ?? selDef.durability)} / ${selDef.durability}</p>` : ''}
        <div class="row wrap" style="margin-top:8px">
          ${selMeta.actions.includes('use') ? `<button class="sm primary" data-use="1">${t('use')}</button>` : ''}
          ${selMeta.actions.includes('equipRight') ? `<button class="sm" data-eq="weapon">${t('equip_right')}</button>` : ''}
          ${selMeta.actions.includes('equipLeft') ? `<button class="sm" data-eq="off">${t('equip_left')}</button>` : ''}
          ${selDef.light ? `<button class="sm" data-eq="light">${t('light')}</button>` : ''}
          <button class="sm" data-place="1">${t('place_item')}</button>
          <button class="sm" data-throw="1">${t('throw_item')}</button>
          <button class="sm" data-drop="1">${t('drop_ground')}</button>
          <button class="sm" data-give="1">${t('give')}</button>
          ${this.box ? `<button class="sm" data-store="1">${t('store')}</button>` : ''}
        </div>
      </div>` : `<div class="item-detail"><p class="muted">${t('empty')}</p></div>`;

    const boxHtml = this.box ? `
      <h3>${t('storage')}</h3>
      <div class="inv-grid">
        ${(this.box.items || []).map((item: any, idx: number) => {
          const def = ITEMS[item.id];
          return `<div class="inv-slot" data-box="${idx}" title="${def?.name[i18n.lang] || item.id}">
            ${def?.glyph || '?'}${item.qty > 1 ? `<span class="qty">${item.qty}</span>` : ''}</div>`;
        }).join('')}
      </div>` : '';

    this.panelShell(t('inventory'), `
      <div class="equip-row">${equipSlot('weapon', t('equip_right'))}${equipSlot('off', t('equip_left'))}${equipSlot('light', t('light'))}
        <button class="sm ghost" data-swap style="align-self:center">${t('swap_hands')}</button></div>
      ${detail}
      <div class="inv-grid">${slots.join('')}</div>
      ${boxHtml}
    `);
    this.panelEl.querySelectorAll('[data-item]').forEach((el) => el.addEventListener('click', () => {
      const uid = Number((el as HTMLElement).dataset.item);
      this.selectedUid = this.selectedUid === uid ? null : uid;
      this.renderPanel();
    }));
    this.panelEl.querySelectorAll('[data-unequip]').forEach((el) => el.addEventListener('click', () => {
      this.a.unequip((el as HTMLElement).dataset.unequip!);
    }));
    const sel_uid = this.selectedUid;
    const bind = (attr: string, fn: (uid: number) => void) => {
      this.panelEl.querySelectorAll(`[${attr}]`).forEach((el) => el.addEventListener('click', () => {
        if (sel_uid !== null) fn(sel_uid);
      }));
    };
    bind('data-use', (uid) => { this.a.useItem(uid); this.selectedUid = null; });
    bind('data-give', (uid) => { this.a.giveItem(uid); });
    bind('data-store', (uid) => { this.a.storeItem(uid); this.selectedUid = null; });
    bind('data-place', (uid) => { this.a.dropItem(uid, false, 1); this.selectedUid = null; });
    bind('data-throw', (uid) => { this.a.dropItem(uid, true, 1); this.selectedUid = null; });
    bind('data-drop', (uid) => {
      const item = (this.self?.inv || []).find((s: any) => s.uid === uid);
      this.a.dropItem(uid, false, item ? item.qty : 1);
      this.selectedUid = null;
    });
    this.panelEl.querySelectorAll('[data-swap]').forEach((el) => el.addEventListener('click', () => this.a.swapHands()));
    this.panelEl.querySelectorAll('[data-eq]').forEach((el) => el.addEventListener('click', () => {
      if (sel_uid === null) return;
      const slot = (el as HTMLElement).dataset.eq!;
      if (slot === 'off') this.a.equipHand(sel_uid, 'left');
      else if (slot === 'weapon') this.a.equipHand(sel_uid, 'right');
      else this.a.equipItem(sel_uid, slot);
    }));
    this.panelEl.querySelectorAll('[data-box]').forEach((el) => el.addEventListener('click', () => {
      this.a.takeItem(Number((el as HTMLElement).dataset.box));
    }));
  }

  private renderCraft() {
    const inv = this.self?.inv || [];
    const count = (id: string) => inv.reduce((n: number, s: any) => n + (s.id === id ? s.qty : 0), 0);
    const tab = (this as any)._craftTab || 'craft';
    (this as any)._craftTab = tab;
    const list = RECIPES.filter((r) => (tab === 'build' ? !!r.build : !r.build));
    const rows = list.map((r) => {
      const outDef = ITEMS[r.out.id];
      const buildDef = r.build ? BUILDINGS[r.build] : null;
      const costs = Object.entries(r.cost).map(([id, qty]) => {
        const have = count(id);
        const need = qty as number;
        return `<span class="${have >= need ? '' : 'no'}">${ITEMS[id]?.glyph || ''} ${Math.min(have, need)}/${need} ${ITEMS[id]?.name[i18n.lang] || id}</span>`;
      }).join(' · ');
      const can = Object.entries(r.cost).every(([id, qty]) => count(id) >= (qty as number));
      const outMeta = itemMeta(r.out.id);
      const preview = outMeta
        ? `${t('result')}: ${outMeta.glyph} ${outMeta.name[i18n.lang]}${r.out.qty > 1 ? ` ×${r.out.qty}` : ''} · ${outMeta.kindLabel[i18n.lang]}${outMeta.dmg ? ` · ${outMeta.dmg} dmg` : ''}${outMeta.maxDurability ? ` · ${outMeta.maxDurability} ${t('durability')}` : ''} · ${outMeta.weight.toFixed(2)}`
        : '';
      return `<div class="recipe">
        <div class="icon">${buildDef ? '🏗️' : outDef?.glyph || '?'}</div>
        <div class="body">
          <b>${buildDef ? buildDef.name[i18n.lang] : outDef?.name[i18n.lang] || r.out.id}${r.out.qty > 1 ? ` ×${r.out.qty}` : ''}</b>
          <div class="cost">${costs}</div>
          ${preview ? `<div class="cost tiny">${preview}</div>` : ''}
          ${!can ? `<div class="cost tiny no">${t('need_more')}</div>` : ''}
          ${r.station ? `<div class="cost">${t('requires')} ${r.station === 'bench' ? t('crafting') + ' bench' : 'campfire'} ${t('nearby')}</div>` : ''}
        </div>
        ${r.build
          ? `<button class="sm ${can ? 'primary' : ''}" data-build="${r.build}" ${can ? '' : 'disabled'}>${t('place')}</button>`
          : `<button class="sm ${can ? 'primary' : ''}" data-craft="${r.id}" ${can ? '' : 'disabled'}>${t('craft')}</button>`}
      </div>`;
    }).join('');

    this.panelShell(t('crafting'), `
      <div class="tabs">
        <div class="tab ${tab === 'craft' ? 'on' : ''}" data-tab="craft">${t('crafting')}</div>
        <div class="tab ${tab === 'build' ? 'on' : ''}" data-tab="build">${t('building')}</div>
      </div>
      <div class="recipe-list">${rows}</div>
    `);
    this.panelEl.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => {
      (this as any)._craftTab = (el as HTMLElement).dataset.tab;
      this.renderPanel();
    }));
    this.panelEl.querySelectorAll('[data-craft]').forEach((el) => el.addEventListener('click', () => {
      this.a.craft((el as HTMLElement).dataset.craft!);
    }));
    this.panelEl.querySelectorAll('[data-build]').forEach((el) => el.addEventListener('click', () => {
      this.a.beginBuild((el as HTMLElement).dataset.build!);
      this.closePanels();
    }));
  }

  private renderPause() {
    this.panelShell(t('pause'), `
      <div class="menu-grid" style="width:100%">
        <button class="primary" data-resume>${t('resume')}</button>
        <button data-help>${t('controls_hint').slice(0, 24)}…</button>
        <button data-settings>${t('settings')}</button>
        <button class="danger" data-quit>${t('main_menu')}</button>
      </div>
    `, false);
    this.panelEl.querySelector('[data-resume]')?.addEventListener('click', () => this.a.resume());
    this.panelEl.querySelector('[data-settings]')?.addEventListener('click', () => this.renderSettings(false));
    this.panelEl.querySelector('[data-help]')?.addEventListener('click', () => this.renderHelp());
    this.panelEl.querySelector('[data-quit]')?.addEventListener('click', () => this.a.quitToMenu());
  }

  private renderHelp() {
    this.panelShell(t('settings'), `
      <p class="muted">${t('controls_hint')}</p>
      <p class="muted">${t('touch_hint')}</p>
      <p class="muted">E = ${t('interact')} · R = ${t('reload')} / ${t('rotate')} · C = ${t('crouch')} · F = ${t('attack')}</p>
      <button class="sm" data-back>${t('back')}</button>
    `);
    this.panelEl.querySelector('[data-back]')?.addEventListener('click', () => this.renderPause());
  }

  private renderSettings(fromMenu: boolean) {
    const s = this.settings;
    const html = `
      <div class="settings-grid">
        <div class="setting"><label>${t('graphics')}</label>
          <div class="seg">
            ${(['low', 'medium', 'high'] as const).map((q) => `<button data-q="${q}" class="${s.quality === q ? 'on' : ''}">${t(q)}</button>`).join('')}
          </div><span class="tiny">${s.quality}</span>
        </div>
        <div class="setting"><label>${t('master')}</label>
          <input type="range" min="0" max="1" step="0.05" value="${s.master}" data-vol="master" /><span class="tiny" id="vol-master">${Math.round(s.master * 100)}</span>
        </div>
        <div class="setting"><label>${t('sfx')}</label>
          <input type="range" min="0" max="1" step="0.05" value="${s.sfx}" data-vol="sfx" /><span class="tiny" id="vol-sfx">${Math.round(s.sfx * 100)}</span>
        </div>
        <div class="setting"><label>${t('ambience')}</label>
          <input type="range" min="0" max="1" step="0.05" value="${s.amb}" data-vol="amb" /><span class="tiny" id="vol-amb">${Math.round(s.amb * 100)}</span>
        </div>
        <div class="setting"><label>${t('sensitivity')}</label>
          <input type="range" min="0.3" max="3" step="0.1" value="${s.sensitivity}" data-vol="sensitivity" /><span class="tiny" id="vol-sens">${s.sensitivity}</span>
        </div>
        <div class="setting"><label>${t('invert_look')}</label>
          <div class="seg"><button data-invert="0" class="${!s.invert ? 'on' : ''}">OFF</button><button data-invert="1" class="${s.invert ? 'on' : ''}">ON</button></div><span></span>
        </div>
        <div class="setting"><label>${t('language')}</label>
          <div class="seg"><button data-lang="en" class="${i18n.lang === 'en' ? 'on' : ''}">English</button><button data-lang="ar" class="${i18n.lang === 'ar' ? 'on' : ''}">العربية</button></div><span></span>
        </div>
      </div>
      <div class="row" style="margin-top:16px">
        <button class="sm ghost" data-back>${t('back')}</button>
        <div class="spacer"></div>
        <button class="sm primary" data-apply>${t('apply')}</button>
      </div>
    `;
    if (fromMenu) {
      this.panelEl.innerHTML = `<div class="screen center" style="background:none">
        <div class="card wide">${html}</div></div>`;
    } else {
      this.panelShell(t('settings'), html);
    }
    const panel = this.panelEl;
    panel.querySelectorAll('[data-q]').forEach((el) => el.addEventListener('click', () => {
      this.settings.quality = (el as HTMLElement).dataset.q as any;
      this.persist();
      this.a.setSettings(this.settings);
      panel.querySelectorAll('[data-q]').forEach((b) => b.classList.remove('on'));
      el.classList.add('on');
    }));
    panel.querySelectorAll('[data-invert]').forEach((el) => el.addEventListener('click', () => {
      this.settings.invert = (el as HTMLElement).dataset.invert === '1';
      this.persist();
      this.a.setSettings(this.settings);
      panel.querySelectorAll('[data-invert]').forEach((b) => b.classList.remove('on'));
      el.classList.add('on');
    }));
    panel.querySelectorAll('[data-lang]').forEach((el) => el.addEventListener('click', () => {
      this.setLang((el as HTMLElement).dataset.lang as Lang);
    }));
    panel.querySelectorAll('input[data-vol]').forEach((el) => {
      el.addEventListener('input', () => {
        const key = (el as HTMLInputElement).dataset.vol!;
        const value = Number((el as HTMLInputElement).value);
        (this.settings as any)[key] = value;
        const label = panel.querySelector(key === 'sensitivity' ? '#vol-sens' : `#vol-${key}`);
        if (label) label.textContent = key === 'sensitivity' ? String(value) : String(Math.round(value * 100));
        this.a.setSettings(this.settings);
      });
    });
    panel.querySelectorAll('[data-back]').forEach((el) => el.addEventListener('click', () => {
      if (fromMenu) this.showMenu();
      else this.renderPause();
    }));
    panel.querySelectorAll('[data-apply]').forEach((el) => el.addEventListener('click', () => {
      this.persist();
      this.a.setSettings(this.settings);
      if (fromMenu) this.showMenu();
      else this.a.resume();
    }));
  }

  openSettings() {
    this.renderSettings(true);
  }

  toggleLang() {
    this.setLang(i18n.lang === 'en' ? 'ar' : 'en');
  }

  setLang(lang: Lang) {
    i18n.set(lang);
    this.persist();
    if (this.panel === 'settings') this.renderSettings(true);
    else if (this.hudEl.classList.contains('hidden')) {
      if (this.room && !this.room.started) this.showLobby(this.room);
      else this.showMenu();
    } else {
      this.buildHud();
    }
  }

  // --------------------------------------------------------------- touch input
  private buildTouch() {
    this.touchEl.innerHTML = `
      <div class="look-area" style="position:absolute;inset:0;pointer-events:auto;touch-action:none"></div>
      <div class="stick-base" id="stick"><div class="stick-knob" id="knob"></div></div>
      <div class="tbtn big t-btn-attack" data-touch="attack">${t('attack')}</div>
      <div class="tbtn t-btn-interact" data-touch="interact">${t('interact')}</div>
      <div class="tbtn t-btn-jump" data-touch="jump">${t('jump')}</div>
      <div class="tbtn t-btn-sprint" data-touch="sprint">${t('sprint')}</div>
      <div class="tbtn t-btn-inv" data-touch="inventory">${t('inventory')}</div>
      <div class="tbtn t-btn-craft" data-touch="craft">${t('crafting')}</div>
      <div class="tbtn t-btn-pause" data-touch="pause">II</div>
    `;

    const stick = this.touchEl.querySelector('#stick') as HTMLElement;
    const knob = this.touchEl.querySelector('#knob') as HTMLElement;
    let stickId: number | null = null;
    let origin = { x: 0, y: 0 };

    stick.addEventListener('pointerdown', (e) => {
      stickId = e.pointerId;
      const rect = stick.getBoundingClientRect();
      origin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      stick.setPointerCapture(e.pointerId);
      e.stopPropagation();
    });
    stick.addEventListener('pointermove', (e) => {
      if (stickId !== e.pointerId) return;
      const dx = e.clientX - origin.x;
      const dy = e.clientY - origin.y;
      const max = 52;
      const len = Math.hypot(dx, dy) || 1;
      const s = Math.min(1, len / max);
      const nx = (dx / len) * s;
      const ny = (dy / len) * s;
      knob.style.transform = `translate(${nx * max}px, ${ny * max}px)`;
      this.a.touchMove(nx, ny);
      e.stopPropagation();
    });
    const endStick = (e: PointerEvent) => {
      if (stickId !== e.pointerId) return;
      stickId = null;
      knob.style.transform = '';
      this.a.touchMove(0, 0);
    };
    stick.addEventListener('pointerup', endStick);
    stick.addEventListener('pointercancel', endStick);

    const lookArea = this.touchEl.querySelector('.look-area') as HTMLElement;
    let lookId: number | null = null;
    let last = { x: 0, y: 0 };
    lookArea.addEventListener('pointerdown', (e) => {
      lookId = e.pointerId;
      last = { x: e.clientX, y: e.clientY };
      e.stopPropagation();
    });
    lookArea.addEventListener('pointermove', (e) => {
      if (lookId !== e.pointerId) return;
      this.a.touchLook(e.clientX - last.x, e.clientY - last.y);
      last = { x: e.clientX, y: e.clientY };
    });
    const endLook = (e: PointerEvent) => { if (lookId === e.pointerId) lookId = null; };
    lookArea.addEventListener('pointerup', endLook);
    lookArea.addEventListener('pointercancel', endLook);

    this.touchEl.querySelectorAll('[data-touch]').forEach((el) => {
      const action = (el as HTMLElement).dataset.touch!;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (action === 'sprint') { this.a.touchSprint(true); el.classList.add('on'); return; }
        if (action === 'inventory') { this.showPanel('inventory'); return; }
        if (action === 'craft') { this.showPanel('craft'); return; }
        if (action === 'pause') { this.showPanel('pause'); return; }
        this.a.gameAction(action);
      });
      el.addEventListener('pointerup', () => {
        if (action === 'sprint') { this.a.touchSprint(false); el.classList.remove('on'); }
      });
      el.addEventListener('pointercancel', () => {
        if (action === 'sprint') { this.a.touchSprint(false); el.classList.remove('on'); }
      });
    });
  }

  hideTouch() {
    this.touchEl.classList.add('hidden');
  }
}
