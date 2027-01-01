import { type MapDef, makeGrid, MAPS } from '../maps/maps';
import { flowField, trace } from '../pathing/flow';
import { roundCorners } from '../render/route';
import { $ } from './hud';

export interface Best { score: number; wave: number }

/** Plan view of a map with its route. */
function plan(m: MapDef): HTMLCanvasElement {
  const g = makeGrid(m), c = document.createElement('canvas'), s = 14, k = c.getContext('2d')!;
  c.width = g.w * s;
  c.height = g.h * s;
  const fill: Record<string, string> = { '.': '#4a4d52', '+': '#6b675e', '^': '#8d877c', '#': '#1d1f22', '~': '#7a2410', P: '#ff3f8e', C: '#3ef0ff' };
  m.rows.forEach((row, z) => [...row].forEach((ch, x) => { k.fillStyle = fill[ch]!; k.fillRect(x * s + 0.5, z * s + 0.5, s - 1, s - 1); }));
  k.strokeStyle = '#3ef0ff';
  k.lineWidth = 4;
  k.lineJoin = 'round';
  for (const p of g.portals) {
    k.beginPath();
    for (const [x, z] of roundCorners(trace(flowField(g), p).map((v) => [(g.col(v) + 0.5) * s, (g.row(v) + 0.5) * s]))) k.lineTo(x, z);
    k.stroke();
  }
  return c;
}

export class Menu {
  private readonly scores = new Map<string, HTMLElement>();

  constructor(private readonly choose: (m: MapDef) => void) {
    for (const m of MAPS) {
      const b = document.createElement('button'), name = document.createElement('b'), score = document.createElement('span'), brief = document.createElement('span');
      b.dataset.map = m.id;
      b.setAttribute('role', 'radio');
      name.textContent = m.name;
      brief.textContent = m.brief;
      brief.className = 'brief';
      b.append(plan(m), name, score, brief);
      b.onclick = () => this.choose(m);
      this.scores.set(m.id, score);
      $('maps').append(b);
    }
  }

  show(selected: MapDef, best: (id: string) => Best | null): void {
    for (const b of $('maps').children) b.setAttribute('aria-checked', String((b as HTMLElement).dataset.map === selected.id));
    for (const [id, el] of this.scores) { const v = best(id); el.textContent = v ? `Best ${v.score.toLocaleString('en')}` : ''; }
  }
}
