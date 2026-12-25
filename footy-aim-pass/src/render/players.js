import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { KITS, KEEPER_KITS, VIS, angDiff, clamp, damp, lerp, smooth } from './theme.js';
import { paint, part } from './toon.js';

// Chunky jointed footballers. Every frame: build a target pose, then ease the joints towards it.
// Local frame: +x forward, +y up, +z right. Positive z-rotation swings a hanging limb forward.
const THIGH = 0.42, SHIN = 0.44, TORSO = 0.6;
const SKIN = ['#e8b48c', '#8d5a3a', '#f0c49e', '#6f4429', '#d79c72', '#a56c46', '#efc09a', '#5d3a25'];
const HAIR = ['#2a1b12', '#15110f', '#c98b3a', '#15110f', '#6b3d1e', '#1c1512', '#8c8478', '#100d0c'];
const JOINTS = ['fwd', 'side', 'roll', 'lift', 'torso', 'twist', 'head', 'hipL', 'kneeL', 'hipR', 'kneeR', 'splitL', 'splitR', 'shL', 'outL', 'elL', 'shR', 'outR', 'elR'];

function numberPlane(n, color) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.font = '900 58px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color; g.fillText(n, 32, 35);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
}

function buildRig(p, index, number) {
  const kit = (p.keeper ? KEEPER_KITS : KITS)[p.team];
  const skin = SKIN[index % SKIN.length], hair = HAIR[index % HAIR.length];
  const glove = p.keeper ? '#fbf6e2' : skin;
  const root = new THREE.Group(), tilt = new THREE.Group(), body = new THREE.Group(), torso = new THREE.Group();
  root.add(tilt); tilt.add(body); body.add(torso);
  root.scale.setScalar(VIS.playerScale);

  body.add(part([paint(new RoundedBoxGeometry(0.3, 0.26, 0.46, 3, 0.1), kit.shorts, 0, 0.02, 0)]));
  torso.add(part([
    paint(new RoundedBoxGeometry(0.34, TORSO, 0.54, 3, 0.13), kit.shirt, 0, TORSO / 2 + 0.04, 0),
    paint(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 10), kit.trim, 0, TORSO + 0.05, 0),
  ]));
  const back = numberPlane(number, kit.number); back.position.set(-0.176, 0.38, 0); back.rotation.y = -Math.PI / 2; torso.add(back);

  const head = new THREE.Group(); head.position.y = TORSO + 0.27;
  const beard = index % 3 === 1;
  head.add(part([
    paint(new THREE.SphereGeometry(0.215, 14, 12), skin),
    paint(new THREE.SphereGeometry(0.228, 14, 8, 0, Math.PI * 2, 0, 1.25).rotateZ(0.42), hair, -0.018, 0.02, 0),
    ...(beard ? [paint(new THREE.SphereGeometry(0.14, 10, 8), hair, 0.09, -0.11, 0)] : []),
  ]));
  torso.add(head);

  const arm = (s) => {
    const sh = new THREE.Group(); sh.position.set(0, TORSO - 0.06, s * 0.31);
    sh.add(part([paint(new THREE.CapsuleGeometry(0.088, 0.2, 4, 10), kit.sleeve, 0, -0.12, 0)]));
    const el = new THREE.Group(); el.position.y = -0.27; sh.add(el);
    el.add(part([
      paint(new THREE.CapsuleGeometry(0.066, 0.18, 4, 8), p.keeper ? kit.sleeve : skin, 0, -0.1, 0),
      paint(new THREE.SphereGeometry(p.keeper ? 0.115 : 0.08, 8, 8), glove, 0, -0.26, 0),
    ]));
    torso.add(sh); return { sh, el };
  };
  const leg = (s) => {
    const hip = new THREE.Group(); hip.position.z = s * 0.135;
    hip.add(part([
      paint(new THREE.CapsuleGeometry(0.1, 0.24, 4, 10), skin, 0, -0.24, 0),
      paint(new THREE.CylinderGeometry(0.125, 0.15, 0.25, 12), kit.shorts, 0, -0.12, 0),
    ]));
    const knee = new THREE.Group(); knee.position.y = -THIGH; hip.add(knee);
    knee.add(part([
      paint(new THREE.CapsuleGeometry(0.086, 0.2, 4, 10), kit.sock, 0, -0.19, 0),
      paint(new RoundedBoxGeometry(0.33, 0.13, 0.17, 2, 0.055), '#17151a', 0.07, -SHIN + 0.065, 0),
    ]));
    body.add(hip); return { hip, knee };
  };
  const armL = arm(-1), armR = arm(1), legL = leg(-1), legR = leg(1);
  const pose = {}; for (const j of JOINTS) pose[j] = 0;
  return {
    id: p.id, team: p.team, keeper: p.keeper, root, tilt, body, torso, head, armL, armR, legL, legR, pose, target: { ...pose },
    phase: index * 1.7, heading: p.heading || 0, vx: 0, vz: 0, ax: 0, az: 0, turn: 0, action: 'idle', actT: 9, lastT: 0, side: 1, seed: index * 2.4,
  };
}

