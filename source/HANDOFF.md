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

## 0.11.1 (18 Dec 2026): one-frame hit-stop
- Perfect and SUPER hits no longer drop into slow motion (were 0.4 s / 0.9 s at 0.28x plus a ramp back). `doHit` sets `hitStop = HIT_STOP` (0.016 s); in `update` a frame that starts with `hitStop > 0` runs with dt 0, so the game freezes one frame at 60 fps (two at 120 fps) and carries on at full speed.
- Kept: the slow motion when you're bowled (stumps cartwheel) and the six-cam / ball-cam slow flight.
- Checked in the browser (?test&autostart=ravi&bot): one frozen step on a perfect hit, timeScale stays 1.

## 0.11.0 (16 Dec 2026): new ways to play, night matches, walk-outs, TV graphics, ball-cam
Philip asked for every idea on the 21:28 list except the Christmas look (world tour = 0.12.0).
- src/modes.ts: PLAY -> "How do you want to play?" (modes screen). WORLD TOUR (the old match), ENDLESS (1 wicket, bowlers rotate each over, pace +4%/over to x1.36, best saved), TARGET SMASH (60 s, lit target with a gold beacon, multiplier on boundaries/smashes, out = -5 s, clock stops between balls), DAILY CHALLENGE (seeded by date: same bowler + 6 balls for everyone, 2 wickets, share card canvas + navigator.share fallback to download), 2 PLAYERS (same seeded over each, pass screen, side-by-side result). Save: best.{endless,smash}, daily.{date,best,tries,log}.
- Night: Settings "Match time" DAY / DAY OR NIGHT (34%) / NIGHT; ?night ?day. scenery.nightRig floodlight masts on non-stadium grounds; fx.fireworks on sixes at night.
- Walk-out: bowler walks in from WALK_FROM to the mark (WALK_T 2.4 s), then poses; card with ratings/ground/trick/target, left side in landscape. Press skips.
- TV bar (ui.tvbar) after ball 1: bowler chip, over, need/RR, last 6 balls. Wagon wheel on results (shots[] in stats).
- Ball-cam: angled sixes past ~60 m from FIELD_CENTRE, high into stands, perfect or super, not into a target or the sightscreen: world.borrowFan moves the nearest fan to the landing spot (6 s), slow-mo cam behind the ball then on the fan; 50% crowd catch, else drink spill (fx.splash).
- Test params: ?mode=match|endless|smash|daily|duo with ?autostart, ?bot=slogaim (slog, aim left/right).

## 0.10.3 (16 Dec 2026): Nana eased ~25%
Philip: "Players have reported the last boss is too hard, tune her down in difficulty about 25%".
- physics.ts: target 32 -> 26; normal pace 22-26 -> 20-23 m/s; wobble 0.32 -> 0.24 (angry 0.45 -> 0.34), wobble pace
  20 -> 18.5; sneaky fast one every 5th ball (was 4th) at 31 m/s (was 37), angry sneaky chance 0.35 -> 0.25.

## 0.10.2 (12 Dec 2026): bowlers clear of the umpire
Philip: "Ravi still walks through the umpire. He needs to be further to the right when he's about to throw the ball."
- physics.ts REL_X is per bowler (ravi 0.8..1.05, tilly 0.65..0.9, nana 0.55..0.8; base releases 0.9 / 0.75 / 0.65),
  so each bowler lets go wider of the stumps; Tilly's curve SWEEP 2.4. Umpire home x -0.45 (was -0.25).
- Measured on screen (960 px wide, batter's camera): bowler at least ~40 px right of the umpire the whole run-up.

## 0.10.1 (12 Dec 2026): curved run-ups
Philip: Ravi looked off to one side; "It should be veering from the right and then coming to the center."
- game.ts `pathAt(u)` / `pathLen(u)` / `placeBowler(k)`: every run-up curves in from the right as the batter sees it
  (+x) and is straight for the last strides: x = end + SWEEP * (1-u)^2 (SWEEP ravi 3.4, tilly 1.9, nana 2.5 m). The
  bowler faces along the curve; stride timing (runPhase, clips) uses the distance along the curve. The walk back to
  the mark follows the same curve; after the follow-through the bowler peels off the pitch to the off side.
- physics.ts: the release stays beside the stumps (REL_X 0.28..0.6; base releases 0.42 / 0.38 / 0.4). The "keep the
  ball in reach" correction now angles the ball through its bounce instead of moving the bowler across (Tilly's
  drifters used to be let go from 1.6 m wide or from behind the stumps).
- world.ts `setRunUp(points)`: the worn grass strip is a ribbon along the bowler's curve (Game.paintRunUp per match).

## 0.10.0 (11 Dec 2026): 10 animation upgrades

