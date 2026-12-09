// Bir bölümün tasarım yollarının oyun kurallarına uyduğunu doğrular (köprü, ok, portal dahil).
// Kullanım: checkDesign(level) — kural ihlalinde hata fırlatır.
const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const key = (p) => p.join(',');
const dirOf = (a, b) => DIRS.findIndex(([dr, dc]) => a[0] + dr === b[0] && a[1] + dc === b[1]);

function checkDesign(l, tag = 'level') {
  const fail = (msg) => {
    throw new Error(tag + ': ' + msg);
  };
  const inside = (p) => p[0] >= 0 && p[0] < l.n && p[1] >= 0 && p[1] < l.n;
  const bridges = new Set((l.bridges || []).map(key));
  const arrows = new Map((l.arrows || []).map((a) => [key(a.at), a.d]));
  const partner = new Map();
  for (const [a, b] of l.portals || []) {
    if (partner.has(key(a)) || partner.has(key(b)) || key(a) === key(b)) fail('portal reused');
    partner.set(key(a), key(b));
    partner.set(key(b), key(a));
  }
  // Özel hücreler birbirinden ayrık olmalı
  const specials = [
    ...l.paths.flatMap((p) => [p[0], p[p.length - 1]]),
    ...l.checkpoints.flat(),
    ...(l.gates || []).map((g) => g.at),
    ...(l.bridges || []),
    ...(l.arrows || []).map((a) => a.at),
    ...(l.portals || []).flat(),
    ...l.walls,
  ];
  const seen = new Set();
  for (const p of specials) {
    if (!inside(p)) fail('special cell outside board ' + key(p));
    if (seen.has(key(p))) fail('special cells overlap at ' + key(p));
    seen.add(key(p));
  }
  for (const a of l.arrows || []) if (!(a.d >= 0 && a.d < 4)) fail('arrow direction invalid');
  const users = new Map(); // hücre -> [{g, axis}]
  l.paths.forEach((route, g) => {
    if (route.length < 2) fail('route too short');
    route.forEach((p, i) => {
      if (!inside(p)) fail('cell outside board');
      const k = key(p);
      const prev = route[i - 1], next = route[i + 1];
      const viaPortal = (q) => q && partner.get(k) === key(q);
      if (next && dirOf(p, next) < 0 && !viaPortal(next)) fail('route disconnected at ' + k);
      if (partner.has(k) && !viaPortal(prev) && !viaPortal(next)) fail('portal entered without teleport at ' + k);
      let axis = -1;
      if (bridges.has(k)) {
        if (!prev || !next) fail('bridge at route end');
        const d1 = dirOf(prev, p), d2 = dirOf(p, next);
        if (d1 !== d2 || d1 < 0) fail('route must go straight over bridge ' + k);
        axis = d1 < 2 ? 0 : 1;
      }
      if (arrows.has(k)) {
        const d = arrows.get(k);
        if (!prev || !next || dirOf(prev, p) !== d || dirOf(p, next) !== d) fail('route against arrow at ' + k);
      }
      if (!users.has(k)) users.set(k, []);
      users.get(k).push({ g, axis });
    });
  });
  for (const [k, list] of users) {
    if (list.length === 1) continue;
    if (!bridges.has(k) || list.length !== 2 || list[0].axis === list[1].axis || list[0].g === list[1].g)
      fail('route overlap ' + k);
  }
  for (const p of l.walls) if (users.has(key(p))) fail('wall blocks solution');
  l.checkpoints.forEach((cs, g) => {
    for (const cp of cs) {
      const idx = l.paths[g].findIndex((p) => key(p) === key(cp));
      if (!(idx > 0 && idx < l.paths[g].length - 1)) fail('crystal must be inside its route');
    }
  });
  for (const gate of l.gates || []) {
    if (!(gate.after >= 0 && gate.after < l.paths.length - 1)) fail('gate trigger invalid');
    const owner = l.paths.findIndex((r) => r.some((p) => key(p) === key(gate.at)));
    if (!(owner > gate.after)) fail('gate must sit on a later route than its trigger');
  }
}
module.exports = { checkDesign };