// 0→1→0 envelope: rise over a, hold until b, gone by c
const env = (t, a, b, c) => (t < a ? smooth(t / a) : t < b ? 1 : 1 - smooth((t - b) / (c - b)));
function blend(o, w, vals) { for (const k in vals) o[k] = lerp(o[k], vals[k], w); }

function solvePose(r, speed, ctx) {
  const o = r.target; for (const j of JOINTS) o[j] = 0;
  const amp = clamp(speed / 6.2, 0, 1), idle = 1 - clamp(speed / 1.2, 0, 1);
  const s = Math.sin(r.phase), c = Math.cos(r.phase);
  const breathe = Math.sin(ctx.time * 2.1 + r.seed);

  // Running: high knees and pumping arms as pace builds.
  const A = amp ? 0.35 + 0.6 * amp : 0;
  const go = 1 - idle;
  o.hipR = s * A * go; o.hipL = -s * A * go;
  o.kneeR = -(0.18 + (0.55 + 0.8 * amp) * Math.max(0, c)) * go; o.kneeL = -(0.18 + (0.55 + 0.8 * amp) * Math.max(0, -c)) * go;
  o.shR = -s * A * 1.05 * go; o.shL = s * A * 1.05 * go;
  o.elR = o.elL = lerp(0.25, 1.35, amp) * go;
  o.outL = o.outR = 0.14;
  o.twist = s * 0.2 * amp;
  o.lift = Math.abs(c) * 0.09 * amp;
  o.torso = -0.1 * amp;

  // Weight: drive forward out of a start, sit back under braking, bank into a turn.
  const ch = Math.cos(r.heading), sh = Math.sin(r.heading);
  const af = r.ax * ch + r.az * sh, al = -r.ax * sh + r.az * ch;
  o.fwd = -clamp(af * 0.026, -0.3, 0.36);
  o.side = clamp(al * 0.022, -0.32, 0.32);
  if (af < -3 && speed > 1) blend(o, clamp((-af - 3) / 8, 0, 0.7), { hipR: 0.75, kneeR: -0.35, hipL: -0.1, kneeL: -0.85, outL: 0.7, outR: 0.7 });

  // Standing: soft knees, small sway; keepers crouch with hands ready.
  const k = r.keeper;
  blend(o, idle, {
    hipL: (k ? 0.62 : 0.2) + breathe * 0.02, kneeL: (k ? -1.05 : -0.36) - breathe * 0.03, hipR: (k ? 0.62 : 0.12), kneeR: (k ? -1.05 : -0.28),
    splitL: k ? 0.24 : 0.13, splitR: k ? 0.24 : 0.13, torso: (k ? -0.42 : -0.1) + breathe * 0.025, head: k ? 0.3 : 0.05,
    shL: k ? 0.75 : 0.12, shR: k ? 0.75 : 0.1, outL: k ? 0.55 : 0.22 + breathe * 0.03, outR: k ? 0.55 : 0.22 + breathe * 0.03, elL: k ? 0.85 : 0.35, elR: k ? 0.85 : 0.35,
    side: breathe * 0.015,
  });

  let stiff = 20;
  const t = r.actT;
  const wind = ctx.windup && ctx.windup.id === r.id ? smooth(ctx.windup.t) : 0;
  if (wind > 0) {
    stiff = 26;
    blend(o, wind, { hipR: -1.0, kneeR: -1.35, hipL: 0.3, kneeL: -0.38, twist: 0.45, torso: -0.05, fwd: 0.12, shL: 1.0, outL: 1.0, elL: 0.3, shR: -0.8, outR: 0.6, elR: 0.4 });
  } else if (r.action === 'kick' && t < 0.55) {
    stiff = 48;
    const w = env(t, 0.03, 0.2, 0.55), through = smooth(t / 0.16);
    blend(o, w, { hipR: lerp(-0.5, 1.5, through), kneeR: lerp(-1.1, -0.08, smooth(t / 0.09)), hipL: -0.12, kneeL: -0.16, twist: lerp(0.3, -0.5, through), fwd: 0.1 + 0.14 * through, shL: lerp(0.9, -0.5, through), outL: 1.05, elL: 0.3, shR: 0.4, outR: 0.75, elR: 0.5, lift: 0.05 * through });
  } else if (r.action === 'control' && t < 0.42) {
    stiff = 30;
    blend(o, env(t, 0.06, 0.16, 0.42), { hipR: 0.75, kneeR: -0.55, splitR: 0.22, hipL: 0.32, kneeL: -0.62, torso: -0.3, head: -0.25, outL: 0.8, outR: 0.75, shL: 0.1, shR: 0, elL: 0.45, elR: 0.45, fwd: 0.05 });
  } else if (r.action === 'tackle' && t < 0.6) {
    stiff = 34;
    blend(o, env(t, 0.09, 0.3, 0.6), { hipR: 1.35, kneeR: -0.12, hipL: 0.35, kneeL: -1.7, torso: 0.12, fwd: 0.4, shL: -0.7, outL: 0.9, shR: -0.4, outR: 0.9, elL: 0.3, elR: 0.3 });
  } else if (r.action === 'dive' && t < 1) {
    stiff = 32;
    const w = env(t, 0.16, 0.6, 1), q = r.side;
    blend(o, w, { roll: q * 1.32, hipL: 0.2, hipR: 0.2, kneeL: q > 0 ? -0.9 : -0.15, kneeR: q > 0 ? -0.15 : -0.9, torso: 0.05, head: 0.1, shL: 2.9, shR: 2.9, outL: 0.15, outR: 0.15, elL: 0.12, elR: 0.12, twist: 0 });
    o.lift = Math.sin(clamp(t / 0.42, 0, 1) * Math.PI) * 0.5;
  }
  if (r.action === 'celebrate' || ctx.party === r.team) {
    const hop = Math.abs(Math.sin(ctx.time * 6.5 + r.seed));
    blend(o, 0.95, { shL: 2.7, shR: 2.7, outL: 0.5, outR: 0.5, elL: 0.25 + hop * 0.3, elR: 0.25 + hop * 0.3, torso: 0.12, head: 0.2 });
    o.lift = hop * 0.42;
    if (speed < 1.2) { o.hipL = o.hipR = 0.25; o.kneeL = o.kneeR = -0.3 - hop * 0.7; }
  } else if (ctx.party != null && ctx.party >= 0 && speed < 1.5) {
    blend(o, 0.8, { torso: -0.42, head: -0.5, shL: 0.35, shR: 0.35, elL: 0.9, elR: 0.9, outL: 0.55, outR: 0.55 });   // hands on hips
  }
  return stiff;
}

