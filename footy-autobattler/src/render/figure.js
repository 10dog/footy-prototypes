// A chunky low-poly footballer: vertex-coloured parts on a small joint rig, driven by pose.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE, VIEW, clamp, damp, lerp, smooth, wrapAngle } from './theme.js';
import { CH, CHANNELS, CLIPS, LIMB, applyClip, feetDown, locomotion, plantedHeight, strideLength } from './pose.js';

const skinMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.82, metalness: 0 });
const tint = new THREE.Color();

/** One coloured primitive, placed in the joint's space. */
function part(geo, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  tint.set(color);
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = tint.r; c[i * 3 + 1] = tint.g; c[i * 3 + 2] = tint.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const G = {
  blob: new THREE.IcosahedronGeometry(1, 1),
  round: new THREE.IcosahedronGeometry(1, 2),
  tube: (r0, r1, h, seg = 8) => new THREE.CylinderGeometry(r0, r1, h, seg),
  dome: new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.5),
  box: new THREE.BoxGeometry(1, 1, 1),
};

function hairParts(style, color) {
  const cap = (s = 1, y = 0.02, back = -0.02) => part(G.dome, color, back, 0.17 + y, 0, 0.222 * s, 0.2 * s, 0.215 * s, 0, 0, 0.32);
  switch (style) {
    case 'bald': return [];
    case 'buzz': return [cap(0.965, -0.005)];
    case 'curly': {
      const out = [cap(0.98)];
      for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.13 * Math.sqrt((i + 0.6) / 9) * 1.3; out.push(part(G.blob, color, -0.03 + Math.cos(a) * r, 0.36 - r * 0.45, Math.sin(a) * r, 0.085, 0.075, 0.085)); }
      return out;
    }
    case 'afro': return [part(G.round, color, -0.045, 0.27, 0, 0.27, 0.245, 0.275)];
    case 'long': return [cap(1.04), part(G.blob, color, -0.15, 0.1, 0, 0.1, 0.2, 0.17), part(G.box, color, 0.13, 0.315, 0.0, 0.1, 0.05, 0.26, 0, 0, -0.35)];
    case 'ponytail': return [cap(1.0), part(G.blob, color, -0.235, 0.24, 0, 0.065, 0.065, 0.065), part(G.blob, color, -0.29, 0.12, 0, 0.055, 0.14, 0.06, 0, 0, -0.25)];
    case 'mohawk': return [cap(0.94, -0.01), part(G.box, color, -0.02, 0.39, 0, 0.3, 0.12, 0.07, 0, 0, 0.1)];
    case 'bun': return [cap(1.0), part(G.blob, color, -0.1, 0.42, 0, 0.09, 0.08, 0.09)];
    default: return [cap(1.02), part(G.box, color, 0.125, 0.325, 0.02, 0.12, 0.07, 0.27, 0, 0, -0.3)];
  }
}

function numberDecal(n, color) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.font = '900 54px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color; g.fillText(String(n), 32, 35);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const blobTex = (() => {
  let t = null;
  return () => {
    if (t) return t;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    r.addColorStop(0, 'rgba(70,62,30,.62)'); r.addColorStop(0.55, 'rgba(70,62,30,.3)'); r.addColorStop(1, 'rgba(70,62,30,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    return (t = new THREE.CanvasTexture(c));
  };
})();
export function contactShadow(size) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 1;
  return m;
}

const joint = (parent, x, y, z, order = 'XYZ') => { const o = new THREE.Object3D(); o.position.set(x, y, z); o.rotation.order = order; parent.add(o); return o; };
function skinOn(node, parts) {
  const m = new THREE.Mesh(mergeGeometries(parts), skinMat);
  m.castShadow = true; m.receiveShadow = true; node.add(m);
}

const HIP_OPEN = 1.15; // radians
const MAX_FIX = 0.4; // metres a standing foot may be held away from the plain stride
const foot = new THREE.Vector3();

