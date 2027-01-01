import { ENEMIES } from '../enemies/specs';
import { CAMPAIGN, composeWave } from '../enemies/waves';
import { ACCENT } from '../render/turretModels';
import { type Game, LIVES, type Refused, STRIKE_COOLDOWN, type Tower } from '../sim/game';
import { KINDS, type Mode, MODES, sellValue, type TierSpec, type TurretKind, TURRETS } from '../turrets/specs';
import { ICONS } from './icons';

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;
const num = (v: number): string => Math.round(v).toLocaleString('en');

export const REFUSED: Record<Refused, string> = {
  sealed: 'Path blocked: that would seal off the core',
  trapped: 'Path blocked: that would trap an enemy',
  enemy: 'An enemy is in the way',
  terrain: 'You cannot build there',
  occupied: 'There is already a turret there',
  credits: 'Not enough credits',
};

export interface Orders {
  pick(kind: TurretKind): void;
  strike(): void;
  send(): void;
  speed(v: number): void;
  sound(): void;
  menu(): void;
  again(): void;
  endless(): void;
  upgrade(): void;
  sell(): void;
  mode(m: Mode): void;
  close(): void;
}

/** What one tier does, as label and value pairs; `next` adds what the upgrade would bring. */
function statRows(kind: TurretKind, now: TierSpec, next: TierSpec | undefined): [string, string, string | null][] {
  const row = (label: string, f: (t: TierSpec) => string): [string, string, string | null] => [label, f(now), next && f(next) !== f(now) ? f(next) : null];
  const out = [row(kind === 'laser' ? 'Damage/s' : 'Damage', (t) => (kind === 'laser' ? `${t.damage}–${t.damage * 3}` : `${t.damage}`))];
  if (now.rate) out.push(row('Shots/s', (t) => `${t.rate}`));
  out.push(row('Range', (t) => `${t.range}`));
  if (now.chain) out.push(row('Jumps to', (t) => `${t.chain} enemies`));
  if (now.slow) out.push(row('Slows by', (t) => `${Math.round(t.slow! * 100)}%`));
  if (now.splash) out.push(row('Blast', (t) => `${t.splash}`));
  return out;
}

/** Writes text only when it changed, which keeps layout work off the frame. */
function put(el: HTMLElement, text: string): void { if (el.textContent !== text) el.textContent = text; }

export class Hud {
  private readonly cards = new Map<TurretKind, HTMLButtonElement>();
  private readonly rows = new Map<string, { li: HTMLLIElement; value: HTMLElement; bar: HTMLElement }>();
  private toastLeft = 0;
  private alarm = 0;
  private inspected = '';
  private clock = 0;
  private readonly floats: { el: HTMLSpanElement; x: number; y: number; z: number; age: number }[] = [];
  private readonly mark = document.createElement('span');

  constructor(on: Orders) {
    KINDS.forEach((kind, i) => {
      const s = TURRETS[kind], b = document.createElement('button');
      b.dataset.kind = kind;
      b.style.setProperty('--c', css(ACCENT[kind]));
      b.setAttribute('aria-label', `${s.name}, ${s.tiers[0].cost} credits`);
      b.innerHTML = `<svg viewBox="0 0 32 32">${ICONS[kind]}</svg><span class="name">${s.short}</span><span class="cost">${s.tiers[0].cost}</span><kbd>${i + 1}</kbd>`;
      b.onclick = () => on.pick(kind);
      this.cards.set(kind, b);
      $('cards').append(b);
    });
    for (const m of MODES) {
      const b = document.createElement('button');
      b.dataset.mode = m;
      b.setAttribute('role', 'radio');
      b.textContent = m[0]!.toUpperCase() + m.slice(1);
      b.onclick = () => on.mode(m);
      $('i-modes').append(b);
    }
    for (const k of [...KINDS, 'strike'] as const) {
      const li = document.createElement('li'), name = document.createElement('div'), value = document.createElement('div'), bar = document.createElement('i');
      name.textContent = k === 'strike' ? 'Ion Strike' : TURRETS[k].short;
      li.style.setProperty('--c', k === 'strike' ? '#7fe9ff' : css(ACCENT[k]));
      li.append(name, value, bar);
      $('h-damage').append(li);
      this.rows.set(k, { li, value, bar });
    }
    for (const b of document.querySelectorAll<HTMLButtonElement>('#speeds button')) b.onclick = () => on.speed(+b.dataset.speed!);
    $('send').onclick = () => on.send();
    $('strike').onclick = () => on.strike();
    $('b-sound').onclick = () => on.sound();
    $('b-menu').onclick = $('o-menu').onclick = () => on.menu();
    $('o-again').onclick = () => on.again();
    $('o-endless').onclick = () => on.endless();
    $('i-upgrade').onclick = () => on.upgrade();
    $('i-sell').onclick = () => on.sell();
    $('i-close').onclick = () => on.close();
    this.mark.className = 'mark';
    this.mark.hidden = true;
    $('labels').append(this.mark);
  }

