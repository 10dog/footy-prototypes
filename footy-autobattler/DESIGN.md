# Footy Auto-Battler - design contract (port 5181)
5-a-side auto-played football with a light run map between matches. Bright warm daylight, chunky low-poly players, arcadey and clean.

## Ownership
- SIM: `src/sim/**` (config.js, rng.js, match.js, ball.js, ai.js), `src/run/**` (campaign.js, data.js)
- PRES: `index.html`, `src/main.js`, `src/render/**`, `src/ui/**`, `src/style.css`

## World
Metres. x in [-20,20] length, z in [-12.5,12.5] width, y up. Goals at x=+-20, 5 wide (|z|<2.5), 2.2 high. Team 0 (player) always attacks +x. Low boards round the pitch: ball rebounds, no throw-ins. Camera looks from +z side, 3/4 raised, gently tracking the ball, whole-width pitch mostly in view.

## Match API `src/sim/match.js`
`createMatch({ teams:[{name,colors,players:[5 PlayerDef, index 0 = keeper], bench:[2]}, {...}], seed, calls:['hold','hold'] })` returns:
- `step(dt)` fixed 1/60. `state` (below). `drainEvents()` -> events since last drain.
- `setCall(team, 'push'|'hold'|'wide')`, `substitute(team, playerId, benchIndex)` (one per team), `startSecondHalf()`
state = { phase:'kickoff'|'play'|'goal'|'halftime'|'fulltime', half:1|2, clock (s left in half), score:[0,0],
 ball:{x,y,z,vx,vy,vz,spin,ownerId|null},
 players:[{id,team,slot,role:'gk'|'def'|'mid'|'fwd',def,x,z,vx,vz,heading (rad, 0 = +x, toward +z positive),action:'idle'|'run'|'kick'|'tackle'|'stumble'|'dive'|'celebrate',actionT (s since start),fatigue 0..1}],
 stats:{shots:[],onTarget:[],passes:[],passesOk:[],tackles:[],possession:[]} }
events: {type:'pass'|'shot'|'goal'|'save'|'tackle'|'post'|'intercept'|'kickoff'|'halftime'|'fulltime', team, playerId, x, z, ...}
Added by SIM: `ball.y` is the ball centre (0.2 = on the ground). `possession` is percent [a,b]. `state.calls` = current calls. Player extras: `diveDir` (+1/-1 world z), `diveY` (height). A substitution changes `player.id`/`player.def` in place (same object) and emits `sub {offId}`: rebuild the look then.
Extra event types: 'block','miss','beat','sub'. Extra fields: goal {own, assistId, score}, shot/pass {kind,toId,power,curl,tx,tz}, save {caught}. Extra methods: `canSubstitute(team)`, `bench(team)`. Optional createMatch arg `autoCall:[bool,bool]` = that team picks its own halftime call. Setup numbers are in `src/sim/config.js` (PITCH, FORMATION with slot labels GK/DEF/LM/RM/FWD).
Halves 38s. A draw is a legal result (run logic decides what it means). Final 'goal' phase ~2s, then kickoff.
PlayerDef = {id,name,look:{skin,hair,hairStyle}, role, pace,pass,shot,tackle,keep (1..10), trait?:string, injured?:bool}

## AI `src/sim/ai.js` - isolated so it can be experimented with
Pure: `decide(player, view, call, rng) -> intent {moveTo:{x,z}, sprint, kick?:{kind:'pass'|'through'|'shot'|'clear',tx,ty,tz,power,curl}, tackle?:playerId}`. match.js applies physics and never makes football decisions. Weights live in one exported `AI_TUNING`. Different decide functions must be pluggable per team: `createMatch({..., brains:[fn,fn]})`.
`view` is in the team's own frame: it always attacks +x, so a brain never cares which team it is (match.js mirrors). See the header of ai.js for all view/intent fields.
Wanted: marking/spacing with no bunching around the ball, one presser + one cover, runs into space, through balls, dribbling past a man, give-and-gos, shots from sensible spots with curl, keepers who position, dive and distribute. The three halftime calls must visibly and measurably change shape and outcomes, each with a tradeoff.
Balance targets (even teams, 200 matches): 2-5 total goals, 8-18 shots, pass completion 60-85%, no possession over 70% median, no ball stuck >4s, no >3 teammates within 3m of ball outside goalmouth scrambles. Better team wins ~65-75%.

