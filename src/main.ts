import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import './style.css';
import { Sound } from './audio/audio';
import { mulberry } from './core/math';
import { mapById, type MapDef } from './maps/maps';
import { trace } from './pathing/flow';
import type { Placement } from './pathing/placement';
import { type Aim, View } from './render/view';
import { Game, STEP, type Tower } from './sim/game';
import { KINDS, MODES, type TurretKind, TURRETS } from './turrets/specs';
import { $, Hud, REFUSED } from './ui/hud';
import { type Best, Menu } from './ui/menu';

type Screen = 'menu' | 'play';

const store = {
  get<T>(key: string): T | null { try { return JSON.parse(localStorage.getItem(`bastion-zero.${key}`) ?? 'null') as T | null; } catch { return null; } },
  // Private windows may refuse storage; the game plays on without it.
  set(key: string, v: unknown): void { try { localStorage.setItem(`bastion-zero.${key}`, JSON.stringify(v)); } catch { /* not saved */ } },
};

const canvas = $<HTMLCanvasElement>('view');
const view = new View(canvas), sound = new Sound();
let screen: Screen = 'menu', map: MapDef = mapById(store.get<string>('map') ?? 'canyon');
let game = attract(map);
let speed = 1, resume = 1, lag = 0, last = performance.now(), overIn = 0;
let tool: TurretKind | 'strike' | null = null, selected: Tower | null = null;
let hover = { cell: -1, x: 0, z: 0 }, over = false;
let placement: { key: string; result: Placement; routes: number[][] | null; at: number } | null = null;
sound.muted = store.get<boolean>('muted') ?? false;

/** A battle that plays itself behind the menu. */
function attract(m: MapDef): Game {
  const g = new Game({ ...m, credits: 60000 }), random = mulberry(5);
  for (let tries = 0; g.towers.length < 34 && tries < 4000; tries++) {
    const cell = Math.floor(random() * g.grid.w * g.grid.h), near = g.routes.some((r) => r.some((c) => Math.hypot(g.grid.col(c) - g.grid.col(cell), g.grid.row(c) - g.grid.row(cell)) < 2.2));
    const t = near ? g.build(KINDS[g.towers.length % 6]!, cell) : null;
    if (t && typeof t !== 'string') for (let i = Math.floor(random() * 3); i > 0; i--) g.upgrade(t);
  }
  g.events.length = 0;
  for (let i = 0; i < 4; i++) { g.sendWave(); for (let k = 0; k < 400; k++) g.step(); }
  g.events.length = 0;
  return g;
}

function layout(jump: boolean): void {
  const w = innerWidth, h = innerHeight, narrow = w <= 860;
  const [top, bottom] = screen === 'menu' ? [0.1, 0.1] : narrow ? [170 / h, 90 / h] : [Math.min(0.17, 118 / h), Math.min(0.2, 112 / h)];
  view.resize(w, h, top, bottom, jump);
}

function show(next: Screen): void {
  screen = next;
  document.body.dataset.screen = next;
  $('over').hidden = true;
  tool = null;
  selected = null;
  hud.clear();
  lag = 0;
  overIn = 0;
  view.load(game);
  view.rig.drift = next === 'menu';
  layout(true);
  if (next === 'menu') menu.show(map, (id) => store.get<Best>(`best.${id}`));
  // Keyboard orders should not press whichever button was clicked last.
  (document.activeElement as HTMLElement | null)?.blur();
}

function start(): void {
  game = new Game(map, (Math.random() * 2 ** 32) >>> 0);
  setSpeed(1);
  show('play');
}

function setSpeed(v: number): void {
  if (v) resume = v;
  speed = v;
  hud.setSpeed(v);
}

function setTool(next: typeof tool): void {
  if (next === 'strike' && (game.strikeCool > 0 || game.phase !== 'play')) { sound.play('refuse'); hud.toast(game.phase === 'play' ? 'Ion Strike is recharging' : 'Ion Strike needs a wave to hit'); return; }
  tool = tool === next ? null : next;
  selected = null;
  placement = null;
  sound.play('click');
}

const menu = new Menu((m) => {
  map = m;
  store.set('map', m.id);
  game = attract(m);
  show('menu');
});
const hud = new Hud({
  pick: (k) => setTool(k),
  strike: () => setTool('strike'),
  send: () => { if (!game.sendWave()) sound.play('refuse'); },
  speed: setSpeed,
  sound: () => { sound.muted = !sound.muted; store.set('muted', sound.muted); $('b-sound').setAttribute('aria-pressed', String(!sound.muted)); },
  menu: () => { record(); game = attract(map); show('menu'); },
  again: start,
  endless: () => { game.continueEndless(); $('over').hidden = true; },
  upgrade: () => { if (selected && !game.upgrade(selected)) refuse(game.upgradeCost(selected) === null ? 'Already fully upgraded' : REFUSED.credits); },
  sell: () => { if (selected) { game.sell(selected); selected = null; } },
  mode: (m) => { if (selected) { game.setMode(selected, m); sound.play('click'); } },
  close: () => { selected = null; },
});
$('b-sound').setAttribute('aria-pressed', String(!sound.muted));
$('start').onclick = start;

