# Footy Aim & Pass - design contract (port 5183)
Snooker-style aiming meets turn-based football. 4-a-side, weighty Sunday League movement, classic retro turf.

## Ownership
- SIM: `src/sim/**` (config.js, rng.js, ball.js, movement.js, match.js, ai.js)
- PRES: `index.html`, `src/main.js`, `src/render/**`, `src/input/**`, `src/ui/**`, `src/style.css`

## World
Metres. x in [-22,22] length, z in [-14,14] width, y up. Goals at x=+-22, 6 wide (|z|<3), 2.3 high, solid posts/bar. Team 0 (human) attacks +x. 1 keeper + 3 outfield each. Ball fully out of play = restart for the other team from the nearest sensible point (kick-in / keeper / corner spot), opponents pushed back 3m.

## Turn
Both teams plan from the same frozen moment; human plan and AI plan resolve together, the AI never sees the human plan. Turn runs 1.5s, extended up to 2.6s max while a kicked ball is in flight and uncontrolled. Then next planning phase; velocities carry over, so momentum matters. 24 turns, or first to 3. Goal -> kick-off to conceding team.
- Kick (carrier only): direction, power 0..1, loft 0..1 (0 daisy-cutter, 1 high chip), spin -1..1 (swerves in the air and a bit on the ground). Carrier may also be given a run: with no kick he dribbles there; with a kick he runs on after it.
- Runs: every outfielder and keeper has a drag target; order persists until reached. Keeper has a default auto-position if given none.
- Weight: limited acceleration, slower turn at speed, ~0.25s defender reaction delay after the kick. A well-hit pass or chip into space must beat defenders who weren't already there. Players can only control a ball below ~1.3m (keepers 2.3m) and below a control speed; faster balls take a heavy touch/deflect. Defenders steal by getting close to a dribbler from front/side (contest over ~0.3s, no dice spam).

## API
`src/sim/ball.js`: `stepBall(ball,dt)` (gravity, bounce, drag, roll friction, Magnus swerve) and `predictKick(state, kick) -> {points:[{x,y,z,t}], landing:{x,z,t}|null, end:{x,z}}` using the SAME integrator, so preview == reality absent touches.
`src/sim/match.js`: `createMatch({seed})` -> { state, setPlan(team, plan), beginTurn(), step(dt 1/120) , drainEvents() }
plan = {kick:null|{angle (rad, 0=+x, toward +z positive),power,loft,spin}, runs:{[playerId]:{x,z}}}
state = {phase:'plan'|'resolve'|'goal'|'over', turn, maxTurns, score:[0,0], possession:0|1|null, passStreak:[0,0], bestStreak:[0,0], turnT, winner,
 ball:{x,y,z,vx,vy,vz,spin,ownerId|null}, players:[{id,team,keeper,x,z,vx,vz,heading,run:{x,z}|null,action:'idle'|'run'|'kick'|'control'|'tackle'|'dive'|'celebrate',actionT}]}
events: kick, control, pass (completed, team, streak), intercept, tackle, bounce, post, save, goal, out, turnEnd, over.
passStreak = consecutive completed passes by a team; reset when the other team controls, on a goal, or out.
`predictRun(state,playerId,target)` -> where he will be after 1.5s, with path points (honours inertia).
`src/sim/ai.js`: `planTurn(state, team, rng, level) -> plan`. Pressing + cover in defence, runs into space and real passes/chips/shots in attack, sampling predictKick candidates; <200ms per plan. Beatable.
Balance targets (AI v AI, 100 games): 1.5-4.5 goals/game, pass completion 55-80%, median possession spell 2+ turns, chips over the top work sometimes.

## Input (PRES)
Left-drag back from the carrier/ball like a cue: opposite direction = aim, length = power (show it). Wheel or Q/E = loft. A/D or a small clickable cue-ball widget = spin. Drag from a teammate = run target; click then click also works. Aim stays editable until Play Turn (Space/button). Clear kick with right click/Esc. Right-drag pans/orbits slightly; must not fight aiming. Carrier drag without a kick: small toggle or shift-drag to dribble.
Preview: 3D arc line + ground shadow line + drop marker + landing spot; low passes hug the turf; swerve clearly visible. Run previews: ghost at the 1.5s position + thin line. Nothing for opponents' plans.
HUD: score, turn n/24, prominent but small "passes in a row" counter with best, power/loft/spin readout by the cue-ball widget, Play Turn button. `window.__game = {match, setPlan, play, get busy}` for tests.
Camera: behind-and-above from the human's own end (looks toward +x, attack goes up-screen), turned ~17 degrees off the pitch axis and pitched so arcs separate from their shadows, whole pitch framed. Palette: classic retro turf (rich 90s two-tone green, off-white lines, slightly faded overcast afternoon), home red/white, away royal blue/yellow trim, chunky black outlines feel; HUD like a 90s teletext/scoreboard strip but clean.

## SIM additions (as built)
- Keep calling `step()` in phases 'resolve' AND 'goal' (celebration + walk back to kick-off, ~2.9s, then 'plan'). Out-of-play restarts walk everyone to their spots inside 'resolve', so turnT can pass 2.6. Nothing teleports.
- state extras: `restart` {kind:'kickoff'|'kickin'|'corner'|'goalkick',team}|null, `scorerId`, `goalT`, `keeperHold`. `winner` null in 'over' = draw. Player extras: `num`, `mark` (id he is sticking to), `diveSide` (+-1 toward z, during 'dive'), `stride` (metres run, for leg phase).
- Loose ball between turns: `possession` and `ball.ownerId` null, runs only; `predictKick(state,null)` gives its path.
- `predictKick` also returns `result` ('goal'|'out'|null if untouched), `post`, `bounces`; points carry `v`. Spin + bends toward +z (right for a player facing +x).
- Run target within `MARK.snap` (1.3m) of an opponent means "stick with him": on the carrier that is a press, on anyone else goal-side marking. Lasts one turn.
- `predictRun(state,id,target,{withBall})`: pass withBall:false for a carrier who also has a kick. target null = standing order.
- Kick is struck on the first tick. Events: kick {team,playerId,kind:'pass'|'chip'|'shot',power,loft,spin}; control/intercept/tackle{onId}/save{held}/touch{heavy} {team,playerId}; pass {team,playerId,fromId,kind,streak}; goal {team,playerId|null,assistId,own,score}; bounce/post {x,y,z,speed}; out {team = who gets it,x,z}.
- `predictReceiver(state, points, runs)` -> team-mate the preview is heading for (opponents ignored), `hot` = too fast to control. Drives the "To No. 7" label.
- Keeper reading a shot varies per shot (`p.react`, `p.span`; KEEPER.reactSpread/foxed/spanSpread), so placement and swerve pay off on a curve, not a cliff.
- `planTurn` level: 0..1 or 'easy'|'normal'|'hard' (default normal; the game itself starts new players on Easy). Weaker sides ball-watch, mark looser and shoot wilder. Match `sync()` after hand-editing positions in tests.
