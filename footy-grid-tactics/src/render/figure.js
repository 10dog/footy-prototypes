// A player piece: sleek jointed figure on a thin team-coloured base.
import * as THREE from 'three';
import { KIT, SKIN, HAIR } from './config.js';
import { damp, dampAngle, keys, clamp } from './anim.js';

const geo = {
  torso: new THREE.LatheGeometry([[0, 0], [0.098, 0.004], [0.112, 0.05], [0.128, 0.18], [0.146, 0.28], [0.12, 0.335], [0.05, 0.365], [0, 0.37]].map(p => new THREE.Vector2(...p)), 24).scale(1, 1, 0.72),
  hips: new THREE.SphereGeometry(0.115, 20, 12).scale(1, 0.72, 0.8),
  thigh: new THREE.CapsuleGeometry(0.056, 0.13, 4, 12).translate(0, -0.09, 0),
  shin: new THREE.CapsuleGeometry(0.041, 0.13, 4, 12).translate(0, -0.09, 0),
  boot: new THREE.CapsuleGeometry(0.042, 0.075, 4, 10).rotateX(Math.PI / 2).translate(0, -0.19, 0.035),
  sleeve: new THREE.CapsuleGeometry(0.044, 0.08, 4, 10).translate(0, -0.055, 0),
  fore: new THREE.CapsuleGeometry(0.032, 0.11, 4, 10).translate(0, -0.075, 0),
  hand: new THREE.SphereGeometry(0.036, 12, 8).translate(0, -0.165, 0),
  glove: new THREE.SphereGeometry(0.062, 14, 10).scale(1, 1.15, 0.8).translate(0, -0.175, 0),
  head: new THREE.SphereGeometry(0.1, 24, 18).scale(0.93, 1.08, 1),
  hair: new THREE.SphereGeometry(0.106, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.95, 1.06, 1.02),
  neck: new THREE.CylinderGeometry(0.04, 0.045, 0.07, 12),
  band: new THREE.CylinderGeometry(0.136, 0.13, 0.055, 24, 1, true).scale(1, 1, 0.74),
  base: new THREE.CylinderGeometry(0.25, 0.265, 0.035, 40),
  keeperBase: new THREE.CylinderGeometry(0.28, 0.295, 0.04, 6),
};
const HIP_Y = 0.475;
const std = (color, roughness = 0.55) => new THREE.MeshStandardMaterial({ color, roughness });

export class Figure {
  constructor(p) {
    this.id = p.id; this.team = p.team; this.keeper = p.keeper;
    const kit = KIT[p.team], i = p.id % SKIN.length;
    const shirt = std(p.keeper ? kit.keeper : kit.shirt), shorts = std(p.keeper ? '#1d2733' : kit.shorts);
    const skin = std(SKIN[i], 0.65), socks = std(p.keeper ? kit.keeper : kit.socks), dark = std('#18222b', 0.4), white = std('#f5fbff', 0.5);
    const mesh = (g, m, parent, x = 0, y = 0, z = 0) => {
      const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o;
    };
    const pivot = (parent, x, y, z = 0) => { const o = new THREE.Group(); o.position.set(x, y, z); parent.add(o); return o; };

    this.group = new THREE.Group(); this.group.scale.setScalar(1.1);
    this.base = mesh(p.keeper ? geo.keeperBase : geo.base, std(kit.base, 0.35), this.group, 0, 0.022);
    this.base.receiveShadow = true;
    this.body = pivot(this.group, 0, 0.04);                       // tips over for dives
    this.hip = pivot(this.body, 0, HIP_Y);
    mesh(geo.hips, shorts, this.hip);
    this.spine = pivot(this.hip, 0, 0.02);
    mesh(geo.torso, shirt, this.spine);
    if (p.keeper) mesh(geo.band, white, this.spine, 0, 0.19).castShadow = false;
    mesh(geo.neck, skin, this.spine, 0, 0.375);
    this.head = pivot(this.spine, 0, 0.475);
    mesh(geo.head, skin, this.head);
    mesh(geo.hair, std(HAIR[i], 0.8), this.head, 0, 0.012, -0.012).rotation.x = -0.32;

    const leg = s => {
      const hip = pivot(this.hip, s * 0.062, -0.02); mesh(geo.thigh, shorts, hip);
      const knee = pivot(hip, 0, -0.2); mesh(geo.shin, socks, knee); mesh(geo.boot, dark, knee);
      return { hip, knee };
    };
    const arm = s => {
      const sh = pivot(this.spine, s * 0.158, 0.295); mesh(geo.sleeve, shirt, sh);
      const el = pivot(sh, 0, -0.13); mesh(geo.fore, p.keeper ? shirt : skin, el); mesh(p.keeper ? geo.glove : geo.hand, p.keeper ? white : skin, el);
      return { sh, el };
    };
    this.legs = [leg(-1), leg(1)]; this.arms = [arm(-1), arm(1)];

    this.x = 0; this.z = 0; this.lastX = 0; this.lastZ = 0;
    this.heading = this.wantHeading = p.team ? -Math.PI / 2 : Math.PI / 2;
    this.speed = 0; this.phase = p.id * 1.3; this.time = p.id * 0.7;
    // one-shot pose channels, driven 0..1 by playback
    this.kickT = 0; this.tackleT = 0; this.stagger = 0; this.dive = 0; this.diveSide = 1; this.cheer = 0; this.slump = 0; this.trap = 0; this.locked = false;
  }

