import * as THREE from 'three';
import { CAMERA, COLORS, PITCH, clamp, damp } from './theme.js';

// Renderer, lights and the camera rig (fits the whole pitch, then leans in during play).
export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.far);
  scene.fog = new THREE.Fog(COLORS.far, 95, 150);

  scene.add(new THREE.HemisphereLight('#f4f3ea', '#8fa27c', 2.1));
  const sun = new THREE.DirectionalLight('#fff3da', 1.75);
  sun.position.set(-14, 34, -16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 26, bottom: -26, near: 5, far: 80 });
  sun.shadow.intensity = 0.5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 1, 260);
  const size = { w: 1, h: 1 };
  const base = { x: 0, z: 0, dist: 60 };
  let topDown = false;
  const targetTilt = () => (topDown ? CAMERA.topTilt : CAMERA.tilt);
  const cur = { x: 0, z: 0, dist: 90, yaw: CAMERA.yaw, tilt: CAMERA.tilt + 0.12 };
  const orbit = { yaw: 0, tilt: 0 };
  let focus = null;
  let shake = 0;
  const v = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  function place(x, z, dist, yaw, tilt) {
    const c = Math.cos(tilt) * dist;
    camera.position.set(x - Math.cos(yaw) * c, Math.sin(tilt) * dist, z - Math.sin(yaw) * c);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld();
  }

  // Solve distance and look-at so every corner and both goals sit inside the margins.
  function fit() {
    const wide = size.w / size.h > 1.55;
    const m = wide ? { t: 0.03, b: 0.025, s: 0.01 } : { t: 0.13, b: 0.24, s: 0.015 };
    const top = 1 - 2 * m.t, bot = -1 + 2 * m.b, side = 1 - 2 * m.s;
    const { halfL: L, halfW: W, goalDepth: D, goalH: H, goalHalf: G } = PITCH;
    const pts = [[-L, 0, W], [L, 0, W], [-L, 0, -W], [L, 0, -W], [-L - D, 0, G], [-L - D, 0, -G], [L + D, H, G], [L + D, H, -G]];
    const c = Math.cos(CAMERA.yaw), s = Math.sin(CAMERA.yaw);
    let x = 0, z = 0, dist = 60;
    const tilt = targetTilt();
    for (let i = 0; i < 80; i++) {
      place(x, z, dist, CAMERA.yaw, tilt);
      let lo = 9, hi = -9, l = 9, r = -9;
      for (const p of pts) {
        v.set(...p).project(camera);
        lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); l = Math.min(l, v.x); r = Math.max(r, v.x);
      }
      dist *= 1 + (Math.max((hi - lo) / (top - bot), (r - l) / (2 * side)) - 1) * 0.6;
      const up = ((lo + hi) / 2 - (top + bot) / 2) * dist * 0.3, across = ((l + r) / 2) * dist * 0.2;
      x += up * c - across * s; z += up * s + across * c;
    }
    base.x = x; base.z = z; base.dist = dist;
  }

  function resize() {
    size.w = innerWidth; size.h = innerHeight;
    renderer.setSize(size.w, size.h, false);
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
    fit();
  }
  addEventListener('resize', resize);
  resize();

  return {
    renderer, scene, camera, size, orbit,
    setFocus(f) { focus = f; },               // {x, z, zoom, weight} or null for the full pitch
    kick(amount) { shake = Math.min(1, shake + amount); },
    addOrbit(dx, dy) {
      orbit.yaw = clamp(orbit.yaw + dx, -CAMERA.orbitYaw, CAMERA.orbitYaw);
      orbit.tilt = clamp(orbit.tilt + dy, -CAMERA.orbitTilt, CAMERA.orbitTilt);
    },
    resetOrbit() { orbit.yaw = orbit.tilt = 0; },
    toggleView() { topDown = !topDown; orbit.yaw = orbit.tilt = 0; fit(); return topDown; },
    get topDown() { return topDown; },
    update(dt, t) {
      const w = focus ? focus.weight : 0;
      const k = focus ? focus.rate || 2.6 : 3.2;
      cur.x = damp(cur.x, base.x + (focus ? (focus.x - base.x) * w : 0), k, dt);
      cur.z = damp(cur.z, base.z + (focus ? (focus.z - base.z) * w : 0), k, dt);
      cur.dist = damp(cur.dist, base.dist * (focus ? focus.zoom : 1), k, dt);
      cur.yaw = damp(cur.yaw, CAMERA.yaw + orbit.yaw, 9, dt);
      cur.tilt = damp(cur.tilt, targetTilt() + orbit.tilt, 7, dt);
      place(cur.x, cur.z, cur.dist, cur.yaw, cur.tilt);
      if (shake > 0.001) {
        const a = shake * shake * 0.5;
        camera.position.y += Math.sin(t * 71) * a;
        camera.position.z += Math.sin(t * 57 + 1) * a;
        camera.updateMatrixWorld();
        shake = damp(shake, 0, 6, dt);
      }
    },
    project(x, y, z) {
      v.set(x, y, z).project(camera);
      return { x: (v.x * 0.5 + 0.5) * size.w, y: (0.5 - v.y * 0.5) * size.h };
    },
    ground(px, py, height = 0) {
      ray.setFromCamera({ x: (px / size.w) * 2 - 1, y: 1 - (py / size.h) * 2 }, camera);
      plane.constant = -height;
      const hit = ray.ray.intersectPlane(plane, v);
      return hit ? { x: hit.x, z: hit.z } : null;
    },
    render() { renderer.render(scene, camera); },
  };
}
