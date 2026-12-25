import * as THREE from 'three';

// A flat strip on the floor: runs, kick lines and the ball trail all use it.
const vert = /* glsl */ `
attribute float aAlong; attribute float aSide;
varying float vAlong; varying float vSide;
void main(){ vAlong=aAlong; vSide=aSide; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const frag = /* glsl */ `
uniform vec3 uColor; uniform float uOpacity,uTime,uFlow,uDash,uDuty,uBase,uChevron,uDraw,uSplit,uTrail,uTotal;
varying float vAlong; varying float vSide;
void main(){
  if(vAlong>uDraw) discard;
  float s=abs(vSide);
  float a=1.0-smoothstep(1.0-fwidth(vSide)*1.5-0.02,1.0,s);
  float phase=fract((vAlong+s*uChevron-uTime*uFlow)/uDash);
  float w=fwidth(vAlong)/uDash*1.2+0.01;
  float d=smoothstep(0.0,w,phase)*(1.0-smoothstep(uDuty,uDuty+w,phase));
  a*=mix(uBase,1.0,d);
  if(vAlong>uSplit) a*=0.28;
  if(uTrail>0.5){ float k=vAlong/max(uTotal,0.001); a*=k*k; }
  gl_FragColor=vec4(uColor,a*uOpacity);
  #include <colorspace_fragment>
}`;

export class Ribbon {
  constructor({ max = 260, width = 0.2, color = 0xffffff, opacity = 1, dash = 0.5, duty = 0.5, base = 0.25, chevron = 0, flow = 0.8, y = 0.03, order = 2, trail = false }) {
    this.max = max * 2; // room for split corners
    this.width = width;
    this.y = y;
    const g = (this.geo = new THREE.BufferGeometry());
    this.pos = new Float32Array(this.max * 6);
    this.along = new Float32Array(this.max * 2);
    const side = new Float32Array(this.max * 2);
    const idx = [];
    for (let i = 0; i < this.max; i++) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
      if (i < this.max - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlong', new THREE.BufferAttribute(this.along, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    const u = (v) => ({ value: v });
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: {
        uColor: u(new THREE.Color(color)), uOpacity: u(opacity), uTime: u(0), uFlow: u(flow), uDash: u(dash), uDuty: u(duty),
        uBase: u(base), uChevron: u(chevron), uDraw: u(1e6), uSplit: u(1e6), uTrail: u(trail ? 1 : 0), uTotal: u(1),
      },
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    this.total = 0;
  }

  set opacity(v) { this.mat.uniforms.uOpacity.value = v; }
  set draw(k) { this.mat.uniforms.uDraw.value = k >= 1 ? 1e6 : k * this.total; }
  set time(t) { this.mat.uniforms.uTime.value = t; }

  /** points: [{x,z,t?}]; anything after splitT is drawn faint. */
  set(points, splitT = Infinity) {
    const n = points ? points.length : 0;
    if (n < 2) { this.mesh.visible = false; this.total = 0; return; }
    const hw = this.width / 2;
    let v = 0, dist = 0, split = 1e6;
    const put = (x, z, nx, nz) => {
      if (v >= this.max) return;
      this.pos.set([x + nx * hw, this.y, z + nz * hw, x - nx * hw, this.y, z - nz * hw], v * 6);
      this.along[v * 2] = this.along[v * 2 + 1] = dist;
      v++;
    };
    let pnx = 0, pnz = 0, have = false, last = points[0];
    for (let i = 1; i < n; i++) {
      const p = points[i];
      const dx = p.x - last.x, dz = p.z - last.z, len = Math.hypot(dx, dz);
      if (len < 0.004) continue;
      const nx = -dz / len, nz = dx / len;
      if (!have) put(last.x, last.z, nx, nz);
      else {
        const dot = nx * pnx + nz * pnz;
        if (dot < 0.5) { put(last.x, last.z, pnx, pnz); put(last.x, last.z, nx, nz); }
        else { const m = 1 / (1 + dot); put(last.x, last.z, (nx + pnx) * m, (nz + pnz) * m); }
      }
      if (split === 1e6 && p.t !== undefined && p.t > splitT) split = dist;
      dist += len;
      pnx = nx; pnz = nz; have = true; last = p;
    }
    if (!have) { this.mesh.visible = false; this.total = 0; return; }
    put(last.x, last.z, pnx, pnz);
    this.total = dist;
    this.mat.uniforms.uSplit.value = split;
    this.mat.uniforms.uTotal.value = dist;
    this.geo.setDrawRange(0, (v - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAlong.needsUpdate = true;
    this.mesh.visible = true;
  }

  hide() { this.mesh.visible = false; this.total = 0; }
}
