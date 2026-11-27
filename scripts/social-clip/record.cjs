// Records a vertical (1080x1920) social media clip of real gameplay.
// Usage: node scripts/social-clip/record.cjs <outDir>
// Produces <outDir>/frames/*.jpg, <outDir>/frames.json (timestamps) and <outDir>/events.json (sound cues).
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const OUT = path.resolve(process.argv[2] || 'build/social-clip');
const ROOT = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(ROOT, 'assets/game.html'), 'utf8');
const icon = fs.readFileSync(path.join(ROOT, 'assets/launcher_icon.svg'), 'utf8');
const LEVELS = JSON.parse(html.match(/const LEVELS=(\[[^;]+\]);\s*const COLORS=/)[1]);

const OVERLAY_CSS = `
#sc-layer{position:fixed;inset:0;pointer-events:none;z-index:99999;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}
#sc-finger{position:fixed;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;
  background:radial-gradient(circle,rgba(255,255,255,.95) 0 30%,rgba(120,170,255,.55) 31% 60%,rgba(120,170,255,0) 61%);
  box-shadow:0 0 18px rgba(80,140,255,.8);opacity:0;transition:opacity .2s, transform .12s;z-index:100002}
#sc-finger.down{transform:scale(.8)}
#sc-cap{position:fixed;left:14px;right:14px;top:22px;padding:14px 16px;border-radius:20px;text-align:center;
  background:linear-gradient(135deg,#111a3a,#2a1f63);color:#fff;font-weight:900;font-size:29px;line-height:1.15;
  box-shadow:0 10px 30px rgba(20,20,60,.45);opacity:0;transform:translateY(-20px) scale(.95);
  transition:opacity .3s, transform .35s cubic-bezier(.2,1.4,.4,1)}
#sc-cap.on{opacity:1;transform:none}
#sc-cap small{display:block;font-size:16px;font-weight:700;color:#9fd3ff;letter-spacing:.06em;margin-top:4px}
#sc-badge{position:fixed;right:22px;top:150px;padding:8px 14px;border-radius:999px;background:#ff3d6e;color:#fff;
  font-weight:900;font-size:20px;opacity:0;transform:scale(.5);transition:all .3s cubic-bezier(.2,1.6,.4,1);z-index:100001;
  box-shadow:0 6px 18px rgba(255,61,110,.5)}
#sc-badge.on{opacity:1;transform:none}
#sc-full{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;
  background:radial-gradient(circle at 50% 35%,#3b3c9e 0,#16194a 55%,#0a0c26 100%);color:#fff;text-align:center;opacity:0;
  transition:opacity .45s;z-index:100000;overflow:hidden}
#sc-full.on{opacity:1}
#sc-full .big{font-size:58px;font-weight:950;line-height:1.02;letter-spacing:-.02em;padding:0 30px}
#sc-full .big span{background:linear-gradient(90deg,#ffd43b,#ff5f8a,#3ec7ff);-webkit-background-clip:text;color:transparent}
#sc-full .sub{font-size:22px;font-weight:700;color:#b9c8ff;padding:0 40px}
#sc-full .w{display:inline-block;opacity:0;transform:translateY(40px) scale(.7)}
#sc-full .w.in{animation:scpop .5s cubic-bezier(.2,1.6,.4,1) forwards}
@keyframes scpop{to{opacity:1;transform:none}}
#sc-full .icon{width:230px;height:230px;border-radius:52px;overflow:hidden;box-shadow:0 20px 60px rgba(60,160,255,.5);
  transform:scale(0) rotate(-20deg);transition:transform .7s cubic-bezier(.2,1.5,.4,1)}
#sc-full .icon.in{transform:none}
#sc-full .icon svg{width:100%;height:100%}
#sc-full .cta{margin-top:10px;padding:16px 30px;max-width:400px;box-sizing:border-box;line-height:1.15;border-radius:999px;background:linear-gradient(90deg,#ffcc22,#ff5f8a);
  color:#14183f;font-size:26px;font-weight:950;animation:scpulse 1s ease-in-out infinite;opacity:0;transition:opacity .4s}
#sc-full .cta.in{opacity:1}
@keyframes scpulse{50%{transform:scale(1.07)}}
.sc-ray{position:absolute;left:50%;top:50%;width:2400px;height:2400px;margin:-1200px;opacity:.13;
  background:repeating-conic-gradient(#fff 0 6deg,transparent 6deg 18deg);animation:scspin 14s linear infinite}
@keyframes scspin{to{transform:rotate(360deg)}}
.sc-line{position:absolute;height:14px;border-radius:7px;opacity:.85;animation:scdraw 1.1s ease-out forwards;transform-origin:left}
@keyframes scdraw{from{transform:scaleX(0)}to{transform:scaleX(1)}}
#sc-flash{position:fixed;inset:0;background:#fff;opacity:0;z-index:100003;transition:opacity .25s}
`;

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'frames'), { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
  // Unlock all levels so the clip can jump to an expert level; mute in-game audio (we mix our own).
  await ctx.addInitScript(() => {
    localStorage.setItem('nexus_progress_v2', JSON.stringify({ unlocked: 9, score: 0 }));
    localStorage.setItem('nexus_sfx_v3', JSON.stringify({ enabled: false }));
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.locator('#board .cell').first().waitFor();
  await page.addStyleTag({ content: OVERLAY_CSS });
  await page.evaluate(iconSvg => {
    const layer = document.createElement('div');
    layer.id = 'sc-layer';
    layer.innerHTML = `<div id="sc-cap"></div><div id="sc-badge"></div><div id="sc-full"></div><div id="sc-flash"></div><div id="sc-finger"></div>`;
    document.body.appendChild(layer);
    window.__icon = iconSvg;
  }, icon);

  // ---- capture via CDP screencast (frames arrive with timestamps) ----
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  let n = 0;
  cdp.on('Page.screencastFrame', async f => {
    const file = `f${String(n++).padStart(5, '0')}.jpg`;
    fs.writeFileSync(path.join(OUT, 'frames', file), Buffer.from(f.data, 'base64'));
    frames.push({ file, t: f.metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });

  const events = [];
  const cue = (type, extra = {}) => events.push({ type, t: Date.now() / 1000, ...extra });
  const wait = ms => page.waitForTimeout(ms);

  const caption = (text, sub = '') => page.evaluate(([t, s]) => {
    const c = document.getElementById('sc-cap');
    if (!t) { c.classList.remove('on'); return; }
    c.classList.remove('on'); void c.offsetWidth;
    c.innerHTML = t + (s ? `<small>${s}</small>` : '');
    c.classList.add('on');
  }, [text, sub]);
  const badge = text => page.evaluate(t => {
    const b = document.getElementById('sc-badge');
    b.textContent = t || ''; b.classList.toggle('on', !!t);
  }, text);
  const finger = on => page.evaluate(v => { document.getElementById('sc-finger').style.opacity = v ? '1' : '0'; }, on);
  const fingerAt = (x, y, down) => page.evaluate(([x, y, d]) => {
    const f = document.getElementById('sc-finger');
    f.style.left = x + 'px'; f.style.top = y + 'px'; f.classList.toggle('down', d);
  }, [x, y, down]);
  const flash = () => page.evaluate(() => {
    const f = document.getElementById('sc-flash');
    f.style.transition = 'none'; f.style.opacity = '.85'; void f.offsetWidth;
    f.style.transition = 'opacity .35s'; f.style.opacity = '0';
  });

  async function cellCenter(r, c) {
    const box = await page.locator(`.cell[data-r="${r}"][data-c="${c}"]`).boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  }

  // Drag one path with a smooth finger motion; msPerCell controls speed.
  async function drawPath(cells, msPerCell) {
    const pts = [];
    for (const [r, c] of cells) pts.push(await cellCenter(r, c));
    let [x, y] = pts[0];
    await page.mouse.move(x, y);
    await fingerAt(x, y, false);
    await wait(Math.min(160, msPerCell));
    await page.mouse.down();
    await fingerAt(x, y, true);
    cue('pop', { i: 0 });
    const sub = Math.max(2, Math.round(msPerCell / 22));
    for (let i = 1; i < pts.length; i++) {
      const [tx, ty] = pts[i];
      for (let s = 1; s <= sub; s++) {
        const k = s / sub;
        const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const nx = x + (tx - x) * e, ny = y + (ty - y) * e;
        await page.mouse.move(nx, ny);
        await fingerAt(nx, ny, true);
        await wait(msPerCell / sub);
      }
      x = tx; y = ty;
      cue('pop', { i });
    }
    await page.mouse.up();
    await fingerAt(x, y, false);
    cue('chime');
  }

  async function playLevel(levelIdx, msPerCell, pauseMs) {
    for (const p of LEVELS[levelIdx].paths) {
      await drawPath(p, msPerCell);
      await wait(pauseMs);
    }
    if (!(await page.locator('#victory').isVisible())) throw new Error('Level ' + (levelIdx + 1) + ' not solved');
  }

  async function fullScreen(htmlStr) {
    await page.evaluate(h => {
      const f = document.getElementById('sc-full');
      f.innerHTML = h.replace('%ICON%', window.__icon);
      f.classList.add('on');
    }, htmlStr);
  }
  const popWords = sel => page.evaluate(async s => {
    const ws = [...document.querySelectorAll(s)];
    for (const w of ws) { w.classList.add('in'); await new Promise(r => setTimeout(r, 140)); }
  }, sel);


  // ---- 1. Hook (≈2.6 s) ----
  const words = 'Bu bulmacayı <span>çözebilir</span> misin?'.split(/ (?![^<]*<\/span>)/).map(w => `<b class="w">${w}</b>`).join(' ');
  await fullScreen(`<div class="sc-ray"></div><div class="big" style="position:relative">${words}</div>
    <div class="sub w" style="position:relative">Kural basit: yollar <b style="color:#ffd43b">kesişmeyecek</b>.</div>`);
  await page.evaluate(() => { const f = document.getElementById('sc-full'); f.style.transition = 'none'; void f.offsetWidth; f.style.transition = ''; });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });
  await wait(200);
  const t0 = Date.now() / 1000;
  cue('start');
  cue('whoosh');
  await wait(150);
  await popWords('#sc-full .big .w');
  cue('pop', { i: 3 });
  await wait(450);
  await popWords('#sc-full .sub');
  await wait(1250);
  cue('whoosh');
  await page.evaluate(() => document.getElementById('sc-full').classList.remove('on'));
  await wait(350);

  // ---- 2. Level 1 at human speed ----
  cue('drop');
  await caption('1 → 1, 2 → 2, 3 → 3', 'SIRAYLA BAĞLA');
  await finger(true);
  await wait(450);
  await playLevel(0, 105, 260);
  await finger(false);
  cue('win');
  await caption('Kolay mı? 😏', 'BİR DE BUNA BAK');
  await wait(1300);

  // ---- 3. Expert level, sped up ----
  cue('whoosh');
  await flash();
  await page.locator('#levelrow button', { hasText: /^9$/ }).click();
  await caption('BÖLÜM 9 · UZMAN', '5 YOL · 9×9 · KİLİTLİ KAPILAR');
  await badge('⚡ HIZLI');
  cue('drop');
  await wait(650);
  await finger(true);
  await playLevel(8, 52, 120);
  await finger(false);
  await badge('');
  cue('win');
  await caption('MÜKEMMEL! 🏆', 'BÜTÜN BLOKLAR BAĞLANDI');
  await wait(1500);

  // ---- 4. Outro / CTA ----
  cue('whoosh');
  await fullScreen(`<div class="sc-ray"></div>
    <div class="icon" style="position:relative">%ICON%</div>
    <div class="big w" style="position:relative"><span>Düğüm Labirenti</span></div>
    <div class="sub w" style="position:relative">10 bölüm · zincir reaksiyon bulmacası</div>
    <div class="cta" style="position:relative">Sen kaçıncı bölümde takılırsın?</div>`);
  await wait(250);
  await page.evaluate(() => document.querySelector('#sc-full .icon').classList.add('in'));
  cue('rise');
  await wait(600);
  await popWords('#sc-full .w');
  cue('pop', { i: 5 });
  await wait(300);
  await page.evaluate(() => document.querySelector('#sc-full .cta').classList.add('in'));
  cue('chime');
  await wait(2600);
  cue('end');
  await cdp.send('Page.stopScreencast');
  await wait(200);
  await browser.close();
  server.close();

  if (errors.length) throw new Error('Page errors: ' + errors.join('; '));
  frames.sort((a, b) => a.t - b.t);
  fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify({ t0, frames }, null, 1));
  fs.writeFileSync(path.join(OUT, 'events.json'), JSON.stringify(events.map(e => ({ ...e, t: e.t - t0 })), null, 1));
  const dur = events.at(-1).t - t0;
  console.log(`captured ${frames.length} frames over ${dur.toFixed(2)}s (${(frames.length / dur).toFixed(1)} fps avg)`);
})().catch(e => { console.error(e); process.exit(1); });