  toast(text: string): void { put($('toast'), text); this.toastLeft = 1.8; }
  hit(toll: number): void { this.alarm = Math.min(0.9, this.alarm + 0.2 + toll * 0.07); }

  /** A small note beside the tile under the pointer. */
  note(at: { x: number; y: number } | null, text: string, bad: boolean): void {
    this.mark.hidden = !at || !text;
    if (this.mark.hidden) return;
    put(this.mark, text);
    this.mark.classList.toggle('bad', bad);
    this.mark.style.transform = `translate(${Math.min(at!.x, innerWidth - 170).toFixed(0)}px, ${at!.y.toFixed(0)}px) translate(18px, -44px)`;
  }

  /** Floating credits over a kill. */
  reward(amount: number, x: number, y: number, z: number): void {
    if (this.floats.length >= 24) return;
    const el = document.createElement('span');
    el.textContent = `+${amount}`;
    if (amount > 50) el.style.fontSize = '30px';
    $('labels').append(el);
    this.floats.push({ el, x, y, z, age: 0 });
  }

  clear(): void {
    for (const f of this.floats.splice(0)) f.el.remove();
    this.toastLeft = 0;
    this.alarm = 0;
    put($('toast'), '');
  }

  setSpeed(v: number): void { for (const b of document.querySelectorAll<HTMLElement>('#speeds button')) b.setAttribute('aria-checked', String(+b.dataset.speed! === v)); }

  update(game: Game, dt: number, tool: TurretKind | 'strike' | null, selected: Tower | null, project: (x: number, y: number, z: number) => { x: number; y: number }): void {
    for (const f of this.floats) {
      f.age += dt;
      const p = project(f.x, f.y + f.age * 0.7, f.z);
      f.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
      f.el.style.opacity = String(Math.min(1, (0.8 - f.age) * 4));
      if (f.age > 0.8) f.el.remove();
    }
    for (let i = this.floats.length; i--;) if (this.floats[i]!.age > 0.8) this.floats.splice(i, 1);
    if (this.toastLeft > 0 && (this.toastLeft -= dt) <= 0) put($('toast'), '');
    this.alarm = Math.max(0, this.alarm - dt * 1.4);
    $('alarm').style.opacity = this.alarm.toFixed(2);

    put($('h-credits'), num(game.credits));
    put($('h-lives'), String(game.lives));
    $('h-lives').classList.toggle('low', game.lives <= LIVES * 0.35);
    for (const [kind, b] of this.cards) {
      b.classList.toggle('poor', game.credits < TURRETS[kind].tiers[0].cost);
      b.setAttribute('aria-pressed', String(tool === kind));
    }
    const ready = game.strikeCool === 0 && game.phase === 'play', strike = $<HTMLButtonElement>('strike');
    strike.disabled = !ready;
    strike.setAttribute('aria-pressed', String(tool === 'strike'));
    put($('h-strike'), game.strikeCool > 0 ? `${Math.ceil(game.strikeCool)} s` : 'Ready');
    $('h-cool').style.transform = `scaleX(${(1 - game.strikeCool / STRIKE_COOLDOWN).toFixed(3)})`;
    this.inspect(game, selected);

    // The rest need not change 60 times a second.
    this.clock += dt;
    if (this.clock < 0.1) return;
    this.clock = 0;
    put($('h-score'), num(game.score));
    put($('h-kills'), num(game.kills));
    put($('h-wave'), game.endless ? `Wave ${game.wave}, endless` : `Wave ${game.wave}/${CAMPAIGN}`);
    const left = game.enemies.length + game.waves.reduce((s, w) => s + w.queue.length, 0);
    put($('h-left'), left ? `${left} left` : game.wave ? 'Clear' : '');
    $('h-progress').style.width = `${(game.progress * 100).toFixed(1)}%`;
    const send = $<HTMLButtonElement>('send'), last = !game.endless && game.wave >= CAMPAIGN;
    send.disabled = !game.canSend;
    put($('h-send'), last ? 'Last wave' : game.phase === 'build' ? 'Start wave 1' : game.countdown === null ? `Wave ${game.wave} arriving` : `Send wave ${game.wave + 1} now, +${game.earlyBonus}`);
    put($('h-next'), last ? '' : `${game.countdown !== null ? `In ${Math.ceil(game.countdown)} s: ` : 'Next: '}${composeWave(game.wave + 1).map((g) => `${g.count} ${ENEMIES[g.kind].name.split(' ').at(-1)}${g.count > 1 ? 's' : ''}`).join(', ')}`);

    const bosses = game.enemies.filter((e) => e.kind === 'boss');
    $('boss').hidden = !bosses.length;
    if (bosses.length) {
      const hp = bosses.reduce((s, e) => s + e.hp, 0), max = bosses.reduce((s, e) => s + e.maxHp, 0);
      put($('h-boss'), bosses.length > 1 ? `${bosses.length} Juggernauts` : 'Juggernaut');
      put($('h-boss-hp'), `${num(hp)} / ${num(max)}`);
      $('h-boss-bar').style.width = `${(hp / max) * 100}%`;
    }

    const total = Object.values(game.dealt).reduce((a, b) => a + b, 0), most = Math.max(...Object.values(game.dealt), 1);
    $('damage').hidden = total === 0;
    put($('h-dps'), `${num(Object.values(game.dps).reduce((a, b) => a + b, 0))} per second`);
    for (const [k, r] of this.rows) {
      const v = game.dealt[k as TurretKind];
      r.li.hidden = v === 0;
      put(r.value, num(v));
      r.bar.style.width = `${(v / most) * 100}%`;
    }
  }

