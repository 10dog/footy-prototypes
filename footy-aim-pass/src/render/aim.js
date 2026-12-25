import * as THREE from 'three';
import { COLORS, VIS, clamp, damp, lerp } from './theme.js';
import { Ribbon, flat } from './ribbon.js';
import { paint, part } from './toon.js';
import { buildGhost } from './players.js';

// Everything the player sees while planning: cue, 3D ball path, ground shadow, landing spot and runs.
const cLow = new THREE.Color(COLORS.low), cHigh = new THREE.Color(COLORS.high), cSky = new THREE.Color(COLORS.sky);
const cCool = new THREE.Color('#fbf6e2'), cHot = new THREE.Color('#ff3b22'), cMid = new THREE.Color('#ffd21f');
const tmp = new THREE.Color();
export const powerColor = (p) => (p < 0.5 ? tmp.copy(cCool).lerp(cMid, p * 2) : tmp.copy(cMid).lerp(cHot, p * 2 - 1));
const heightColor = (y) => (y < VIS.headHeight ? tmp.copy(cLow) : tmp.copy(cHigh).lerp(cSky, clamp((y - VIS.headHeight) / 6, 0, 1)));

function curtain(max) {
  const g = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(max * 6), 3), uv = new THREE.BufferAttribute(new Float32Array(max * 4), 2);
  g.setAttribute('position', pos); g.setAttribute('uv', uv);
  const idx = []; for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { col: { value: new THREE.Color(COLORS.high) } },
    vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 col; varying vec2 v; void main(){
      float d = abs(fract(v.x)-.5); float w = fwidth(v.x);
      float line = 1.-smoothstep(.035, .035+w*1.5, d);
      gl_FragColor = vec4(col, .10 + v.y*.16 + line*.45);
      #include <colorspace_fragment>
    }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 5;
  return {
    mesh,
    set(pts) {
      const n = Math.min(max, pts.length); let d = 0;
      for (let i = 0; i < n; i++) {
        const p = pts[i]; if (i) d += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
        pos.setXYZ(i * 2, p.x, 0.03, p.z); pos.setXYZ(i * 2 + 1, p.x, p.y, p.z);
        uv.setXY(i * 2, d, 0); uv.setXY(i * 2 + 1, d, clamp(p.y / 3, 0, 1));
      }
      pos.needsUpdate = uv.needsUpdate = true; g.setDrawRange(0, Math.max(0, n - 1) * 6); mesh.visible = n > 1;
    },
  };
}

function groundRing(inner, outer, color, opacity = 1, seg = 40) {
  const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, seg).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  m.renderOrder = 3; m.position.y = 0.04; return m;
}

function buildTarget() {
  const g = new THREE.Group();
  g.add(groundRing(0.62, 1.02, COLORS.ink, 0.75), groundRing(0.7, 0.94, COLORS.high));
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.22).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLORS.ink, transparent: true, opacity: 0.8, depthWrite: false }));
    const i = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLORS.high, transparent: true, depthWrite: false }));
    o.rotation.y = i.rotation.y = a; o.position.y = 0.042; i.position.y = 0.045; o.renderOrder = 3; i.renderOrder = 4; g.add(o, i);
  }
  return g;
}

function buildCue() {
  const g = new THREE.Group();
  const cyl = (r0, r1, len, x, c) => paint(new THREE.CylinderGeometry(r0, r1, len, 10).rotateZ(Math.PI / 2), c, x, 0, 0);
  const len = 3.3;                                   // tip at x=0, butt behind it
  const shaft = part([
    cyl(0.055, 0.05, 0.12, -0.06, '#4a90d9'), cyl(0.07, 0.056, 0.16, -0.2, '#f6f2e6'),
    cyl(0.105, 0.07, len * 0.55, -0.28 - len * 0.275, '#e2b066'), cyl(0.13, 0.105, len * 0.36, -0.28 - len * 0.73, '#5a1f17'),
    cyl(0.13, 0.13, 0.1, -0.28 - len * 0.93, '#ffd21f'),
  ], { outline: 0.04 });
  g.add(shaft); g.visible = false;
  return g;
}

