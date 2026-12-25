// Match engine: rules, physics, contacts and stats. It asks a brain (ai.js) what each player
// wants and applies that with limited acceleration, skill error and tackles.
import { FORMATION, FORMATIONS, KEEPER, KICK, KICKOFF, MATCHUP, PITCH, PLAYER, TACKLE, THINK, TIME, TOUCH, TRAIT_FX } from './config.js';
import { createRng } from './rng.js';
import { BALL, createBall, launch, predictBall, stepBall, stepBallInNet } from './ball.js';
import { chooseCall, decide } from './ai.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const bySkill = ([low, high], skill) => lerp(low, high, (skill - 1) / 9);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const fx = (def) => TRAIT_FX[def.trait] ?? {};
const CALLS = ['push', 'hold', 'wide'];

export function createMatch({ teams, formations = ['1-2-1', '1-2-1'], seed = 1, calls = ['hold', 'hold'], brains = [decide, decide], autoCall = [false, false] }) {
  const rng = createRng(seed);
  const events = [];
  const ball = createBall();
  const call = calls.slice();
  const teamFormations = formations.map((k) => FORMATIONS[k] ?? FORMATIONS['1-2-1']);
  const benches = teams.map((t) => (t.bench ?? []).slice());
  const subsUsed = [false, false];

  const players = [];
  teams.forEach((t, team) => t.players.forEach((def, slot) => {
    const id = players.some((p) => p.id === def.id) ? `t${team}_${def.id}` : def.id;
    players.push({
      id, team, slot, role: teamFormations[team].slots[slot].role, def, x: 0, z: 0, vx: 0, vz: 0, heading: team ? Math.PI : 0,
      action: 'idle', actionT: 0, fatigue: 0, diveDir: 0, diveY: 0,
    });
  }));
  // Private per-player bookkeeping, index-matched with `players`.
  const rt = players.map(() => ({
    intent: null, jobT: 0, thinkAt: 0, busy: 0, kick: null, tackle: null, tackleCd: 0, touchCd: 0, ballT: 0, dive: 0,
  }));

  const state = {
    phase: 'kickoff', half: 1, clock: TIME.half, score: [0, 0], ball, players, calls: call,
    stats: { shots: [0, 0], onTarget: [0, 0], passes: [0, 0], passesOk: [0, 0], tackles: [0, 0], possession: [50, 50] },
  };
  const stats = state.stats;
  const held = [0, 0]; // possession seconds

  let now = 0, phaseT = 0, tick = 0;
  let kickTeam = seed % 2, goalSide = 0, scorer = null, holding = false;
  let lastKick = null; // { team, id, kind, toId, t, x, z, resolved }
  let lastTouch = null, assist = null;
  let lastTeam = kickTeam;
  let shotLiveUntil = 0, playStart = 0;

  const emit = (type, p, extra) => events.push({ type, team: p?.team, playerId: p?.id, x: p?.x ?? ball.x, z: p?.z ?? ball.z, ...extra });
  const ix = (id) => players.findIndex((p) => p.id === id);
  const sideOf = (team) => (team === 0 ? 1 : -1); // attack direction in world x
  const suits = (team) => state.half === 2 && MATCHUP.beats[call[team]] === call[1 - team]; // our call is the answer to theirs
  const topSpeed = (p) => (suits(p.team) ? MATCHUP.speed : 1) * (PLAYER.topBase + PLAYER.topPerPace * p.def.pace) * (1 - PLAYER.fatigueSpeed * p.fatigue);
  const inOwnBox = (p) => -p.x * sideOf(p.team) > PITCH.halfL - PITCH.boxDepth && Math.abs(p.z) < 7;

  function setAction(p, action) { if (p.action !== action) { p.action = action; p.actionT = 0; } }
  function strike(p, action) { p.action = action; p.actionT = 0; }

  // ---------- phases ----------
  function kickoffSpot(p) {
    const slots = teamFormations[p.team].slots;
    const f = slots[p.slot], s = sideOf(p.team);
    const takerSlot = slots.findLastIndex((sl) => sl.role === 'fwd');
    const at = p.slot === takerSlot && p.team === kickTeam ? { x: KICKOFF.takerX, z: 0 } : f;
    const deeper = p.team !== kickTeam && (p.role === 'def' || p.role === 'mid') ? KICKOFF.sit : 0;
    return { x: (at.x - deeper) * s, z: at.z * s };
  }
  function toKickoff(team, teleport) {
    state.phase = 'kickoff'; phaseT = 0; kickTeam = team; scorer = null; holding = false;
    lastKick = lastTouch = assist = null; lastTeam = team; shotLiveUntil = 0;
    Object.assign(ball, { x: 0, y: BALL.r, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, ownerId: null });
    players.forEach((p, i) => {
      Object.assign(rt[i], { intent: null, jobT: 0, thinkAt: 0, busy: 0, kick: null, tackle: null, tackleCd: 0, touchCd: 0, dive: 0 });
      if (teleport) {
        Object.assign(p, kickoffSpot(p), { vx: 0, vz: 0, heading: p.team ? Math.PI : 0 });
        setAction(p, 'idle');
      }
    });
  }
  function startPlay() {
    state.phase = 'play'; phaseT = 0; playStart = now;
    const taker = players.find((p) => p.team === kickTeam && p.role === 'fwd');
    emit('kickoff', taker, { x: 0, z: 0 });
    gainBall(taker);
    rt.forEach((r, i) => { r.thinkAt = now + (players[i] === taker ? 0.15 : rng.range(0.02, THINK.other)); });
  }
  function endHalf() {
    state.clock = 0; phaseT = 0;
    rt.forEach((r) => { r.kick = r.tackle = null; r.busy = r.dive = 0; });
    state.phase = state.half === 1 ? 'halftime' : 'fulltime';
    // Unmanaged teams settle their second-half plan now, so it can be shown during the break.
    if (state.half === 1) autoCall.forEach((on, team) => { if (on) call[team] = chooseCall([state.score[team], state.score[1 - team]], call[team], rng); });
    events.push({ type: state.phase, score: state.score.slice() });
  }
  function scoreGoal(side) {
    const team = side > 0 ? 0 : 1;
    state.score[team]++;
    state.phase = 'goal'; phaseT = 0; goalSide = side; shotLiveUntil = 0;
    const by = players[ix(lastKick?.team === team ? lastKick.id : lastTouch)] ?? null;
    const own = !by || by.team !== team;
    if (lastKick?.kind === 'shot' && lastKick.team === team) stats.onTarget[team]++;
    else if (!own) { stats.shots[team]++; stats.onTarget[team]++; } // a pass that rolled in still counts
    scorer = own ? players.find((p) => p.team === team && p.role === 'fwd') : by;
    kickTeam = 1 - team; ball.ownerId = null;
    rt.forEach((r) => { r.kick = r.tackle = null; r.busy = Math.min(r.busy, 0.4); });
    emit('goal', by, { team, x: ball.x, z: ball.z, own, assistId: !own && assist && assist !== by.id ? assist : null, score: state.score.slice() });
  }

  // ---------- what a brain sees: everything mirrored so its own team attacks +x ----------
  const cache = { tick: -1, path: null, views: [null, null] };
  function teamView(team) {
    if (cache.tick !== tick) { cache.tick = tick; cache.path = null; cache.views = [null, null]; }
    if (cache.views[team]) return cache.views[team];
    const s = sideOf(team);
    const snap = (p, i) => {
      const r = rt[i], d = p.def;
      return {
        id: p.id, team: p.team, slot: p.slot, role: p.role, x: p.x * s, z: p.z * s, vx: p.vx * s, vz: p.vz * s,
        heading: s > 0 ? p.heading : wrapAngle(p.heading + Math.PI), speed: topSpeed(p),
        pace: d.pace, pass: d.pass, shot: d.shot, tackle: d.tackle, keep: d.keep, trait: d.trait, fatigue: p.fatigue,
        busy: r.busy, canTackle: r.tackleCd <= 0 && r.busy <= 0, ballT: r.ballT, jobT: r.jobT,
        // last answer of this player's brain. Only meant for reading your own team.
        job: r.intent?.job ?? null, target: r.intent ? { x: r.intent.moveTo.x * s, z: r.intent.moveTo.z * s } : null,
        markId: r.intent?.markId ?? null, memo: r.intent?.memo ?? {},
      };
    };
    const all = players.map(snap);
    const owner = all.find((p) => p.id === ball.ownerId) ?? null;
    if (!owner && !cache.path) cache.path = predictBall(ball);
    const mine = (id) => players[ix(id)]?.team === team;
    const view = {
      t: now, clock: state.clock, half: state.half, score: [state.score[team], state.score[1 - team]],
      formation: teamFormations[team],
      all, owner, side: owner ? (owner.team === team ? 'us' : 'them') : 'loose', lastSide: lastTeam === team ? 'us' : 'them',
      kickoff: !lastKick && now - playStart < 2, sinceKickoff: now - playStart,
      inHands: holding, // a keeper is holding the ball and cannot be tackled
      ball: { x: ball.x * s, y: ball.y, z: ball.z * s, vx: ball.vx * s, vy: ball.vy, vz: ball.vz * s, spin: ball.spin },
      path: owner ? null : cache.path.map((q) => ({ ...q, x: q.x * s, z: q.z * s })),
      kick: lastKick && { kind: lastKick.kind, byId: lastKick.id, toId: lastKick.toId, mine: mine(lastKick.id), since: now - lastKick.t, live: !lastKick.resolved },
    };
    view.us = all.filter((p) => p.team === team);
    view.them = all.filter((p) => p.team !== team);
    return (cache.views[team] = view);
  }

  function think(i) {
    const p = players[i], r = rt[i];
    const s = sideOf(p.team);
    const view = teamView(p.team);
    const me = view.us.find((q) => q.id === p.id);
    const out = brains[p.team](me, view, call[p.team], rng);
    const m = out.moveTo;
    const moveTo = { x: clamp(m.x * s, -PITCH.halfL + 0.4, PITCH.halfL - 0.4), z: clamp(m.z * s, -PITCH.halfW + 0.5, PITCH.halfW - 0.5) };
    if (r.intent?.job !== out.job) r.jobT = 0;
    r.intent = { ...out, moveTo, face: out.face ? { x: out.face.x * s, z: out.face.z * s } : null };
    if (out.kick && ball.ownerId === p.id && !r.kick) {
      r.kick = { ...out.kick, tx: out.kick.tx * s, tz: out.kick.tz * s, wait: PLAYER.windup };
      strike(p, 'kick');
    }
    if (out.tackle && r.tackleCd <= 0 && r.busy <= 0 && ball.ownerId === out.tackle && !holding) {
      const dBall = Math.hypot(ball.x - p.x, ball.z - p.z);
      if (dBall < TACKLE.reach + 0.25) {
        const pSpd = Math.hypot(p.vx, p.vz);
        const slide = dBall > 0.95 || pSpd > 4.2;
        r.tackle = { id: out.tackle, wait: TACKLE.resolve, slide };
        r.tackleCd = TACKLE.cooldown;
        strike(p, slide ? 'tackle' : 'poke');
      }
    }
    if (out.dive && r.dive <= 0 && r.busy <= 0) {
      r.dive = KEEPER.diveTime; r.busy = KEEPER.diveTime;
      p.diveDir = Math.sign(out.dive.z * s - p.z) || 1;
      p.diveY = clamp(out.dive.y ?? 0.5, 0, 2);
      r.diveZ = out.dive.z * s;
      strike(p, 'dive');
    }
    const every = ball.ownerId === p.id ? THINK.carrier : p.role === 'gk' ? THINK.keeper : THINK.other;
    r.thinkAt = now + every * rng.range(0.85, 1.15);
  }
  // Something changed: everyone notices, each after a slightly different human delay.
  function alertAll() {
    rt.forEach((r) => { r.thinkAt = Math.min(r.thinkAt, now + rng.range(...THINK.reaction)); });
  }

  // ---------- movement ----------
  function movePlayer(p, i, dt) {
    const r = rt[i], own = ball.ownerId === p.id;
    const goTo = r.intent?.moveTo ?? p;
    let dx = goTo.x - p.x, dz = goTo.z - p.z;
    const dist = Math.hypot(dx, dz);
    let top = topSpeed(p) * (r.intent?.sprint ? 1 : PLAYER.jog) * (own ? PLAYER.carry : 1) * (r.intent?.pace ?? 1);
    let accel = PLAYER.accel;
    let wantX = 0, wantZ = 0;

    if (r.dive > 0) {
      // The leap is one push sideways that fades out.
      const left = r.diveZ - p.z, air = r.dive > KEEPER.diveTime * 0.45;
      const v = air ? clamp(left * 9, -1, 1) * (KEEPER.diveSpeed + KEEPER.diveSpeedPerKeep * p.def.keep) : 0;
      wantZ = v; accel = air ? 60 : 16;
    } else if (r.busy > 0) {
      top *= 0.18; accel = PLAYER.accel * 0.8;
      if (dist > 0.3) { wantX = (dx / dist) * top; wantZ = (dz / dist) * top; }
    } else if (r.tackle || p.action === 'tackle') {
      wantX = p.vx; wantZ = p.vz; // committed lunge keeps its momentum
    } else if (dist > 0.12) {
      const facing = Math.cos(wrapAngle(Math.atan2(dz, dx) - p.heading));
      if (r.intent?.face && facing < -0.1) top *= PLAYER.backpedal;
      const v = Math.min(top, Math.sqrt(2 * PLAYER.brake * 0.45 * dist), dist * 4.5);
      wantX = (dx / dist) * v; wantZ = (dz / dist) * v;
    }
    dx = wantX - p.vx; dz = wantZ - p.vz;
    const dv = Math.hypot(dx, dz);
    const slowing = wantX * p.vx + wantZ * p.vz < 0 || Math.hypot(wantX, wantZ) < Math.hypot(p.vx, p.vz);
    const cap = (r.dive > 0 || r.busy > 0 ? accel : slowing ? PLAYER.brake : accel) * dt;
    const k = dv > cap ? cap / dv : 1;
    p.vx += dx * k; p.vz += dz * k;
    p.x = clamp(p.x + p.vx * dt, -PITCH.halfL + 0.35, PITCH.halfL - 0.35);
    p.z = clamp(p.z + p.vz * dt, -PITCH.halfW + 0.4, PITCH.halfW - 0.4);

    // Body turns towards the run, or towards what the brain wants to watch when moving slowly or backwards.
    const speed = Math.hypot(p.vx, p.vz);
    let want = p.heading;
    if (r.dive > 0) want = p.heading;
    else if (r.kick) want = Math.atan2(r.kick.tz - p.z, r.kick.tx - p.x);
    else if (r.intent?.face && (r.intent.lockFace || (r.watching = speed < (r.watching ? 3 : 1.8)))) want = Math.atan2(r.intent.face.z - p.z, r.intent.face.x - p.x);
    else if (speed > 0.9) want = Math.atan2(p.vz, p.vx);
    else if (!own) want = Math.atan2(ball.z - p.z, ball.x - p.x);
    const turn = clamp(wrapAngle(want - p.heading) * PLAYER.turnEase, -PLAYER.turn, PLAYER.turn);
    p.turnV = lerp(p.turnV ?? 0, turn, Math.min(1, dt * 18));
    p.heading = wrapAngle(p.heading + p.turnV * dt);

    if (state.phase === 'play') {
      const rate = speed > topSpeed(p) * 0.75 ? PLAYER.fatigueSprint : speed > 1.5 ? PLAYER.fatigueJog : 0;
      p.fatigue = Math.min(1, p.fatigue + rate * (fx(p.def).fatigue ?? 1) * dt);
    }
    // Animation state
    p.actionT += dt;
    const hold = { kick: PLAYER.kickTime, tackle: PLAYER.tackleTime, poke: 0.28, chest: 0.28, head: 0.28, stumble: PLAYER.stumble, dive: KEEPER.diveTime }[p.action];
    if (hold ? p.actionT >= hold : p.action !== 'celebrate') {
      setAction(p, r.busy > 0 && r.dive <= 0 ? 'stumble' : speed > (p.action === 'run' ? 0.35 : 0.7) ? 'run' : 'idle');
    }
    r.jobT += dt;
    for (const key of ['busy', 'tackleCd', 'touchCd', 'dive']) if (r[key] > 0) r[key] = Math.max(0, r[key] - dt);
  }

  function separate() {
    const min = PLAYER.radius * 2;
    for (let i = 0; i < players.length; i++) for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d >= min || d < 1e-4) continue;
      const push = Math.min(0.03, (min - d) * 0.25) / d;
      a.x -= dx * push; a.z -= dz * push; b.x += dx * push; b.z += dz * push;
    }
  }

  // ---------- ball ----------
  function gainBall(p) {
    const i = ix(p.id);
    if (lastKick && !lastKick.resolved && lastKick.id !== p.id) {
      if (lastKick.kind === 'pass' || lastKick.kind === 'through') {
        if (lastKick.team === p.team) { stats.passesOk[p.team]++; assist = lastKick.id; } else emit('intercept', p);
      }
    }
    if (p.team !== lastTeam) assist = null;
    if (lastKick) lastKick.resolved = true;
    holding = p.role === 'gk' && inOwnBox(p);
    ball.ownerId = p.id; ball.spin = 0; shotLiveUntil = 0;
    lastTouch = p.id; lastTeam = p.team;
    rt[i].ballT = 0; rt[i].kick = null; rt[i].tackle = null;
    alertAll();
    rt[i].thinkAt = now;
  }

  function loseBall(p) {
    const r = rt[ix(p.id)];
    r.kick = null; r.busy = PLAYER.stumble; r.touchCd = 0.5;
    strike(p, 'stumble');
  }

  function carryBall(p, r, dt) {
    const speed = Math.hypot(p.vx, p.vz);
    const cos = Math.cos(p.heading), sin = Math.sin(p.heading);
    const ahead = holding ? 0.42 : 0.52 + speed * (0.035 + 0.018 * Math.sin(r.ballT * 9));
    const tx = clamp(p.x + cos * ahead, -PITCH.halfL + BALL.r, PITCH.halfL - BALL.r);
    const tz = clamp(p.z + sin * ahead, -PITCH.halfW + BALL.r, PITCH.halfW - BALL.r);
    const k = Math.min(1, dt * 16);
    const x0 = ball.x, z0 = ball.z;
    ball.x += p.vx * dt; ball.z += p.vz * dt;
    const gapX = (tx - ball.x) * k, gapZ = (tz - ball.z) * k;
    const ease = Math.min(1, (14 * dt) / (Math.hypot(gapX, gapZ) || 1)); // a trapped ball slides to the feet, never snaps
    ball.x += gapX * ease; ball.z = clamp(ball.z + gapZ * ease, -PITCH.halfW + BALL.r, PITCH.halfW - BALL.r);
    ball.y += ((holding ? 1.05 : BALL.r) - ball.y) * Math.min(1, dt * 12);
    ball.vx = (ball.x - x0) / dt; ball.vz = (ball.z - z0) / dt; ball.vy = 0;
  }

  function releaseKick(p, r) {
    const k = r.kick, d = p.def, isShot = k.kind === 'shot';
    r.kick = null;
    const near = Math.min(...players.filter((q) => q.team !== p.team).map((q) => Math.hypot(q.x - p.x, q.z - p.z)));
    const away = Math.abs(wrapAngle(Math.atan2(k.tz - p.z, k.tx - p.x) - p.heading));
    let mess = (1 + PLAYER.fatigueError * p.fatigue) * (1 + (near < 1.6 && !holding ? KICK.pressure * (1.6 - near) / 1.6 : 0)) * (1 + KICK.wrongFoot * clamp((away - 0.7) / 2, 0, 1));
    const f = fx(d);
    if (suits(p.team)) mess *= MATCHUP.error;
    if (isShot) {
      mess *= f.shotError ?? 1;
      if (Math.hypot(PITCH.halfL - Math.abs(p.x), p.z) < 7.5) mess *= f.boxError ?? 1;
    } else mess *= f.passError ?? 1;
    const err = rng.gauss() * bySkill(isShot ? KICK.shotError : KICK.passError, isShot ? d.shot : d.pass) * mess;
    const dx = k.tx - ball.x, dz = k.tz - ball.z, c = Math.cos(err), s = Math.sin(err);
    const aim = {
      ...k,
      tx: ball.x + dx * c - dz * s, tz: ball.z + dx * s + dz * c,
      ty: (k.ty ?? 0) > 0.3 ? Math.max(0.25, k.ty + rng.gauss() * bySkill(KICK.heightError, d.shot) * mess) : 0,
      power: Math.min(KICK.maxPower, k.power * (1 + rng.gauss() * KICK.paceError) * (isShot ? f.shotPower ?? 1 : 1)),
      curl: (k.curl ?? 0) * (f.curl ?? 1),
    };
    if (holding) ball.y = Math.min(ball.y, 0.6);
    const v = launch(ball, aim);
    Object.assign(ball, v, { ownerId: null });
    holding = false;
    lastKick = { team: p.team, id: p.id, kind: k.kind, toId: k.to ?? null, t: now, resolved: false };
    lastTouch = p.id;
    r.touchCd = TOUCH.ownKickLock;
    if (isShot) { stats.shots[p.team]++; shotLiveUntil = now + TIME.shotGrace; } else if (k.kind !== 'clear') stats.passes[p.team]++;
    emit(isShot ? 'shot' : 'pass', p, { kind: k.kind, toId: lastKick.toId, power: Math.hypot(v.vx, v.vz), curl: v.spin, tx: k.tx, tz: k.tz });
    alertAll();
  }

  function deflect(p, keep, spread) {
    const a = Math.atan2(ball.vz, ball.vx) + rng.range(-spread, spread), v = Math.hypot(ball.vx, ball.vz) * keep;
    ball.vx = Math.cos(a) * v; ball.vz = Math.sin(a) * v; ball.vy = rng.range(0.5, 2.6); ball.spin = 0;
    lastTouch = p.id;
    alertAll();
  }

  // Who can reach a free ball this step?
  function contacts(dt) {
    const order = players.map((p, i) => ({ p, i, d: Math.hypot(ball.x - p.x, ball.z - p.z) })).filter((c) => c.d < 2.2).sort((a, b) => a.d - b.d);
    for (const { p, i, d } of order) {
      const r = rt[i];
      if (r.touchCd > 0) continue;
      const rvx = ball.vx - p.vx, rvz = ball.vz - p.vz, rel = Math.hypot(rvx, rvz);
      const tca = rel > 0.1 ? -((ball.x - p.x) * rvx + (ball.z - p.z) * rvz) / (rel * rel) : 0;
      const pass = clamp(tca, 0, dt * 1.5);
      const gap = Math.hypot(ball.x - p.x + rvx * pass, ball.z - p.z + rvz * pass);
      const passing = rel < 6 || (tca >= 0 && tca < dt * 1.5) || d < 0.3;
      const speed = Math.hypot(ball.vx, ball.vz);
      if (p.role === 'gk' && inOwnBox(p)) { if (passing && keeperTouch(p, i, gap, speed)) return; continue; }
      if (r.busy > 0 || ball.y > TOUCH.maxHeight || !passing) continue;
      const theirs = lastKick && !lastKick.resolved && lastKick.team !== p.team;
      const shot = lastKick?.kind === 'shot' && !lastKick.resolved && speed > 10;
      if (shot && !theirs) continue; // mates get out of the way
      const reach = theirs && speed > 6 ? TOUCH.intercept + TOUCH.interceptPerTackle * p.def.tackle : TOUCH.receive;
      if (gap > reach) continue;
      r.touchCd = TOUCH.retry;
      if (shot) {
        if (rng.chance(TOUCH.blockChance)) { lastKick.resolved = true; emit('block', p); deflect(p, 0.4, 1.3); return; }
        continue;
      }
      const hard = clamp((rel - TOUCH.easySpeed) / (TOUCH.hardSpeed - TOUCH.easySpeed), 0, 1);
      const skill = theirs ? p.def.tackle : p.def.pass;
      const clean = 1 - hard * (0.75 - 0.045 * skill) - (theirs && speed > 6 ? 0.22 : 0);
      if (rng.chance(clean)) {
        const y = ball.y;
        gainBall(p);
        if (y > TOUCH.chestHeight) {
          strike(p, 'head');
          ball.y = Math.min(ball.y, 1.55);
        } else if (y > TOUCH.footHeight) {
          strike(p, 'chest');
          ball.y = Math.min(ball.y, 1.05);
        }
        return;
      }
      if (theirs) lastKick.resolved = true;
      deflect(p, 0.38, 0.8);
      return;
    }
  }

  function keeperTouch(p, i, gap, speed) {
    const r = rt[i], s = sideOf(p.team), f = fx(p.def);
    const incoming = -ball.vx * s > 5 && speed > 9;
    if (!incoming) {
      if (gap < KEEPER.stand && ball.y < 2.1 && (r.busy <= 0 || r.dive > 0)) { gainBall(p); return true; }
      return false;
    }
    const reach = (r.dive > 0 ? KEEPER.dive : KEEPER.stand) + (f.reach ?? 0);
    const high = Math.max(0, ball.y - 1.5) * 0.7;
    const stretch = Math.hypot(gap, high);
    if (stretch > reach || r.busy > r.dive) return false;
    r.touchCd = TOUCH.retry;
    const wasShot = lastKick?.kind === 'shot' && !lastKick.resolved && lastKick.team !== p.team;
    const chance = KEEPER.base + KEEPER.perKeep * p.def.keep - KEEPER.speedCost * (speed - 16) - KEEPER.stretchCost * (stretch / reach)
      + KEEPER.perFlight * (now - (lastKick?.t ?? now) - 0.45);
    if (!rng.chance(clamp(chance, 0.1, 0.97))) return false;
    if (wasShot) stats.onTarget[lastKick.team]++;
    const caught = rng.chance(KEEPER.catchBase + KEEPER.catchPerKeep * p.def.keep - (stretch / reach) * 0.25);
    if (wasShot) emit('save', p, { caught });
    if (lastKick) lastKick.resolved = wasShot || lastKick.resolved;
    if (caught) { gainBall(p); return true; }
    // Parry: out to the side, away from the goal.
    const out = Math.sign(ball.z - p.z) || (rng.chance(0.5) ? 1 : -1);
    ball.vx = s * rng.range(2.5, 6); ball.vz = out * rng.range(4.5, 8); ball.vy = rng.range(1, 3.2); ball.spin = 0;
    lastTouch = p.id; shotLiveUntil = 0;
    alertAll();
    return true;
  }

  function resolveTackle(p, i) {
    const r = rt[i], t = r.tackle;
    r.tackle = null;
    const owner = players[ix(t.id)];
    if (!owner || ball.ownerId !== owner.id || holding) return;
    if (Math.hypot(ball.x - p.x, ball.z - p.z) > TACKLE.reach + 0.15) { r.busy = PLAYER.missedTackle * 0.5; return; }
    const o = owner.def, dribble = (o.pace + o.pass) / 2;
    const behind = Math.cos(owner.heading - Math.atan2(owner.z - p.z, owner.x - p.x)) > 0.4;
    const chance = TACKLE.base + TACKLE.perSkill * (p.def.tackle - dribble) + (behind ? TACKLE.fromBehind : 0)
      + (rt[ix(t.id)].ballT < 0.35 ? TACKLE.settling : 0) + (fx(p.def).tackle ?? 0) - (fx(o).dribble ?? 0)
      + (suits(p.team) ? MATCHUP.tackle : 0) - (suits(owner.team) ? MATCHUP.tackle : 0);
    if (!rng.chance(clamp(chance, 0.12, 0.85))) {
      r.busy = PLAYER.missedTackle; // beaten: the dribbler gets a free yard
      emit('beat', owner, { overId: p.id });
      return;
    }
    stats.tackles[p.team]++;
    emit('tackle', p, { onId: owner.id });
    loseBall(owner);
    if (lastKick) lastKick.resolved = true;
    if (rng.chance(TACKLE.cleanWin)) gainBall(p);
    else {
      const a = Math.atan2(ball.z - p.z, ball.x - p.x) + rng.range(-0.8, 0.8);
      Object.assign(ball, { ownerId: null, vx: Math.cos(a) * 6, vz: Math.sin(a) * 6, vy: 0, spin: 0 });
      lastTouch = p.id; lastTeam = p.team;
      alertAll();
    }
  }

  // ---------- step ----------
  function stepPlay(dt) {
    const wasLive = shotLiveUntil > now;
    state.clock = Math.max(0, state.clock - dt);
    if (state.clock <= 0 && !wasLive) { endHalf(); return; }
    held[lastTeam] += dt;
    const total = held[0] + held[1];
    stats.possession[0] = Math.round((held[0] / total) * 100);
    stats.possession[1] = 100 - stats.possession[0];

    players.forEach((p, i) => { if (now >= rt[i].thinkAt) think(i); });
    players.forEach((p, i) => movePlayer(p, i, dt));
    separate();
    rt.forEach((r, i) => { if (r.tackle && (r.tackle.wait -= dt) <= 0) resolveTackle(players[i], i); });

    if (ball.ownerId) {
      const i = ix(ball.ownerId), r = rt[i];
      r.ballT += dt;
      carryBall(players[i], r, dt);
      if (r.kick && (r.kick.wait -= dt) <= 0) releaseKick(players[i], r);
    } else {
      const hit = stepBall(ball, dt);
      if (hit?.type === 'goal') { scoreGoal(hit.side); return; }
      if (hit?.type === 'post') { events.push({ type: 'post', team: lastKick?.team, playerId: lastKick?.id, x: ball.x, z: ball.z }); alertAll(); }
      if (hit?.type === 'wall') {
        if (lastKick?.kind === 'shot' && hit.end && !lastKick.resolved) {
          lastKick.resolved = true; shotLiveUntil = 0;
          events.push({ type: 'miss', team: lastKick.team, playerId: lastKick.id, x: ball.x, z: ball.z });
        }
        alertAll();
      }
      contacts(dt);
    }
  }

  function stepGoal(dt) {
    stepBallInNet(ball, dt, goalSide);
    const corner = { x: goalSide * (PITCH.halfL - 4), z: (Math.sign(scorer?.z || ball.z) || 1) * (PITCH.halfW - 3) };
    players.forEach((p, i) => {
      const r = rt[i], party = scorer && p.team === scorer.team && p.role !== 'gk';
      const near = Math.hypot(p.x - corner.x, p.z - corner.z);
      r.intent = party
        ? { moveTo: p === scorer ? corner : { x: corner.x - goalSide * (1 + p.slot * 0.6), z: corner.z - Math.sign(corner.z) * (p.slot - 1) }, sprint: p === scorer, job: 'celebrate' }
        : { moveTo: kickoffSpot(p), sprint: false, pace: 0.8, job: 'reset' };
      if (party && (p === scorer ? phaseT > 0.35 : near < 7 && phaseT > 0.6) && r.busy <= 0) setAction(p, 'celebrate');
      movePlayer(p, i, dt);
    });
    separate();
    if (phaseT < TIME.goalPause) return;
    if (state.clock <= 0) { endHalf(); return; }
    players.forEach((p) => { if (p.action === 'celebrate') setAction(p, 'run'); });
    toKickoff(kickTeam, false);
  }

  function stepKickoff(dt) {
    let ready = true;
    players.forEach((p, i) => {
      const spot = kickoffSpot(p), gap = Math.hypot(spot.x - p.x, spot.z - p.z);
      rt[i].intent = { moveTo: spot, sprint: gap > 3, face: { x: 0, z: 0 }, job: 'reset' };
      if (gap > 0.7) ready = false;
      movePlayer(p, i, dt);
    });
    separate();
    if (phaseT >= TIME.kickoffMax || (ready && phaseT >= TIME.kickoffMin)) startPlay();
  }

  toKickoff(kickTeam, true);

  return {
    state,
    step(dt = TIME.dt) {
      now += dt; phaseT += dt; tick++;
      if (state.phase === 'play') stepPlay(dt);
      else if (state.phase === 'goal') stepGoal(dt);
      else if (state.phase === 'kickoff') stepKickoff(dt);
      else players.forEach((p, i) => { rt[i].intent = null; movePlayer(p, i, dt); }); // whistle gone: ease to a stop
    },
    drainEvents: () => events.splice(0),
    setCall(team, next) { if (CALLS.includes(next)) call[team] = next; },
    // One change per team. Returns false when not allowed.
    substitute(team, playerId, benchIndex) {
      const p = players[ix(playerId)], on = benches[team][benchIndex];
      if (subsUsed[team] || !p || p.team !== team || !on || on.injured) return false;
      if (ball.ownerId === p.id && state.phase === 'play') return false;
      const off = p.def, offId = p.id;
      benches[team][benchIndex] = off;
      p.def = on; p.id = on.id; p.fatigue = 0;
      if (lastTouch === offId) lastTouch = p.id;
      subsUsed[team] = true;
      emit('sub', p, { offId, offName: off.name });
      return true;
    },
    canSubstitute: (team) => !subsUsed[team] && benches[team].some((b) => !b.injured),
    bench: (team) => benches[team],
    startSecondHalf() {
      if (state.phase !== 'halftime') return;
      state.half = 2; state.clock = TIME.half;
      players.forEach((p) => { p.fatigue *= 0.75; });
      toKickoff(1 - (seed % 2), true);
    },
    // For debugging and tests: what each player is up to.
    jobs: () => players.map((p, i) => ({ id: p.id, job: rt[i].intent?.job, moveTo: rt[i].intent?.moveTo })),
  };
}