function refuse(why: string): void { hud.toast(why); sound.play('refuse'); }

/** Keeps the best score of this map. Returns whether this game set it. */
function record(): boolean {
  const key = `best.${map.id}`, old = store.get<Best>(key);
  if (screen !== 'play' || !game.score || (old && old.score >= game.score)) return false;
  store.set(key, { score: game.score, wave: game.wave });
  return true;
}

// --- Pointing at the board ------------------------------------------------------------------

/** Carries out the order the pointer is set up for at the hovered spot. */
function act(): void {
  if (screen !== 'play' || game.over) return;
  const tower = game.towers.find((t) => t.cell === hover.cell);
  if (tool === 'strike') {
    if (game.callStrike(hover.x, hover.z)) tool = null;
  } else if (tower) {
    tool = null;
    selected = selected === tower ? null : tower;
    sound.play('click');
  } else if (tool) {
    const t = game.build(tool, hover.cell);
    if (typeof t === 'string') refuse(REFUSED[t]);
    placement = null;
  } else selected = null;
}

const fingers = new Map<number, { x: number; y: number }>();
let press: { button: number; x: number; y: number; moved: boolean; pinch: boolean } | null = null;

canvas.addEventListener('pointerdown', (e) => {
  sound.wake();
  canvas.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 1) press = { button: e.button, x: e.clientX, y: e.clientY, moved: false, pinch: false };
  else if (press) press.pinch = true;
});
canvas.addEventListener('pointermove', (e) => {
  over = true;
  const touch = e.pointerType === 'touch', p = fingers.get(e.pointerId);
  if (!touch) hover = view.pick(e.clientX, e.clientY);
  if (!p || !press) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6) return;
  press.moved = true;
  const unit = view.rig.scale(innerHeight);
  if (fingers.size === 2) {
    const other = [...fingers].find(([id]) => id !== e.pointerId)![1], before = Math.hypot(p.x - other.x, p.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    view.rig.zoom(before / Math.max(20, after));
    view.rig.orbit(dx * 0.5, 0);
  } else if (touch || press.button === 1) view.rig.pan(-dx * unit, dy * unit * 1.25);
  else if (press.button === 2) view.rig.orbit(dx, dy);
  p.x = e.clientX;
  p.y = e.clientY;
});
const lift = (e: PointerEvent): void => {
  const p = press;
  fingers.delete(e.pointerId);
  if (fingers.size) return;
  press = null;
  if (e.type === 'pointercancel' || !p || p.moved || p.pinch) return;
  if (p.button === 2) { tool = null; selected = null; return; }
  if (p.button !== 0) return;
  const spot = view.pick(e.clientX, e.clientY);
  // A finger cannot hover, so the first tap previews and a second tap on the same tile confirms.
  const preview = e.pointerType === 'touch' && tool !== null && spot.cell !== hover.cell && !game.towers.some((t) => t.cell === spot.cell);
  hover = spot;
  over = true;
  if (!preview) act();
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') over = false; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.rig.zoom(Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0014)); }, { passive: false });
addEventListener('contextmenu', (e) => e.preventDefault());

const held = new Set<string>();
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  sound.wake();
  if (screen !== 'play') return;
  const key = e.key.toLowerCase();
  held.add(key);
  if (key === ' ' || key.startsWith('arrow')) e.preventDefault();
  if (e.repeat) return;
  const n = '123456'.indexOf(key);
  if (key.length === 1 && n >= 0) setTool(KINDS[n]!);
  else if (key === 'q') setTool('strike');
  else if (key === 'escape') { tool = null; selected = null; } else if (key === ' ') setSpeed(speed ? 0 : resume);
  else if (key === 'n') $('send').click();
  else if (key === 'f') setSpeed((resume % 3) + 1);
  else if (key === 'm') $('b-sound').click();
  else if (key === 'r') view.rig.reset();
  else if (selected && key === 'u') $('i-upgrade').click();
  else if (selected && key === 'x') $('i-sell').click();
  else if (selected && key === 't') { game.setMode(selected, MODES[(MODES.indexOf(selected.mode) + 1) % MODES.length]!); sound.play('click'); }
});
addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
addEventListener('blur', () => held.clear());
addEventListener('pointerdown', () => sound.wake());
addEventListener('resize', () => layout(false));
// A tower defense left alone in a hidden tab should wait for its player.
document.addEventListener('visibilitychange', () => { last = performance.now(); view.governor.settle(); });

