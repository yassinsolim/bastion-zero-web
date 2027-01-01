// Plays the built game in Chromium with a real mouse and keyboard.
//   npm run e2e                     dist/, software rendering (as in CI)
//   GPU=1 npm run e2e               the real graphics card: frame rate checked and a whole campaign played
//   URL=https://... npm run e2e     a deployed copy
// Screenshots go to SHOTS, or test-results/.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer, preview } from 'vite';

const gpu = process.env.GPU === '1', shots = process.env.SHOTS ?? 'test-results';
mkdirSync(shots, { recursive: true });
const server = process.env.URL ? null : await preview({ preview: { port: 4173, strictPort: true }, logLevel: 'error' });
const url = process.env.URL ?? 'http://localhost:4173/';
const size = gpu ? { width: 1600, height: 900 } : { width: 1280, height: 720 };
const browser = await chromium.launch({
  channel: 'chromium',
  args: gpu ? ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const problems = [];
let passed = 0, failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

async function open(options = {}) {
  const context = await browser.newContext({ viewport: size, ...options }), page = await context.newPage();
  page.setDefaultTimeout(gpu ? 20_000 : 120_000);
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|swiftshader|software webgl/i.test(m.text()))) problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
  page.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && new URL(r.url()).origin !== new URL(url).origin) problems.push(`outside request: ${r.url()}`); });
  await page.goto(url);
  await page.waitForFunction(() => window.bastion?.snapshot().frames > 5);
  return page;
}
const snap = (page) => page.evaluate(() => window.bastion.snapshot());
const until = (page, fn, arg, timeout = gpu ? 90_000 : 400_000) => page.waitForFunction(fn, arg, { timeout });
/** Takes a screenshot. That stalls the page itself, so frames around it are left out of the frame times. */
async function shot(page, name) {
  await page.evaluate(() => { if (window.pace) window.pace.skip = Infinity; });
  await page.screenshot({ path: `${shots}/${name}.png` });
  await page.evaluate(() => { if (window.pace) window.pace.skip = performance.now() + 500; });
}
/** Starts recording the time between frames. */
const measure = (page) => page.evaluate(() => {
  const pace = (window.pace = { times: [], skip: performance.now() + 1000 });
  let last = performance.now();
  const step = (now) => { if (window.pace !== pace) return; if (now > pace.skip) pace.times.push(now - last); last = now; requestAnimationFrame(step); };
  requestAnimationFrame(step);
});
const pace = (page) => page.evaluate(() => {
  const t = window.pace.times.sort((a, b) => a - b), at = (q) => t[Math.floor((t.length - 1) * q)];
  window.pace = null;
  return { n: t.length, fps: (1000 * t.length) / t.reduce((a, b) => a + b, 0), p99: at(0.99), max: at(1), late: t.filter((v) => v > 25).length / t.length };
});
const tile = (page, [col, row]) => page.evaluate(([c, r]) => window.bastion.tile(c, r), [col, row]);
const frames = (page, n = 2) => page.evaluate((k) => new Promise((done) => { const step = () => (k-- > 0 ? requestAnimationFrame(step) : done()); step(); }), n);

async function hover(page, at) {
  const p = await tile(page, at);
  await page.mouse.move(p.x, p.y);
  await frames(page, 3);
}
async function click(page, at) {
  await hover(page, at);
  await page.mouse.down();
  await page.mouse.up();
  await frames(page, 3);
}
async function hold(page, key) {
  const have = (await snap(page)).tool, want = { q: 'strike', 1: 'pulse', 2: 'tesla', 3: 'laser', 4: 'cryo', 5: 'mortar', 6: 'rail' }[key];
  if (have !== want) await page.keyboard.press(key);
  await frames(page);
}
async function build(page, key, at) { await hold(page, key); await click(page, at); }

/** Spread of brightness and number of distinct colours in what is on screen. */
async function picture(page) {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = new OffscreenCanvas(160, 90), g = c.getContext('2d');
    g.drawImage(img, 0, 0, 160, 90);
    const p = g.getImageData(0, 0, 160, 90).data, colors = new Set();
    let sum = 0, sq = 0;
    for (let i = 0; i < p.length; i += 4) { const l = (p[i] + p[i + 1] + p[i + 2]) / 3; sum += l; sq += l * l; colors.add(((p[i] >> 4) << 8) | ((p[i + 1] >> 4) << 4) | (p[i + 2] >> 4)); }
    const n = p.length / 4, mean = sum / n;
    return { spread: Math.sqrt(sq / n - mean * mean), colors: colors.size };
  }, png);
}
async function start(page, map) {
  if ((await snap(page)).screen === 'play') await page.click('#b-menu');
  await page.click(`#maps [data-map=${map}]`);
  await page.click('#start');
  await until(page, (m) => { const s = window.bastion.snapshot(); return s.screen === 'play' && s.map === m; }, map);
  await frames(page, 3);
}

