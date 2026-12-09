// Sosyal medya tanıtım videosu (1080x1920, 30 fps): oyunun gerçek ekranından kare kare kayıt.
// Zaman tamamen sanaldır: JS zamanlayıcıları Playwright saatiyle, CSS animasyonları Web Animations
// API ile her karede elle ilerletilir; böylece video akıcı ve her çalıştırmada aynıdır.
// Kullanım: node scripts/make-promo-video.cjs [çıktı.mp4]   (ffmpeg gerekir)
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const vm = require('node:vm');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const FPS = 30;
const W = 432, H = 768, SCALE = 2.5; // 1080x1920
const OUT = path.resolve(process.argv[2] || 'build/promo/zincir-bagla-tanitim.mp4');
const TMP = path.resolve('build/promo/frames');

const html = fs.readFileSync('assets/game.html', 'utf8');
const LEVELS = vm.runInNewContext(html.match(/const LEVELS = (\[[\s\S]*?\n\]);/)[1]);
const TUTORIAL = +html.match(/const TUTORIAL = (\d+);/)[1];
const icon = fs.readFileSync('assets/launcher_icon.svg', 'utf8');

// Sahneler (saniye)
const L1 = TUTORIAL, LB = TUTORIAL + 85, LP = TUTORIAL + 125, LF = LEVELS.length - 7; // köprü + ok + portal hepsi bir arada
const plan = [
  { level: L1, from: 3.4, to: 9.9 },
  { level: LB, from: 11.7, to: 14.2 },
  { level: LP, from: 14.7, to: 17.1 },
  { level: LF, from: 17.7, to: 20.4 },
];
const DURATION = 25;

// Her bölüm için zamanlanmış dokunuşlar
const events = [];
for (const p of plan) {
  const cells = LEVELS[p.level].paths.flatMap((route, g) => route.map((rc, k) => ({ rc, g, last: k === route.length - 1 })));
  events.push({ t: p.from - 0.6, kind: 'init', level: p.level });
  cells.forEach((c, i) => events.push({ t: p.from + ((p.to - p.from) * i) / (cells.length - 1), kind: 'step', ...c, level: p.level }));
}
events.sort((a, b) => a.t - b.t);