Halftime matchups (`MATCHUP` in config.js, second half only): push beats wide, wide beats hold, hold beats push; the right answer plays slightly sharper (speed, tackling, accuracy), worth about +0.3 to +0.6 goals in the half against an even side. Separately, push means more goals at both ends and hold fewer. `autoCall` teams pick as the first half ends, so `state.calls[1]` can be shown at the break. Unmanaged teams mostly push when behind and hold when ahead.
`view.sinceKickoff`: for `AI_TUNING.run.settle` seconds nobody sprints forward, which keeps instant goals from kick-offs rare.
Run win rates (240 seeds): careless calls 25%, neutral 42%, good calls 50%, good calls + lineup + picks 64%.

## Run `src/run/campaign.js`
Fixed visible track (Spire style, light branching: ~5 matches interleaved with event nodes, final boss match), lives: 2 non-wins ends the run. Pure, serialisable:
`createCampaign(seed)` -> { state, nodes:[{id,type:'match'|'event',col,row,next:[ids],title,opponent?:{name,colors,strength 1..5,style,players,bench},event?}], available() , enter(nodeId), chooseOption(i) -> {text}, setLineup([5 ids]) , matchSetup() -> createMatch args, recordResult(score) -> {outcome,text,reward?:options}, serialise()/`loadCampaign(json)` }
state = {squad:[7 PlayerDef], lineup:[5 ids], bench:[2], strikes, currentNode, done:null|'won'|'lost', log:[]}
Added by SIM: `state.pending` = null|'match'|'event'|'reward'; `chooseOption(i)` answers events AND picks the win reward (options also in `state.reward`: {label,hint,text,player?}). Event node after enter(): `event:{title,text,options:[{label,hint}]}`. `lineup`/`bench` hold ids in slot order GK,DEF,LM,RM,FWD; `player(id)`, `node(id)` helpers. `state.visited`, `state.results:[{nodeId,score,outcome}]`. `row` is 0, 1 or 0.5 (single node, centred). Final match has `boss:true`; not winning it with a life left lets you replay it. setLineup returns false if a player is injured (injured are auto-benched). `style` is a call name (the call they start with).
`src/run/data.js`: look = {skin:'#hex', hair:'#hex', hairStyle: short|buzz|curly|afro|mohawk|bun|long|bald}; colors = {shirt,shorts,trim,keeper} hex; also TRAITS {label,text}, STAT_LABEL, ROLE_LABEL, KEY_STATS, rating(player).
Events: ~8 short two/three-option grounded decisions (knock vs rest, extra training, youth player offered, new boots). Changes are +-1/2 to one stat, or an injury for one match. No magic, no spreadsheets.

## Screens (PRES)
Title -> track map -> pre-match lineup (5 on a mini pitch, 2 on bench, click-to-swap, opponent shown) -> match -> halftime overlay (3 calls, optional sub) -> result + reward -> map. Match HUD: score, clock, half, call; 1x/2x speed and skip-less pause. `window.__game = {match, campaign, screen, speed}` for tests (speed settable to 8).
Palette: butter sun, fresh light/dark grass stripes, coral home kit, sky/teal away variations, cream UI with dark navy text, rounded chunky type. Soft warm shadows. Animated: run cycle by speed, kick swing, tackle slide, keeper dive, celebration; ball spin + short trail on curlers.

## Presentation notes (added by PRES)
- `colors` = {shirt, shorts, socks, trim} hex strings (renderer tolerates missing ones). `look.skin`/`look.hair` hex strings, `look.hairStyle` one of 'short'|'buzz'|'bald'|'curly'|'afro'|'long'|'ponytail'|'mohawk'|'bun' (unknown -> 'short').
- The renderer runs the sim ~10 steps ahead of what is drawn, so kicks, dives and tackles get real wind-up. Kick contact is taken from the 'pass'/'shot' event step.
- Renderer reads optional extras if present: event `scorer`/`playerId` on 'goal', `event.options[].label/.hint`, reward `options[].label/.hint`.
