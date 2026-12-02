// ================================================================
//  MAHJONG CONNECT — PewPlay
//  @bg #123a2c
//  @accent #e0b45a
//  @files art.js
//  Shisen-sho: si tolgono due tessere uguali se si possono collegare
//  con una linea di al massimo tre segmenti (due curve) che passa solo
//  da celle vuote, anche fuori dal bordo. Disposizione costruita al
//  contrario, quindi sempre risolvibile. Tessere d'avorio con dorso
//  verde e caratteri cinesi veri per le serie dei caratteri e degli onori.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;
  const GAME_ID = 'mahjong-connect';
  const SIZES = [{ c: 10, r: 6, label: 'Small' }, { c: 14, r: 8, label: 'Medium' }, { c: 17, r: 8, label: 'Large' }];
  const NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'], WIND = ['東', '南', '西', '北'];
  const KINDS = []; for (const s of ['d', 'b', 'c']) for (let v = 1; v <= 9; v++) KINDS.push({ s, v }); for (let v = 0; v < 4; v++) KINDS.push({ s: 'w', v }); for (let v = 0; v < 3; v++) KINDS.push({ s: 'g', v });

  let sizeIdx = 0, frozen = false;
  let G = null, geo = {};

  // ── COLLEGAMENTO (al massimo due curve) ─────────
  function connect(b, C, R, a, z) {
    // BFS per direzioni con conteggio delle curve, su una griglia allargata di una cella per lato
    const W = C + 2, H = R + 2, idx = (x, y) => y * W + x, ax = a % C + 1, ay = Math.floor(a / C) + 1, zx = z % C + 1, zy = Math.floor(z / C) + 1;
    const free = (x, y) => x < 0 || y < 0 || x >= W || y >= H ? false : (x === 0 || y === 0 || x === W - 1 || y === H - 1) ? true : (x === zx && y === zy) || b[(y - 1) * C + (x - 1)] === null;
    const D = [[1, 0], [-1, 0], [0, 1], [0, -1]], best = new Int8Array(W * H * 4).fill(9), prev = new Int32Array(W * H * 4).fill(-1), q = [];
    for (let d = 0; d < 4; d++) { const x = ax + D[d][0], y = ay + D[d][1]; if (free(x, y)) { best[idx(x, y) * 4 + d] = 0; q.push([x, y, d, 0]); prev[idx(x, y) * 4 + d] = -2; } }
    for (let h = 0; h < q.length; h++) {
      const [x, y, d, t] = q[h];
      if (x === zx && y === zy) {
        const pts = [[zx, zy]]; let cx = x, cy = y, cd = d;
        while (true) { const p = prev[idx(cx, cy) * 4 + cd]; if (p === -2) break; const px = Math.floor(p / 4) % W, py = Math.floor(Math.floor(p / 4) / W), pd = p % 4; if (pd !== cd) pts.push([px, py]); cx = px; cy = py; cd = pd; }
        pts.push([ax, ay]); return pts.reverse().map(([x2, y2]) => [x2 - 1, y2 - 1]);
      }
      for (let nd = 0; nd < 4; nd++) {
        const nt = t + (nd === d ? 0 : 1); if (nt > 2) continue;
        const nx = x + D[nd][0], ny = y + D[nd][1]; if (!free(nx, ny)) continue;
        const k = idx(nx, ny) * 4 + nd; if (best[k] <= nt) continue;
        best[k] = nt; prev[k] = idx(x, y) * 4 + d;
        q.push([nx, ny, nd, nt]);
      }
    }
    return null;
  }
  // celle raggiungibili da a con al massimo tre segmenti: vuote (empty) e tessere colpite (hit)
  function reach(b, C, R, a) {
    const W = C + 2, H = R + 2, D = [[1, 0], [-1, 0], [0, 1], [0, -1]], empty = new Set(), hit = new Set();
    const occ = (x, y) => x >= 1 && y >= 1 && x <= C && y <= R && b[(y - 1) * C + (x - 1)] !== null;
    let starts = [[a % C + 1, Math.floor(a / C) + 1]]; const seen = new Uint8Array(W * H);
    for (let lvl = 0; lvl < 3; lvl++) {
      const nxt = [];
      for (const [sx, sy] of starts) for (const [dx, dy] of D) {
        let x = sx + dx, y = sy + dy;
        while (x >= 0 && y >= 0 && x < W && y < H) {
          if (occ(x, y)) { hit.add((y - 1) * C + (x - 1)); break; }
          if (!seen[y * W + x]) { seen[y * W + x] = 1; nxt.push([x, y]); if (x >= 1 && y >= 1 && x <= C && y <= R) empty.add((y - 1) * C + (x - 1)); }
          x += dx; y += dy;
        }
      }
      starts = nxt;
    }
    hit.delete(a); return { empty, hit };
  }
  const same = (p, q) => p && q && p.s === q.s && p.v === q.v;
  function findMove(b, C, R) {
    for (let i = 0; i < b.length; i++) if (b[i]) { for (const j of reach(b, C, R, i).hit) if (j > i && same(b[i], b[j])) { const p = connect(b, C, R, i, j); if (p) return [i, j, p]; } }
    return null;
  }
  function deal(C, R) {
    // costruzione al contrario: ogni coppia viene posata solo se collegabile con le tessere già presenti
    const N = C * R, kinds = KINDS.slice(0, N / 4); let pool = []; for (const k of kinds) pool.push(k, k); PP.shuffle(pool);
    for (let attempt = 0; attempt < 60; attempt++) {
      const b = new Array(N).fill(null); let ok = true;
      for (const k of pool) {
        // si riempie dal centro verso il bordo: così le celle vuote restano collegate all'esterno
        const dist = i => { const x = i % C - (C - 1) / 2, y = Math.floor(i / C) - (R - 1) / 2; return Math.hypot(x / C, y / R) + Math.random() * 0.12; };
        const empty = []; for (let i = 0; i < N; i++) if (!b[i]) empty.push([i, dist(i)]);
        empty.sort((p, q) => p[1] - q[1]); let placed = false;
        for (const [a] of empty.slice(0, 8)) {
          const r = reach(b, C, R, a).empty; r.delete(a);
          const cands = [...r].map(z => [z, dist(z)]).sort((p, q) => p[1] - q[1]).slice(0, Math.max(6, Math.ceil(r.size * 0.18)));
          if (cands.length) { const z = PP.pick(cands)[0]; b[a] = { ...k }; b[z] = { ...k }; placed = true; break; }
        }
        if (!placed) { ok = false; break; }
      }
      if (ok) return b;
      PP.shuffle(pool);
    }
    return null;
  }
  function newGame() {
    const S = SIZES[sizeIdx];
    let b = null; while (!b) b = deal(S.c, S.r);
    G = { C: S.c, R: S.r, b, sel: -1, left: S.c * S.r, time: 0, hist: [], shuffles: 3, hints: 0, links: [], over: false, hint: null, combo: 0, comboT: 0, score: 0, pop: [] };
  }
  function prep() { newGame(); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }

  function tryPair(i, j) {
    const path = connect(G.b, G.C, G.R, i, j);
    if (!path) { G.sel = j; sfx.tone(200, 0.06, 'square', 0.04); return; }
    G.hist.push(G.b.slice());
    G.links.push({ path, t: 0 }); G.pop.push({ i, k: G.b[i], t: 0 }, { i: j, k: G.b[j], t: 0 });
    G.b[i] = null; G.b[j] = null; G.left -= 2; G.sel = -1; G.hint = null;
    G.combo = G.comboT > 0 ? G.combo + 1 : 1; G.comboT = 4; G.score += 10 * G.combo;
    sfx.tone(660 + G.combo * 40, 0.07, 'triangle', 0.1); sfx.noise(0.05, 0.08, 2600);
    if (!G.left) return finish(true);
    if (!findMove(G.b, G.C, G.R)) { G.stuck = true; }
  }
  function reshuffle() {
    if (G.shuffles <= 0) return;
    G.shuffles--; G.stuck = false;
    const cells = [], ks = []; G.b.forEach((k, i) => { if (k) { cells.push(i); ks.push(k); } });
    for (let t = 0; t < 200; t++) { PP.shuffle(ks); cells.forEach((c, k) => (G.b[c] = ks[k])); if (findMove(G.b, G.C, G.R)) break; }
    G.sel = -1; sfx.noise(0.3, 0.06, 1200);
    if (!findMove(G.b, G.C, G.R)) G.stuck = true;
  }
  function finish(won) {
    G.over = true;
    const t = Math.round(G.time);
    let rec = false;
    if (won) { const k = `best${sizeIdx}`, b = store.get(k, 0); rec = !b || t < b; if (rec) store.set(k, t); store.set('wins', store.get('wins', 0) + 1); sfx.win(); } else sfx.lose();
    PP.game.overDelay = 700;
    PP.result({ title: won ? 'Board cleared!' : 'No more moves', score: won ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : `${G.C * G.R - G.left}/${G.C * G.R}`, label: won ? 'time' : 'tiles cleared', record: rec && won,
      stats: [{ label: 'Points', value: G.score }, { label: 'Hints used', value: G.hints }] });
  }
  function update(dt) {
    if (!G) return;
    for (const l of G.links) l.t += dt; G.links = G.links.filter(l => l.t < 0.45);
    for (const p of G.pop) p.t += dt; G.pop = G.pop.filter(p => p.t < 0.4);
    G.comboT -= dt;
    if (!frozen && !G.over) G.time += dt;
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, rot = H > W * 1.15, C = rot ? G.R : G.C, R = rot ? G.C : G.R;
    const tw = Math.min((W - 30) / (C + 1.2), (H - 110) / (R + 1.2) / 1.3), th = tw * 1.3;
    geo = { W, H, rot, tw, th, d: tw * 0.12, ox: (W - C * tw) / 2, oy: 64 + (H - 80 - R * th) / 2 };
  }
  function cellXY(i) { // angolo in alto a sinistra della cella i (eventualmente con griglia ruotata)
    let x = i % G.C, y = Math.floor(i / G.C);
    if (geo.rot) [x, y] = [G.R - 1 - y, x];
    return { x: geo.ox + x * geo.tw, y: geo.oy + y * geo.th };
  }
  function pt(x, y) { // centro di una cella anche fuori dalla griglia
    let cx = x, cy = y; if (geo.rot) [cx, cy] = [G.R - 1 - y, x];
    return { x: geo.ox + (cx + 0.5) * geo.tw, y: geo.oy + (cy + 0.5) * geo.th };
  }
  function face(c, k, x, y, w, h) {
    const cx = x + w / 2, cy = y + h / 2, m = Math.min(w, h);
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
    const CJK = "'Noto Serif CJK SC','Songti SC','SimSun','Hiragino Mincho ProN','MS Mincho',serif";
    if (k.s === 'd') {
      const n = k.v, L = { 1: [[0, 0]], 2: [[0, -1], [0, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1.2], [1, -1.2], [-1, 0], [1, 0], [-1, 1.2], [1, 1.2]], 7: [[-1, -1.3], [0, -1], [1, -0.7], [-1, 0.4], [1, 0.4], [-1, 1.3], [1, 1.3]], 8: [[-1, -1.35], [1, -1.35], [-1, -0.45], [1, -0.45], [-1, 0.45], [1, 0.45], [-1, 1.35], [1, 1.35]], 9: [[-1, -1.2], [0, -1.2], [1, -1.2], [-1, 0], [0, 0], [1, 0], [-1, 1.2], [0, 1.2], [1, 1.2]] }[n];
      const r = n === 1 ? m * 0.36 : n <= 4 ? m * 0.17 : m * 0.125, sx = w * (n <= 4 ? 0.24 : 0.28), sy = h * (n <= 4 ? 0.22 : 0.27) / 1.2;
      L.forEach(([px, py], i) => {
        const X = cx + px * sx, Y = cy + py * sy, col = n === 1 ? '#c83a2a' : ['#1f6aa8', '#2a8a4a', '#c83a2a'][(i + (n === 7 && i < 3 ? 2 : 0)) % 3];
        c.fillStyle = col; c.beginPath(); c.arc(X, Y, r, 0, 7); c.fill();
        c.fillStyle = '#fdf8ea'; c.beginPath(); c.arc(X, Y, r * 0.72, 0, 7); c.fill();
        c.fillStyle = col; c.beginPath(); c.arc(X, Y, r * 0.5, 0, 7); c.fill();
        c.fillStyle = '#fdf8ea'; c.beginPath(); c.arc(X, Y, r * 0.18, 0, 7); c.fill();
        if (n === 1) { c.strokeStyle = '#2a8a4a'; c.lineWidth = r * 0.08; for (let a = 0; a < 8; a++) { c.beginPath(); c.arc(X + Math.cos(a * Math.PI / 4) * r * 0.62, Y + Math.sin(a * Math.PI / 4) * r * 0.62, r * 0.07, 0, 7); c.stroke(); } }
      });
    } else if (k.s === 'b') {
      if (k.v === 1) { // il passero dell'uno di bambù
        c.fillStyle = '#2a8a4a'; c.beginPath(); c.ellipse(cx, cy + h * 0.05, w * 0.22, h * 0.17, -0.3, 0, 7); c.fill();
        c.fillStyle = '#c83a2a'; c.beginPath(); c.arc(cx + w * 0.17, cy - h * 0.14, w * 0.1, 0, 7); c.fill();
        c.fillStyle = '#e8a024'; c.beginPath(); c.moveTo(cx + w * 0.26, cy - h * 0.15); c.lineTo(cx + w * 0.36, cy - h * 0.12); c.lineTo(cx + w * 0.26, cy - h * 0.1); c.fill();
        c.fillStyle = '#1f6aa8'; c.beginPath(); c.moveTo(cx - w * 0.15, cy + h * 0.05); c.lineTo(cx - w * 0.38, cy + h * 0.25); c.lineTo(cx - w * 0.2, cy + h * 0.2); c.fill();
        c.fillStyle = '#1a1a1a'; c.beginPath(); c.arc(cx + w * 0.19, cy - h * 0.16, w * 0.025, 0, 7); c.fill();
      } else {
        const n = k.v, cols = n <= 3 ? n : n <= 6 ? Math.ceil(n / 2) : 3, rows = Math.ceil(n / cols), bw = w * 0.13, bh = h * (rows === 1 ? 0.62 : rows === 2 ? 0.36 : 0.25);
        for (let i = 0; i < n; i++) {
          const col = i % cols, row = Math.floor(i / cols), rc = row === rows - 1 ? n - row * cols : cols;
          const X = cx + (col - (rc - 1) / 2) * w * 0.25 - bw / 2, Y = cy + (row - (rows - 1) / 2) * (bh + h * 0.05) - bh / 2;
          const g = (n === 5 || n === 7 || n === 9) && i === Math.floor(n / 2) ? '#c83a2a' : '#2a8a4a';
          c.fillStyle = g; c.beginPath(); c.roundRect(X, Y, bw, bh, bw * 0.4); c.fill();
          c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(X, Y + bh * 0.5 - 0.8, bw, 1.6); c.fillRect(X + bw * 0.38, Y + bh * 0.08, bw * 0.24, bh * 0.84);
        }
      }
    } else if (k.s === 'c') {
      c.fillStyle = '#1a2a4a'; c.font = `900 ${h * 0.36}px ${CJK}`; c.fillText(NUM[k.v - 1], cx, cy - h * 0.2);
      c.fillStyle = '#c83a2a'; c.font = `900 ${h * 0.38}px ${CJK}`; c.fillText('萬', cx, cy + h * 0.2);
    } else if (k.s === 'w') {
      c.fillStyle = '#1a2a4a'; c.font = `900 ${h * 0.56}px ${CJK}`; c.fillText(WIND[k.v], cx, cy + h * 0.02);
    } else if (k.s === 'g') {
      if (k.v === 0) { c.fillStyle = '#c83a2a'; c.font = `900 ${h * 0.6}px ${CJK}`; c.fillText('中', cx, cy + h * 0.02); }
      else if (k.v === 1) { c.fillStyle = '#2a8a4a'; c.font = `900 ${h * 0.56}px ${CJK}`; c.fillText('發', cx, cy + h * 0.02); }
      else { c.strokeStyle = '#1f6aa8'; c.lineWidth = m * 0.07; c.strokeRect(x + w * 0.16, y + h * 0.16, w * 0.68, h * 0.68); c.lineWidth = m * 0.03; c.strokeRect(x + w * 0.26, y + h * 0.26, w * 0.48, h * 0.48); }
    }
    c.restore();
  }
  function tileSprite(k, tw, th) {
    return A.sprite(`mjc_${k.s}${k.v}_${Math.round(tw)}`, Math.round(tw + geo.d * 1.4), Math.round(th + geo.d * 1.4), (c) => {
      const d = geo.d, w = tw - 2, h = th - 2;
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.roundRect(d * 0.9, d * 1.1, w, h, w * 0.12); c.fill();
      c.fillStyle = '#1e7a4a'; c.beginPath(); c.roundRect(d * 0.55, d * 0.6, w, h, w * 0.12); c.fill();
      c.fillStyle = '#f4ecd6'; c.beginPath(); c.roundRect(d * 0.25, d * 0.3, w, h, w * 0.12); c.fill();
      const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#fffef8'); g.addColorStop(1, '#ece2c8');
      c.fillStyle = g; c.beginPath(); c.roundRect(0, 0, w, h, w * 0.12); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.2; c.beginPath(); c.roundRect(1.5, 1.5, w - 3, h - 3, w * 0.1); c.stroke();
      face(c, k, w * 0.08, h * 0.08, w * 0.84, h * 0.84);
    });
  }
  function draw(ctx, W, H) {
    if (!G) prep();
    layout();
    ctx.fillStyle = '#123a2c'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = A.pat(ctx, 'felt', { color: '#1a4a38', scale: 0.8 }); ctx.fillRect(0, 0, W, H);
    A.vignette(ctx, W, H, 0.6);
    const { tw, th } = geo;
    // tessere in ordine di profondità (lo spessore cade in basso a destra)
    const order = [...G.b.keys()].sort((a, b) => { const p = cellXY(a), q = cellXY(b); return p.y - q.y || p.x - q.x; });
    for (const i of order) {
      const k = G.b[i]; if (!k) continue;
      const p = cellXY(i), lift = i === G.sel ? 4 : 0;
      ctx.drawImage(tileSprite(k, tw, th), p.x, p.y - lift);
      if (i === G.sel || (G.hint && G.hint.includes(i))) { ctx.fillStyle = i === G.sel ? 'rgba(255,196,60,.32)' : 'rgba(80,220,150,.32)'; ctx.beginPath(); ctx.roundRect(p.x, p.y - lift, tw - 2, th - 2, tw * 0.12); ctx.fill(); ctx.strokeStyle = i === G.sel ? '#ffb400' : '#2fd47a'; ctx.lineWidth = 2.5; ctx.stroke(); }
    }
    for (const pp of G.pop) { const p = cellXY(pp.i), e = pp.t / 0.4; ctx.globalAlpha = 1 - e; ctx.save(); ctx.translate(p.x + tw / 2, p.y + th / 2 - e * 20); ctx.scale(1 + e * 0.3, 1 + e * 0.3); ctx.drawImage(tileSprite(pp.k, tw, th), -tw / 2, -th / 2); ctx.restore(); ctx.globalAlpha = 1; }
    for (const l of G.links) {
      ctx.globalAlpha = clamp(1 - l.t / 0.45, 0, 1); ctx.strokeStyle = '#ffd860'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.shadowColor = '#ffb000'; ctx.shadowBlur = 12;
      ctx.beginPath(); l.path.forEach(([x, y], k) => { const q = pt(x, y); k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }); ctx.stroke(); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
    const t = Math.floor(G.time);
    PP.text(`${G.left} tiles · ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, 14, 26, 15, '#fff3d0', 'left', 900);
    PP.text(G.combo > 1 && G.comboT > 0 ? `Combo ×${G.combo} · ${G.score} pts` : `${G.score} pts`, 14, 44, 11, 'rgba(255,240,210,.7)', 'left', 750);
    const bx = W < 560 ? 14 : W / 2 - 110;
    G.btns = [{ ...A.button(ctx, bx, W < 560 ? 56 : 12, 104, 34, 'Hint', { size: 12 }), a: 'hint' }, { ...A.button(ctx, bx + 112, W < 560 ? 56 : 12, 104, 34, `Shuffle (${G.shuffles})`, { size: 12, disabled: !G.shuffles, primary: G.stuck, color: '#e0b45a' }), a: 'shuffle' }];
    if (G.stuck && !G.over) { A.panel(ctx, W / 2 - 150, H / 2 - 30, 300, 60, 14, '#0e2a20', { depth: 4 }); PP.text(G.shuffles ? 'No moves left: shuffle the tiles' : 'No moves and no shuffles left', W / 2, H / 2, 15, '#ffe0a0', 'center', 850); if (!G.shuffles && !G.endT) G.endT = 1; }
  }

  function pointerDown(p) {
    if (!G || G.over || frozen) return;
    for (const b of G.btns || []) if (A.hit(p, b)) { if (b.a === 'hint') { const m = findMove(G.b, G.C, G.R); if (m) { G.hint = [m[0], m[1]]; G.hints++; G.score = Math.max(0, G.score - 20); } } else reshuffle(); if (G.stuck && !G.shuffles) finish(false); return; }
    for (let i = 0; i < G.b.length; i++) {
      if (!G.b[i]) continue; const q = cellXY(i);
      if (p.x >= q.x && p.x < q.x + geo.tw && p.y >= q.y && p.y < q.y + geo.th) {
        if (G.sel === i) { G.sel = -1; return; }
        if (G.sel >= 0 && same(G.b[G.sel], G.b[i])) return tryPair(G.sel, i);
        G.sel = i; sfx.noise(0.03, 0.05, 2800); return;
      }
    }
    G.sel = -1;
  }
  function keyDown(code) { if (!G || G.over) return; if (code === 'KeyH') { const m = findMove(G.b, G.C, G.R); if (m) { G.hint = [m[0], m[1]]; G.hints++; G.score = Math.max(0, G.score - 20); } } if (code === 'KeyS') { reshuffle(); if (G.stuck && !G.shuffles) finish(false); } }

  function demo(n) {
    sizeIdx = n === 3 ? 2 : n === 2 ? 1 : 0; start(); frozen = true; layout();
    const clear = [0, 10, 30, 40][n];
    for (let k = 0; k < clear; k++) { const m = findMove(G.b, G.C, G.R); if (!m) break; G.b[m[0]] = G.b[m[1]] = null; G.left -= 2; }
    const m = findMove(G.b, G.C, G.R);
    if (m && n === 1) { G.links.push({ path: m[2], t: 0.05 }); G.sel = m[0]; }
    if (m && n === 2) G.hint = [m[0], m[1]];
    G.time = [0, 95, 260, 410][n]; G.score = [0, 120, 410, 560][n];
  }
  function icon(c, S) {
    c.fillStyle = '#1a4a38'; c.fillRect(0, 0, S, S);
    const g2 = geo; geo = { d: S * 0.04 }; const tw = S * 0.36, th = tw * 1.3;
    c.drawImage(tileSprite({ s: 'g', v: 0 }, tw, th), S * 0.1, S * 0.12); c.drawImage(tileSprite({ s: 'g', v: 0 }, tw, th), S * 0.54, S * 0.4);
    c.strokeStyle = '#ffd860'; c.lineWidth = S * 0.03; c.beginPath(); c.moveTo(S * 0.28, S * 0.12 + th / 2); c.lineTo(S * 0.28, S * 0.94); c.lineTo(S * 0.72, S * 0.94); c.lineTo(S * 0.72, S * 0.4 + th); c.stroke();
    geo = g2;
  }

  PP.run({
    id: GAME_ID,
    title: 'Mahjong Connect',
    intro: 'Match two identical tiles when they can be joined by a line with no more than two bends.\nThe line may run around the outside of the board, but never through another tile.',
    stats: () => [{ label: 'Boards cleared', value: store.get('wins', 0), hi: true }, { label: 'Best time', value: store.get(`best${sizeIdx}`, 0) ? `${Math.floor(store.get(`best${sizeIdx}`) / 60)}:${String(store.get(`best${sizeIdx}`) % 60).padStart(2, '0')}` : '—' }],
    choices: () => [{ label: 'Board', style: 'cards', value: sizeIdx, onChange: i => { sizeIdx = i; PP.showMain(); }, options: [{ label: 'Small', desc: '60 tiles, a quick game' }, { label: 'Medium', desc: '112 tiles' }, { label: 'Large', desc: '136 tiles: the full set' }] }],
    playLabel: 'Deal the tiles',
    pauseText: () => `${G.left} tiles left`,
    init() { sizeIdx = store.get('size', 0); },
    start() { frozen = false; store.set('size', sizeIdx); start(); },
    update, draw, pointerDown, keyDown, demo, icon,
  });
})();
