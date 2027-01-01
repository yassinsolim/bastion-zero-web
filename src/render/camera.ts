import * as THREE from 'three';
import { clamp } from '../core/math';

const PITCH_MIN = 0.45, PITCH_MAX = 1.45;

/** Orbit camera that glides to where it is told to go. */
export class Rig {
  readonly camera = new THREE.PerspectiveCamera(36, 1, 0.5, 400);
  private readonly now = { x: 0, z: 0, yaw: 0.3, pitch: 0.95, dist: 24 };
  private readonly goal = { ...this.now };
  private home = { ...this.now };
  private bounds = { x: 10, z: 6 };
  private shakeLeft = 0;
  private shakeSize = 0;
  /** Slow turn behind the menu. */
  drift = false;

  /** Frames a board so that it clears the HUD bars (given as shares of the view height). */
  frame(w: number, h: number, top: number, bottom: number, jump: boolean): void {
    this.bounds = { x: w / 2, z: h / 2 };
    const tall = this.camera.aspect < 0.9, g = this.home;
    Object.assign(g, { x: 0, z: 0, yaw: tall ? Math.PI / 2 : 0.16, pitch: tall ? 1.1 : 0.95 });
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector3(x! * (w / 2 + 0.4), 0, z! * (h / 2 + 0.4))), v = new THREE.Vector3();
    const keep = { ...this.now };
    const limits = (): { side: number; up: number; down: number } => {
      const r = { side: 0, up: -9, down: 9 };
      Object.assign(this.now, g);
      this.place();
      for (const c of corners) { v.copy(c).project(this.camera); r.side = Math.max(r.side, Math.abs(v.x)); r.up = Math.max(r.up, v.y); r.down = Math.min(r.down, v.y); }
      return r;
    };
    const room = 2 - 2 * (top + bottom);
    let lo = 4, hi = 120;
    for (let i = 0; i < 24; i++) { g.dist = (lo + hi) / 2; const r = limits(); if (r.side > 0.97 || r.up - r.down > room) lo = g.dist; else hi = g.dist; }
    // Slide the board to the middle of the space that is left.
    for (let i = 0; i < 6; i++) {
      const r = limits(), off = ((r.up + r.down) / 2 - (bottom - top)) * g.dist * Math.tan((this.camera.fov * Math.PI) / 360) / Math.sin(g.pitch);
      g.x -= Math.sin(g.yaw) * off;
      g.z -= Math.cos(g.yaw) * off;
    }
    Object.assign(this.now, jump ? g : keep);
    Object.assign(this.goal, g);
  }

  reset(): void { Object.assign(this.goal, this.home); }
  orbit(dx: number, dy: number): void { this.goal.yaw -= dx * 0.006; this.goal.pitch = clamp(this.goal.pitch + dy * 0.005, PITCH_MIN, PITCH_MAX); }
  zoom(f: number): void { this.goal.dist = clamp(this.goal.dist * f, 5, this.home.dist * 1.5); }
  /** Moves across the board; x is to the right and y away from the viewer, in world units. */
  pan(x: number, y: number): void {
    const s = Math.sin(this.goal.yaw), c = Math.cos(this.goal.yaw);
    this.goal.x = clamp(this.goal.x + x * c - y * s, -this.bounds.x, this.bounds.x);
    this.goal.z = clamp(this.goal.z - x * s - y * c, -this.bounds.z - 2, this.bounds.z + 4);
  }
  /** World units per pixel at the point looked at. */
  scale(height: number): number { return (2 * this.now.dist * Math.tan((this.camera.fov * Math.PI) / 360)) / height; }
  get distance(): number { return this.now.dist; }

  shake(size: number, time: number): void { this.shakeSize = Math.max(this.shakeLeft > 0 ? this.shakeSize : 0, size); this.shakeLeft = Math.max(this.shakeLeft, time); }

  update(dt: number): void {
    if (this.drift) this.goal.yaw += dt * 0.04;
    const k = 1 - Math.exp(-dt * 11);
    for (const a of ['x', 'z', 'yaw', 'pitch', 'dist'] as const) this.now[a] += (this.goal[a] - this.now[a]) * k;
    this.place();
    if (this.shakeLeft > 0) {
      this.shakeLeft -= dt;
      const s = this.shakeSize * Math.min(1, this.shakeLeft * 2.5);
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.camera.updateMatrixWorld();
    }
  }

  private place(): void {
    const n = this.now, r = Math.cos(n.pitch) * n.dist;
    this.camera.position.set(n.x + Math.sin(n.yaw) * r, Math.sin(n.pitch) * n.dist, n.z + Math.cos(n.yaw) * r);
    this.camera.lookAt(n.x, 0, n.z);
    this.camera.updateMatrixWorld();
  }
}