function applyPose(r) {
  const p = r.pose;
  const reach = (h, k) => THIGH * Math.cos(h) + SHIN * Math.cos(h + k);
  // Hips sit exactly above whichever foot is planted.
  const hipY = Math.max(reach(p.hipL, p.kneeL), reach(p.hipR, p.kneeR));
  r.tilt.rotation.set(p.side + p.roll, 0, p.fwd);
  r.tilt.position.y = p.lift + Math.abs(Math.sin(p.roll)) * 0.2;
  r.body.position.y = hipY;
  r.torso.rotation.set(0, p.twist, p.torso);
  r.head.rotation.set(0, -p.twist * 0.7, p.head);
  r.legL.hip.rotation.set(p.splitL, 0, p.hipL); r.legL.knee.rotation.z = p.kneeL;
  r.legR.hip.rotation.set(-p.splitR, 0, p.hipR); r.legR.knee.rotation.z = p.kneeR;
  r.armL.sh.rotation.set(p.outL, 0, p.shL); r.armL.el.rotation.z = p.elL;
  r.armR.sh.rotation.set(-p.outR, 0, p.shR); r.armR.el.rotation.z = p.elR;
}

export function createPlayers(scene, players) {
  const rigs = players.map((p, i) => {
    const r = buildRig(p, i, String(p.num));
    scene.add(r.root); return r;
  });
  return {
    rigs,
    // views: display-space players. ctx: {time, frozen, ball, windup:{id,t}|null, party:team|-1|null, onStep}
    update(dt, views, ctx) {
      views.forEach((v, i) => {
        const r = rigs[i];
        const speed = Math.hypot(v.vx, v.vz);
        if (!ctx.frozen && dt > 0) {
          r.ax = damp(r.ax, clamp((v.vx - r.vx) / dt, -24, 24), 12, dt); r.az = damp(r.az, clamp((v.vz - r.vz) / dt, -24, 24), 12, dt);
          const dir = v.vx * Math.cos(v.heading) + v.vz * Math.sin(v.heading) < -0.3 ? -1 : 1;
          const before = r.phase;
          r.phase += (dir * speed * dt * Math.PI * 2) / (1.5 + 0.24 * speed);
          if (ctx.onStep && speed > 2 && Math.floor(before / Math.PI) !== Math.floor(r.phase / Math.PI)) ctx.onStep(v, r.ax * v.vx + r.az * v.vz < -14 ? 3 : 0);
        } else { r.ax = damp(r.ax, 0, 1.5, dt); r.az = damp(r.az, 0, 1.5, dt); }
        r.vx = v.vx; r.vz = v.vz;
        // A diving keeper lands and gets up even if he has already gathered it.
        const landing = r.action === 'dive' && r.actT < 1 && ['control', 'idle', 'run'].includes(v.action);
        if (!landing && (v.action !== r.action || v.actionT < r.lastT - 0.02)) {
          r.action = v.action; r.actT = 0;
          if (v.action === 'dive') {
            const dx = ctx.ball.x - v.x, dz = ctx.ball.z - v.z;
            r.side = -Math.sin(v.heading) * dx + Math.cos(v.heading) * dz >= 0 ? 1 : -1;
          }
        }
        r.lastT = v.actionT; r.actT += dt;
        r.heading += angDiff(v.heading, r.heading) * (1 - Math.exp(-16 * dt));
        const stiff = solvePose(r, speed, ctx);
        for (const j of JOINTS) r.pose[j] = damp(r.pose[j], r.target[j], stiff, dt);
        applyPose(r);
        r.root.position.set(v.x, 0, v.z);
        r.root.rotation.y = -r.heading;
      });
    },
  };
}

// Flat-shaded silhouette used for "he'll be here" run previews.
export function buildGhost(color) {
  const geo = [
    [new RoundedBoxGeometry(0.34, 0.62, 0.56, 2, 0.13), 0.02, 1.18], [new THREE.SphereGeometry(0.22, 12, 10), 0.06, 1.72],
  ].map(([g, x, y]) => paint(g, color, x, y, 0));
  for (const s of [-1, 1]) {
    geo.push(paint(new THREE.CapsuleGeometry(0.1, 0.66, 4, 8).rotateZ(s * 0.42), color, s * 0.18, 0.46, s * 0.13));
    geo.push(paint(new THREE.CapsuleGeometry(0.07, 0.4, 4, 8).rotateZ(-s * 0.7), color, -s * 0.16, 1.18, s * 0.34));
  }
  const m = part(geo, { outline: 0, shadow: false });
  m.material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5 });
  m.scale.setScalar(VIS.playerScale); m.renderOrder = 4;
  return m;
}
