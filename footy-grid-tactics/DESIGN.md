# Footy Grid Tactics - design contract (port 5182)
Turn-based 4-a-side on a 10x7 walled grid. Cool floodlit evening. Clean and quick to read.

## Ownership
- SIM: `src/game/**` (config.js, rng.js, rules.js, ball.js, ai.js)
- PRES: `index.html`, `src/main.js`, `src/render/**`, `src/ui/**`, `src/style.css`

## World
1 unit = 1 tile. Tile (c,r), c 0..9, r 0..6; centre x=c-4.5, z=r-3. Pitch x in [-5,5], z in [-3.5,3.5]. Team 0 (human) attacks +x. Goal mouth is 2 tiles wide centred: |z|<1 at x=+-5 (a 7-row pitch, so it covers row 3 and half of rows 2 and 4). Everything else is wall: ball rebounds, always in play.

## Rules (identical for both teams)
- A round = human turn (3 actions) then AI turn (3 actions). 12 rounds, or first to 3 goals. Level after 12 = draw.
- Actions: MOVE up to 3 tiles (8-way path, no passing through players, walls or corner-cutting blockers), KICK (pass or shot, same thing: pick a target area), TACKLE.
- Each player may MOVE once per turn (stops solo runs and makes passing matter). Kicking/tackling is limited only by the 3 actions.
- Ball has a continuous position. Player controls it when it rests within their reach (0.75 of their centre) and nobody closer. Moving onto/through a loose ball picks it up; the carrier takes it along.
- KICK: aimed at a tile area; ball travels straight, low, rebounds off walls, slows naturally and settles off-centre by seeded drift that grows with distance. Max useful range ~7. First opponent whose body (0.42) is on the path stops it and controls it; a keeper blocks the whole tile they stand in. Teammates on the path let it run unless it is the target area. Crossing the goal line in the mouth = goal.
- TACKLE: a player adjacent (8-way) to an opposing carrier pokes the ball loose; it rolls ~1-1.5 tiles away from the tackler with drift. Keepers can be tackled like anyone else (parking the ball with them used to be unbeatable: 60 leads out of 60 held).
- Keeper: stays in c 0..1 / 8..9, r 2..4. After a goal: reset, conceding team... turn order simply continues with conceding team in possession.
No other mechanics, no stats.

## API `src/game/rules.js` (pure, serialisable state)
`createGame({seed})` -> state = {round 1..12, team 0|1, actionsLeft, score:[0,0], over:null|{winner:0|1|null}, players:[{id,team,keeper,c,r,moved}], ball:{x,z,ownerId|null}, rng}
`legalMoves(state,id)` -> [{c,r,path:[{c,r}...]}]; `canKick(state,id)`; `canTackle(state,id)` -> targetId|null
`previewKick(state,id,{c,r})` -> {x,z,radius (spread), path:[{x,z}...] , risk:'clear'|'contested', blockerId|null, onGoal:bool} no RNG use. Aiming at a goal mouth: target {c:10 or -1, r:2|3|4} is valid.
`apply(state, action)` -> {state (new), events}. action = {type:'move',id,c,r}|{type:'kick',id,c,r}|{type:'tackle',id}|{type:'end'}
events in order for animation: {type:'move',id,path} | {type:'kick',id,path:[{x,z,t}],end} | {type:'control',id} | {type:'block'|'save',id} | {type:'tackle',id,targetId,path:[{x,z,t}]} | {type:'goal',team,scorerId} | {type:'reset'} | {type:'turn',team,round} | {type:'over',winner}
`src/game/ai.js`: `chooseAction(state) -> action` called repeatedly until its turn ends; under 150ms each. `chooseAction(state, level)`: level 'easy' (first-time default) | 'normal' | 'hard' (default for scripts). `LEVELS` in ai.js only changes how many options it weighs, how far ahead it plans, how exactly it picks and how good a chance it wants before shooting. Advances, passes to open mates, shoots in range, closes the carrier, keeps the keeper goal-side. Beatable but not dumb: search/evaluate on expected results, not knowledge of the RNG.
Balance targets (AI v AI, 200 games): 2-4.5 goals/game, first-mover win share 40-60% of decisive games, no infinite/no-op turns.

### API details (SIM, as built)
- ids: 0-3 team 0, 4-7 team 1; 0 and 4 are keepers. `players[id]` works. Constants (tileX, tileZ, NET_DEPTH, PLAYER, MATCH...) in `config.js`.
- `path` for moves starts at the player's current tile. `legalMoves` entries also have `ball:true` if that run collects a loose ball.
- move event adds `carrying` (had the ball from the start) and `pickup` (path index where the ball is collected, -1 if not). A pickup is followed by `control`.
- `control` is always emitted when someone gets the ball (also after block/save and on receiving a pass) and carries `{x,z}`, the ball's place at their feet; glide it there. While owned, `state.ball.x/z` is that feet position; kick paths start from it.
- kick event adds `shot`. `t` is seconds from the kick. For a goal the path runs on into the net (to |x| = 5 + NET_DEPTH - ball radius). `scorerId` can be an opponent of `team` (own goal).
- After a goal: goal, reset, turn (or goal, over). Any goal ends the current turn. Last action of a turn is followed by `turn` or `over` in the same event list.
- `previewKick` returns null for an invalid target (own tile, own goal, not the carrier). `x,z,radius` is where an untouched ball settles; at goal it is the disc on the goal line. Kicks over 7 tiles land short, and x,z shows that. Extra: `chance` 0..1 (scores / not lost to an opponent), `stop` {x,z}|null where a blocker on the straight line meets it.
- `apply` with an illegal action returns the unchanged state, `events: []` and `error`.
- Diagonal steps need both side tiles free of players.
- Spread disc radius: about 0.4 at 3 tiles, 0.8 at 5.5; shots 2.2x that. Kick-off shapes are picked at random from a few, so read positions from the state.
- After a match-ending goal there is no `reset`: the ball stays in the net and `state.ball.ownerId` is null.

## Presentation
Select player -> reachable tiles tint; hover tile shows ghost step path; if carrier, kick mode (click ball/K, or a small two-button Move/Kick chip) shows ONE soft target disc sized to spread plus a faint dotted ground line; turns amber if contested. Tackle shows as a marker on the carrier. Undo not needed; End Turn (Space) and Esc to deselect. Smooth hop-free gliding runs with lean, ball roll, goal moment, turn banner that doesn't block play. AI turn takes about 3s for 3 actions. Level switch top right, remembered. Space is ignored for half a second after any earlier press, so mashing never ends a turn. Shot hint is worded from `chance`. Rematch at the end.
HUD: slim top bar: score, round n/12, 3 action pips. `window.__game = {get state, act(action), busy, setFast(bool)}` for tests.
Camera: fixed low-FOV three-quarter diagonal (looks from a front corner), near walls low/transparent. Palette: deep blue-teal dusk, muted blue-green tiles with faint alternate tint, cool white floodlights with crisp shadows, home = warm amber, away = ice violet. Figures: sleek board-game-like player pieces with arms/legs that animate, keepers distinct.
