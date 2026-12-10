# SLOGGERS (working title) — arcade cricket batting prototype

Started 10 Dec 2026 for Philip. Camera behind the batter, cute toy cricketers in the RUSH HOUR style, over-the-top arcade.

- Build: `npm install && npm run build && node scripts/artifact.mjs out/sloggers-artifact.html` (Claude link page),
  `node scripts/pages.mjs <dir>` (GitHub Pages build with manifest/icons/sw).
- Tests: `npx vitest run` (sim: hittable balls, shot spread, pace). Browser checks: serve `dist/` and open
  `?test` (fixed 1/30 s steps), `?autostart=ravi|tilly|nana`, `?bot` / `?bot=slog` / `?bot=mix`, `?seed=N`, `?xbox`, `?tv`, `?arcade`.
  `window.__slg` = { game, ui, input, world, assets, ... }; `game.camOverride = {pos, look}` holds the camera for close-ups.
- Code: src/sim/physics.ts (deliveries, timing grades, shots, fielding), src/game.ts (match flow, camera, smashes),
  src/render/batter.ts (rigged batter posed from bat grip + blade direction keys), src/render/cast.ts (bowlers, fielders,
  keeper, umpire, non-striker), src/render/world.ts (ground), src/ui.ts + ui.css (menus, HUD, touch), src/input.ts.
- Models: tools/blender/make_players.py, make_ground.py (`../bvenv/bin/python tools/blender/make_players.py --render`),
  RUSH HOUR crowd/cars/trees copied in assets/models (rh_*). Rigged batter: Higgsfield turnaround + Meshy 3D (37 credits),
  recipe in tools/rider3d/README-powder-panic.md; files assets/models/slg_character_batter.{glb,jpg}.