// --- Open Canyon: mazing, refusal, three waves ----------------------------------------------
const page = await open();
check('menu lists 3 maps', (await page.locator('#maps button').count()) === 3);
await shot(page, 'menu');
await start(page, 'canyon');
const s0 = await snap(page);
check('a game starts with 20 lives and credits', s0.lives === 20 && s0.credits === 420 && s0.phase === 'build');

await page.keyboard.press('1');
await hover(page, [10, 3]);
const pre = await snap(page);
check('hovering previews the detour before building', pre.towers.length === 0 && pre.preview?.ok === true && pre.preview.routes?.[0].length > 0 && !pre.preview.routes[0].includes(3 * 20 + 10));
await shot(page, 'canyon-preview');
for (const row of [3, 2, 1, 0, 8, 9]) await build(page, '1', [10, row]);
const maze = await snap(page);
check('six walls are built and paid for', maze.towers.length === 6 && maze.credits === 420 - 180);
check('the drawn route goes round them through the last gap', maze.routes[0].includes(10 * 20 + 10) && maze.towers.every((t) => !maze.routes[0].includes(t.row * 20 + t.col)), `${s0.routes[0].length} to ${maze.routes[0].length} tiles`);
await hover(page, [10, 10]);
const sealed = await snap(page), note = page.locator('#labels .mark');
check('sealing the last gap is refused before the click', sealed.preview.ok === false && sealed.preview.reason === 'sealed' && (await note.textContent()) === 'PATH BLOCKED' && (await note.isVisible()));
await shot(page, 'canyon-path-blocked');
await click(page, [10, 10]);
const after = await snap(page);
check('clicking it changes nothing and says why', after.towers.length === 6 && after.credits === maze.credits && after.routes[0].length === maze.routes[0].length && /Path blocked/.test(await page.textContent('#toast')));
await build(page, '2', [9, 9]);
await build(page, '4', [11, 9]);
const armed = await snap(page);
check('Tesla and Cryo are built', armed.towers.some((t) => t.kind === 'tesla') && armed.towers.some((t) => t.kind === 'cryo'), `${armed.credits} credits left`);
await page.keyboard.press('Escape');

await click(page, [10, 9]);
check('clicking a turret opens its panel', (await page.isVisible('#inspect')) && /Autocannon/.test(await page.textContent('#i-name')));
await page.click('#i-upgrade');
await page.click('#i-modes [data-mode=strong]');
await frames(page);
let s = await snap(page), t = s.towers.find((v) => v.col === 10 && v.row === 9);
check('upgrade to tier 2 costs 45, and the target mode changes', t.tier === 2 && t.mode === 'strong' && s.credits === armed.credits - 45);
await shot(page, 'canyon-inspector');
await page.keyboard.press('Escape');

await page.click('#speeds [data-speed="2"]');
await page.click('#send');
await until(page, () => window.bastion.snapshot().enemies >= 4);
await shot(page, 'canyon-wave-1');
await until(page, () => window.bastion.snapshot().countdown !== null);
const before = await snap(page);
await page.click('#send');
await until(page, () => window.bastion.snapshot().wave === 2);
s = await snap(page);
check('sending wave 2 early pays a bonus', s.credits > before.credits, `+${s.credits - before.credits}`);
await page.keyboard.press('f');
check('F goes on to 3×', (await snap(page)).speed === 3);
await until(page, () => window.bastion.snapshot().kills > 0);
await page.keyboard.press(' ');
await frames(page, 3);
const still = (await snap(page)).time;
await frames(page, 12);
check('Space pauses', (await snap(page)).time === still);
await page.keyboard.press(' ');
await until(page, () => window.bastion.snapshot().wave === 3);

// The beam lands 0.7 s after the call, so slow down and aim at the enemy furthest along.
await until(page, () => window.bastion.snapshot().enemies >= 5);
await page.click('#speeds [data-speed="1"]');
await page.keyboard.press('q');
const aim = await page.evaluate(() => { const n = window.bastion.snapshot().nearest; return window.bastion.point(n.x, n.z); });
await page.mouse.move(aim.x, aim.y);
await frames(page, 3);
await shot(page, 'canyon-strike-aim');
await page.mouse.down();
await page.mouse.up();
await frames(page, 2);
s = await snap(page);
check('the Ion Strike fires and starts its 45 s cooldown', s.strikeCool > 40 && (await page.isDisabled('#strike')), `${s.strikeCool.toFixed(1)} s`);
await until(page, () => window.bastion.snapshot().strikeCool < 44.25);
await shot(page, 'canyon-ion-strike');
check('sound is playing', (await snap(page)).sound > 0.005);
await page.click('#speeds [data-speed="3"]');
await until(page, () => { const v = window.bastion.snapshot(); return v.wave > 3 || v.phase === 'lost' || (v.wave === 3 && v.countdown !== null && v.enemies === 0); });
s = await snap(page);
check('waves 1 to 3 are survived', s.phase === 'play' && s.lives > 0 && s.kills > 20, `${s.lives} lives, ${s.kills} kills`);
check('the damage breakdown is shown', (await page.locator('#h-damage li:visible').count()) >= 3);

