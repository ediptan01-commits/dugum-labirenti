// Bölüm verisini ve oyun betiğini doğrular; çözücüyle her bölümün gerçekten çözülebildiğini
// kontrol eder ve zorluk etiketlerinin ölçülen değerlerle uyumlu olduğunu raporlar.
const vm = require('node:vm');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('assets/game.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/);
assert(script, 'Gameplay JavaScript missing');
new vm.Script(script[1], { filename: 'game-inline.js' });
console.log('OK: game JavaScript parses.');

const literal = (name) => {
  const m = html.match(new RegExp('const ' + name + ' = (\\[[\\s\\S]*?\\n\\]);'));
  assert(m, name + ' not found');
  return vm.runInNewContext(m[1]);
};
const LEVELS = literal('LEVELS');
const COLORS = JSON.parse(html.match(/const COLORS = (\[[^\]]*\]);/)[1]);
const PACK_SIZE = +html.match(/const PACK_SIZE = (\d+);/)[1];
const NAMES = literal('NAMES');
const DIFFS = JSON.parse(html.match(/const DIFFS = (\[[^\]]*\]);/)[1]);
const TUTORIAL = +html.match(/const TUTORIAL = (\d+);/)[1];
const solverSrc = html.match(/\/\/ ==== SOLVER BEGIN ====([\s\S]*?)\/\/ ==== SOLVER END ====/);
assert(solverSrc, 'Solver block missing');
const Solver = vm.runInNewContext(solverSrc[1] + ';Solver');

assert.equal(TUTORIAL, 3, 'Three tutorial levels expected');
assert.equal(PACK_SIZE, 20, 'Packs of 20 levels');
assert.equal(LEVELS.length, TUTORIAL + 4 * PACK_SIZE, 'Exactly 4 packs (80 main levels) required');
assert.equal(NAMES.length, LEVELS.length, 'Every level needs a name');
assert.equal(DIFFS.length, LEVELS.length, 'Every level needs a difficulty');

const key = (p) => p.join(',');
for (let i = 0; i < LEVELS.length; i++) {
  const l = LEVELS[i], tag = 'level ' + (i + 1);
  assert(l.n >= 5 && l.n <= 10, tag + ' size');
  assert(i < TUTORIAL || l.n >= 7, tag + ' main levels are at least 7x7');
  assert.equal(l.paths.length, l.checkpoints.length, tag + ' checkpoints per pair');
  assert(l.paths.length <= COLORS.length, tag + ' more pairs than colours');
  const occupied = new Set(), ends = new Set();
  for (let g = 0; g < l.paths.length; g++) {
    const route = l.paths[g];
    assert(route.length >= 2, tag + ' route too short');
    for (let j = 0; j < route.length; j++) {
      const p = route[j], k = key(p);
      assert(p[0] >= 0 && p[0] < l.n && p[1] >= 0 && p[1] < l.n, tag + ' cell outside board');
      assert(!occupied.has(k), tag + ' route overlap ' + k);
      occupied.add(k);
      if (j > 0) assert.equal(Math.abs(p[0] - route[j - 1][0]) + Math.abs(p[1] - route[j - 1][1]), 1, tag + ' route disconnected');
    }
    ends.add(key(route[0]));
    ends.add(key(route[route.length - 1]));
    for (const cp of l.checkpoints[g]) {
      const idx = route.findIndex((p) => key(p) === key(cp));
      assert(idx > 0 && idx < route.length - 1, tag + ' crystal must be inside its route');
    }
  }
  for (const p of l.walls) assert(!occupied.has(key(p)), tag + ' wall blocks solution');
  for (const gate of l.gates || []) {
    assert(gate.after >= 0 && gate.after < l.paths.length - 1, tag + ' gate trigger invalid');
    const owner = l.paths.findIndex((r) => r.some((p) => key(p) === key(gate.at)));
    assert(owner > gate.after, tag + ' gate must sit on a later route than its trigger');
    assert(!ends.has(key(gate.at)), tag + ' gate on an endpoint');
  }
  const res = Solver.solve(l, { budget: 2e6 });
  assert.equal(res.status, 'solved', tag + ' solver could not solve the level');
}
console.log('OK: ' + LEVELS.length + ' levels — routes, walls, crystals, gates and solver check.');

// Aynı bulmacanın döndürülmüş/aynalanmış kopyası olmamalı.
const transforms = [
  (r, c) => [r, c], (r, c, n) => [c, n - 1 - r], (r, c, n) => [n - 1 - r, n - 1 - c], (r, c, n) => [n - 1 - c, r],
  (r, c, n) => [r, n - 1 - c], (r, c, n) => [n - 1 - r, c], (r, c) => [c, r], (r, c, n) => [n - 1 - c, n - 1 - r],
];
const signature = (l, t) => {
  const m = (p) => t(p[0], p[1], l.n).join(',');
  return JSON.stringify([l.walls.map(m).sort(), l.paths.map((p) => [m(p[0]), m(p[p.length - 1])].sort().join('|')).sort()]);
};
for (let i = 0; i < LEVELS.length; i++)
  for (let j = i + 1; j < LEVELS.length; j++)
    if (LEVELS[i].n === LEVELS[j].n)
      for (const t of transforms)
        assert.notEqual(signature(LEVELS[i], transforms[0]), signature(LEVELS[j], t), `levels ${i + 1} and ${j + 1} are copies`);
console.log('OK: no duplicated or mirrored levels.');

// Zorluk: kör arama eforu (çok = zor) ve çözüm sayısı (çok = kolay) birleşimi.
function difficulty(i) {
  if (i < TUTORIAL) return { label: 'Eğitim' };
  const l = LEVELS[i];
  const blind = Solver.solve(l, { budget: 1e6, guided: false }).nodes;
  const count = Solver.solve(l, { count: true, limit: 3000, budget: 1e6, guided: false }).count;
  const score = Math.log(blind + 1) - 0.5 * Math.log(Math.max(1, count)) + 0.3 * (l.gates || []).length + 0.3 * l.n;
  const label = score < 3 ? 'Kolay' : score < 4.5 ? 'Orta' : score < 6 ? 'Zor' : score < 8 ? 'Çok zor' : score < 10 ? 'Uzman' : 'Efsane';
  return { label, blind, count, score: +score.toFixed(2) };
}
const code = (i) => (i < TUTORIAL ? 'E' + (i + 1) : Math.floor((i - TUTORIAL) / PACK_SIZE) + 1 + '-' + (((i - TUTORIAL) % PACK_SIZE) + 1));
const report = LEVELS.map((_, i) => ({ level: code(i), ...difficulty(i) }));
console.table(report);
report.forEach((r, i) => assert.equal(DIFFS[i], r.label, 'difficulty label of level ' + r.level));
console.log('OK: difficulty labels match measured difficulty.');
