import * as THREE from 'three';
import { TEAMS, damp, lerpAngle, clamp } from './viewConfig.js';

const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 12);
const GEO = {
  torso: cap(0.185, 0.3).scale(0.82, 1, 1.12),
  hips: cap(0.155, 0.08).scale(0.85, 1, 1.15),
  head: new THREE.SphereGeometry(0.15, 18, 14).scale(1, 1.12, 0.94),
  hair: new THREE.SphereGeometry(0.158, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(1, 1.12, 0.96),
  thigh: cap(0.088, 0.26).translate(0, -0.2, 0),
  shin: cap(0.066, 0.28).translate(0, -0.2, 0),
  boot: cap(0.062, 0.13).rotateZ(Math.PI / 2).translate(0.06, -0.41, 0),
  arm: cap(0.057, 0.2).translate(0, -0.15, 0),
  fore: cap(0.048, 0.2).translate(0, -0.14, 0),
  band: new THREE.CylinderGeometry(0.192, 0.188, 0.1, 18, 1, true).scale(0.84, 1, 1.13),
};
const SKIN = [0xc98d63, 0x7d4c2e, 0xe3b48e, 0x9c6540, 0xd8a27a, 0x5e3823];

function markerShape(team) {
  // Lime stands on a circle, magenta on a diamond; both point where they attack.
  const s = new THREE.Shape(), R = 0.52, r = 0.43, dir = TEAMS[team].dir;
  const hole = new THREE.Path();
  if (team === 0) { s.absarc(0, 0, R, 0, Math.PI * 2); hole.absarc(0, 0, r, 0, Math.PI * 2, true); }
  else {
    const k = 1.24;
    s.moveTo(R * k, 0); s.lineTo(0, R * k); s.lineTo(-R * k, 0); s.lineTo(0, -R * k); s.closePath();
    hole.moveTo(r * k, 0); hole.lineTo(0, -r * k); hole.lineTo(-r * k, 0); hole.lineTo(0, r * k); hole.closePath();
  }
  s.holes.push(hole);
  const a = new THREE.Shape(), b = team === 0 ? 0.6 : 0.72;
  a.moveTo(dir * b, -0.17); a.lineTo(dir * (b + 0.26), 0); a.lineTo(dir * b, 0.17); a.closePath();
  return new THREE.ShapeGeometry([s, a], 40).rotateX(-Math.PI / 2);
}
const MARK = [];

export function numberTexture(num, css, solid = true) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (solid) { g.fillStyle = css; g.beginPath(); g.roundRect(20, 20, 88, 88, 20); g.fill(); }
  g.fillStyle = solid ? '#0b0d0f' : css;
  g.font = '800 84px "Arial Narrow", Impact, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(num, 64, 69);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Kit materials are shared by a team so a whole side can dim at once. */
export class Kit {
  constructor(team) {
    const col = TEAMS[team].color;
    this.team = team;
    this.shirt = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.28, roughness: 0.55 });
    this.shorts = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.7 });
    this.band = new THREE.MeshStandardMaterial({ color: team ? 0x16181c : 0xf6ffe4, roughness: 0.6 });
    this.boot = new THREE.MeshStandardMaterial({ color: 0xf4f6f2, emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.5 });
    this.mark = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    this.base = new THREE.Color(col);
    this.level = 1;
  }

  update(dt, target) {
    this.level = damp(this.level, target, 8, dt);
    const k = this.level;
    this.shirt.color.copy(this.base).multiplyScalar(0.35 + 0.65 * k);
    this.shirt.emissiveIntensity = 0.04 + 0.26 * k;
    this.mark.opacity = 0.32 + 0.58 * k;
  }
}

const POSE_KEYS = ['y', 'pitch', 'twist', 'hipL', 'hipR', 'kneeL', 'kneeR', 'shL', 'shR', 'elL', 'elR', 'splay', 'head'];