1-4 Ravi's bowling (game.poseBowler): run-up position eases from a jog to a sprint (u = 0.4x + 0.6x^2), the run clip
  timed to ground covered (2.5 m a loop), lean (Person.lean, 0.32 -> 0.08), head on the batter (Person.gaze ->
  Puppet.aimHead), gather = clip on the legs only (play(..., lower=true)), bigger knees-up leap (0.3 m). Walk back
  (poseWalkBack, ready phase now 1.8 s): walk clip away from the batter, turn at the mark, shine the ball on the thigh,
  bounce on the toes; ball shown in the 3D palm throughout.
5 Tilly: run clip + skip hop (Person.hop -> Puppet.liftHips), wrist flick after release (Person.flick). Nana: walk clip
  fast + waddle roll (Person.roll).
6 Feet: FielderView.stride(d, cycle, len) advances run/walk clips by metres covered; non-striker and bowler run-off too.
7 Fielders walk in up to 2.2 m during the run-up (updateFielders walkIn), crouch at 85%, walk back after.
8 Hero batter (batter.ts poseRun): run clip on the legs, then over the last 1.6 m of each length a lunge sliding the
  bat out along the turf (run.left from game). Non-striker carries a bat (Cast.nsBat, follows the 3D right palm).
9 Puppet.smooth(dt): inertialisation; a bone that jumps (>0.22 rad and >3x last frame's change) keeps its shown
  rotation as an offset that decays over ~0.09 s. Hips position the same.
10 Sway: Puppet.makeFlex() writes aFlex (x hair/hat/bun = outer top of head, y = coat tails below the hips);
  toonMaterial(map, tint, sway) + addOutline(root, sway) move them by per-character uniforms from two springs
  trailing the head and hips (CastPuppet.swayStep). Each Tripo character now has its own material (same program).
Batter direction note: in poseRun the torso Euler(-x) leans forward; bat blade = +D.

## 0.9.0 (11 Dec 2026): real motion clips (Tripo)

- 14 of Tripo Studio's ready-made motions (free to apply; custom AI motions cost 20 credits) applied to the umpire
  in Philip's Tripo account (Animate > Preset), exported as one GLB (Export > GLB, skeleton on, Number of Animations
  > Select All, stay in place on): cheer, football_catch, run, laugh_01, warm_up, walk, clap, pitch_baseball,
  frustrated_01, idle, jump, dance_02, dive, defeat_02 (baked as 'defeat').
- tools/tripo/bake_motions.py <export.glb> assets/anim/slg_motions.bin 15 8: 22 body bones, 15 fps, loops cut at
  8 s (they wrap with a 0.45 s blend), ~200 KB. Stores each bone's WORLD rotation relative to the bind pose plus
  the hips offset / hip height, so it fits any rig.
- src/render/motions.ts loads it; Puppet.motion() (people.ts) retargets by Mixamo bone name (spines by order, so the
  Meshy batter works too) with a per-bone turn that lines up rest directions, and slerps over the hand-made pose.
- Person.play(name, t) asks for a clip this frame; CastPuppet blends layers (0.2 s in, 0.25 s out, cross-fades).
  The toys keep their hand-made poses (fallback). Hero batter's shots stay hand-keyed.
- Where: fielders run (chase + walk back), idle / warm_up between balls, football_catch (leap timed so hands meet
  the ball at clip 1.1 s), dive (clip 1.35-2.7 s), pitch_baseball throw (release at clip 1.8 s = modeT 0.3; ball
  sits in the 3D right palm), cheer / jump after a catch, frustrated_01 on a drop; bowlers: run-off, Ravi aeroplane
  then cheer, Tilly dance_02, Nana clap; despair Ravi frustrated_01, Tilly defeat, Nana laugh_01; keeper clap +
  idle; umpire idle; non-striker run + idle; menu stage Ravi warm_up, batter idle, Tilly dance_02, Nana clap.
- Test: ?clip=name (whole menu stage plays it) or ?clip=name@1.8 (held at 1.8 s).

## 0.8.0 (11 Dec 2026): animations

- Shot library (batter.ts styleFor/contactKey/KEYS.follow*): PULL and CUT for balls above ~1 m (cut when aiming
  off side), FLICK (aim hard to leg) and COVER DRIVE (aim hard off) for drives. Pose only: the ball's flight still
  comes from the shot type. The timing call names the style ("PERFECT PULL!").
- Signature bowling (game.poseBowler/poseBowlerAfter): Ravi sprints; Tilly skips in and pirouettes after letting
  go; Nana shuffles in short steps and windmills her arm round once more before releasing, with a "hup" hop.
