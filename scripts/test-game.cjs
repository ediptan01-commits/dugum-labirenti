// Oyunu gerçek bir tarayıcıda oynar: kurallar penceresi, tüm bölümler, akıllı ipucu,
// çıkmaz uyarısı, yol düzeltme, eski kayıt taşıma ve ilerleme kaydı. Mağaza görsellerini de üretir.
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const vm = require('node:vm');
const assert = require('node:assert/strict');

(async () => {
  const html = fs.readFileSync('assets/game.html', 'utf8');
  const levels = vm.runInNewContext(html.match(/const LEVELS = (\[[\s\S]*?\n\]);/)[1]);
  const TUTORIAL = +html.match(/const TUTORIAL = (\d+);/)[1];
  const PACK = 20;
  const code = (i) => (i < TUTORIAL ? 'Eğitim ' + (i + 1) : Math.floor((i - TUTORIAL) / PACK) + 1 + '-' + (((i - TUTORIAL) % PACK) + 1));
  const out = 'build/store-assets';
  fs.mkdirSync(out, { recursive: true });
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];
  const newPage = async (init) => {
    const context = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    if (init) await page.addInitScript(init);
    await page.goto(url);
    await page.locator('#board .cell').first().waitFor();
    return page;
  };
  const cell = (page, [r, c]) => page.locator('.cell[data-r="' + r + '"][data-c="' + c + '"]');
  const results = {};
  try {
    // 1) İlk açılış: kurallar penceresi ve eğitim bölümü
    let page = await newPage();
    assert.equal(await page.locator('#rules').isVisible(), true, 'Rules dialog should open on first launch');
    await page.screenshot({ path: out + '/00-kurallar.png' });
    await page.locator('#rulesClose').click();
    assert.equal(await page.locator('#rules').isVisible(), false, 'Rules dialog should close');
    assert.equal(await page.locator('#levelNo').innerText(), 'Eğitim 1');
    await page.locator('#rulesOpen').click();
    assert.equal(await page.locator('#rules').isVisible(), true, 'Help button should reopen rules');
    await page.locator('#privacyOpen').click();
    assert.equal(await page.locator('#privacy').isVisible(), true, 'Privacy policy should open from the rules dialog');
    assert.equal(await page.evaluate(() => window.bbBack()), true, 'Back button should be handled by the privacy dialog');
    assert.equal(await page.locator('#privacy').isVisible(), false, 'Back button should close the privacy dialog');
    assert.equal(await page.locator('#rules').isVisible(), true, 'Rules should stay open behind the privacy dialog');
    await page.keyboard.press('Escape');

    // 2) İpucu, geri al, yenile
    await page.locator('#hint').click();
    const start = levels[0].paths[0][0];
    assert.equal(await cell(page, start).getAttribute('class').then((c) => c.includes('preview')), true, 'Hint should point at BAŞLA');
    await cell(page, start).click({ force: true });
    await page.locator('#undo').click();
    assert.equal(await page.locator('#moves').innerText(), '0', 'Undo failed');
    await page.locator('#restart').click();

    // 3) Tüm bölümleri oyna: eğitim ve ilk paket gerçek dokunuşla, diğerleri oyun fonksiyonuyla
    results.levels = [];
    for (let i = 0; i < levels.length; i++) {
      const expected = code(i);
      assert.equal(await page.locator('#levelNo').innerText(), expected);
      if (i === TUTORIAL + 2) await page.screenshot({ path: out + '/01-oyun.png' });
      if (i === TUTORIAL + 72) await page.screenshot({ path: out + '/03-usta-bolum.png' });
      if (levels.length > TUTORIAL + 125 && (i === TUTORIAL + 85 || i === TUTORIAL + 105 || i === TUTORIAL + 125)) {
        const half = Math.ceil(levels[i].paths.length / 2);
        for (let g = 0; g < half; g++) await page.evaluate((route) => route.forEach(([r, c]) => step(r, c)), levels[i].paths[g]);
        await page.waitForTimeout(1500);
        await page.screenshot({ path: out + '/' + { 88: '08-kopru', 108: '09-ok', 128: '10-portal' }[i] + '.png' });
        await page.evaluate(() => init(level));
      }
      for (let g = 0; g < levels[i].paths.length; g++) {
        if (i < TUTORIAL + PACK) for (const p of levels[i].paths[g]) await cell(page, p).click({ force: true });
        else await page.evaluate((route) => route.forEach(([r, c]) => step(r, c)), levels[i].paths[g]);
        if (i === TUTORIAL && g === 1) {
          await page.waitForTimeout(1800);
          await page.screenshot({ path: out + '/02-baglanti.png' });
        }
      }
      assert.equal(await page.locator('#victory').isVisible(), true, 'Level ' + (i + 1) + ' did not finish');
      results.levels.push({ level: expected, moves: Number(await page.locator('#moves').innerText()) });
      if (i < levels.length - 1) await page.locator('#next').click();
    }
    await page.reload();
    await page.locator('#levelsOpen').click();
    assert.equal(await page.locator('#packList button').count(), levels.length, 'Level list shows every level');
    assert.equal(await page.locator('#packList button:disabled').count(), 0, 'Progress was not saved');
    await page.screenshot({ path: out + '/05-bolumler.png' });
    await page.locator('#levelsClose').click();
    assert.equal(await page.locator('#rules').isVisible(), false, 'Rules should not reopen for returning players');
    assert.equal(await page.locator('#levelNo').innerText(), code(levels.length - 1), 'Game should resume at the last played level');
    assert.equal(await page.evaluate(() => window.bbBack()), false, 'Back button exits when nothing is open');
    await page.context().close();

    // 4) Yalnızca ipucu ile her bölümü çöz: ipucu her durumda bir çözüme götürmeli
    page = await newPage(() => localStorage.setItem('bb_rules_seen', '1'));
    results.hintSolved = [];
    for (let i = 0; i < levels.length; i++) {
      const steps = await page.evaluate((i) => {
        init(i);
        let n = 0;
        while (!won && n < 400) {
          hintCell = null;
          smartHint();
          if (!hintCell) return -1;
          const [r, c] = hintCell.split(',').map(Number);
          step(r, c);
          n++;
        }
        return won ? n : -1;
      }, i);
      assert(steps > 0, 'Hint-only play failed on level ' + (i + 1));
      results.hintSolved.push(steps);
    }

    // 4b) Günün Bulmacası: her gün aynı, çözülünce seri artar, gün atlanınca sıfırlanır
    const dailyRes = await page.evaluate(async () => {
      const solve = () => {
        let n = 0;
        while (!won && n < 400) {
          hintCell = null;
          smartHint();
          const [r, c] = hintCell.split(',').map(Number);
          step(r, c);
          n++;
        }
        return won;
      };
      const wait = () => new Promise((r) => setTimeout(r, 80));
      const out = {};
      daily = { last: yesterdayKey(), streak: 4, best: 4, solved: 4, points: 0 };
      playDaily();
      await wait();
      out.same = JSON.stringify(LEVELS[DAILY]) === JSON.stringify(Daily.generate(todayKey()));
      out.solved = solve();
      out.streak = daily.streak;
      out.backFromDaily = window.bbBack() && level !== DAILY;
      daily = { last: '2000-01-01', streak: 9, best: 9, solved: 9, points: 0 };
      playDaily();
      await wait();
      solve();
      out.reset = daily.streak;
      out.best = daily.best;
      return out;
    });
    assert(dailyRes.same && dailyRes.solved, 'Daily puzzle must be deterministic and solvable');
    assert.equal(dailyRes.streak, 5, 'Solving after yesterday extends the streak');
    assert(dailyRes.backFromDaily, 'Back button leaves the daily puzzle');
    assert.equal(dailyRes.reset, 1, 'A missed day restarts the streak');
    assert.equal(dailyRes.best, 9, 'Best streak is kept');
    results.daily = dailyRes;
    await page.evaluate(() => playDaily());
    await page.waitForTimeout(300);
    await page.screenshot({ path: out + '/06-gunluk.png' });

    // 5) Farklı ama geçerli bir yol: ipucu oyuncunun yolundan devam etmeli
    const alt = await page.evaluate(() => {
      for (let i = 0; i < LEVELS.length; i++) {
        init(i);
        const l = LEVELS[i];
        const sol = Solver.solve(l, { guided: false, budget: 1e6 });
        const differs = sol.routes.findIndex((r, g) => JSON.stringify(r) !== JSON.stringify(l.paths[g]));
        if (differs !== 0) continue;
        const route = sol.routes[0];
        for (const [r, c] of route.slice(0, -1)) step(r, c);
        hintCell = null;
        smartHint();
        const last = route[route.length - 1];
        return { level: i, ok: hintCell === last.join(',') };
      }
      return null;
    });
    assert(alt && alt.ok, 'Hint should continue an alternative valid route');
    results.alternativeRoute = alt;

    // 6) Çıkmaz: sonraki bağlantıları kapatan bir yol uyarı vermeli, ipucu o yolu işaret etmeli
    const dead = await page.evaluate(() => {
      for (let i = 0; i < LEVELS.length; i++) {
        const l = LEVELS[i];
        if (l.paths.length < 2) continue;
        // 1. çift için sonrakileri kapatan bir rota ara
        const n = l.n, walls = new Set(l.walls.map((p) => p.join(',')));
        const ends = new Set(l.paths.flatMap((p, g) => (g ? [p[0].join(','), p[p.length - 1].join(',')] : [])));
        const gates = new Set((l.gates || []).map((g) => g.at.join(',')));
        const target = l.paths[0][l.paths[0].length - 1].join(',');
        const need = l.checkpoints[0].map((p) => p.join(','));
        let found = null, budget = 20000;
        const dfs = (path, seen) => {
          if (found || --budget < 0) return;
          const [r, c] = path[path.length - 1];
          for (const [dr, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
            const p = [r + dr, c + dc], k = p.join(',');
            if (p[0] < 0 || p[1] < 0 || p[0] >= n || p[1] >= n || seen.has(k) || walls.has(k) || ends.has(k) || gates.has(k)) continue;
            if (k === target) {
              const full = path.concat([p]);
              if (!need.every((x) => full.some((q) => q.join(',') === x))) continue;
              const res = Solver.solve(l, { fixed: { 0: full }, budget: 60000 });
              if (res.status === 'unsolvable') { found = full; return; }
              continue;
            }
            seen.add(k); path.push(p); dfs(path, seen); path.pop(); seen.delete(k);
          }
        };
        dfs([l.paths[0][0]], new Set([l.paths[0][0].join(',')]));
        if (!found) continue;
        init(i);
        for (const [r, c] of found) step(r, c);
        const warned = document.getElementById('msg').textContent.includes('kapatıyor');
        hintCell = null;
        const msg = smartHint();
        const pointsToStart = hintCell === l.paths[0][0].join(',');
        // Yolu baştan çizmek sonrakileri sıfırlar
        step(...l.paths[0][0]);
        const reset = paths[0].length === 1 && active === 0;
        return { level: i, warned, pointsToStart, reset, msg };
      }
      return null;
    });
    assert(dead, 'Could not construct a dead-end scenario');
    assert(dead.warned, 'Blocking route should trigger a warning');
    assert(dead.pointsToStart, 'Hint should point at the blocking route start');
    assert(dead.reset, 'Tapping BAŞLA should restart a finished route');
    results.deadEnd = dead;

    // 7) Kristale uğramadan hedefe girilemez
    const crystal = await page.evaluate(() => {
      const i = LEVELS.findIndex((l) => l.checkpoints[0].length);
      init(i);
      const l = LEVELS[i];
      const before = moves;
      const end = l.paths[0][l.paths[0].length - 1];
      // Hedefe kristalsiz ulaşmaya çalış: tasarım yolunu kristalden önce kesip hedefe komşu olana dek BFS
      const solved = Solver.solve({ ...l, checkpoints: l.checkpoints.map(() => []) }, { guided: false, budget: 1e6 });
      const route = solved.routes[0];
      const skips = !l.checkpoints[0].every((cp) => route.some((p) => p.join(',') === cp.join(',')));
      for (const [r, c] of route) step(r, c);
      return { skips, finished: finished(0), endInPath: paths[0].some((p) => p.join(',') === end.join(',')) };
    });
    if (crystal.skips) assert(!crystal.finished && !crystal.endInPath, 'Target must refuse a route without its crystal');
    await page.context().close();

    // 8) v1.1 kaydı taşınmalı: eğitim eklenir, yıldızlar bölümleriyle yeni yerlerine gider
    page = await newPage(() => {
      if (!localStorage.getItem('bb_progress_v3'))
        localStorage.setItem('nexus_progress_v2', JSON.stringify({ unlocked: 9, best: [500, 600, 700, 800, 900, 1000, 1100, 1200, 1300], stars: [3, 2, 3, 1, 3, 2, 3, 3, 2], legacy: 0 }));
    });
    const migrated = await page.evaluate(() => ({ unlocked, current, stars: stars.slice(), score, level }));
    assert.equal(await page.locator('#rules').isVisible(), false, 'Returning players skip the rules dialog');
    assert.deepEqual(migrated.stars.slice(0, TUTORIAL + 8), [0, 0, 0, 3, 2, 3, 1, 3, 2, 3, 3]);
    assert.equal(migrated.stars[TUTORIAL + 16], 2, 'Old level 9 stars move with it to its new place (17)');
    assert(migrated.unlocked >= TUTORIAL + 17, 'Migrated progress unlocks the moved level');
    assert.equal(migrated.score, 8100, 'Score must survive migration');
    assert.equal(migrated.level, TUTORIAL + 8, 'Resume at the first unfinished level (9)');
    results.migration = migrated;
    await page.setViewportSize({ width: 360, height: 640 });
    await page.evaluate(() => init(TUTORIAL + 52));
    await page.screenshot({ path: out + '/04-kucuk-ekran.png' });
    await page.context().close();

    // 9) Paylaş düğmesi ve puan isteme: Flutter kanalına doğru mesajlar gitmeli
    page = await newPage(() => {
      localStorage.setItem('bb_rules_seen', '1');
      window.__native = [];
      window.BBNative = { postMessage: (m) => window.__native.push(JSON.parse(m)) };
    });
    const native2 = await page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const reviews = () => window.__native.filter((m) => m.type === 'review').length;
      const out = { before: 0 };
      for (let i = 0; i < 14; i++) {
        init(TUTORIAL + i);
        const l = LEVELS[level];
        for (let g = 0; g < l.paths.length; g++) for (const [r, c] of l.paths[g]) step(r, c);
        if (!won) return { won: false, at: i };
        await wait(i === 9 || i === 13 ? 1800 : 50);
        if (i === 8) {
          await wait(1800);
          out.before = reviews();
        }
        if (i === 9) out.reviews = reviews();
      }
      out.won = true;
      out.again = reviews();
      out.asked = localStorage.getItem('bb_review_v1');
      return out;
    });
    assert(native2.won, 'Design route solves the level: ' + JSON.stringify(native2));
    assert.equal(native2.before, 0, 'No review request before 10 main levels');
    assert.equal(native2.reviews, 1, 'Review requested once after the 10th+ main level with 3 stars');
    assert.equal(native2.again, 1, 'Review is not requested again before the next milestone');
    assert.equal(native2.asked, '1');
    await page.locator('#shareBtn').click();
    const shared = await page.evaluate(() => window.__native.filter((m) => m.type === 'share').pop());
    assert(shared && shared.text.includes('1-14 bölümünü geçtim') && shared.text.includes('★★★'), 'Share text names the level and stars: ' + JSON.stringify(shared));
    assert(shared.text.includes('https://play.google.com/store/apps/details?id=com.teknolojix.dugum_labirenti'), 'Share text links the store');
    await page.evaluate(() => {
      daily = { last: '2000-01-01', streak: 0, best: 0, solved: 0, points: 0 };
      playDaily();
    });
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      const l = LEVELS[level];
      for (let g = 0; g < l.paths.length; g++) for (const [r, c] of l.paths[g]) step(r, c);
    });
    await page.locator('#shareBtn').click();
    const sharedDaily = await page.evaluate(() => window.__native.filter((m) => m.type === 'share').pop().text);
    assert(sharedDaily.includes('Günün Bulmacası') && sharedDaily.includes('🔥 1 gün seri'), 'Daily share text: ' + sharedDaily);
    results.native = { ...native2, shared: shared.text, sharedDaily };
    await page.screenshot({ path: out + '/07-paylas.png' });
    await page.context().close();

    // 10) Yeni mekanikler: yanlış yönde ok, köprüde dönme, portal ışınlanması reddedilir/çalışır
    page = await newPage(() => localStorage.setItem('bb_rules_seen', '1'));
    const mech = await page.evaluate(() => {
      const out = {};
      // Ok: 5x5 tahta, (2,2) sağa ok
      LEVELS[ENDLESS] = { n: 5, paths: [[[2, 0], [2, 1], [2, 2], [2, 3], [2, 4]]], walls: [], checkpoints: [[]], arrows: [{ at: [2, 2], d: 3 }] };
      init(ENDLESS);
      step(2, 0); step(2, 1); step(1, 1); step(1, 2);
      const before = paths[0].length;
      step(2, 2); // (1,2)'den aşağı: ok sağa bakıyor, girilemez
      out.arrowBlocked = paths[0].length === before;
      // Köprü: 1. yol (2,0)->(2,4) yatay, 2. yol (0,2)->(4,2) dikey, (2,2) köprü
      LEVELS[ENDLESS] = { n: 5, paths: [[[2, 0], [2, 1], [2, 2], [2, 3], [2, 4]], [[0, 2], [1, 2], [2, 2], [3, 2], [4, 2]]], walls: [], checkpoints: [[], []], bridges: [[2, 2]] };
      init(ENDLESS);
      step(2, 0); step(2, 1); step(2, 2);
      const b0 = paths[0].length;
      step(1, 2); // köprüde dönmeye çalış
      out.bridgeTurnBlocked = paths[0].length === b0;
      [[2, 3], [2, 4]].forEach(([r, c]) => step(r, c));
      [[0, 2], [1, 2], [2, 2], [3, 2], [4, 2]].forEach(([r, c]) => step(r, c));
      out.bridgeCrossWon = won;
      // Portal: (2,1) ve (2,3) eş; yol (2,0)->(2,1)=>(2,3)->(2,4), (2,2) duvar
      LEVELS[ENDLESS] = { n: 5, paths: [[[2, 0], [2, 1], [2, 3], [2, 4]]], walls: [[2, 2]], checkpoints: [[]], portals: [[[2, 1], [2, 3]]] };
      init(ENDLESS);
      step(2, 0); step(2, 1);
      out.teleported = paths[0].map((p) => p.join(',')).join(' ');
      step(2, 4);
      out.portalWon = won;
      out.portalMoves = moves;
      out.portalOpt = optimalMoves(level);
      return out;
    });
    assert(mech.arrowBlocked, 'Arrow cell must refuse entry against its direction');
    assert(mech.bridgeTurnBlocked, 'Paths cannot turn on a bridge');
    assert(mech.bridgeCrossWon, 'Two paths cross on a bridge');
    assert.equal(mech.teleported, '2,0 2,1 2,3', 'Portal teleports to its pair');
    assert(mech.portalWon && mech.portalMoves === mech.portalOpt, 'Portal level solves with optimal moves: ' + JSON.stringify(mech));
    results.mechanics = mech;

    // 11) Sonsuz mod, görevler, rozetler ve temalar
    const solvedBefore = await page.evaluate(() => endless.solved);
    await page.locator('#endlessOpen').click();
    await page.locator('#endlessList button').nth(1).click();
    await page.waitForFunction(() => level === ENDLESS && !$('msg').textContent.includes('hazırlanıyor'));
    const endlessRes = await page.evaluate(() => {
      let k = 0;
      while (!won && k < 600) {
        hintCell = null;
        smartHint();
        const [r, c] = hintCell.split(',').map(Number);
        step(r, c);
        k++;
      }
      return { won, solved: endless.solved, next: $('next').textContent, quests: quests.ids.length, prog: quests.prog };
    });
    assert(endlessRes.won && endlessRes.solved === solvedBefore + 1 && endlessRes.next.includes('Yeni bulmaca'), 'Endless puzzle solved: ' + JSON.stringify(endlessRes));
    assert.equal(endlessRes.quests, 3, 'Three daily quests');
    await page.locator('#next').click();
    await page.waitForFunction(() => level === ENDLESS && !won && !$('msg').textContent.includes('hazırlanıyor'));
    assert.equal(await page.evaluate(() => window.bbBack() && level !== ENDLESS), true, 'Back leaves endless mode');
    await page.evaluate(() => {
      stars = LEVELS.slice(0, LEVEL_COUNT).map(() => 3);
      saveProgress();
    });
    await page.locator('#goalsOpen').click();
    assert.equal(await page.locator('#questList .quest').count(), 3);
    await page.locator('#themeList button', { hasText: 'Gece' }).click();
    assert.equal(await page.evaluate(() => document.body.classList.contains('theme-night')), true, 'Theme applies');
    await page.screenshot({ path: out + '/11-hedefler.png' });
    await page.locator('#goalsClose').click();
    await page.screenshot({ path: out + '/12-gece-temasi.png' });
    results.endless = endlessRes;
    await page.context().close();

    // 12) Reklamlar: tarayıcıda hiç yok; uygulamada yalnızca bölüm aralarında, sınırlı sıklıkta ve isteğe bağlı ödüllü ipucu
    page = await newPage(() => {
      localStorage.setItem('bb_rules_seen', '1');
      window.__native = [];
      window.BBNative = { postMessage: (m) => window.__native.push(JSON.parse(m)) };
    });
    const ads = await page.evaluate(async (lv) => {
      const sent = () => window.__native.filter((m) => m.type === 'ad').map((m) => m.kind);
      const solve = (n) => { init(n); lv[n].paths.forEach((r) => r.forEach(([a, c]) => step(a, c))); document.getElementById('next').click(); };
      const out = {};
      // Reklam hazır değilken ipucu doğrudan verilir
      init(TUTORIAL + 8);
      document.getElementById('hint').click();
      out.directHint = [document.getElementById('hintAsk').hidden, hintsUsed];
      bbAdsState({ ready: { interstitial: true, rewarded: true }, privacy: true });
      // Eğitim ve ilk bölümlerde geçiş reklamı yok
      for (let i = 0; i < TUTORIAL + 6; i++) solve(i);
      out.earlyAds = sent().length;
      // Sonra 3 bölümde bir, en az 3 dakika arayla
      for (let i = TUTORIAL + 6; i < TUTORIAL + 12; i++) { bbAdsState({ ready: { interstitial: true, rewarded: true }, privacy: true }); solve(i); }
      out.laterAds = sent().filter((k) => k === 'interstitial').length;
      // Ödüllü ipucu yıldız düşürmez; izlemeden kapatılırsa ipucu verilmez
      init(TUTORIAL + 20);
      bbAdsState({ ready: { interstitial: true, rewarded: true }, privacy: true });
      document.getElementById('hint').click();
      out.askShown = !document.getElementById('hintAsk').hidden;
      document.getElementById('hintAd').click();
      out.rewardedSent = sent().includes('rewarded');
      bbAdResult('rewarded', true);
      out.afterReward = [hintsUsed, document.getElementById('msg').textContent.startsWith('📺')];
      bbAdsState({ ready: { interstitial: true, rewarded: true }, privacy: true });
      document.getElementById('hint').click();
      document.getElementById('hintAd').click();
      bbAdResult('rewarded', false);
      out.afterSkip = hintsUsed;
      bbAdsState({ ready: { interstitial: true, rewarded: true }, privacy: true });
      document.getElementById('hint').click();
      document.getElementById('hintFree').click();
      out.afterFree = hintsUsed;
      document.getElementById('rulesOpen').click();
      document.getElementById('privacyOpen').click();
      document.getElementById('adPrivacy').click();
      out.privacy = window.__native.some((m) => m.type === 'privacyOptions');
      return out;
    }, levels);
    assert.deepEqual(ads.directHint, [true, 1], 'Without a loaded ad the hint is given directly');
    assert.equal(ads.earlyAds, 0, 'No ads during the tutorial and the first levels');
    assert.equal(ads.laterAds, 1, 'At most one interstitial in 6 levels (every 3 levels, 3 minute gap)');
    assert.equal(ads.askShown && ads.rewardedSent, true, 'Rewarded hint is offered and requested');
    assert.deepEqual(ads.afterReward, [0, true], 'Rewarded hint does not cost stars');
    assert.equal(ads.afterSkip, 0, 'Skipped rewarded ad gives no hint');
    assert.equal(ads.afterFree, 1, 'Free hint still costs a star');
    assert.equal(ads.privacy, true, 'Ad privacy options reachable');
    results.ads = ads;
    await page.context().close();

    // 13) Güncelleme penceresi: yeni sürüm bildirilince açılır, "Daha sonra" 3 gün susturur, "Şimdi güncelle" Play'e iletir
    page = await newPage(() => {
      localStorage.setItem('bb_rules_seen', '1');
      window.__native = [];
      window.BBNative = { postMessage: (m) => window.__native.push(JSON.parse(m)) };
    });
    assert.equal(await page.locator('#update').isVisible(), false, 'No update dialog without an update');
    assert.equal(await page.evaluate(() => bbUpdateAvailable({ code: 11 })), true);
    assert.equal(await page.locator('#update').isVisible(), true, 'Update dialog opens');
    await page.waitForTimeout(700);
    await page.screenshot({ path: out + '/13-guncelleme.png' });
    await page.locator('#updateLater').click();
    assert.equal(await page.locator('#update').isVisible(), false);
    assert.equal(await page.evaluate(() => bbUpdateAvailable({ code: 11 })), false, 'Snoozed for the same version');
    assert.equal(await page.evaluate(() => bbUpdateAvailable({ code: 12 })), true, 'A newer version asks again');
    assert.equal(await page.evaluate(() => window.bbBack()), true, 'Back button closes the update dialog');
    await page.evaluate(() => { localStorage.removeItem('bb_update_v1'); bbUpdateAvailable({ code: 12 }); });
    await page.locator('#updateNow').click();
    assert.equal(await page.evaluate(() => window.__native.some((m) => m.type === 'update')), true, 'Update request sent to Play');
    await page.context().close();

    assert.deepEqual(errors, [], 'Browser errors');
    fs.writeFileSync(out + '/gameplay-test.json', JSON.stringify({ ...results, errors }, null, 2));
    console.log('PASS: ' + levels.length + ' levels played and solved by hints alone; daily puzzle and streak, level select, rules dialog, alternative routes, dead-end warning, route restart, crystal rule, save migration and persistence, share and review prompts, bridges, arrows, portals, endless mode, quests, themes, ad placement and update dialog verified.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