function aim(now: number): Aim {
  const kind = tool !== 'strike' && over ? tool : null, cell = kind ? hover.cell : -1;
  if (kind && cell >= 0) {
    const key = `${cell} ${game.towers.length}`;
    // Enemies move in and out of the way, so the answer is checked again ten times a second.
    if (!placement || placement.key !== key || now - placement.at > 100) {
      const result = game.check(cell);
      placement = { key, result, at: now, routes: result.ok && result.field !== game.field ? game.grid.portals.map((p) => trace(result.field, p)) : null };
    }
    const r = placement.result, cost = TURRETS[kind].tiers[0].cost, at = view.project(game.grid.x(cell), 0.5, game.grid.z(cell));
    const longer = r.ok ? game.grid.portals.reduce((s, p) => s + r.field.dist[p]! - game.field.dist[p]!, 0) / 10 : 0;
    const why = r.ok ? null : r.reason;
    hud.note(at, why === 'sealed' || why === 'trapped' ? 'PATH BLOCKED' : why === 'enemy' ? 'Enemy in the way' : why ? '' : cost > game.credits ? `${cost - Math.floor(game.credits)} credits short` : longer > 0 ? `Route +${longer.toFixed(0)}` : '', !r.ok || cost > game.credits);
  } else { placement = null; hud.note(null, '', false); }
  return {
    kind, cell, ok: placement?.result.ok ?? false, routes: placement?.routes ?? null, selected,
    strike: tool === 'strike' && over ? { x: hover.x, z: hover.z } : null,
  };
}

function tip(): string {
  if (tool === 'strike') return 'Click where the beam should land';
  if (tool) return `${TURRETS[tool].name}: ${TURRETS[tool].role}`;
  if (!selected && game.phase === 'build' && !game.towers.length) return 'Pick a turret, then click a tile beside the glowing route. Right-drag turns the view.';
  if (game.strikeCool === 0 && game.enemies.some((e) => e.kind === 'boss')) return 'Ion Strike is ready: press Q and drop it on the Juggernaut';
  return '';
}

function tick(now: number): void {
  requestAnimationFrame(tick);
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  const rate = screen === 'menu' ? 1 : speed;
  lag += dt * rate;
  let steps = 0;
  for (; lag >= STEP; lag -= STEP) { game.step(); steps++; }
  if (screen === 'menu') {
    if (game.canSend) game.sendWave();
    if (game.over || game.wave > 12) { game = attract(map); view.load(game); }
  } else {
    sound.hear(game, rate > 0);
    for (const e of game.events) {
      if (e.type === 'kill') hud.reward(e.reward, e.enemy.x, 0.8, e.enemy.z);
      if (e.type === 'leak') hud.hit(e.enemy.spec.toll);
      if (e.type === 'won' || e.type === 'lost') { overIn = 1.4; tool = null; selected = null; }
    }
    if (overIn > 0 && (overIn -= dt) <= 0) hud.over(game, record());
    const pan = dt * view.rig.distance * 0.7, is = (...k: string[]): number => (k.some((v) => held.has(v)) ? 1 : 0);
    view.rig.pan((is('d', 'arrowright') - is('a', 'arrowleft')) * pan, (is('w', 'arrowup') - is('s', 'arrowdown')) * pan);
  }
  const target = aim(now), t = tip();
  if ($('tip').textContent !== t) $('tip').textContent = t;
  document.body.dataset.tool = tool === 'strike' ? 'strike' : tool ? 'build' : '';
  view.frame(dt, steps * STEP, rate ? lag : 0, target);
  game.events.length = 0;
  if (screen === 'play') hud.update(game, dt, tool, selected, (x, y, z) => view.project(x, y, z));
  frames++;
}

let frames = 0;
show('menu');
requestAnimationFrame(tick);

/** Read-only view of the game for the browser tests. */
Object.defineProperty(window, 'bastion', {
  value: {
    snapshot: () => ({
      screen, speed, tool, map: game.map.id, phase: game.phase, wave: game.wave, lives: game.lives, credits: game.credits, kills: game.kills, score: game.score, time: game.time,
      strikeCool: game.strikeCool, enemies: game.enemies.length, countdown: game.countdown, routes: game.routes.map((r) => [...r]), fps: view.governor.fps, quality: view.governor.level, calls: view.calls, frames, sound: sound.level,
      towers: game.towers.map((t) => ({ kind: t.kind, tier: t.tier, mode: t.mode, col: game.grid.col(t.cell), row: game.grid.row(t.cell), kills: t.kills, damage: t.damage })),
      preview: placement && { cell: hover.cell, ok: placement.result.ok, reason: placement.result.ok ? null : placement.result.reason, routes: placement.routes },
      boss: game.enemies.filter((e) => e.kind === 'boss').map((e) => ({ x: e.x, z: e.z }))[0] ?? null,
      nearest: game.enemies.reduce<{ x: number; z: number; left: number } | null>((a, e) => (a && a.left <= e.remaining ? a : { x: e.x, z: e.z, left: e.remaining }), null),
    }),
    /** Screen position of the middle of a tile. */
    tile: (col: number, row: number) => { const c = game.grid.cell(col, row); return view.project(game.grid.x(c), game.grid.ledge(c) ? 0.5 : 0, game.grid.z(c)); },
    point: (x: number, z: number) => view.project(x, 0, z),
  },
});