export class Figure {
  constructor({ look, kit, number = 1, keeper = false, seed = 0 }) {
    this.root = new THREE.Group();
    this.keeper = keeper; this.seed = seed;
    this.phase = seed * 1.7; this.time = seed * 3.1; this.leanF = 0; this.leanS = 0; this.headYaw = 0; this.rate = 30; this.hips = 0; this.back = false;
    this.pose = new Float32Array(CHANNELS); this.goal = new Float32Array(CHANNELS); this.primed = false;
    this.build(look, kit, number);
  }

  build(look, kit, number) {
    const { skin, hair, hairStyle } = look, S = VIEW.figureScale, hand = this.keeper ? PALETTE.glove : skin;
    this.shadow = contactShadow(1.25); this.shadow.position.y = 0.025; this.root.add(this.shadow);
    this.scaled = joint(this.root, 0, 0, 0); this.scaled.scale.setScalar(S);
    this.body = joint(this.scaled, 0, 0.8, 0, 'YXZ');

    this.pelvis = joint(this.body, 0, 0, 0);
    skinOn(this.pelvis, [part(G.tube(0.2, 0.216, 0.2), kit.shorts, 0, 0.02, 0, 0.8, 1, 1)]);

    this.spine = joint(this.body, 0, 0.09, 0);
    skinOn(this.spine, [
      part(G.tube(0.24, 0.198, 0.36), kit.shirt, 0, 0.2, 0, 0.74, 1, 1.04),
      part(G.blob, kit.shirt, 0, 0.385, 0, 0.168, 0.09, 0.25),
      part(G.tube(0.203, 0.205, 0.045), kit.trim, 0, 0.035, 0, 0.76, 1, 1.03),
      part(G.tube(0.085, 0.1, 0.05), kit.trim, 0.01, 0.455, 0),
      part(G.tube(0.062, 0.07, 0.12), skin, 0.01, 0.485, 0),
    ]);
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.25), new THREE.MeshBasicMaterial({ map: numberDecal(number, kit.trim), transparent: true, depthWrite: false }));
    decal.position.set(-0.184, 0.235, 0); decal.rotation.set(0, -Math.PI / 2, 0); this.spine.add(decal);

    this.head = joint(this.spine, 0.015, 0.51, 0, 'YXZ');
    const eye = PALETTE.navy;
    skinOn(this.head, [
      part(G.round, skin, 0, 0.18, 0, 0.196, 0.205, 0.19),
      part(G.blob, skin, 0.195, 0.165, 0, 0.035, 0.03, 0.03),
      part(G.blob, skin, 0, 0.165, 0.19, 0.035, 0.045, 0.02), part(G.blob, skin, 0, 0.165, -0.19, 0.035, 0.045, 0.02),
      part(G.blob, eye, 0.175, 0.2, 0.072, 0.02, 0.03, 0.021), part(G.blob, eye, 0.175, 0.2, -0.072, 0.02, 0.03, 0.021),
      ...hairParts(hairStyle, hair),
    ]);

    const leg = (side) => {
      const hip = joint(this.body, 0, -0.04, side * 0.1);
      skinOn(hip, [
        part(G.tube(0.12, 0.138, 0.23), kit.shorts, 0, -0.1, 0),
        part(G.tube(0.088, 0.074, 0.2), skin, 0, -0.26, 0),
      ]);
      const knee = joint(hip, 0, -LIMB.thigh, 0);
      skinOn(knee, [
        part(G.blob, skin, 0, 0, 0, 0.08, 0.075, 0.08),
        part(G.tube(0.088, 0.068, 0.29), kit.socks, -0.006, -0.19, 0),
        part(G.tube(0.094, 0.092, 0.05), kit.trim, -0.006, -0.065, 0),
      ]);
      const ankle = joint(knee, 0, -LIMB.shin, 0);
      skinOn(ankle, [
        part(G.blob, PALETTE.boot, 0.0, -0.025, 0, 0.092, 0.075, 0.083),
        part(G.blob, PALETTE.boot, 0.1, -0.048, 0, 0.125, 0.052, 0.082),
        part(G.box, '#fff8e8', 0.05, -0.08, 0, 0.29, 0.024, 0.135),
      ]);
      return { hip, knee, ankle };
    };
    this.legL = leg(-1); this.legR = leg(1);

    const arm = (side) => {
      const sh = joint(this.spine, 0, 0.385, side * 0.255);
      skinOn(sh, [
        part(G.blob, kit.shirt, 0, -0.005, 0, 0.104, 0.1, 0.098),
        part(G.tube(0.093, 0.099, 0.16), kit.shirt, 0, -0.08, 0),
        part(G.tube(0.101, 0.101, 0.03), kit.trim, 0, -0.155, 0),
        part(G.tube(0.06, 0.057, 0.13), this.keeper ? kit.shirt : skin, 0, -0.21, 0),
      ]);
      const el = joint(sh, 0, -0.255, 0), k = this.keeper ? 1.45 : 1;
      skinOn(el, [
        part(G.tube(0.06, 0.051, 0.2), this.keeper ? kit.shirt : skin, 0, -0.1, 0),
        part(G.blob, hand, 0.005, -0.24, 0, 0.066 * k, 0.074 * k, 0.06 * k),
      ]);
      return { sh, el };
    };
    this.armL = arm(-1); this.armR = arm(1);
  }

  /**
   * m: { x, z, heading, vx, vz, ax, az (m/s, m/s^2), tired, clips: [{name, t, mirror, weight}], lookX, lookZ, vy? }
   * dt is already scaled to match time.
   */
  update(m, dt) {
    const c = Math.cos(m.heading), s = Math.sin(m.heading);
    const v = Math.hypot(m.vx, m.vz);
    // Side-stepping: the hips open up towards the run (or away from it when backing off) while the chest keeps watching.
    const off = v > 0.4 ? wrapAngle(Math.atan2(m.vz, m.vx) - m.heading) : 0, wide = Math.abs(off);
    this.back = this.back ? wide > 1.3 : wide > 2;
    const legsBusy = (m.clips ?? []).some((a) => CLIPS[a.name].legs);
    const open = legsBusy ? 0 : clamp(this.back ? wrapAngle(off + Math.PI) : off, -HIP_OPEN, HIP_OPEN) * smooth((v - 0.4) / 0.8);
    this.hips = lerp(this.hips, open, damp(legsBusy ? 22 : 11, dt));
    const run = off - this.hips, fwd = v * Math.cos(run), side = v * Math.sin(run);
    const af = m.ax * c + m.az * s, as = -m.ax * s + m.az * c;
    this.time += dt;
    if (v > 0.05) this.phase = (this.phase + (v * dt * Math.PI * 2) / strideLength(v, VIEW.figureScale)) % (Math.PI * 2);
    this.root.position.set(m.x, 0, m.z);
    this.root.rotation.y = -m.heading;

    const goal = this.goal, pose = this.pose;
    locomotion(goal, this.phase, fwd, side, this.time, m.tired ?? 0, this.keeper);
    const k = damp(9, dt);
    this.leanF = lerp(this.leanF, clamp(af * 0.022, -0.3, 0.3), k);
    this.leanS = lerp(this.leanS, clamp(as * 0.024, -0.34, 0.34), k);
    goal[CH.pitch] -= this.leanF; goal[CH.roll] += this.leanS;

    const want = m.lookX === undefined ? 0 : wrapAngle(Math.atan2(m.lookZ - m.z, m.lookX - m.x) - m.heading);
    this.headYaw = lerp(this.headYaw, clamp(want, -1.15, 1.15) * (Math.abs(want) > 2.5 ? 0.3 : 1), damp(7, dt));
    goal[CH.hdY] = this.headYaw * 0.75; goal[CH.spY] += this.headYaw * 0.16;

    goal[CH.yaw] = -this.hips; goal[CH.spY] += this.hips * 0.8; goal[CH.hdY] -= this.hips * 0.2;

    let rate = 34;
    for (const a of m.clips ?? []) if (applyClip(goal, CLIPS[a.name], a.t, a.mirror, a.weight ?? 1)) rate = CLIPS[a.name].rate;
    this.rate = lerp(this.rate, rate, damp(20, dt));
    const b = this.primed ? damp(this.rate, dt) : 1;
    this.primed = true;
    for (let i = 0; i < CHANNELS; i++) pose[i] = lerp(pose[i], goal[i], b);
    this.apply();
    this.plantFeet(legsBusy || v < 0.35 ? null : feetDown(this.phase, v), dt);
  }

  /** Pin the standing foot to the grass: whatever the stride gets wrong (turns, side steps, braking) the leg makes up for. */
  plantFeet(down, dt) {
    this.root.updateMatrixWorld();
    [this.legL, this.legR].forEach((leg, i) => {
      foot.setFromMatrixPosition(leg.ankle.matrixWorld);
      const o = (leg.fix ??= { x: 0, y: 0, z: 0, at: null });
      const e = leg.ankle.matrixWorld.elements, sole = e[13] - e[5] * LIMB.ankle + Math.min(e[1] * LIMB.heel, e[1] * LIMB.toe);
      o.y = lerp(o.y, down?.[i] ? -sole : 0, damp(30, dt));
      if (down?.[i]) {
        o.at ??= { x: foot.x + o.x, z: foot.z + o.z };
        o.x = o.at.x - foot.x; o.z = o.at.z - foot.z;
        const far = Math.hypot(o.x, o.z);
        if (far > MAX_FIX) { o.x *= MAX_FIX / far; o.z *= MAX_FIX / far; o.at.x = foot.x + o.x; o.at.z = foot.z + o.z; }
      } else { const k = Math.exp(-11 * dt); o.at = null; o.x *= k; o.z *= k; }
      if (Math.hypot(o.x, o.y, o.z) < 0.002) return;
      foot.x += o.x; foot.y += o.y; foot.z += o.z;
      this.body.worldToLocal(foot).sub(leg.hip.position);
      // Two equal bones: swing out to the target, then bend the knee until the ankle is there.
      const drop = Math.hypot(foot.y, foot.z), reach = Math.min(Math.hypot(foot.x, drop), 2 * LIMB.thigh - 0.004);
      const bend = 2 * Math.acos(reach / (2 * LIMB.thigh)), was = leg.hip.rotation.z + leg.knee.rotation.z;
      leg.hip.rotation.x = Math.atan2(-foot.z, -foot.y);
      leg.hip.rotation.z = Math.atan2(foot.x, drop) + bend / 2;
      leg.knee.rotation.z = -bend;
      leg.ankle.rotation.z += was - (leg.hip.rotation.z - bend);
    });
  }

  apply() {
    const p = this.pose, plant = clamp(p[CH.plant], 0, 1);
    // hips sit 4 cm under the body origin
    const y = lerp(p[CH.py], plantedHeight(p) + 0.04, smooth(plant)) + p[CH.lift];
    this.body.position.y = y;
    this.body.rotation.set(p[CH.roll], p[CH.yaw], p[CH.pitch]);
    this.pelvis.rotation.y = p[CH.pelY];
    this.spine.rotation.set(p[CH.spR], p[CH.spY], p[CH.spP]);
    this.head.rotation.set(0, -p[CH.hdY], p[CH.hdP]);
    this.legL.hip.rotation.set(p[CH.hLr], 0, p[CH.hLp]); this.legR.hip.rotation.set(-p[CH.hRr], 0, p[CH.hRp]);
    this.legL.knee.rotation.z = -p[CH.kL]; this.legR.knee.rotation.z = -p[CH.kR];
    this.legL.ankle.rotation.z = p[CH.aL]; this.legR.ankle.rotation.z = p[CH.aR];
    this.armL.sh.rotation.set(p[CH.sLr], 0, p[CH.sLp]); this.armR.sh.rotation.set(-p[CH.sRr], 0, p[CH.sRp]);
    this.armL.el.rotation.z = p[CH.eL]; this.armR.el.rotation.z = p[CH.eR];
    const flat = 1 - plant;
    this.shadow.scale.set(1 + flat * 0.6, 1 + flat * 0.1, 1);
    this.shadow.material.opacity = clamp(1 - p[CH.lift] * 0.9, 0.3, 1);
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== skinMat) { if (o.material.map && o.material.map !== blobTex()) o.material.map.dispose(); o.material.dispose(); } } });
  }
}