await page.click('#speeds [data-speed="0"]');
await frames(page, 2);
s = await snap(page);
await click(page, [10, 9]);
await page.click('#i-sell');
await frames(page);
const sold = await snap(page);
check('selling gives back 75% and opens the gap', sold.credits - s.credits === Math.floor(75 * 0.75) && sold.towers.length === 7, `+${sold.credits - s.credits}`);

// --- Camera -----------------------------------------------------------------------------------
const spot = () => tile(page, [2, 2]), moved = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const home = await spot();
await page.mouse.move(700, 400);
await page.mouse.down({ button: 'right' });
await page.mouse.move(860, 430, { steps: 4 });
await page.mouse.up({ button: 'right' });
await page.waitForTimeout(700);
const turned = await spot();
await page.mouse.wheel(0, -500);
await page.waitForTimeout(700);
const zoomed = await spot();
await page.keyboard.down('d');
await page.waitForTimeout(500);
await page.keyboard.up('d');
await page.waitForTimeout(700);
const panned = await spot();
await shot(page, 'canyon-close');
await page.keyboard.press('r');
await page.waitForTimeout(1200);
check('right-drag turns, the wheel zooms, D pans and R resets the view', moved(home, turned) > 20 && moved(turned, zoomed) > 20 && moved(zoomed, panned) > 20 && moved(home, await spot()) < 4);
await page.click('#b-sound');
check('sound can be muted', (await page.getAttribute('#b-sound', 'aria-pressed')) === 'false');
await page.click('#b-sound');

// --- Every map ---------------------------------------------------------------------------------
const extra = { canyon: [['3', [9, 4]], ['6', [3, 6]]], citadel: [['5', [6, 9]], ['5', [16, 9]], ['3', [12, 11]]], magma: [['6', [4, 1]], ['1', [4, 5]], ['1', [4, 6]]] };
const dims = { canyon: [20, 11], citadel: [23, 15], magma: [24, 14] };
for (const map of ['canyon', 'citadel', 'magma']) {
  await start(page, map);
  s = await snap(page);
  check(`${map}: loads with a route per portal`, s.map === map && s.routes.length === (map === 'citadel' ? 2 : 1) && s.routes.every((r) => r.length > 8));
  const hidden = await page.evaluate(([w, h]) => {
    const out = [];
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const p = window.bastion.tile(c, r); if (document.elementFromPoint(p.x, p.y)?.id !== 'view') out.push(`${c},${r}`); }
    return out;
  }, dims[map]);
  check(`${map}: no tile is under the HUD`, hidden.length === 0, hidden.slice(0, 8).join(' '));
  for (const [key, at] of extra[map]) await build(page, key, at);
  await page.keyboard.press('Escape');
  check(`${map}: turrets are built`, (await snap(page)).towers.length === extra[map].length);
  await page.keyboard.press('n');
  await until(page, () => window.bastion.snapshot().enemies >= 6);
  await shot(page, `${map}-play`);
  const look = await picture(page);
  check(`${map}: picture is not blank`, look.spread > 18 && look.colors > 60, `spread ${look.spread.toFixed(0)}, ${look.colors} colours`);
  if (gpu) { await page.waitForTimeout(1500); s = await snap(page); check(`${map}: holds 60 FPS`, s.fps >= 57, `${s.fps.toFixed(1)} FPS, quality step ${s.quality}, ${s.calls} draw calls`); }
}

