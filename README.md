# Ashfall Survival — 4-player online 3D survival

A real, playable cooperative survival game: one authoritative game server, up to **4 human
players** in a private room, each on their own device (Windows PC or Android phone) from
different locations. Three.js renders the world; every important action is validated on the
server.

This folder is self-contained and independent of the other project in the repository root.

---

## دليل سريع بالعربية: كيف تدعو صديقك للّعب

**الخطوة 1 — شغّل الخادم على جهازك.** اضغط مرتين على `start-game.bat`، أو اكتب في الطرفية:

```bash
bun install
bun run build
bun start
```

انتظر حتى تظهر رسالة أن الخادم يعمل. لا تغلق هذه النافذة.

**الخطوة 2 — أنشئ غرفة.** افتح `http://127.0.0.1:8080` في متصفحك، ثم اضغط **Create Room**، واختر اسمك، ثم اضغط **Create**. سيظهر لك رمز الغرفة (5 أحرف).

**الخطوة 3 — افتح رابطًا عامًا.** الخادم على جهازك، وصديقك خارج شبكتك، فتحتاج جسرًا مؤقتًا ومجانيًا. افتح طرفية ثانية واكتب:

```bash
cloudflared tunnel --url http://127.0.0.1:8080
```

إن لم يكن `cloudflared` مثبتًا، نزّله من `https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/` (مجاني، بدون حساب). بعد التشغيل سيطبع رابطًا مثل `https://something.trycloudflare.com`. انسخه.

**الخطوة 4 — أرسل رابط الغرفة.** أضف رمز الغرفة إلى نهاية الرابط:

```
https://something.trycloudflare.com/?room=ABCDE
```

أرسل هذا الرابط لصديقك في أي تطبيق محادثة.

**الخطوة 5 — ماذا يفعل صديقك.** يفتح الرابط في متصفح Chrome. يكتب اسمه. يضغط **Join**، والرمز يكون مكتوبًا تلقائيًا. يدخل غرفة الانتظار، ويضغط **Ready**. ثم تضغط أنت **Start Game**. تبدأ اللعبة عندكما معًا.

**ملاحظات مهمة:**

- صديقك يحتاج متصفحًا فقط. لا ينزّل شيئًا.
- جهازك يجب أن يبقى مشتغلًا طوال اللعب، والخادم كذلك.
- رابط `trycloudflare` مؤقت. إذا أعدت تشغيله يتغير الرابط، فأرسل الرابط الجديد.
- إن كان صديقك على نفس شبكة الواي فاي، لا تحتاج الترجمة. استخدم عنوان جهازك مثل `http://192.168.1.20:8080/?room=ABCDE` (شغّل الخادم بـ `HOST=0.0.0.0`، واعرف عنوانك بأمر `ipconfig`).
- لا تنشر رمز الغرفة علنًا. الرمز هو دعوة الدخول.
- إذا منع جدار الحماية الاتصال، اسمح لـ Bun أو Node بالمرور من إعدادات Windows.

---

## 1. What you need

| Requirement | Notes |
|---|---|
| **Node.js 20+** *or* **Bun 1.1+** | The server and the build use either runtime. This machine has Bun, no Node — commands below work with `bun` in place of `npm`/`node`. |
| A WebGL2 browser | Chrome/Edge/Firefox on Windows, Chrome on Android. |
| Nothing paid | No accounts, no API keys, no billing, no premium assets. All art is procedural geometry generated in code, all audio is synthesised with Web Audio. |

## 2. Run it on Windows

**Easiest way:** double-click **`start-game.bat`**. It installs the packages on the first run,
builds the client, starts the server and opens the game in your browser.

Or type the commands yourself:

```bash
cd survival-apocalypse
bun install          # or: npm install
bun run build        # vite build -> dist/
bun start            # authoritative server + static client on http://127.0.0.1:8080
```

Open **http://127.0.0.1:8080**, choose *Create Room*, and share the 5-character code or the
invite link (`http://127.0.0.1:8080/?room=CODE`).

For development with hot reload: `bun run dev` (Vite on 5173, it connects to the server on
port 8080 — start `bun start` in a second terminal).

## 3. Let other people join

