# Footy Simultaneous - design contract (port 5184)
3-a-side indoor mind-games football. Both teams secretly plan 1.5s, then it all happens at once. Dark arena, chalk + neon.

## Ownership
- SIM: `src/core/**` (config.js, rng.js, physics.js, match.js, ai.js)
- PRES: `index.html`, `src/main.js`, `src/render/**`, `src/input/**`, `src/ui/**`, `src/style.css`

## World
Metres. x in [-12,12], z in [-7,7]. Solid walls all round, ball (radius .18) bounces cleanly (~0.85 restitution). Goals recessed at x=+-12, 3.2 wide (|z|<1.6), no keepers: anyone can defend. Ball is on the ground, 2D physics. Team 0 attacks +x, team 1 attacks -x.

## Ruleset (the whole of it)
- MOVE: draw a free path; a player covers up to ~6.5m in a turn, less with the ball (~5.2m). Smooth speed, no teleport turns.
- KICK (pass, wall-bounce, shot are one verb): direction + power, plus a release time 0..1.5s along the path. Release from the point on the path at that time. ANY player can hold a kick order: with no ball it fires first-time the moment he receives after that time, so one-twos and tap-ins inside a single turn work.
- TACKLE: a lunge toward a point at a chosen time (range ~1.8m, 0.25s). Wins the ball from a carrier or cuts out a pass with bigger reach; a miss leaves him grounded for the rest of the turn plus 0.4s of the next. Can't kick and tackle in one turn.
- Without a tackle, bodies on a pass line control/deflect the ball depending on speed: slow = trapped, fast = deflect. Carrier keeps the ball at his feet; standing contact never steals it, only shields/slows.
- Everyone's plan starts from the same visible positions. The end-of-turn velocity of a loose ball carries on. First to 3, or 16 turns (level = golden goal up to 6 more, then draw). After goals: kick-off to conceders. If a kick has no ball by turn end it is lost.

## API
`src/core/match.js`: `createMatch({seed})` -> { state, submit(team, plan), ready() -> bool (both in), begin(), step(1/120), drainEvents() }
plan = {[playerId]: {path:[{x,z}...] (from current position), kick:null|{dx,dz (unit),power 0..1,at}, tackle:null|{x,z,at}}}; `emptyPlan(state,team)`; `clampPath(state,id,points)` -> path trimmed to budget; `positionAt(state,id,path,t)` -> {x,z}
`predictBall(state, from:{x,z}, kick)` -> [{x,z,t}] incl. wall bounces, same integrator, ignores players. `predictLoose(state)` for a rolling ball.
state = {phase:'plan'|'resolve'|'goal'|'over', turn, maxTurns, score:[0,0], turnT, winner, ball:{x,z,vx,vz,ownerId|null}, players:[{id,team,num,x,z,vx,vz,heading (0=+x, toward +z positive),action:'idle'|'run'|'kick'|'tackle'|'down'|'celebrate',actionT,downFor}]}
events: kick, bounce, control, deflect, tackle {won}, goal {team,scorerId,ownGoal}, turnEnd, over.
Resolution must be symmetric: no team-order bias (check with mirrored plans).
`src/core/ai.js`: `planTurn(state, team, rng, level) -> plan`, never reads the opponent's submitted plan. Mixes its choices (dummies, delayed releases, bank shots, guesses at interceptions) so it is not readable. <250ms.
Balance (AI v AI, 100 games): 2-5 goals/game, 45-55 side split of decisive games within noise, wall-bounce kicks used and sometimes completed.

Notes from SIM (additions; all exported by match.js unless said):
- Player ids: team 0 = 0,1,2, team 1 = 3,4,5 (`players[id]`). `turn` starts at 1; `state.golden` true in extra turns; `winner` null = draw. Tunables in `config.js`.
- `predictBall(state, from, kick)`: `from` = the KICKER's position at release, i.e. `positionAt(state,id,path,kick.at,{kick})`; the foot offset is added inside. Points may carry `bounce:true` / `goal:true`; optional 4th arg `until` (default 1.5) extends the preview.
- `positionAt(...,t, order?)` and `clampPath(state,id,pts, kick?)`: pass the order/kick so a carrier's extra pace after release (and the lunge) is included.
- Earliest release is 0.1s (`KICK.windup`), latest lunge start 1.25s; submit() clamps. A kick order beats a tackle order.
- Keep calling step() during 'resolve' AND 'goal' (goal pause ~1.9s, then it resets itself to 'plan' or 'over').
- `action:'kick'` starts with the swing, ~0.1s before the 'kick' event. Event `t` = turn time; most carry x,z,id,team.
- `match.replay()` -> `{state, step, drainEvents, done()}`: stand-alone copy of the last turn.
- `planTurn` level: easy | normal (shown as Medium) | hard; `planSteps` is the same as a generator so the page can spread it over frames. `weighPass(d,t)` gives the power that covers d metres in t seconds. `createRng(seed)` in rng.js.

## Presentation
Title: "2 Players" / "v Computer" with Easy (default) / Medium / Hard, and rematch. Hotseat flow: P1 plans -> Ready -> full opaque handover card ("Pass to Player 2") that hides all of P1's plan -> P2 plans -> Ready -> 3-2-1-less quick "Watch" -> resolve. The AI toggle is available in-game too.
Planning: drag from own player = path (free draw, smoothed). Drag from the ball mark/kick handle = kick aim with bounce preview; a small per-player timeline scrub (0-1.5s) sets release/tackle time, with ghosts showing where own players are at that time. Kick / Tackle chosen on a tiny contextual chip by the selected player. Right click clears a player. Space = Ready. After resolve a "replay last turn" key (R), optional if cheap.
HUD: score, turn n/16, whose plan it is, Ready button. `window.__game = {match, submit, ready, get busy, mode}` for tests. Also: `phase`, `start(mode)`, `speed` (fast-forward), `planner`, `stage`.
Camera: side-on 3/4, fairly low FOV, near wall see-through/very low, far and end walls solid and low enough not to dominate. Slight punch-in on goals. Palette: near-black charcoal floor, chalk-white lines, neon lime vs hot magenta teams, thin emissive wall edge strip; restrained glow, high contrast, sleek capsule-athlete figures with limbs. Condensed uppercase HUD type.
Pointing a kick at a team-mate (or the end of his run) weights and leads the pass so he can take it, and it follows him if his run changes. "Last turn" line at bottom left says why the ball was lost.
