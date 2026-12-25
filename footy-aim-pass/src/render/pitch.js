import * as THREE from 'three';
import { COLORS, PITCH, clamp } from './theme.js';
import { paint, part } from './toon.js';

const { halfL: L, halfW: W, goalHalf: G, goalH: H, goalDepth: D } = PITCH;

function noise(ctx, w, h, n, colors, rMin, rMax, alpha) {
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = alpha * (0.4 + rnd() * 0.6);
    ctx.fillStyle = colors[(rnd() * colors.length) | 0];
    const r = rMin + rnd() * (rMax - rMin);
    ctx.beginPath();
    ctx.ellipse(rnd() * w, rnd() * h, r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function turfTexture(maxAniso) {
  const S = 40, pad = 3;                      // px per metre, grass beyond the lines
  const c = document.createElement('canvas');
  c.width = (L + pad) * 2 * S; c.height = (W + pad) * 2 * S;
  const g = c.getContext('2d');
  const X = (x) => (x + L + pad) * S, Z = (z) => (z + W + pad) * S;
  g.fillStyle = COLORS.surround; g.fillRect(0, 0, c.width, c.height);
  const bands = 12, bw = (2 * L) / bands;
  for (let i = 0; i < bands; i++) {
    g.fillStyle = i % 2 ? COLORS.turfA : COLORS.turfB;
    g.fillRect(X(-L + i * bw), Z(-W - 1), bw * S + 1, (2 * W + 2) * S);
  }
  noise(g, c.width, c.height, 9000, ['#2f6e2f', '#63ad52', '#77b45a', '#39803a'], 1, 5, 0.16);
  // Sunday League wear: goalmouths and the centre spot.
  const wear = (x, z, rx, rz, a) => {
    g.save(); g.translate(X(x), Z(z)); g.scale(rx * S, rz * S);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(150,128,74,${a})`); gr.addColorStop(0.55, `rgba(140,132,76,${a * 0.5})`); gr.addColorStop(1, 'rgba(120,130,70,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
  };
  wear(-L + 1.2, 0, 3.4, 4, 0.75); wear(L - 1.2, 0, 3.4, 4, 0.75); wear(0, 0, 2.6, 2.2, 0.42);
  wear(-7, -9, 4, 2, 0.16); wear(9, 8, 4, 2.4, 0.16);

  g.strokeStyle = g.fillStyle = COLORS.line; g.lineWidth = 0.17 * S; g.globalAlpha = 0.93;
  const rect = (x0, z0, x1, z1) => g.strokeRect(X(x0), Z(z0), (x1 - x0) * S, (z1 - z0) * S);
  const spot = (x, z) => { g.beginPath(); g.arc(X(x), Z(z), 0.2 * S, 0, 7); g.fill(); };
  rect(-L, -W, L, W);
  g.beginPath(); g.moveTo(X(0), Z(-W)); g.lineTo(X(0), Z(W)); g.stroke();
  g.beginPath(); g.arc(X(0), Z(0), 4 * S, 0, 7); g.stroke(); spot(0, 0);
  for (const s of [-1, 1]) {
    rect(Math.min(s * L, s * (L - 6.5)), -7, Math.max(s * L, s * (L - 6.5)), 7);
    rect(Math.min(s * L, s * (L - 2.4)), -4.4, Math.max(s * L, s * (L - 2.4)), 4.4);
    spot(s * (L - 5), 0);
    g.beginPath();
    const a = Math.acos(1.5 / 2.6);
    g.arc(X(s * (L - 5)), Z(0), 2.6 * S, s > 0 ? Math.PI - a : -a, s > 0 ? Math.PI + a : a); g.stroke();
    for (const q of [-1, 1]) {
      g.beginPath();
      const from = s < 0 ? (q < 0 ? 0 : -Math.PI / 2) : (q < 0 ? Math.PI / 2 : Math.PI);
      g.arc(X(s * L), Z(q * W), 0.9 * S, from, from + Math.PI / 2); g.stroke();
    }
  }
  g.globalAlpha = 1;
  noise(g, c.width, c.height, 5000, ['#3f8a3c', '#4a9643'], 1, 3, 0.35);   // scuff the paint slightly
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
  return { t, w: (L + pad) * 2, h: (W + pad) * 2 };
}

// Longer, patchier grass around the pitch.
function roughTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = COLORS.surround; g.fillRect(0, 0, 512, 512);
  noise(g, 512, 512, 900, ['#2f6a2e', '#458540', '#356f31', '#5a8a45'], 3, 16, 0.2);
  noise(g, 512, 512, 1600, ['#27592a', '#5c9449'], 1, 3, 0.35);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(20, 20); t.anisotropy = 4;
  return t;
}

function buildNet(sign) {
  // Back, roof and sides as one bendable grid of line segments.
  const pts = [], seg = [];
  const panel = (nu, nv, f) => {
    const o = pts.length / 3;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) pts.push(...f(i / nu, j / nv));
    const id = (i, j) => o + i * (nv + 1) + j;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      if (i < nu) seg.push(id(i, j), id(i + 1, j));
      if (j < nv) seg.push(id(i, j), id(i, j + 1));
    }
  };
  const roof = D * 0.55;
  panel(24, 9, (u, v) => [sign * (L + D - (D - roof) * v), H * v, -G + 2 * G * u]);
  panel(24, 4, (u, v) => [sign * (L + roof * v), H, -G + 2 * G * u]);
  for (const s of [-1, 1]) panel(6, 9, (u, v) => [sign * (L + u * (D - (D - roof) * v)), H * v, s * G]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.setIndex(seg);
  const mesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#f4f4ee', transparent: true, opacity: 0.62 }));
  mesh.frustumCulled = false;
  return { mesh, rest: Float32Array.from(pts), hit: null, amp: 0, vel: 0 };
}

export function createPitch(scene, renderer) {
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ map: roughTexture() }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.03; outer.receiveShadow = true;
  scene.add(outer);
  const { t, w, h } = turfTexture(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const turf = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: t }));
  turf.rotation.x = -Math.PI / 2; turf.receiveShadow = true;
  scene.add(turf);

  // Slow cloud shadows keep the still planning phase alive.
  const cc = document.createElement('canvas'); cc.width = cc.height = 256;
  const cg = cc.getContext('2d');
  for (const [x, y, r] of [[60, 70, 58], [110, 90, 46], [190, 190, 60], [150, 210, 40], [220, 50, 34]]) {
    const gr = cg.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(10,30,20,.30)'); gr.addColorStop(1, 'rgba(10,30,20,0)');
    cg.fillStyle = gr; cg.fillRect(0, 0, 256, 256);
  }
  const cloudT = new THREE.CanvasTexture(cc); cloudT.wrapS = cloudT.wrapT = THREE.RepeatWrapping; cloudT.repeat.set(1.6, 1.6);
  const clouds = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshBasicMaterial({ map: cloudT, transparent: true, depthWrite: false, opacity: 0.6 }));
  clouds.rotation.x = -Math.PI / 2; clouds.position.y = 0.012; clouds.renderOrder = 1;
  scene.add(clouds);

  const nets = [];
  for (const s of [-1, 1]) {
    const r = 0.09;
    const post = new THREE.CylinderGeometry(r, r, H + r, 12);
    const bar = new THREE.CylinderGeometry(r, r, 2 * G + 2 * r, 12).rotateX(Math.PI / 2);
    scene.add(part([
      paint(post, '#fdfdf6', s * L, (H + r) / 2, -G - r), paint(post, '#fdfdf6', s * L, (H + r) / 2, G + r),
      paint(bar, '#fdfdf6', s * L, H + r, 0),
    ], { outline: 0.03 }));
    const net = buildNet(s); net.sign = s; nets.push(net); scene.add(net.mesh);
  }

  const flags = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pole = part([paint(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 6), '#f6f2e6', 0, 0.65, 0)], { outline: 0.025 });
    pole.position.set(sx * L, 0, sz * W);
    const f = part([paint(new THREE.BoxGeometry(0.62, 0.36, 0.03), sx < 0 ? COLORS.red : COLORS.yellow, 0.31, 0, 0)], { outline: 0.025 });
    f.position.y = 1.12; pole.add(f); flags.push(f); scene.add(pole);
  }

  return {
    hitNet(sign, y, z, power) {
      const n = nets[sign < 0 ? 0 : 1];
      n.hit = { y: clamp(y, 0.2, H), z: clamp(z, -G, G) }; n.vel = 4 + power * 0.5;
    },
    update(dt, time) {
      cloudT.offset.set(time * 0.006, time * 0.003);
      flags.forEach((f, i) => { f.rotation.y = 0.5 + Math.sin(time * 3.1 + i) * 0.35 + Math.sin(time * 7 + i * 2) * 0.08; });
      for (const n of nets) {
        if (!n.hit) continue;
        n.vel += (-90 * n.amp - 5.5 * n.vel) * dt; n.amp += n.vel * dt;
        const p = n.mesh.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const x = n.rest[i * 3], y = n.rest[i * 3 + 1], z = n.rest[i * 3 + 2];
          const depth = (Math.abs(x) - L) / D;
          const d2 = (y - n.hit.y) ** 2 + (z - n.hit.z) ** 2;
          p.setX(i, x + n.sign * n.amp * depth * Math.exp(-d2 / 1.6));
        }
        p.needsUpdate = true;
        if (Math.abs(n.amp) < 0.002 && Math.abs(n.vel) < 0.02) n.hit = null;
      }
    },
  };
}