**Same Wi-Fi (fast, free, zero setup).** Start the server with a LAN address:

```bash
HOST=0.0.0.0 PORT=8080 bun start
```

Windows will ask to allow the app through the firewall the first time. Others open
`http://<your-LAN-IP>:8080` (find it with `ipconfig`). Android phones on the same Wi-Fi use
the same address.

**Your friend only needs a browser.** You host, they join: create the room, send them the invite
link (`http://<your-LAN-IP>:8080/?room=CODE` or the tunnel link below). They do not install
anything.

**Over the internet, free.** The server is a normal Node process, so any tunnel works.
Cloudflare Quick Tunnel needs no account and no billing. Start the game with
`PUBLIC_URL=https://your-tunnel-link bun start` (or just paste the tunnel link plus the room code
yourself) so the lobby shows the address your friend can really open:

```bash
cloudflared tunnel --url http://127.0.0.1:8080
```

Send the printed `https://….trycloudflare.com` link — it serves the client **and** the
WebSocket on the same origin, so nothing else has to be configured. Quick Tunnel URLs are
temporary (they change when the tunnel restarts) and are not meant for production traffic.

**Free-tier hosting: what is actually possible.** I checked the available service catalog and
**no general-purpose host with a free tier for a long-running Node/Bun process with WebSockets
was available**, so I am not going to invent one. Things to know before picking one yourself:

- Serverless/edge platforms (Cloudflare Workers, Vercel, Netlify) cannot run this server as
  written: it needs a persistent process, `ws`, and an in-memory world per room. A Cloudflare
  Durable Object port would be the equivalent, but that is a rewrite, not a config change.
- Free VPS/PaaS tiers usually sleep after inactivity (the first player waits ~30 s), cap
  WebSocket duration, or require a card for verification even at $0.
- Any host that gives you a shell and a port with WebSockets (a small VPS, a container on a
  free tier that does not sleep) runs this project unchanged: `bun install --production`,
  `bun run build`, `bun start`, put it behind HTTPS so browsers use `wss://`.

### If a friend sees "Room not found"

- `127.0.0.1` means *this computer*. Your friend must not open your `127.0.0.1` link — on their PC that address is their own computer.
- **Same Wi-Fi:** give the LAN link the lobby shows, for example `http://192.168.0.140:8080/?room=CODE`. The server prints its LAN addresses when it starts.
- **Different networks:** open the Cloudflare tunnel and give the tunnel link.
- The room lives inside the running server. If you restart the server, the room is gone — create a new one.
- Both players must use the same server address. Two different tunnels are two different servers.
- The code field also accepts a whole pasted invite link.
- Set the address that appears in the invite link with `PUBLIC_URL=https://your-tunnel-link bun start`.

The server now listens on `0.0.0.0` by default so other devices can connect; set
`HOST=127.0.0.1` if you want it on your own computer only.

## 4. Android

1. Open the invite link in Chrome.
2. Menu → **Add to Home screen**. The game is a PWA (`manifest.webmanifest`, fullscreen,
   landscape) and launches like an installed app.
3. Touch controls appear automatically on touch devices: left joystick to move, drag anywhere
   on the world to look, and round buttons for attack, jump, interact, sprint, inventory,
   crafting and pause.

Windows and Android clients speak the same protocol and can play in the same room.

## 5. Controls

| Action | Windows | Android |
|---|---|---|
| Move | `W A S D` or arrows | left joystick |
| Look left/right and up/down | move the mouse while the button is held, or click once to lock the pointer | drag the screen |
| Quick slot | mouse wheel or `1`–`6` | tap a slot |
| Attack / place building | left mouse / `F` | **ATTACK** |
| Interact: harvest, pick up, open box, drink, open door | `E` | **INTERACT** |
| Swap hands | `Q` | inventory / **SWAP HANDS** |
| Drop the held item | `G` | inventory / **Drop** |
| Throw the held item | `Shift`+`G` | inventory / **Throw** |
| Jump | `Space` | **JUMP** |
| Sprint | `Shift` | **SPRINT** (hold) |
| Crouch | `Ctrl` / `V` | — |
| Inventory | `I` | **INVENTORY** |
| Crafting / building menu | `C` | **CRAFTING** |
| Reload weapon | `R` | — |
| Rotate building ghost | `R` | — |
| Pause | `Esc` | **II** button |