// --- A whole campaign ---------------------------------------------------------------------------
if (gpu) {
  // The balance tests' player decides what to build; here its orders are carried out by hand.
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  const { play } = await vite.ssrLoadModule('/src/__tests__/bot.ts'), { Game } = await vite.ssrLoadModule('/src/sim/game.ts'), { mapById } = await vite.ssrLoadModule('/src/maps/maps.ts');
  for (const map of (process.env.CAMPAIGN ?? 'canyon').split(',')) {
    const orders = [], { build: put, upgrade } = Game.prototype, at = (g, c) => [g.grid.col(c), g.grid.row(c)];
    Game.prototype.build = function (kind, cell) { const r = put.call(this, kind, cell); if (typeof r !== 'string') orders.push({ kind, at: at(this, cell), cost: r.spent, wave: this.wave }); return r; };
    Game.prototype.upgrade = function (v) { const cost = this.upgradeCost(v), ok = upgrade.call(this, v); if (ok) orders.push({ at: at(this, v.cell), cost, wave: this.wave }); return ok; };
    play(mapById(map), {});
    Object.assign(Game.prototype, { build: put, upgrade });
    await start(page, map);
    const keys = { pulse: '1', tesla: '2', laser: '3', cryo: '4', mortar: '5', rail: '6' }, total = orders.length, seen = new Set();
    let worst = 0;
    await measure(page);
    for (;;) {
      s = await snap(page);
      if (s.phase === 'won' || s.phase === 'lost') break;
      const next = orders[0], count = s.towers.length;
      if (next && s.credits >= next.cost) {
        if (next.kind) { await build(page, keys[next.kind], next.at); if ((await snap(page)).towers.length > count) orders.shift(); } else {
          await page.keyboard.press('Escape');
          await click(page, next.at);
          await page.keyboard.press('u');
          await frames(page);
          orders.shift();
          await page.keyboard.press('Escape');
        }
        continue;
      }
      if (s.tool) await page.keyboard.press('Escape');
      if (s.phase === 'build') { await page.click('#send'); await page.click('#speeds [data-speed="3"]'); }
      if (s.strikeCool === 0 && (s.boss || (s.enemies > 8 && s.wave % 5 !== 4))) {
        await page.keyboard.press('q');
        const p = await page.evaluate(() => { const v = window.bastion.snapshot(), n = v.boss ?? v.nearest; return n && window.bastion.point(n.x, n.z); });
        if (p) { await page.mouse.click(p.x, p.y); await page.waitForTimeout(260); if (s.wave > 9 && !seen.has('strike')) { seen.add('strike'); await shot(page, `${map}-campaign-strike`); } }
      }
      if ([5, 10, 15, 20].includes(s.wave) && !seen.has(s.wave) && await page.isVisible('#boss')) {
        seen.add(s.wave);
        await page.waitForTimeout(3500);
        await shot(page, `${map}-wave-${s.wave}`);
      }
      worst = Math.max(worst, s.quality);
      await page.waitForTimeout(150);
    }
    const p = await pace(page);
    check(`${map}: all 20 waves are won`, s.phase === 'won' && s.wave === 20, `${s.lives} lives, ${s.kills} kills, ${s.towers.length} turrets, ${total - orders.length} of ${total} orders`);
    check(`${map}: holds 60 FPS through the campaign`, p.fps >= 58 && p.late < 0.02, `${p.fps.toFixed(1)} FPS over ${p.n} frames, 99% within ${p.p99.toFixed(1)} ms, ${(p.late * 100).toFixed(2)}% over 25 ms, longest ${p.max.toFixed(0)} ms, quality step ${worst}`);
    await page.waitForSelector('#o-endless', { state: 'visible' });
    await shot(page, `${map}-won`);
    await page.click('#o-endless');
    await page.click('#send');
    await until(page, () => window.bastion.snapshot().wave === 21);
    check(`${map}: endless mode goes on with wave 21`, (await snap(page)).phase === 'play');
  }
  await vite.close();
}

// --- Phone ------------------------------------------------------------------------------------------
const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await shot(phone, 'phone-menu');
await phone.tap('#start');
await frames(phone, 4);
await phone.tap('#cards [data-kind=pulse]');
const finger = await tile(phone, [10, 3]);
await phone.touchscreen.tap(finger.x, finger.y);
await frames(phone, 4);
const first = await snap(phone);
await shot(phone, 'phone-preview');
await phone.touchscreen.tap(finger.x, finger.y);
await frames(phone, 4);
check('on a phone the first tap previews and the second builds', first.towers.length === 0 && first.preview?.ok === true && (await snap(phone)).towers.length === 1);
check('nothing overflows on a phone', await phone.evaluate(() => [...document.querySelectorAll('#hud .panel')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || (r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight); })));
const pt = await tile(phone, [10, 3]);
await phone.tap('#cards [data-kind=pulse]');
await phone.touchscreen.tap(pt.x, pt.y);
await frames(phone, 4);
await shot(phone, 'phone-inspector');

check('no console, page or HTTP errors', problems.length === 0, [...new Set(problems)].slice(0, 6).join(' | '));
console.log(`\n${passed} passed, ${failed} failed; ${url}`);
await browser.close();
await server?.close();
process.exit(failed ? 1 : 0);