export class Athlete {
  constructor(scene, player, kit, ghostMat = null) {
    this.kit = kit;
    this.team = player.team;
    this.ghost = !!ghostMat;
    this.root = new THREE.Group(); // position only
    this.turn = new THREE.Group(); // heading
    this.root.add(this.turn);
    scene.add(this.root);
    const mesh = (geo, mat, parent, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, ghostMat || mat);
      m.position.set(0, y, z);
      m.castShadow = !ghostMat;
      if (ghostMat) m.renderOrder = 5;
      parent.add(m);
      return m;
    };
    const joint = (parent, y, z) => { const g = new THREE.Group(); g.position.set(0, y, z); parent.add(g); return g; };
    const skin = new THREE.MeshStandardMaterial({ color: SKIN[(player.id * 5 + player.num) % SKIN.length] || SKIN[0], roughness: 0.7 });
    const hair = new THREE.MeshStandardMaterial({ color: [0x1a1412, 0x3a2516, 0x0e0e10][player.num % 3], roughness: 0.9 });
    const scale = 1.32;
    this.turn.scale.setScalar(scale);
    this.hips = joint(this.turn, 0.9, 0);
    mesh(GEO.hips, kit.shorts, this.hips);
    this.chest = joint(this.hips, 0.08, 0);
    mesh(GEO.torso, kit.shirt, this.chest, 0.27);
    mesh(GEO.band, kit.band, this.chest, 0.27);
    this.neck = joint(this.chest, 0.56, 0);
    mesh(GEO.head, skin, this.neck, 0.18);
    mesh(GEO.hair, hair, this.neck, 0.195);
    const limb = (parent, y, z, a, b, aMat, bMat, split) => {
      const up = joint(parent, y, z), lo = joint(up, split, 0);
      mesh(a, aMat, up); mesh(b, bMat, lo);
      return [up, lo];
    };
    [this.legL, this.kneeL] = limb(this.hips, -0.02, -0.105, GEO.thigh, GEO.shin, kit.shorts, kit.shirt, -0.4);
    [this.legR, this.kneeR] = limb(this.hips, -0.02, 0.105, GEO.thigh, GEO.shin, kit.shorts, kit.shirt, -0.4);
    mesh(GEO.boot, kit.boot, this.kneeL); mesh(GEO.boot, kit.boot, this.kneeR);
    [this.armL, this.elbowL] = limb(this.chest, 0.44, -0.245, GEO.arm, GEO.fore, kit.shirt, skin, -0.29);
    [this.armR, this.elbowR] = limb(this.chest, 0.44, 0.245, GEO.arm, GEO.fore, kit.shirt, skin, -0.29);