  private inspect(game: Game, t: Tower | null): void {
    $('inspect').hidden = !t;
    if (!t) { this.inspected = ''; return; }
    const cost = game.upgradeCost(t), up = $<HTMLButtonElement>('i-upgrade');
    up.disabled = cost === null || cost > game.credits;
    const key = `${t.id} ${t.tier} ${t.mode} ${t.kills} ${Math.round(t.damage)}`;
    if (key === this.inspected) return;
    this.inspected = key;
    const s = TURRETS[t.kind], tiers: readonly TierSpec[] = s.tiers;
    put($('i-name'), s.name);
    put($('i-tier'), `Tier ${t.tier} of 3${t.ledge ? ', on a ledge: +20% range' : ''}`);
    $('i-stats').replaceChildren(...[...statRows(t.kind, tiers[t.tier - 1]!, tiers[t.tier]), ['Kills', num(t.kills), null], ['Dealt', num(t.damage), null]].flatMap(([label, now, next]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = label as string;
      dd.textContent = now as string;
      if (next) { const em = document.createElement('em'); em.textContent = ` → ${next}`; dd.append(em); }
      return [dt, dd];
    }));
    $('i-modes').hidden = t.kind === 'cryo';
    for (const b of $('i-modes').children) b.setAttribute('aria-checked', String((b as HTMLElement).dataset.mode === t.mode));
    put(up.firstElementChild as HTMLElement, cost === null ? 'Fully upgraded' : `Upgrade for ${cost}`);
    put($('i-sell').firstElementChild as HTMLElement, `Sell for ${sellValue(t.spent)}`);
  }

  over(game: Game, best: boolean): void {
    const won = game.phase === 'won';
    put($('o-title'), won ? 'The core holds' : 'The core is lost');
    put($('o-text'), won ? `All ${CAMPAIGN} waves beaten on ${game.map.name}.` : `${game.map.name} fell in wave ${game.wave}.`);
    const top = KINDS.reduce((a, b) => (game.dealt[a] > game.dealt[b] ? a : b));
    $('o-stats').replaceChildren(...[['Score', num(game.score) + (best ? ', your best' : '')], ['Kills', num(game.kills)], ['Core left', String(game.lives)], ['Most damage', game.dealt[top] ? TURRETS[top].name : 'None']].flatMap(([k, v]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = k!;
      dd.textContent = v!;
      return [dt, dd];
    }));
    $('o-endless').hidden = !won;
    $('over').hidden = false;
  }
}
