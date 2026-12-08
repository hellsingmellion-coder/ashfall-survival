# Testing report — Ashfall Survival

**Machine:** Windows (win32), Git Bash. **Runtime:** Bun 1.4.2 — Node.js is not installed on this
machine, so `npm`/`node` were replaced by `bun` (same package.json scripts, same scripts).
**Client build:** `vite build` → `dist/` (590 kB JS, 156 kB gzipped).
**Server:** `server/index.js` on `127.0.0.1:8080`, client served from the same origin.
**Size:** 25 source files, 5 443 lines of TypeScript/JavaScript/CSS (client + server + tests).

## 1. Commands actually run

```bash
cd survival-apocalypse
bun install                 # 65 packages: three, ws, vite, typescript
bun scripts/gen-icons.mjs   # PWA icons (192/512)
bun run typecheck            # tsc --noEmit  -> 0 errors
bun run build                # vite build    -> dist/
bun start                    # server + client on :8080
bun test/multiplayer.test.mjs   # 4 real WebSocket clients
```

Server readiness was checked with HTTP, not just the banner:

```
$ curl -sS http://127.0.0.1:8080/health
{"ok":true,"rooms":0,"players":0}
$ curl -sS -o /dev/null -w "%{http_code} %{content_type}" http://127.0.0.1:8080/
200 text/html; charset=utf-8
```

## 2. Automated four-player test

`bun test/multiplayer.test.mjs` opens four independent WebSocket connections, one of them after
the match starts, and drives the real protocol. Final run:

```
PASS  room created with an invite code  (SXY5T)
PASS  four players are in the same room  (4/4)
PASS  a fifth player is rejected (max 4)  (full)
PASS  host start is blocked while players are not ready  (not-ready)
PASS  all four clients receive the same world  (557 resource nodes)
PASS  world is identical for every player  (seeds=1337)
PASS  other players see the host move (server-authoritative)  (host at 6.9,-5.6)
PASS  server rejects out-of-range movement (60 m jump clamped)  (moved 4.03 m of the 60 m requested)
PASS  resource nodes exist in the world  (tree=1:-1 rock=0:0)
PASS  harvesting adds wood to the inventory  (wood=9)
PASS  mining adds stone to the inventory  (stone=9)
PASS  crafting an axe consumes materials and adds the tool  (axe=1 wood=6 stone=7)
PASS  a completed construction is broadcast to all players  (wall built with wood=0, stone=4)
PASS  joining a private room requires its code  (not-found)
PASS  a disconnected player can reconnect to the same character  (id=p18)
PASS  every player sees the same enemy set  (13 enemies)
PASS  inventories are independent per player  (host axe=1, player2 axe=0)

17/17 checks passed   (exit code 0)
```

What this proves, and what it does not: it proves the authoritative loop (rooms, capacity,
readiness gate, world distribution, movement validation, harvesting, crafting cost payment,
building broadcast, private-room code, reconnect, shared enemy state, per-player inventories)
works across four concurrent real clients. It does **not** prove rendering or input on a phone.

## 3. Browser verification (real Chromium, this machine)

Driven through the Freebuff browser preview against `http://127.0.0.1:8080`.

1. Menu renders, **no console errors**, CSS/JS 200.
2. *Create Room* → name → lobby appears with the code and one player card marked **Host**.
3. A second real client (`scripts/join-lobby.mjs UBMFP Tester`) joined: lobby showed `2/4`,
   the guest card flipped to **Ready**, and the host's **Start Game** button became enabled.
4. **Start Game** → HUD appeared: `Day 1  20:24  Clear`, squad readout `Tester 100`, `180 FPS`,
   `1 ms` latency, all five survival bars at 100 %, hotbar with the three starting items.
5. The 3D world rendered: terrain, instanced forest, mountain ridge, sky and fog, the third-person
   character with articulated body, shadows and the HUD on top (screenshot inspected).
6. Inventory panel: 24 slots, the 3 items, 2 equipment slots.
7. Crafting panel: 13 recipes, tabs *Crafting* / *Building*, live material counts
   (`Axe — 3 Wood (0) · 2 Stone (0)` → button disabled), building tab with 6 structures.
8. Canvas is resized to the viewport (439×800 in the narrow preview) and the world keeps
   rendering while the panels open and close.

### Defects found during this verification (all fixed, then re-checked)

| Defect | Fix |
|---|---|
| Host never saw **Start Game** (UI did not know its own player id) | `ui.myId = net.id` on `welcome`/`room` |
| 3D canvas stayed 300×150 | `renderer.setSize(innerWidth, innerHeight)` at construction |
| Inventory/Crafting/Pause buttons overlapped the bars and hotbar on narrow screens | moved to a right-hand column, hidden when touch controls are active, narrower bars under 620 px |
| A 60 m teleport moved the player 6.26 m (up to 0.5 s of movement credit) | server caps the credit window at 0.3 s (now 4.03 m, i.e. one sprint stride) |
| On a 439 px-wide (portrait) viewport the HUD panels overlapped each other | bars stacked above the hotbar, chat field moved up; measured rectangles after the change showed one remaining clash (bars ∩ chat field) |

**Last gap in this report:** the final 20 px move of the chat field that removes the remaining
clash was built and type-checked, but the browser preview tools became unavailable before it was
measured again. The change is a single CSS `bottom` value inside a media query; re-open
`http://127.0.0.1:8080`, enter a match and look at the bottom-left corner to confirm it.

Final state of the tree: `tsc --noEmit` 0 errors, `vite build` OK (590 kB JS / 16 kB CSS),
4-player test 17/17, server `/health` returns `{"ok":true}` on both ports.

## 4. Not tested (stated as limitations, not as passes)

- Four **physical** devices at once (the 4-session test is four independent socket clients on
  this machine; the browser session adds a real rendered client but was run with one guest).
- A real Android device, touch gestures, and install-to-home-screen.
- Frame rate on low-end phones — only this machine was measured.
- Internet deployment: only loopback was exercised. Tunnel/host instructions are documented but
  were not executed here.
- Long sessions (hours), memory growth, and 20+ enemy nights.

## 5. How to reproduce

```bash
cd survival-apocalypse
bun install && bun run build
PORT=8081 bun server/index.js &                 # test server
URL=ws://127.0.0.1:8081 bun test/multiplayer.test.mjs
PORT=8080 bun server/index.js                   # playable server
bun scripts/join-lobby.mjs <CODE> Tester 120    # optional second seat
```

The test walks the host to the nearest tree and rock, harvests until it can craft an axe, then
places a wall and asserts every client received the construction event.