- Foot planting: run cycles take their phase from the distance covered (game.runPhase).
- Celebrations (src/render/celebrate.ts): Ravi's aeroplane loop, Tilly's twirl hops, Nana's jig with fist pumps,
  a fielder who holds a catch jogs off with the ball up. Six: bat raised, a twirl, raised again.
- Dives slide on along the grass and pop up into the catch celebration.
- CastPuppet.sync: squash and stretch from the hips' vertical speed (spring, squash on landing) applied to the
  puppet group's scale; heads turn towards Cast.lookAt (the ball in play), up to ~60 degrees off the chest.
- Batter reactions: beaten -> wince + look back at the keeper (KEYS.beaten, lookBack); edged -> look back.
  Bowled: stumps and bails fly harder and bounce/cartwheel, with 0.7 s of slow motion.
- Faces: game.faceBowler (grin when you're beaten or edge it, gasp at a perfect hit).
- Crowd moments: once a match the dog zig-zags across the outfield (scenery.invade; ?dog forces it on ball 2,
  ?test turns it off); a Mexican wave starts now and then between balls.
- Nana's reweight now also sends skin-coloured vertices below the waist to the hands (tools/tripo/reweight.py).

## 0.7.0 (11 Dec 2026): visuals, main menu, Ravi's bowling, Nana re-skinned

- Toon look: src/render/toon.ts (3-step toon gradient + rim light uniform RIM, set by scenery per ground/time;
  addOutline() adds back-face skinned twins as an ink outline). Every Tripo puppet and the hero use it.
- Turf: scenery.buildBlades (5-blade tufts with gusts). Weather: src/render/weather.ts (sun / drizzle with
  umbrellas in the crowd / rainbow; ?weather= forces one, ?test always sun). Stadium big screen:
  src/render/bigscreen.ts (live batter face, SIX/FOUR/OUT cards). Ball trails per timing grade, small gold rings on
  hits (fx.setTrail, fx.impact). Crowd ducks a six coming in (world.crowdDuck). Per-ground vignette (CSS),
  floodlight glow + beams at night, tilt-shift blur on menus and replays.
- Menu: live 3D stage of the cast idling (Cast.menuStage, Cast.STAGE behind the bowler's end) with a slow orbit
  camera, scoreboard WELCOME, painted SLOGGERS logo (assets/ui/slg_logo.webp, made in ChatGPT), bowler trading
  cards with 3D portraits (game.portrait), button shine + cricket-ball cursor.
- Bowling: game.poseBowler is a real action (ball at the chest in the run-up, gather, bound side-on, front arm up,
  bowling arm over the top, follow-through). The ball sits in the puppet's palm (Cast.palmOf) and the first part
  of its flight blends from the hand to the physics release point (releaseGap), so nothing about the flight
  changes. Puppet.facePalm turns palms inwards (PuppetPose.palmIn).
- Nana: Tripo's skin weights tied her cardigan, head and far leg to her arms. tools/tripo/reweight.py re-skins a
  Tripo GLB with Blender bone heat plus a body/arm split by distance from the middle (Nana: --arm-x 0.118
  --arm-top 0.56), then prep_glb + pack_glb + scripts/pack-models.sh as before. Puppet.unweb tries big arm poses
  at load and cuts triangles that stretch past 3.5x (arm modelled touching the body); materials go double-sided
  where it cut, so a gap shows clothes, not the dark outline. ?seam= changes the limit for testing.

## 0.6.0 (11 Dec 2026): Tripo cast, faces, idles, ElevenLabs sound and music

- Characters: six Tripo Studio models made in Philip's own Tripo account (HD multiview, Auto Rig), files
  assets/models/slg_tripo_<key>.{glb,jpg}; tools/tripo/add_joints.py adds bones Tripo leaves out of the skin.
  cast.ts prefers assets.tripoModels, the Blender cast is the fallback.
- Faces (src/render/faces.ts, faces-data.ts): painted eye/lid/mouth decals per character, moods blink/grin/gasp/pout
  (gasp while a big hit is in the air, grin when cheering, pout in despair). Idles (src/render/idles.ts): one personality idle per character.
- Sound: see tools/audio/README.md. Ground beds follow the bowler (Ravi seaside, Tilly village, Nana stadium),
  music menu/match/boss with crossfades, ducked under the win/lose sting. Settings has a Music volume (default 6).

## 0.2.0 (10 Dec 2026): the ten gameplay ideas
- Shots by direction: `shotFor(slog, vert)` in physics.ts. SWING + up = LOFT, + down = ALONG THE GROUND; SLOG + down = SCOOP. Batter poses in batter.ts `contactKey` and `KEYS.follow*`.
- Footwork: E / Q, pad RB / LB, touch STEP IN / BACK. `Game.doStep` moves `rig.spot` and the contact point (`crossAt`); missing after stepping in = STUMPED.
- Hold SLOG to charge (`Input.slogHeld`, edges slog/slogUp): power up to x1.22, sweet spot down to x0.6, top-edge risk. The HUD meter is `.shotinfo .power`.
- Tells: `TELL` colours, a sprite on the bowler's hand from 40% of the run-up.
- Runs: one safe run is automatic, SWING calls more; `safeRuns()` and the throw timing decide; too many = RUN OUT (`resolveRuns`).
- Reactive field (`moveField`), bowler moods (`wind`, `angry` balls; `bowl(..., angry)`), missions and the shop in `src/meta.ts` (save key `sloggers.meta`, coins `sloggers.coins`), last-ball drama (`setDrama`, slow run-up, camera push, heartbeat, crowd swell), second life in `out()`.
- Kits recolour the batter's texture on a canvas (`recolour` in game.ts): navy pixels -> trim, cream -> whites.

## 0.3.0 (10 Dec 2026): the ten ground-visual ideas
- `src/render/scenery.ts` owns the grounds: `setGround('village'|'seaside'|'stadium')` (Tilly = village garden party, Ravi = Sandbay by the sea, Nana = Googly Park floodlit stadium; `GROUND_OF` in game.ts), `setTime(k)` blends `LOOKS` palettes through the innings (`GROUND_TIMES`), sky shader, clouds + cloud shadows on the grass materials, birds, bunting, crest decal, pitch marks, grass tufts (InstancedMesh, need up normals or they render black), dog, kids, ice-cream van (smash target `icevan`).
- Village kit models: `tools/blender/make_village.py` -> `assets/models/slg_village.glb` (run the trimesh checker, then `scripts/pack-models.sh`). These export with the front facing -Z, so `Scenery.mesh` turns them an extra 180 degrees after `faceCentre`.
- Seaside hides countryside trees/hills within 56 degrees of the view past the bowler so the sea shows.
- World: crowd flags, `wave()` on combo 4+, `crowdCatch()` on sixes, split-flap scoreboard (`drawScore`), worn run-up and footmarks. FX: `leaves`, `chalk`. Cast: `blobShadow`.
- Game: six-cam (`camMode 'six'`, slow-mo 0.6 while flying, held inside the rope, `.ui.sixcam` blur edges), best-shot replay before results (`startReplay`, skip with any swing).

## 0.5.0 (10 Dec 2026): every character is a skinned 3D model (ChatGPT sheets + Blender, no credits)
- Reference sheets from ChatGPT in `art/sheets/<ravi|tilly|nana>_turnaround_gpt.jpg` (fielder/keeper/umpire were built from the written brief).
- `tools/blender/make_cast.py [key ...] [--render]` -> `assets/models/slg_cast_<key>.glb` for ravi, tilly, nana, fielder, fielder_b, fielder_c, keeper, umpire: one mesh (~15k tris, flat colours baked to vertex colours, one material) on an 18-bone Mixamo-named skeleton, distance-weighted skin, A-pose, facing +Z in glTF. Toy proportions: TOY_HEAD, LEG_DROP. Renders in art/renders/cast_<key>_front/side.png. Run the model checker, then `bash scripts/pack-models.sh` (all 8 packed ~1 MB).
- Game: `assets.castModels` (not baked). `cast.ts` `CastPuppet`: each toy Person is still posed by the old code but hidden (`root.visible = false`); `Cast.sync()` (called from main.ts after `game.update`) turns the toy's hips, torso, ankles and hands into a `PuppetPose` for a SkeletonUtils clone. The non-striker wears a clone of the hero's Meshy model. Puppet takes `modelHeight` and a shared material. Without the models the toys show as before.
- Cost: 15 skinned characters ~230k tris; in-match ~230-250 draw calls, ~340-390k tris.

## 0.4.0 (10 Dec 2026): background props as Blender models
- `tools/blender/make_props.py` -> `assets/models/slg_props.glb` (checker, then pack): boundary boards `SLG_Board_0..3` (made-up sponsors), `SLG_Rope` (full ring, placed at FIELD_CENTRE), hills `SLG_Hill_A..C` (fields, hedgerows, copses, farm; world.ts scales y by 0.5), clouds `SLG_Cloud_A..C` (scenery `cloudMat`, emissive tinted by the sun), `SLG_FanFlag_0..4`, `SLG_Bunting` (scaled along X per line), stadium `SLG_Bowl` + `SLG_City_A/B` with `SLG_CityLights_A/B` drawn unlit, seaside `SLG_Cliff`, `SLG_Rocks`, `SLG_Sailboat`.
- Every one keeps its old code-built version as a fallback if the model is missing.