## 6. What is implemented

**World** — deterministic 640×640 m terrain from value-noise: rolling forest, a mountain range
with snow caps, a lake basin, a winding river, an abandoned city grid of broken buildings, a
military base with hangars/containers/antennas and raider patrols, a cave mouth with boulders,
557 harvestable resource nodes (trees, rocks, wreckage, bushes, supply crates, crystal veins).
Atmospheric fog, gradient sky, day/night cycle (10 minutes), dynamic weather with rain and
thunderstorms that also light up the scene, water plane, and low-poly instanced vegetation for
mobile performance.

**Survival** — health, hunger, thirst, stamina, body temperature. Food, water and medicine
items, drinking from lakes/rivers (with a small chance of getting sick), warmth from campfires
and shelters, heat loss at night/in rain/in water/at altitude, health regeneration when fed and
hydrated, death and 8-second respawn.

**Gathering & inventory** — 24-slot inventory with per-item stacking, durability, a right hand,
a left hand and a light slot, a six-slot quick bar (wheel or `1`–`6`, drag a slot to rearrange it),
item data shown in the panel (type, weight, size, hand, durability), give-item-to-nearby-player,
and storage boxes.

**Item handling** — each item has one internal record (kind, weight, size, allowed hand, actions).
You can put items in either hand, swap hands, place them on the ground, throw them with a speed
that depends on their weight, watch them fly, bounce, settle, and pick them up again with `E`
(the name and count show near the crosshair). The server owns the drop physics.

**Crafting** — 13 recipes and 6 buildings with material validation and station proximity rules
(bench / campfire). Every row shows `have/need` for each material in red when short, the result
with its damage, durability and weight, a `MISSING` note, and a disabled button until you can
afford it.

**Building** — 6 structures with a placement ghost, rotation, cost validation, overlap
rejection, water rejection and range checks. Every placed structure appears for all players
immediately and is solid for movement. Doors open/close synchronously for everyone.

**Combat** — melee cone hits, hitscan bow and rifle with magazine/reload, weapon durability and
breaking, damage numbers shown on the HUD target readout, teammate health readouts, enemy
health bars, hit and death feedback.

**Enemies** — wolves and bears in the wild, infected that appear at night, raider patrols at the
base. Detection radius, pursuit, attack cooldown, damage, death, corpse removal, loot and
respawn. One shared state per enemy for all players.

**Lobby** — private room with a 5-character code and shareable link, 4 player cards with avatars,
connection status, ready/not-ready, host-only start (2–4 players, everyone else ready), leave,
character selection (4 survivors with a real gameplay bonus each), automatic disconnection
handling, and reconnect that keeps your character and inventory.

**Interface** — main menu, create room, join room, lobby, character selection, game world,
inventory, crafting/building, settings, pause, death screen. Arabic + English with RTL layout,
Low/Medium/High graphics presets, independent master/effects/ambience volumes, look sensitivity.

## 7. Architecture and authority

```
Windows / Android browser (Three.js client)
        │  intents: move, gather, craft, build, attack, use, give…
        ▼
Node/Bun authoritative server (server/index.js + server/room.js)
        │  12 Hz snapshots + one-off events
        ▼
all 4 clients in the room
```

- **The server owns** player positions (clamped to plausible speed every message), survival
  stats, inventories, equipment, resource node charges and respawn timers, buildings and their
  costs, enemy positions/health/AI, loot rolls, weather, world time.
- **The client owns** rendering, camera, animation posing, prediction of its own movement and
  sound. A client can request, never decide.
- **The world is a pure function of the seed.** `web/src/shared/terrain.js` is imported by both
  sides, so the terrain, biome layout and the 557 resource nodes are identical everywhere
  without sending geometry over the network. The server still holds the authoritative copies of
  node charges, so two players cannot harvest the same charge twice.
- **Bandwidth:** ~13 entities × 8 numbers at 12 Hz ≈ 15–25 KB/s per client; the private state
  (inventory + bars) is sent every 15 ticks.
