import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** Scene in HDR with multisampling, then bloom, then tone mapping. */
export class Post {
  private readonly composer: EffectComposer;
  private readonly bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.5, 0.95);

  constructor(private readonly renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, samples: number) {
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples }));
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  set bloomOn(v: boolean) { this.bloom.enabled = v; }

  resize(w: number, h: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    // Half-resolution bloom looks the same and costs a quarter.
    this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
  }

  render(dt: number): void { this.composer.render(dt); }
}

/** Lowers render cost when frames run long, and tries again after a steady spell. */
export class Governor {
  /** 0 is full quality. */
  level = 0;
  fps = 60;
  private avg = 1 / 60;
  private hold = 2;
  private good = 0;
  private retries = 2;

  constructor(readonly levels: number) {}

  /** Loading stalls say nothing about render cost; start measuring afresh. */
  settle(): void { this.avg = 1 / 60; this.hold = 1.5; this.good = 0; }

  /** Returns true when the level changed. */
  tick(dt: number): boolean {
    // A lone hitch is not a slow GPU, so one frame can only move the average so far.
    this.avg += (Math.min(dt, 0.1) - this.avg) * 0.05;
    this.fps = 1 / this.avg;
    this.hold -= dt;
    if (this.hold > 0) return false;
    if (this.avg > 1 / 50 && this.level < this.levels - 1) { this.level++; this.hold = 1.5; this.good = 0; return true; }
    this.good = this.avg < 1 / 57 ? this.good + dt : 0;
    if (this.good > 15 && this.level > 0 && this.retries > 0) { this.retries--; this.level--; this.hold = 3; this.good = 0; return true; }
    return false;
  }
}