export function createAim(scene, sim) {
  const root = new THREE.Group(); scene.add(root);
  const add = (r) => { root.add(r.mesh); return r; };
  const N = 220;
  const straight = add(new Ribbon({ max: 2, width: 3, dash: [0.5, 0.5], order: 3 }));
  const under = add(new Ribbon({ max: N, width: 7, order: 3 }));
  const veil = curtain(N); root.add(veil.mesh);
  const arc = add(new Ribbon({ max: N, width: 9, border: 0.36, depthTest: false, order: 9 }));
  const plumb = add(new Ribbon({ max: 2, width: 3.5, dash: [0.22, 0.16], depthTest: false, order: 8 }));
  const pull = add(new Ribbon({ max: 2, width: 11, border: 0.36, order: 4 }));
  const target = buildTarget(); root.add(target);
  const knob = new THREE.Group(); knob.add(groundRing(0.3, 0.62, COLORS.ink, 0.85), groundRing(0.38, 0.54, COLORS.cream)); root.add(knob);
  const cue = { visible: false };
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.17, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: COLORS.cream, depthWrite: false, transparent: true }), 24);
  dots.renderOrder = 4; dots.frustumCulled = false; root.add(dots);
  const m4 = new THREE.Matrix4();

  // Per-player markers: foot ring, selection, momentum wedge, run line and ghost.
  const marks = sim.state.players.map((p) => {
    const color = p.team ? '#5f86ff' : COLORS.cream;
    const g = new THREE.Group();
    const ring = groundRing(0.56, 0.68, color, p.team ? 0.6 : 0.85);
    const pick = groundRing(0.72, 0.92, COLORS.high);
    const wedge = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0.78, 0.04, -0.3, 0.78, 0.04, 0.3, 1.5, 0.04, 0], 3)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
    wedge.renderOrder = 3; g.add(ring, pick, wedge); root.add(g);
    const o = { id: p.id, team: p.team, g, ring, pick, wedge };
    if (p.team === 0) {
      o.line = add(new Ribbon({ max: 80, width: 4.5, border: 0.3, order: 3 }));
      o.rest = add(new Ribbon({ max: 2, width: 2.5, dash: [0.35, 0.3], order: 3 }));
      o.flag = groundRing(0.2, 0.36, COLORS.cream, 0.95, 24); o.ghost = buildGhost(p.keeper ? COLORS.keeper0 : '#ffb3ab');
      root.add(o.flag, o.ghost);
    }
    return o;
  });

  let key = '', shot = null, appear = 0;
  const info = { apex: null, power: null, fate: null };           // read by the HUD for floating labels

  function drawKick(state, kick) {
    const pts = shot.points;
    const lifted = pts.map((p) => ({ x: p.x, y: Math.max(0.16, p.y + 0.12), z: p.z }));
    const n = lifted.length;
    const fade = (i) => 1 - 0.75 * clamp((i / n - 0.6) / 0.4, 0, 1);
    arc.set(lifted, (i, p, d, o) => { const c = heightColor(p.y); o[0] = c.r; o[1] = c.g; o[2] = c.b; o[3] = fade(i); });
    under.set(pts.map((p) => ({ x: p.x, y: 0.03, z: p.z })), (i, p, d, o) => { o[0] = 0.01; o[1] = 0.05; o[2] = 0.015; o[3] = 0.6 * fade(i); });
    let top = pts[0]; for (const p of pts) if (p.y > top.y) top = p;
    const high = top.y > 0.75;
    if (high) {
      veil.set(lifted);
      plumb.set([{ x: top.x, y: 0.04, z: top.z }, { x: top.x, y: top.y, z: top.z }], flat(COLORS.cream, 0.95));
    } else { veil.mesh.visible = false; plumb.hide(); }
    info.apex = high ? { x: top.x, y: top.y, z: top.z } : null;
    const last = pts[n - 1];
    const to = shot.to;
    info.fate = shot.result !== 'goal' && to ? { to: to.num, hot: to.hot, x: to.x, z: to.z } : shot.result ? { goal: shot.result === 'goal', x: last.x, z: last.z } : null;
    const spot = high && shot.landing ? shot.landing : null;
    target.visible = !!spot; if (spot) target.position.set(spot.x, 0, spot.z);
    // Where the ball would have gone without swerve, so the bend is obvious.
    if (Math.abs(kick.spin) > 0.04) {
      const e = spot || shot.end, r = Math.hypot(e.x - pts[0].x, e.z - pts[0].z);
      straight.set([{ x: pts[0].x, y: 0.035, z: pts[0].z }, { x: pts[0].x + Math.cos(kick.angle) * r, y: 0.035, z: pts[0].z + Math.sin(kick.angle) * r }], flat(COLORS.cream, 0.55));
    } else straight.hide();
    let c = 0;
    for (let t = 0.5; t < 4 && c < 10; t += 0.5) {
      const p = pts.find((q) => q.t >= t); if (!p) break;
      m4.makeTranslation(p.x, 0.045, p.z); dots.setMatrixAt(c++, m4);
    }
    return c;
  }

  return {
    info, cue,
    get shot() { return shot; },
    // plan: planner object; handle: pull handle position on the ground
    update(dt, time, state, plan, show, handle) {
      root.visible = show;
      if (!show) { info.apex = info.power = info.fate = null; key = ''; return; }
      const kick = plan.kick;
      const loose = !kick && state.ball.ownerId == null;
      let nd = 0;
      appear = damp(appear, 1, 12, dt);
      if (kick) {
        const k = `${state.turn}|${kick.angle}|${kick.power}|${kick.loft}|${kick.spin}|${Object.entries(plan.runs).map(([id, r]) => `${id}:${r.x.toFixed(1)},${r.z.toFixed(1)}`)}`;
        if (k !== key || !shot) { key = k; shot = sim.predictKick(state, kick); shot.to = sim.predictReceiver(state, shot.points, plan.runs); }
        nd = drawKick(state, kick);
        target.scale.setScalar(1 + Math.sin(time * 5) * 0.06);
        const b = state.ball, dx = Math.cos(kick.angle), dz = Math.sin(kick.angle);
        const c = powerColor(kick.power).clone();
        pull.set([{ x: b.x - dx * 0.5, y: 0.05, z: b.z - dz * 0.5 }, { x: handle.x, y: 0.05, z: handle.z }], (i, p, d, o) => { o[0] = c.r; o[1] = c.g; o[2] = c.b; o[3] = 1; });
        knob.visible = true; knob.position.set(handle.x, 0.01, handle.z); knob.children[1].material.color.copy(c);
        info.power = { x: handle.x, y: 0, z: handle.z, v: kick.power };
      } else if (loose) {
        if (key !== 'loose' + state.turn) { key = 'loose' + state.turn; shot = sim.predictKick(state, null); }
        nd = drawKick(state, { spin: 0, angle: 0 }); info.power = null;
        pull.hide(); knob.visible = cue.visible = false;
      } else {
        for (const r of [arc, under, straight, plumb, pull]) r.hide();
        veil.mesh.visible = target.visible = knob.visible = cue.visible = false;
        info.apex = info.power = info.fate = null; key = ''; shot = null;
      }

      for (const q of marks) {
        const p = state.players.find((x) => x.id === q.id);
        q.g.position.set(p.x, 0, p.z);
        const has = state.ball.ownerId === p.id, sel = plan.selected === p.id, hov = plan.hover === p.id;
        q.pick.visible = sel || hov || (has && p.team === 0);
        q.pick.scale.setScalar(sel ? 1.06 : 1 + (has ? Math.sin(time * 4) * 0.05 : 0));
        q.pick.material.opacity = sel || hov ? 1 : 0.85;
        q.pick.material.color.set(sel || hov ? '#ffffff' : COLORS.high);
        const sp = Math.hypot(p.vx, p.vz);
        q.wedge.visible = sp > 0.8; q.wedge.rotation.y = -Math.atan2(p.vz, p.vx); q.wedge.scale.set(0.8 + sp * 0.09, 1, 0.7 + sp * 0.06);
        if (!q.line) continue;
        const run = plan.runs[p.id] || p.run;
        // Dropped onto an opponent with the ball lost: he'll be marked, so ring the man.
        const man = run && plan.runs[p.id] && !p.keeper && state.possession !== 0 && state.players.find((o) => o.team === 1 && !o.keeper && Math.hypot(o.x - run.x, o.z - run.z) < sim.markSnap);
        const far = run && Math.hypot(run.x - p.x, run.z - p.z) > 0.4;
        q.flag.visible = q.ghost.visible = !!far;
        if (!far) { q.line.hide(); q.rest.hide(); continue; }
        const free = !(has && kick);
        const rk = `${state.turn}|${free}|${run.x.toFixed(2)}|${run.z.toFixed(2)}`;
        if (rk !== q.key) { q.key = rk; q.pred = sim.predictRun(state, p.id, run, { withBall: has && free }); }
        const pr = q.pred, path = (pr.points || pr.path || []).map((s) => ({ x: s.x, y: 0.045, z: s.z }));
        const end = path[path.length - 1] || pr;
        const mine = sel || !!plan.runs[p.id];
        q.line.set(path, flat(COLORS.cream, mine ? 1 : 0.6));
        q.rest.set([{ x: end.x, y: 0.045, z: end.z }, { x: run.x, y: 0.045, z: run.z }], flat(COLORS.cream, 0.7));
        q.flag.position.set(man ? man.x : run.x, 0.05, man ? man.z : run.z); q.flag.scale.setScalar(man ? 2.9 : 1); q.flag.material.color.set(man ? COLORS.high : COLORS.cream);
        const back = path[Math.max(0, path.length - 6)] || p;
        q.ghost.position.set(end.x, 0, end.z); q.ghost.rotation.y = -Math.atan2(end.z - back.z, end.x - back.x);
        const step = Math.max(1, Math.round(path.length / 3));
        for (let i = step; i < path.length - 2 && nd < 24; i += step) { m4.makeTranslation(path[i].x, 0.05, path[i].z); dots.setMatrixAt(nd++, m4); }
      }
      dots.count = nd; dots.instanceMatrix.needsUpdate = true;
    },
    jab() {},
  };
}