- **No bots.** There is no simulated player anywhere; `scripts/join-lobby.mjs` is a testing
  helper that only marks a seat ready.

### Why not Firebase Realtime Database as the game server

Firebase RTDB is a replicated JSON tree with client-side writes and security rules; it cannot
run authoritative game logic (movement clamping, loot rolls, AI, hit validation) on the server,
and Spark-plan limits (100 simultaneous connections, 1 GB stored, 10 GB/month download) would
be consumed by a 12 Hz state stream. Firebase could host the *lobby* (anonymous auth + presence),
but the match itself still needs an authoritative process. This project therefore uses a single
Node/Bun WebSocket server for the lobby **and** the match: one free component, no vendor lock-in,
no billing risk. If you later add Firebase for accounts, keep it to identity/lobby and leave the
match on this server.

## 8. Security model

- A room is private by its 5-character code (31⁵ ≈ 28.6 M combinations, generated per room and
  only shown to the host). There are no accounts, so the code is the invitation; do not post it
  publicly. Match state is never exposed before the host starts.
- A fifth connection is rejected (`full`); a client can only control its own player id; every
  action is validated against that player's position, inventory and cooldowns.
- Because there are no credentials, the server trusts the display name and avatar colour only —
  they are cosmetic and sanitised (control characters stripped, 16 characters max).
- No secret is shipped to the browser. There is no database, so there are no database rules to
  configure; nothing is persisted between matches.

## 9. Performance

Presets (`Settings → Graphics`) switch pixel ratio (0.85 / ≤1.4 / ≤2), shadows off / 1024² / 2048²,
and rain particle counts (700 / 1600 / 2600). Geometry is instanced (one draw call per node type),
terrain is a single mesh with vertex colours and flat shading, materials are Lambert/Phong, and
the render loop culls by distance with a 1200 m far plane. Measured on this machine: ~180 FPS in
the browser preview at 439×800 with two players connected; a mid-range phone should be run at
*Low* or *Medium*.

## 10. Testing

See **[docs/TESTING.md](docs/TESTING.md)** for the exact commands and results. Summary:
`socket-level four-player test 17/17 passed`, plus a browser run of menu → room → lobby →
start → live world with a second real client.

## 11. Known limitations (honest list)

- Jump height is computed on the client for feel; the server stores only ground positions, so a
  modified client cannot fly but can appear to hop slightly differently. Cliffs cannot be
  climbed by holding jump.
- The cave is a mouth and rock field on the surface — there is no underground interior volume.
- PvP is disabled: damage is only dealt to enemies.
- Match progress is not saved. Leaving or emptying a room ends that world.
- Free tunnelling links change when restarted; a stable address needs a host with a fixed domain.
- Anti-cheat is validation, not detection: movement, range, cost, cooldown and ownership are
  checked, but a determined client could still lie about its intent within those limits.
- Audio is synthesised, deliberately simple, and not positional (volume falls off with distance
  only).

## 12. Project layout

```
server/index.js          HTTP + WebSocket entry point, rooms registry, sessions, static files
server/room.js           authoritative room: players, survival, enemies, nodes, building, combat
web/src/shared/          code shared by client and server (config, items/recipes/buildings, terrain)
web/src/net.ts           WebSocket client and replicated state
web/src/game.ts          third-person controller, camera, interactions, replication, events
web/src/world.ts         terrain/water/sky/weather/scenery/nodes/buildings rendering
web/src/character.ts     procedural humanoid + quadruped rigs, weapons, animation poses
web/src/ui.ts            every screen, HUD, panels, touch controls
web/src/audio.ts         synthesised sound effects and ambience
web/src/i18n.ts          English/Arabic dictionary
test/multiplayer.test.mjs four real WebSocket clients
scripts/join-lobby.mjs   test helper that joins a code and marks itself ready
scripts/gen-icons.mjs    generates the PWA icons without dependencies
electron/main.js         optional Windows desktop window that starts the server
```

## 13. Optional Windows desktop window

```bash
bun add -d electron
bun run electron
```

Electron is not required and not installed by default (it is a large download); the browser build
is the supported path on both platforms.
