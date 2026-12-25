import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS } from './theme.js';

// Shared chunky look: stepped shading plus a black inverted-hull outline.
const ramp = new THREE.DataTexture(new Uint8Array([165, 215, 255]), 3, 1, THREE.RedFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
ramp.needsUpdate = true;

export const toonMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp });

const hulls = new Map();
export function hullMat(thick = 0.035) {
  if (!hulls.has(thick)) {
    const m = new THREE.MeshBasicMaterial({ color: COLORS.ink, side: THREE.BackSide });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position + normal * ${thick.toFixed(4)};`);
    };
    m.customProgramCacheKey = () => 'hull' + thick;
    hulls.set(thick, m);
  }
  return hulls.get(thick);
}

export function paint(geo, color, x = 0, y = 0, z = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

export function part(pieces, { outline = 0.035, shadow = true } = {}) {
  const geo = pieces.length > 1 ? mergeGeometries(pieces) : pieces[0];
  const mesh = new THREE.Mesh(geo, toonMat);
  mesh.castShadow = shadow;
  if (outline) mesh.add(new THREE.Mesh(geo, hullMat(outline)));
  return mesh;
}