  setPos(x, z, snap = false) { this.x = x; this.z = z; if (snap) { this.lastX = x; this.lastZ = z; this.speed = 0; } }
  /** Turn towards a point (ignored mid-dive). */
  face(x, z) { if (this.locked) return; const dx = x - this.x, dz = z - this.z; if (dx * dx + dz * dz > 0.004) this.wantHeading = Math.atan2(dx, dz); }

  update(dt) {
    this.time += dt;
    const moved = Math.hypot(this.x - this.lastX, this.z - this.lastZ);
    this.lastX = this.x; this.lastZ = this.z;
    this.speed = damp(this.speed, clamp(moved / Math.max(dt, 1e-3), 0, 8), 14, dt);
    this.heading = dampAngle(this.heading, this.wantHeading, 13, dt);
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.heading;

    const run = clamp(this.speed / 4, 0, 1), idle = 1 - run;
    this.phase += dt * (3 + this.speed * 2.5) * (run > 0.03 ? 1 : 0);
    const s = Math.sin(this.phase), breathe = Math.sin(this.time * 2);
    const swing = [s, -s];
    const kick = keys(this.kickT, [[0, 0], [0.42, 1.05], [0.6, -1.25], [1, 0]]);
    const kickOn = keys(this.kickT, [[0, 0], [0.2, 1], [0.7, 1], [1, 0]]);
    const tk = keys(this.tackleT, [[0, 0], [0.5, 1], [0.7, 1], [1, 0]]);
    const ready = this.keeper ? idle : 0, ch = this.cheer;

    this.legs.forEach((l, i) => {
      const right = i === 1;
      l.hip.rotation.x = -swing[i] * 0.95 * run - ready * 0.35 + (right ? kick : -0.15 * kickOn) - (right ? 1.25 : -0.45) * tk;
      l.knee.rotation.x = run * (0.35 + Math.max(0, -Math.cos(this.phase + (right ? Math.PI : 0))) * 1.1) + ready * 0.6
        + (right ? Math.max(0, kick) * 0.9 : 0.25 * kickOn) + (right ? 0 : 0.9 * tk) - (right ? run * tk * 0.35 : 0);
      l.hip.rotation.z = (right ? 1 : -1) * (0.05 + ready * 0.14 + 0.08 * ch);
    });
    this.arms.forEach((a, i) => {
      const o = i ? 1 : -1;
      a.sh.rotation.x = swing[i] * 0.95 * run - ready * 0.5 - ch * (2.75 + 0.18 * Math.sin(this.time * 11 + i)) + this.slump * 0.1 - o * kick * 0.45 - tk * 0.3 - this.dive * 2.7;
      a.sh.rotation.z = o * (0.13 + 0.03 * breathe * idle + ready * 0.42 + ch * 0.32 + kickOn * 0.5 + tk * 0.75 + this.stagger * 0.9);
      a.el.rotation.x = -(run * 1.25 + idle * 0.25 + ready * 0.35) * (1 - ch) * (1 - this.dive);
    });
    const crouch = ready * 0.05 + tk * 0.13 + 0.02 * run * Math.abs(s) + this.trap * 0.03;
    this.hip.position.y = HIP_Y - crouch + ch * Math.abs(Math.sin(this.time * 7)) * 0.05;
    this.spine.rotation.x = run * 0.3 + ready * 0.2 + breathe * 0.012 * idle - Math.max(0, kick) * 0.12 + (kick < 0 ? -kick * 0.18 : 0) - tk * 0.5 + this.slump * 0.38 - this.stagger * 0.35;
    this.spine.rotation.y = s * 0.16 * run - kick * 0.22;
    this.spine.rotation.z = this.stagger * 0.35;
    this.head.rotation.x = -this.spine.rotation.x * 0.6 + this.slump * 0.5;
    this.body.rotation.z = -this.diveSide * this.dive * 1.15;
    this.body.position.x = this.diveSide * this.dive * 0.12;
  }
}
