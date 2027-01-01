import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export interface Look { color: number; metal?: number; rough?: number; glow?: number }
/** Legs: `amp` units of stride at the foot, none at `top`. */
export interface Swing { amp: number; phase: number; top: number }

const tint = new THREE.Color();

/** Assembles one mesh out of many shapes; colour, metal, roughness and glow are kept per vertex so it needs one material. */
export class Kit {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly at = new THREE.Matrix4();

  add(shape: THREE.BufferGeometry, look: Look, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], swing?: Swing): this {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.deleteAttribute('uv');
    this.at.makeRotationFromEuler(new THREE.Euler(...rot)).setPosition(...pos);
    g.applyMatrix4(this.at);
    const n = g.attributes.position!.count, y = g.attributes.position!;
    const color = new Float32Array(n * 3), surf = new Float32Array(n * 3), legs = new Float32Array(n * 2);
    tint.set(look.color);
    for (let i = 0; i < n; i++) {
      tint.toArray(color, i * 3);
      surf.set([look.metal ?? 0.35, look.rough ?? 0.5, look.glow ?? 0], i * 3);
      if (swing) legs.set([swing.amp * Math.max(0, 1 - y.getY(i) / swing.top), swing.phase], i * 2);
    }
    g.setAttribute('aTint', new THREE.BufferAttribute(color, 3));
    g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 3));
    g.setAttribute('aSwing', new THREE.BufferAttribute(legs, 2));
    this.parts.push(g);
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    return g;
  }
}

/** Faceted cylinder: `bottom` and `top` radii, standing on y = 0. */
export function prism(sides: number, bottom: number, top: number, height: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(top, bottom, height, sides).toNonIndexed();
  g.translate(0, height / 2, 0);
  g.rotateY(Math.PI / sides);
  g.computeVertexNormals();
  return g;
}
export const tube = (radius: number, length: number, sides = 10): THREE.BufferGeometry => new THREE.CylinderGeometry(radius, radius, length, sides).rotateX(Math.PI / 2);
export const box = (w: number, h: number, d: number, bevel = 0.02): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, 1, Math.min(bevel, w / 2.01, h / 2.01, d / 2.01));
export const ring = (radius: number, thick: number, sides = 24): THREE.BufferGeometry => new THREE.TorusGeometry(radius, thick, 6, sides);
export function gem(radius: number, sx = 1, sy = 1, sz = 1, detail = 0): THREE.BufferGeometry {
  const g = (detail ? new THREE.IcosahedronGeometry(radius, detail - 1) : new THREE.OctahedronGeometry(radius)).scale(sx, sy, sz);
  g.computeVertexNormals();
  return g;
}

/**
 * The one lit material for everything built with Kit. Per instance, `iState` holds
 * walk phase, cold, white flash and phase shift.
 */
export function kitMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial();
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aTint; attribute vec3 aSurf; attribute vec2 aSwing; attribute vec4 iState;
        varying vec3 vTint; varying vec3 vSurf; varying vec3 vState;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTint = aTint; vSurf = aSurf; vState = iState.yzw;
        transformed.z += aSwing.x * sin(iState.x + aSwing.y);
        transformed.y += abs(aSwing.x) * .8 * max(0., cos(iState.x + aSwing.y));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying vec3 vSurf; varying vec3 vState;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vTint, vec3(.2,.5,.85), vState.x * .7);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vSurf.y, .18, vState.x * .7);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.x * (1. - vState.x);')
      .replace('#include <emissivemap_fragment>', `
        float rim = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.);
        totalEmissiveRadiance += vTint * vSurf.z * (1. - vState.x * .5)
          + vec3(.05,.22,.4) * vState.x * (.15 + rim * 1.1)
          + vec3(1.,.9,.8) * vState.y
          + vec3(.55,.15,1.) * vState.z * (.5 + rim * 4.);`);
  };
  return m;
}

/** One instanced mesh that is refilled every frame. */
export class Batch {
  readonly mesh: THREE.InstancedMesh;
  private readonly state: THREE.InstancedBufferAttribute;
  private n = 0;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, private readonly capacity: number, shadow = true) {
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('iState', this.state);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  begin(): void { this.n = 0; }

  push(m: THREE.Matrix4, walk = 0, cold = 0, flash = 0, phase = 0): void {
    if (this.n >= this.capacity) return;
    m.toArray(this.mesh.instanceMatrix.array, this.n * 16);
    this.state.setXYZW(this.n++, walk, cold, flash, phase);
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    upload(this.mesh.instanceMatrix, this.n);
    upload(this.state, this.n);
  }

  dispose(): void { this.mesh.geometry.dispose(); this.mesh.dispose(); }
}

/** Sends only the first `n` items of an attribute to the GPU. */
export function upload(a: THREE.InstancedBufferAttribute, n: number): void {
  a.clearUpdateRanges();
  a.addUpdateRange(0, n * a.itemSize);
  a.needsUpdate = true;
}