const stage = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:#141a4a;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#rays,#bgdark{position:absolute;inset:0}
#bgdark{background:radial-gradient(circle at 50% 45%,#3b3fa8 0,#1d2266 45%,#0d1240 100%)}
#rays{left:-50%;top:-25%;width:200%;height:150%;background:repeating-conic-gradient(from 0deg at 50% 50%,#ffffff12 0 9deg,#0000 9deg 18deg)}
#game{position:absolute;inset:0;width:${W}px;height:${H}px;border:0;background:#eef2ff}
.ov{position:absolute;left:0;right:0;text-align:center;color:#fff;opacity:0}
#hook{top:300px}
.big{font-size:36px;font-weight:950;letter-spacing:-.5px;line-height:1.1;text-shadow:0 4px 18px #0008}
.grad{background:linear-gradient(90deg,#ffd23f,#ff6b8b 50%,#5ec8ff);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin-top:12px;font-size:15px;font-weight:700;color:#dfe5ff}
.sub b{color:#ffd23f}
#banner{top:6px;left:8px;right:8px;height:96px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;padding:6px 8px;border-radius:16px;background:linear-gradient(180deg,#1b2160,#2a1f6e);box-shadow:0 8px 24px #0005;border:1px solid #ffffff30}
#banner .t{font-size:25px;font-weight:950;letter-spacing:.2px}
#banner .s{margin-top:4px;font-size:12px;font-weight:850;letter-spacing:1.4px;color:#a9b6ff}
#touch{position:absolute;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:#ffffffb0;box-shadow:0 0 0 6px #ffffff55,0 4px 14px #0005;opacity:0;pointer-events:none}
#outro{top:150px}
#outro .icon{width:150px;height:150px;margin:0 auto;filter:drop-shadow(0 10px 30px #0008)}
#outro .icon svg{width:100%;height:100%}
#outro .name{margin-top:22px;font-size:46px;font-weight:950;letter-spacing:-1px;line-height:1}
#outro .eyebrow{margin-top:8px;font-size:15px;font-weight:900;letter-spacing:4px;color:#a9b6ff}
#outro .feat{margin-top:16px;font-size:14.5px;font-weight:750;color:#dfe5ff;line-height:1.5}
#outro .cta{display:inline-block;margin-top:24px;padding:14px 26px;border-radius:999px;background:linear-gradient(90deg,#ffd23f,#ff6b8b);color:#1b1640;font-size:19px;font-weight:950;line-height:1.2;box-shadow:0 10px 30px #ff6b8b55}
#outro .store{margin-top:18px;font-size:13px;font-weight:800;color:#c7d0ff}
#fade{position:absolute;inset:0;background:#0d1240;opacity:0}
</style>
<div id="bgdark"></div><div id="rays"></div>
<iframe id="game" src="/game"></iframe>
<div id="touch"></div>
<div id="banner" class="ov"><div class="t"></div><div class="s"></div></div>
<div id="hook" class="ov"><div class="big">Bu bulmacayı<br><span class="grad">çözebilir misin?</span></div><div class="sub">Kural basit: yollar <b>kesişmeyecek</b>.<br><span style="font-size:13px;color:#c7d0ff">(Tek istisna: 🌉 köprüler)</span></div></div>
<div id="outro" class="ov"><div class="icon">${icon}</div><div class="name grad">Zincir Bağla</div><div class="eyebrow">ZEKA BULMACASI</div>
<div class="feat">${LEVELS.length - TUTORIAL} bölüm · 🌉 köprü · ➡️ ok · 🌀 portal<br>♾️ sonsuz mod · 📅 günün bulmacası</div>
<div class="cta">Sen kaçıncı bölümde<br>takılırsın?</div><div class="store">▶ Google Play'de ücretsiz</div></div>
<div id="fade"></div>
<script>
const clamp=(x)=>Math.max(0,Math.min(1,x)),ease=(x)=>1-Math.pow(1-clamp(x),3);
const win=(t,a,b,f=.35)=>clamp((t-a)/f)*clamp((b-t)/f);
const BANNERS=[[3.0,10.4,"1→1, 2→2, 3→3","SIRAYLA BAĞLA"],[10.4,11.3,"Kolay mı? 😏","BİR DE BUNA BAK"],[11.3,14.3,"🌉 KÖPRÜLER","YOLLAR SADECE KÖPRÜDE KESİŞİR"],[14.3,17.3,"🌀 PORTALLAR","BİR UÇTAN GİR, ÖBÜRÜNDEN ÇIK"],[17.3,20.7,"⚡ UZMAN BÖLÜM","KÖPRÜ + OK + PORTAL BİR ARADA"],[20.7,21.9,"MÜKEMMEL! 🏆","BÜTÜN ZİNCİRLER BAĞLANDI"]];
window.renderStage=(t)=>{
  const $=(id)=>document.getElementById(id);
  $('rays').style.transform='rotate('+(t*6)+'deg)';
  const gameOn=clamp((t-2.7)/.35)*clamp((22.3-t)/.4);
  $('game').style.opacity=gameOn;
  $('hook').style.opacity=clamp(t/.3)*clamp((3.1-t)/.3);
  const hs=$('hook').querySelector('.grad');hs.style.display='inline-block';hs.style.transform='scale('+(0.6+0.4*ease((t-.5)/.45))+')';hs.style.opacity=clamp((t-.5)/.3);
  $('hook').querySelector('.sub').style.opacity=clamp((t-1.2)/.3);
  const b=BANNERS.filter(x=>t>=x[0]-.2&&t<x[1]).pop();
  const bn=$('banner');
  if(b){bn.querySelector('.t').textContent=b[2];bn.querySelector('.s').textContent=b[3];const k=clamp((t-b[0]+.2)/.25);bn.style.opacity=gameOn*k;bn.style.transform='translateY('+(-14*(1-ease(k)))+'px) scale('+(0.92+0.08*ease(k))+')';}else bn.style.opacity=0;
  const o=$('outro'),ok=t-22.1;o.style.opacity=clamp(ok/.4);
  o.querySelector('.icon').style.transform='scale('+(0.5+0.5*ease(ok/.5))+') rotate('+(-8*(1-ease(ok/.5)))+'deg)';
  o.querySelector('.name').style.opacity=clamp((ok-.3)/.3);
  o.querySelector('.feat').style.opacity=clamp((ok-.7)/.3);
  const cta=o.querySelector('.cta');cta.style.opacity=clamp((ok-1.1)/.3);cta.style.transform='scale('+(ok>1.1?1+0.04*Math.sin((ok-1.1)*6):0.8)+')';
  o.querySelector('.store').style.opacity=clamp((ok-1.5)/.3);
  $('fade').style.opacity=clamp((t-${DURATION}+.45)/.45);
};
window.touchAt=(x,y,on)=>{const e=document.getElementById('touch');e.style.left=x+'px';e.style.top=y+'px';e.style.opacity=on?1:0;};
const seen=new WeakMap();
window.tickAnims=(ms)=>{for(const d of [document,document.getElementById('game').contentDocument])for(const a of d.getAnimations()){if(!seen.has(a)){seen.set(a,ms);a.pause();}const end=a.effect&&a.effect.getComputedTiming().endTime,el=ms-seen.get(a);if(isFinite(end)&&el>=end)a.finish();else a.currentTime=el;}};
</script>`;

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(req.url.startsWith('/game') ? html : stage);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('bb_rules_seen', '1');
      localStorage.setItem('bb_sound', '0');
    } catch {}
  });
  await ctx.clock.install({ time: new Date('2026-12-09T12:00:00') });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  const game = page.frameLocator('#game');
  await game.locator('#board .cell').first().waitFor();
  const frame = page.frames().find((f) => f.url().endsWith('/game'));
  await frame.evaluate((n) => { document.querySelectorAll('.modal').forEach((m) => (m.hidden = true)); init(n); }, L1);

  const audio = []; // ses olayları: [zaman, tür, sıra]
  let ev = 0, touchOff = 0;
  const total = Math.round(DURATION * FPS);
  for (let f = 0; f < total; f++) {
    const t = f / FPS;
    while (ev < events.length && events[ev].t <= t) {
      const e = events[ev++];
      if (e.kind === 'init') {
        await frame.evaluate((n) => { document.querySelectorAll('.modal').forEach((m) => (m.hidden = true)); init(n); }, e.level);
        continue;
      }
      const res = await frame.evaluate(([r, c]) => {
        const before = document.getElementById('done').textContent;
        step(r, c);
        const el = document.querySelector('.cell[data-r="' + r + '"][data-c="' + c + '"]');
        const b = el.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2, before, after: document.getElementById('done').textContent, won };
      }, e.rc);
      await page.evaluate(({ x, y }) => touchAt(x, y, true), res);
      touchOff = t + 0.25;
      const fast = plan.find((p) => p.level === e.level);
      audio.push([t, res.won ? 'win' : res.after !== res.before ? 'link' : 'step', e.g, fast.level === L1 ? 1 : 0.55]);
    }
    if (t > touchOff) await page.evaluate(() => touchAt(0, 0, false));
    await ctx.clock.runFor(1000 / FPS);
    await page.evaluate(([ms, t]) => { tickAnims(ms); renderStage(t); }, [f * (1000 / FPS), t]);
    await page.screenshot({ path: path.join(TMP, String(f).padStart(4, '0') + '.png') });
    if (f % 60 === 0) process.stdout.write('kare ' + f + '/' + total + '\n');
  }
  await browser.close();
  server.close();
  if (errors.length) throw new Error('Sayfa hataları: ' + errors.join(' | '));

  // Ses: yumuşak bir altlık + her dokunuşta pentatonik nota, bağlantıda akor, bitişte arpej
  const SR = 44100, N = Math.round(DURATION * SR), buf = new Float32Array(N);
  const penta = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  const hz = (semi) => 392 * Math.pow(2, semi / 12);
  const note = (t0, f0, dur, vol, type = 'pluck') => {
    const s0 = Math.round(t0 * SR), len = Math.round(dur * SR);
    for (let i = 0; i < len && s0 + i < N; i++) {
      const x = i / SR, env = type === 'pad' ? Math.sin(Math.PI * Math.min(1, i / len)) : Math.exp(-x * 9) * Math.min(1, x * 400);
      buf[s0 + i] += vol * env * (Math.sin(2 * Math.PI * f0 * x) + 0.3 * Math.sin(4 * Math.PI * f0 * x) + 0.12 * Math.sin(6 * Math.PI * f0 * x));
    }
  };
  // altlık akorları (2 saniyede bir)
  const chords = [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]];
  for (let k = 0; k * 2 < DURATION - 0.5; k++) for (const s of chords[k % 4]) note(k * 2, hz(s - 12), 2.4, 0.045, 'pad');
  const stepIdx = {};
  for (const [t, kind, g, vol] of audio) {
    stepIdx[g] = (stepIdx[g] || 0) + 1;
    if (kind === 'step') note(t, hz(penta[(g * 2 + stepIdx[g]) % penta.length]), 0.35, 0.09 * vol);
    else if (kind === 'link') [0, 4, 7, 12].forEach((s, i) => note(t + i * 0.06, hz(s + 12), 0.6, 0.11));
    else [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => note(t + i * 0.07, hz(s + 12), 0.9, 0.12));
  }
  [0, 7, 12, 16, 19, 24].forEach((s, i) => note(22.2 + i * 0.09, hz(s), 1.6, 0.1));
  let peak = 0;
  for (const v of buf) peak = Math.max(peak, Math.abs(v));
  const pcm = Buffer.alloc(N * 2);
  for (let i = 0; i < N; i++) {
    const fade = Math.min(1, (N - i) / (SR * 0.6));
    pcm.writeInt16LE(Math.round((buf[i] / Math.max(peak, 1e-9)) * 0.85 * fade * 32767), i * 2);
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVEfmt ', 8);
  hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22); hdr.writeUInt32LE(SR, 24);
  hdr.writeUInt32LE(SR * 2, 28); hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
  const wav = path.join(TMP, 'audio.wav');
  fs.writeFileSync(wav, Buffer.concat([hdr, pcm]));

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(TMP, '%04d.png'), '-i', wav,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'slow', '-movflags', '+faststart',
    '-c:a', 'aac', '-b:a', '192k', '-shortest', OUT], { stdio: 'inherit' });
  console.log('Video hazır: ' + OUT);
})().catch((e) => { console.error(e); process.exit(1); });