    if (!ghostMat) {
      MARK[this.team] ||= markerShape(this.team);
      this.mark = new THREE.Mesh(MARK[this.team], kit.mark);
      this.mark.position.y = 0.02;
      this.mark.renderOrder = 3;
      this.root.add(this.mark);
      this.halo = new THREE.Mesh(new THREE.RingGeometry(0.86, 0.95, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
      this.halo.position.y = 0.022;
      this.halo.renderOrder = 3;
      this.root.add(this.halo);
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: numberTexture(player.num, TEAMS[this.team].css), transparent: true, opacity: 0, depthTest: false }));
      this.tag.position.y = 2.85;
      this.tag.scale.setScalar(0.8);
      this.tag.renderOrder = 20;
      this.root.add(this.tag);
    }
    this.pose = Object.fromEntries(POSE_KEYS.map((k) => [k, 0]));
    this.pose.y = 0.9;
    this.phase = player.num * 1.7;
    this.action = 'idle';
    this.actionT = 0;
    this.x = player.x; this.z = player.z;
    this.heading = player.heading || 0;
    this.speed = 0;
    this.haloK = 0;
    this.tagK = 0;
  }

  /** p: frame player. dt: seconds of match time shown. real: wall-clock seconds. */
  update(p, dt, real, { tag = 0, halo = 0, now = 0, snap = false } = {}) {
    const dx = p.x - this.x, dz = p.z - this.z;
    this.x = p.x; this.z = p.z;
    const sp = Math.hypot(p.vx || 0, p.vz || 0);
    this.speed = snap ? sp : damp(this.speed, sp, 14, dt || real);
    this.phase += Math.min(0.5, Math.hypot(dx, dz)) * 2.7;
    if (p.action !== this.action) { this.action = p.action; this.actionT = 0; } else this.actionT += dt || (p.action === 'celebrate' ? real : 0);
    this.heading = snap ? p.heading : lerpAngle(this.heading, p.heading || 0, 1 - Math.exp(-16 * (dt || real)));
    this.root.position.set(p.x, 0, p.z);
    this.turn.rotation.y = -this.heading;
    this.setPose(this.target(now), snap ? 1 : 1 - Math.exp(-22 * (dt || real)));
    if (this.ghost) return;
    this.haloK = damp(this.haloK, halo, 14, real);
    this.halo.material.opacity = this.haloK * (0.7 + 0.25 * Math.sin(now * 5));
    this.halo.scale.setScalar(1.35 - 0.35 * this.haloK + 0.03 * Math.sin(now * 5));
    this.tagK = damp(this.tagK, tag, 12, real);
    this.tag.material.opacity = this.tagK;
    this.tag.visible = this.tagK > 0.02;
  }

  target(now) {
    const k = clamp(this.speed / 5, 0, 1.2), s = Math.sin(this.phase), c = Math.cos(this.phase), t = this.actionT;
    const br = Math.sin(now * 2.1 + this.phase) * 0.012;
    const still = 1 - Math.min(1, k * 3);
    const o = {
      y: 0.9 - 0.035 * still + br * still + Math.abs(c) * 0.05 * k, pitch: -0.1 * still - 0.24 * k, twist: s * 0.22 * k,
      hipL: s * 0.95 * k + 0.22 * still, hipR: -s * 0.95 * k + 0.16 * still,
      kneeL: -(0.32 * still + k * (0.35 + 0.95 * Math.max(0, -c))), kneeR: -(0.3 * still + k * (0.35 + 0.95 * Math.max(0, c))),
      shL: -s * 0.95 * k + 0.12, shR: s * 0.95 * k + 0.12, elL: 0.5 + 0.9 * k, elR: 0.5 + 0.9 * k, splay: 0.24, head: 0.1 + 0.12 * k,
    };
    if (this.action === 'kick' && t < 0.4) {
      const w = t < 0.07 ? -0.9 + (t / 0.07) * 2.4 : 1.5 * (1 - (t - 0.07) / 0.33);
      o.hipR = w; o.kneeR = -Math.max(0.1, 0.9 - t * 9); o.hipL = -0.18; o.kneeL = -0.3;
      o.pitch = 0.14; o.shL = 0.9; o.shR = -0.8; o.splay = 0.7; o.twist = -0.3;
    } else if (this.action === 'tackle') {
      Object.assign(o, { y: 0.27, pitch: 0.95, twist: 0.25, hipR: 0.62, kneeR: -0.05, hipL: 0.5, kneeL: -1.5, shL: -0.9, shR: 0.5, elL: 0.2, elR: 0.4, splay: 0.9, head: -0.6 });
    } else if (this.action === 'down') {
      Object.assign(o, { y: 0.2, pitch: 1.2 + 0.05 * Math.sin(now * 3), twist: 0.15, hipR: 0.35, kneeR: -0.15, hipL: 0.95, kneeL: -1.6, shL: -0.7, shR: -0.5, elL: 0.35, elR: 0.3, splay: 0.6, head: -0.75 });
    } else if (this.action === 'celebrate') {
      const j = Math.abs(Math.sin(now * 6 + this.phase));
      Object.assign(o, { y: 0.88 + j * 0.34, pitch: 0.05, twist: 0, hipL: 0.35 * j, hipR: -0.1 * j, kneeL: -0.9 * j, kneeR: -0.7 * j, shL: 2.75, shR: 2.75, elL: 0.25, elR: 0.25, splay: 0.4, head: -0.15 });
    }
    return o;
  }

  setPose(o, k) {
    const p = this.pose;
    for (const n of POSE_KEYS) p[n] += (o[n] - p[n]) * k;
    this.hips.position.y = p.y;
    this.hips.rotation.set(0, p.twist * 0.4, p.pitch);
    this.chest.rotation.y = -p.twist;
    this.neck.rotation.z = p.head;
    this.legL.rotation.z = p.hipL - p.pitch * 0.6; this.legR.rotation.z = p.hipR - p.pitch * 0.6;
    this.kneeL.rotation.z = p.kneeL; this.kneeR.rotation.z = p.kneeR;
    this.armL.rotation.set(p.splay, 0, p.shL); this.armR.rotation.set(-p.splay, 0, p.shR);
    this.elbowL.rotation.z = p.elL; this.elbowR.rotation.z = p.elR;
  }
}
