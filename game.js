// ================================================================
//  MAHJONG CONNECT — PewPlay (originale PewPlay, revisionato 14/12/2026)
//  Mantenuti: Shisen-sho completo (linea max tre segmenti/due curve,
//  anche fuori bordo), disposizione costruita al contrario sempre
//  risolvibile, taglie Small 60 / Medium 112 / Large 136, tessere
//  d'avorio disegnate da codice (punti, bambù col passero, caratteri
//  con numerali cinesi veri, venti, draghi), combo a tempo, hint
//  -20, 3 shuffle, best tempo per taglia, chiavi vecchie
//  mahjong-connect:size/played/wins/best0/best1/best2/muted.
//  Rifacimento profondo 16/12/2026: tavolo in feltro giada con bordo
//  laccato e pile di tessere ai lati, pannello taglia alto-sinistra,
//  scoreboard grande alto-centro (tessere/punteggio/tempo), fullscreen
//  rosso + pausa/audio alto-destra anche nel menu, azioni in un pannello
//  (colonna destra in orizzontale basso), niente pillole/chip.
//  Nuovi: guscio pp-start/pp-panel chiaro/scuro, Continue con
//  salvataggio automatico, Undo (lo storico c'era già ma nessun
//  pulsante lo usava), tastiera completa con cursore, pausa vera,
//  messaggi che spiegano le mosse invalide, aria-live con nomi
//  delle tessere, selezionata = anello oro + triangolo, hint =
//  anello verde tratteggiato + spunta (mai solo colore).
//  Fix: hint ripetuto sulla stessa coppia non costa di nuovo;
//  shuffle ricostruito al contrario sulle celle rimaste, quindi
//  la tavola resta sempre risolvibile (prima mescolava a caso e
//  poteva lasciare una tavola morta consumando lo shuffle).
// ================================================================
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var startEl = $('start'), overlayEl = $('overlay'), hudModeEl = $('hud-mode'),
      scoreEl = $('scoreboard'), btnPause = $('btn-pause'),
      barEl = $('bar'), msgEl = $('msg'),
      srEl = $('sr-status'), stageEl = $('stage'), canvas = $('game'),
      ctx = canvas.getContext('2d');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var SIZES = [
    { c: 10, r: 6, label: 'Small' },
    { c: 14, r: 8, label: 'Medium' },
    { c: 17, r: 8, label: 'Large' }
  ];
  var NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  var WIND = ['東', '南', '西', '北'];
  var KINDS = [];
  ['d', 'b', 'c'].forEach(function (s) { for (var v = 1; v <= 9; v++) KINDS.push({ s: s, v: v }); });
  for (var w = 0; w < 4; w++) KINDS.push({ s: 'w', v: w });
  for (var g = 0; g < 3; g++) KINDS.push({ s: 'g', v: g });

  function tileName(k) {
    if (!k) return 'empty space';
    if (k.s === 'd') return k.v + ' of dots';
    if (k.s === 'b') return k.v === 1 ? '1 of bamboo (the bird)' : k.v + ' of bamboo';
    if (k.s === 'c') return k.v + ' of characters';
    if (k.s === 'w') return ['East', 'South', 'West', 'North'][k.v] + ' wind';
    return ['Red dragon', 'Green dragon', 'White dragon'][k.v];
  }

  // ── salvataggi (prefisso gioco; vecchie chiavi intatte) ──
  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('mahjong-connect:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('mahjong-connect:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('mahjong-connect:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);

  // ── audio da codice ──
  var ac = null;
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      var o = ac.createOscillator(), gn = ac.createGain(), t = ac.currentTime;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      gn.gain.setValueAtTime(vol || 0.08, t);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(gn); gn.connect(ac.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* niente audio */ }
  }
  function noise(dur, vol, freq) {
    if (muted) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      var n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = ac.createBufferSource(); src.buffer = buf;
      var f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 2000;
      var gn = ac.createGain(); gn.gain.value = vol || 0.06;
      src.connect(f); f.connect(gn); gn.connect(ac.destination); src.start();
    } catch (e) { /* niente audio */ }
  }
  function winSound() { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { tone(f, 0.22, 'triangle', 0.1); }, i * 120); }); }

  function shuffleArr(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  var same = function (p, q) { return p && q && p.s === q.s && p.v === q.v; };

  // ── COLLEGAMENTO (al massimo due curve) — motore originale ──
  function connect(b, C, R, a, z) {
    var W = C + 2, H = R + 2;
    var idx = function (x, y) { return y * W + x; };
    var ax = a % C + 1, ay = Math.floor(a / C) + 1, zx = z % C + 1, zy = Math.floor(z / C) + 1;
    var free = function (x, y) {
      if (x < 0 || y < 0 || x >= W || y >= H) return false;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) return true;
      return (x === zx && y === zy) || b[(y - 1) * C + (x - 1)] === null;
    };
    var D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    var best = new Int8Array(W * H * 4).fill(9), prev = new Int32Array(W * H * 4).fill(-1), q = [];
    for (var d = 0; d < 4; d++) {
      var x0 = ax + D[d][0], y0 = ay + D[d][1];
      if (free(x0, y0)) { best[idx(x0, y0) * 4 + d] = 0; prev[idx(x0, y0) * 4 + d] = -2; q.push([x0, y0, d, 0]); }
    }
    for (var h = 0; h < q.length; h++) {
      var cur = q[h], x = cur[0], y = cur[1], dir = cur[2], t = cur[3];
      if (x === zx && y === zy) {
        var pts = [[zx, zy]], cx = x, cy = y, cd = dir;
        while (true) {
          var p = prev[idx(cx, cy) * 4 + cd];
          if (p === -2) break;
          var px = Math.floor(p / 4) % W, py = Math.floor(Math.floor(p / 4) / W), pd = p % 4;
          if (pd !== cd) pts.push([px, py]);
          cx = px; cy = py; cd = pd;
        }
        pts.push([ax, ay]);
        return pts.reverse().map(function (pt) { return [pt[0] - 1, pt[1] - 1]; });
      }
      for (var nd = 0; nd < 4; nd++) {
        var nt = t + (nd === dir ? 0 : 1);
        if (nt > 2) continue;
        var nx = x + D[nd][0], ny = y + D[nd][1];
        if (!free(nx, ny)) continue;
        var k = idx(nx, ny) * 4 + nd;
        if (best[k] <= nt) continue;
        best[k] = nt; prev[k] = idx(x, y) * 4 + dir;
        q.push([nx, ny, nd, nt]);
      }
    }
    return null;
  }
  // celle raggiungibili da a con al massimo tre segmenti: vuote (empty) e tessere colpite (hit)
  function reach(b, C, R, a) {
    var W = C + 2, H = R + 2, D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    var empty = new Set(), hit = new Set();
    var occ = function (x, y) { return x >= 1 && y >= 1 && x <= C && y <= R && b[(y - 1) * C + (x - 1)] !== null; };
    var starts = [[a % C + 1, Math.floor(a / C) + 1]], seen = new Uint8Array(W * H);
    for (var lvl = 0; lvl < 3; lvl++) {
      var nxt = [];
      starts.forEach(function (s) {
        D.forEach(function (dd) {
          var x = s[0] + dd[0], y = s[1] + dd[1];
          while (x >= 0 && y >= 0 && x < W && y < H) {
            if (occ(x, y)) { hit.add((y - 1) * C + (x - 1)); break; }
            if (!seen[y * W + x]) {
              seen[y * W + x] = 1; nxt.push([x, y]);
              if (x >= 1 && y >= 1 && x <= C && y <= R) empty.add((y - 1) * C + (x - 1));
            }
            x += dd[0]; y += dd[1];
          }
        });
      });
      starts = nxt;
    }
    hit.delete(a);
    return { empty: empty, hit: hit };
  }
  function findMove(b, C, R) {
    for (var i = 0; i < b.length; i++) {
      if (!b[i]) continue;
      var hits = reach(b, C, R, i).hit;
      for (var j of hits) {
        if (j > i && same(b[i], b[j])) {
          var p = connect(b, C, R, i, j);
          if (p) return [i, j, p];
        }
      }
    }
    return null;
  }
  // costruzione al contrario: ogni coppia posata solo se collegabile
  // con le tessere già presenti → la tavola è sempre risolvibile.
  function deal(C, R) {
    var N = C * R, kinds = KINDS.slice(0, N / 4), pool = [];
    kinds.forEach(function (k) { pool.push(k, k); });
    shuffleArr(pool);
    for (var attempt = 0; attempt < 60; attempt++) {
      var b = new Array(N).fill(null), ok = true;
      for (var pi = 0; pi < pool.length; pi++) {
        var k = pool[pi];
        var dist = function (i) {
          var x = i % C - (C - 1) / 2, y = Math.floor(i / C) - (R - 1) / 2;
          return Math.hypot(x / C, y / R) + Math.random() * 0.12;
        };
        var empty = [];
        for (var i = 0; i < N; i++) if (!b[i]) empty.push([i, dist(i)]);
        empty.sort(function (p, q) { return p[1] - q[1]; });
        var placed = false;
        var first = empty.slice(0, 8);
        for (var fi = 0; fi < first.length && !placed; fi++) {
          var a = first[fi][0];
          var r = reach(b, C, R, a).empty; r.delete(a);
          var cands = Array.from(r).map(function (z) { return [z, dist(z)]; })
            .sort(function (p, q) { return p[1] - q[1]; })
            .slice(0, Math.max(6, Math.ceil(r.size * 0.18)));
          if (cands.length) {
            var z2 = cands[Math.floor(Math.random() * cands.length)][0];
            b[a] = { s: k.s, v: k.v }; b[z2] = { s: k.s, v: k.v }; placed = true;
          }
        }
        if (!placed) { ok = false; break; }
      }
      if (ok) return b;
      shuffleArr(pool);
    }
    return null;
  }
  // Shuffle nuovo: riposa le coppie rimaste al contrario sulle sole
  // celle occupate, così anche dopo lo shuffle esiste una soluzione.
  function solvableShuffle(b, C, R) {
    var cells = [], counts = {};
    b.forEach(function (k, i) {
      if (k) { cells.push(i); var id = k.s + k.v; counts[id] = (counts[id] || 0) + 1; }
    });
    var pairs = [];
    Object.keys(counts).forEach(function (id) {
      var kind = KINDS.filter(function (k) { return k.s + k.v === id; })[0];
      for (var n = 0; n < counts[id] / 2; n++) pairs.push(kind);
    });
    for (var attempt = 0; attempt < 120; attempt++) {
      var nb = new Array(C * R).fill(null);
      var left = cells.slice(), order = shuffleArr(pairs.slice()), ok = true;
      for (var pi = 0; pi < order.length; pi++) {
        var placed = false, tries = shuffleArr(left.slice()).slice(0, 10);
        for (var ti = 0; ti < tries.length && !placed; ti++) {
          var a = tries[ti];
          var r = reach(nb, C, R, a).empty;
          var cands = left.filter(function (z) { return z !== a && r.has(z); });
          if (cands.length) {
            var z2 = cands[Math.floor(Math.random() * cands.length)];
            nb[a] = { s: order[pi].s, v: order[pi].v };
            nb[z2] = { s: order[pi].s, v: order[pi].v };
            left = left.filter(function (z) { return z !== a && z !== z2; });
            placed = true;
          }
        }
        if (!placed) { ok = false; break; }
      }
      if (ok) return nb;
    }
    return null;
  }

  // ── stato ──
  var sizeIdx = Math.min(2, Math.max(0, store.get('size', 0) | 0));
  var G = null, geo = {}, state = 'menu'; // menu | playing | paused | over
  var overlayKind = ''; // pause | win | lose
  var cursor = 0, cursorOn = false, arrangeFrozen = false;
  var msgTimer = 0, lastTs = 0, endTimer = 0;
  var fmt = function (s) { return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };

  function encode(b) {
    return b.map(function (k) {
      if (!k) return '.';
      var i = KINDS.findIndex(function (x) { return x.s === k.s && x.v === k.v; });
      return '0123456789abcdefghijklmnopqrstuvwx'[i];
    }).join('');
  }
  function decode(str) {
    return str.split('').map(function (ch) {
      if (ch === '.') return null;
      var k = KINDS['0123456789abcdefghijklmnopqrstuvwx'.indexOf(ch)];
      return k ? { s: k.s, v: k.v } : null;
    });
  }
  function saveGame() {
    if (!G || G.over) return;
    store.set('save', {
      v: 1, sizeIdx: sizeIdx, b: encode(G.b), left: G.left, time: Math.round(G.time * 10) / 10,
      score: G.score, shuffles: G.shuffles, hints: G.hints,
      hist: G.hist.slice(-40).map(function (h) { return { b: encode(h.b), score: h.score }; })
    });
  }
  function loadSave() {
    var s = store.get('save', null);
    if (!s || s.v !== 1 || !SIZES[s.sizeIdx]) return null;
    var S = SIZES[s.sizeIdx];
    if (!s.b || s.b.length !== S.c * S.r) return null;
    return s;
  }

  function newGame(idx) {
    sizeIdx = idx;
    var S = SIZES[sizeIdx], b = null, guard = 0;
    while (!b && guard++ < 50) b = deal(S.c, S.r);
    G = {
      C: S.c, R: S.r, b: b, sel: -1, left: S.c * S.r, time: 0, hist: [],
      shuffles: 3, hints: 0, links: [], over: false, hint: null,
      combo: 0, comboT: 0, score: 0, pop: [], stuck: false
    };
    cursor = 0; cursorOn = false; arrangeFrozen = false;
  }
  function startGame(idx) {
    newGame(idx);
    store.set('size', sizeIdx);
    store.set('played', store.get('played', 0) + 1);
    saveGame();
    showGame();
    announce(SIZES[sizeIdx].label + ' board dealt: ' + G.left + ' tiles. Tap two identical tiles that can be joined with no more than two turns.');
    msg('Tap two identical tiles — max two turns, around the edge is fine.');
  }
  function continueGame() {
    var s = loadSave();
    if (!s) return;
    sizeIdx = s.sizeIdx;
    var S = SIZES[sizeIdx];
    G = {
      C: S.c, R: S.r, b: decode(s.b), sel: -1, left: s.left, time: s.time || 0,
      hist: (s.hist || []).map(function (h) { return { b: decode(h.b), score: h.score }; }),
      shuffles: s.shuffles, hints: s.hints || 0, links: [], over: false, hint: null,
      combo: 0, comboT: 0, score: s.score || 0, pop: [],
      stuck: !findMove(decode(s.b), S.c, S.r)
    };
    cursor = 0; cursorOn = false; arrangeFrozen = false;
    showGame();
    pauseGame('Welcome back — the board is exactly as you left it.');
  }

  function announce(text) { srEl.textContent = text; }
  function msg(text, sticky) {
    msgEl.textContent = text;
    msgEl.classList.remove('hidden');
    window.clearTimeout(msgTimer);
    if (!sticky) msgTimer = window.setTimeout(function () { msgEl.classList.add('hidden'); }, 3400);
  }
  function hideMsg() { window.clearTimeout(msgTimer); msgEl.classList.add('hidden'); }

  function showGame() {
    state = 'playing';
    startEl.classList.add('hidden');
    overlayEl.classList.add('hidden');
    hudModeEl.classList.remove('hidden');
    scoreEl.classList.remove('hidden');
    btnPause.classList.remove('hidden');
    stageEl.classList.remove('hidden');
    barEl.classList.remove('hidden');
    resize(); updateHud();
  }
  function showMenu() {
    state = 'menu';
    overlayEl.classList.add('hidden');
    hudModeEl.classList.add('hidden');
    scoreEl.classList.add('hidden');
    btnPause.classList.add('hidden');
    stageEl.classList.add('hidden');
    barEl.classList.add('hidden');
    hideMsg();
    startEl.classList.remove('hidden');
    refreshStart();
  }
  function refreshStart() {
    for (var i = 0; i < 3; i++) {
      var best = store.get('best' + i, 0);
      $('best-' + i).textContent = best ? 'Best ' + fmt(best) + '.' : '';
    }
    var s = loadSave(), btn = $('btn-continue');
    if (s) {
      btn.textContent = 'Continue ' + SIZES[s.sizeIdx].label + ' — ' + s.left + ' tiles left, ' + fmt(s.time || 0);
      btn.classList.remove('hidden');
    } else btn.classList.add('hidden');
    var wins = store.get('wins', 0), played = store.get('played', 0);
    $('record').textContent = played
      ? wins + (wins === 1 ? ' board' : ' boards') + ' cleared · ' + played + (played === 1 ? ' game' : ' games') + ' played'
      : 'Every deal is built backwards from an empty board, so it can always be cleared.';
  }
  function updateHud() {
    if (!G) return;
    $('hud-tiles').textContent = G.left;
    $('hud-time').textContent = fmt(G.time);
    $('hud-score').textContent = G.score;
    $('hud-combo').textContent = G.combo > 1 && G.comboT > 0 ? 'Combo ×' + G.combo + ' — keep going!' : 'points';
    $('hud-mode-name').textContent = SIZES[sizeIdx].label + ' · ' + (G.C * G.R) + ' tiles';
    $('hud-mode-sub').textContent = G.stuck ? 'No moves — shuffle the tiles!' : 'Link pairs · max two turns';
    var sh = $('btn-shuffle');
    sh.textContent = 'Shuffle (' + G.shuffles + ')';
    sh.disabled = G.shuffles <= 0 || G.over;
    sh.classList.toggle('urgent', !!G.stuck && G.shuffles > 0);
    $('btn-undo').disabled = !G.hist.length || G.over;
    $('btn-hint').disabled = G.over || G.left <= 0;
  }
  function showOverlay(kind, eyebrow, title, text, primary, secondary) {
    overlayKind = kind;
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = title;
    $('ov-text').textContent = text;
    $('ov-primary').textContent = primary;
    $('ov-secondary').textContent = secondary;
    overlayEl.classList.remove('hidden');
    $('ov-primary').focus();
  }
  function pauseGame(text) {
    if (!G || G.over || state !== 'playing') return;
    state = 'paused';
    saveGame();
    showOverlay('pause', 'Paused', 'Mahjong Connect',
      text || (G.left + ' tiles left · ' + fmt(G.time) + ' · ' + G.score + ' pts. The clock is stopped.'),
      'Resume', 'New board');
  }
  function resumeGame() {
    if (state !== 'paused') return;
    state = 'playing';
    overlayEl.classList.add('hidden');
    canvas.focus();
  }
  function finish(won) {
    G.over = true; state = 'over';
    store.del('save');
    var t = Math.round(G.time), rec = false;
    if (won) {
      var k = 'best' + sizeIdx, b = store.get(k, 0);
      rec = !b || t < b;
      if (rec) store.set(k, t);
      store.set('wins', store.get('wins', 0) + 1);
      winSound(); confetti();
    } else tone(220, 0.35, 'triangle', 0.09, 140);
    updateHud();
    window.setTimeout(function () {
      if (state !== 'over') return;
      showOverlay(won ? 'win' : 'lose', won ? 'Board cleared!' : 'No more moves',
        won ? fmt(t) : (G.C * G.R - G.left) + ' / ' + (G.C * G.R),
        won
          ? (rec ? 'A new best time for the ' + SIZES[sizeIdx].label + ' board! ' : 'Best on ' + SIZES[sizeIdx].label + ' is ' + fmt(store.get('best' + sizeIdx, t)) + '. ')
            + G.score + ' points, ' + G.hints + (G.hints === 1 ? ' hint' : ' hints') + ' used.'
          : 'The remaining tiles cannot be linked and no shuffles are left. ' + G.score + ' points scored.',
        'Play again', 'Change board');
      announce(won ? 'Board cleared in ' + fmt(t) + '.' : 'No more moves. ' + G.left + ' tiles remain.');
    }, reduced ? 60 : 700);
  }
  function confetti() {
    if (reduced) return;
    var box = $('confetti'), colors = ['#ffd860', '#2fd47a', '#f7efdb', '#e0b45a', '#7ac7a0'];
    box.innerHTML = '';
    for (var i = 0; i < 60; i++) {
      var s = document.createElement('span');
      s.style.left = Math.random() * 100 + 'vw';
      s.style.background = colors[i % colors.length];
      s.style.animationDuration = (1.6 + Math.random() * 1.4) + 's';
      s.style.animationDelay = (Math.random() * 0.4) + 's';
      s.style.transform = 'rotate(' + Math.random() * 360 + 'deg)';
      box.appendChild(s);
    }
    window.setTimeout(function () { box.innerHTML = ''; }, 3600);
  }

  // ── mosse ──
  function afterMove() {
    G.stuck = G.left > 0 && !findMove(G.b, G.C, G.R);
    if (G.stuck) {
      if (G.shuffles > 0) {
        msg('No moves left — shuffle the remaining tiles (' + G.shuffles + ' left). The new layout stays solvable.', true);
        announce('No moves left. Shuffle to rearrange the remaining tiles.');
      } else {
        msg('No moves and no shuffles left.', true);
        window.clearTimeout(endTimer);
        endTimer = window.setTimeout(function () { if (G && !G.over && G.stuck) finish(false); }, 900);
      }
    }
    saveGame(); updateHud();
  }
  function tryPair(i, j) {
    var path = connect(G.b, G.C, G.R, i, j);
    if (!path) {
      G.sel = j;
      tone(200, 0.06, 'square', 0.04);
      msg('Those ' + tileName(G.b[i]) + ' tiles cannot be linked — the line needs more than two turns or crosses a tile.');
      announce('Cannot link those tiles. ' + tileName(G.b[j]) + ' selected instead.');
      return;
    }
    G.hist.push({ b: G.b.slice(), score: G.score });
    if (G.hist.length > 80) G.hist.shift();
    G.links.push({ path: path, t: 0 });
    G.pop.push({ i: i, k: G.b[i], t: 0 }, { i: j, k: G.b[j], t: 0 });
    var name = tileName(G.b[i]);
    G.b[i] = null; G.b[j] = null; G.left -= 2; G.sel = -1; G.hint = null;
    G.combo = G.comboT > 0 ? G.combo + 1 : 1;
    G.comboT = 4;
    G.score += 10 * G.combo;
    tone(660 + G.combo * 40, 0.07, 'triangle', 0.1);
    noise(0.05, 0.08, 2600);
    hideMsg();
    announce(name + ' pair removed. ' + G.left + ' tiles left' + (G.combo > 1 ? ', combo ×' + G.combo : '') + '.');
    if (!G.left) { updateHud(); return finish(true); }
    afterMove();
  }
  function selectCell(i) {
    if (!G || G.over || state !== 'playing') return;
    if (!G.b[i]) {
      if (G.sel >= 0) { G.sel = -1; announce('Selection cleared.'); }
      return;
    }
    if (G.sel === i) { G.sel = -1; announce(tileName(G.b[i]) + ' deselected.'); return; }
    if (G.sel >= 0 && same(G.b[G.sel], G.b[i])) return tryPair(G.sel, i);
    if (G.sel >= 0) msg(tileName(G.b[i]) + ' selected — its match must be another ' + tileName(G.b[i]) + '.');
    G.sel = i;
    noise(0.03, 0.05, 2800);
    announce(tileName(G.b[i]) + ' selected. Find its match.');
  }
  function doHint() {
    if (!G || G.over || state !== 'playing') return;
    if (G.hint && G.b[G.hint[0]] && G.b[G.hint[1]]) {
      msg('Hint: the two dashed ' + tileName(G.b[G.hint[0]]) + ' tiles can be linked. (Same hint again is free.)');
      announce('Hint: link the two dashed ' + tileName(G.b[G.hint[0]]) + ' tiles.');
      return;
    }
    var m = findMove(G.b, G.C, G.R);
    if (!m) { msg(G.shuffles > 0 ? 'No pair can be linked — shuffle the tiles.' : 'No pair can be linked.'); return; }
    G.hint = [m[0], m[1]];
    G.hints++;
    G.score = Math.max(0, G.score - 20);
    tone(880, 0.08, 'sine', 0.07);
    msg('Hint: the two dashed ' + tileName(G.b[m[0]]) + ' tiles can be linked. −20 pts.');
    announce('Hint: link the two dashed ' + tileName(G.b[m[0]]) + ' tiles.');
    saveGame(); updateHud();
  }
  function doShuffle() {
    if (!G || G.over || state !== 'playing') return;
    if (G.shuffles <= 0) { msg('No shuffles left.'); return; }
    var nb = solvableShuffle(G.b, G.C, G.R);
    if (!nb) { msg('Could not rearrange the tiles — try again, the shuffle is not spent.'); return; }
    G.hist.push({ b: G.b.slice(), score: G.score });
    G.shuffles--;
    G.b = nb; G.sel = -1; G.hint = null; G.combo = 0; G.comboT = 0;
    noise(0.3, 0.06, 1200);
    hideMsg();
    announce('Tiles shuffled. The board can still be cleared. ' + G.shuffles + ' shuffles left.');
    afterMove();
  }
  function doUndo() {
    if (!G || G.over || state !== 'playing' || !G.hist.length) return;
    var h = G.hist.pop();
    G.b = h.b; G.score = h.score;
    G.left = G.b.filter(Boolean).length;
    G.sel = -1; G.hint = null; G.combo = 0; G.comboT = 0; G.links = []; G.pop = [];
    tone(440, 0.06, 'triangle', 0.06);
    announce('Undone. ' + G.left + ' tiles on the board.');
    afterMove();
  }

  // ── disegno ──
  var spriteCache = {};
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = stageEl.clientWidth || window.innerWidth, h = stageEl.clientHeight || window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    geo.vw = w; geo.vh = h; geo.dpr = dpr;
    spriteCache = {};
  }
  function layout() {
    var W = geo.vw, H = geo.vh, rot = H > W * 1.15;
    var C = rot ? G.R : G.C, R = rot ? G.C : G.R;
    // free rectangle for the felt table: below the scoreboard row, above
    // the action panel; on short landscape phones the actions sit in a
    // right column, so the table keeps the full height instead
    var short = H <= 520 && W > 560, portrait = W <= 640;
    var top = short ? 74 : portrait ? 152 : 114;
    var bottom = short ? 10 : portrait ? 88 : 94;
    var left = portrait ? 14 : 24, right = short ? 182 : left;
    var availW = Math.max(120, W - left - right), availH = Math.max(120, H - top - bottom);
    var tw = Math.min((availW - 30) / (C + 1.2), (availH - 30) / (R + 1.2) / 1.3);
    var th = tw * 1.3;
    geo.rot = rot; geo.tw = tw; geo.th = th; geo.d = tw * 0.12;
    geo.table = { x: left, y: top, w: availW, h: availH };
    geo.ox = left + (availW - C * tw) / 2;
    geo.oy = top + (availH - R * th) / 2;
  }
  function cellXY(i) {
    var x = i % G.C, y = Math.floor(i / G.C);
    if (geo.rot) { var t = x; x = G.R - 1 - y; y = t; }
    return { x: geo.ox + x * geo.tw, y: geo.oy + y * geo.th };
  }
  function pt(x, y) {
    var cx = x, cy = y;
    if (geo.rot) { var t = cx; cx = G.R - 1 - y; cy = t; }
    return { x: geo.ox + (cx + 0.5) * geo.tw, y: geo.oy + (cy + 0.5) * geo.th };
  }
  function face(c, k, x, y, w, h) {
    var cx = x + w / 2, cy = y + h / 2, m = Math.min(w, h);
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
    var CJK = "'Noto Serif CJK SC','Songti SC','SimSun','Hiragino Mincho ProN','MS Mincho',serif";
    if (k.s === 'd') {
      var n = k.v;
      var L = { 1: [[0, 0]], 2: [[0, -1], [0, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1.2], [1, -1.2], [-1, 0], [1, 0], [-1, 1.2], [1, 1.2]], 7: [[-1, -1.3], [0, -1], [1, -0.7], [-1, 0.4], [1, 0.4], [-1, 1.3], [1, 1.3]], 8: [[-1, -1.35], [1, -1.35], [-1, -0.45], [1, -0.45], [-1, 0.45], [1, 0.45], [-1, 1.35], [1, 1.35]], 9: [[-1, -1.2], [0, -1.2], [1, -1.2], [-1, 0], [0, 0], [1, 0], [-1, 1.2], [0, 1.2], [1, 1.2]] }[n];
      var r = n === 1 ? m * 0.36 : n <= 4 ? m * 0.17 : m * 0.125;
      var sx = w * (n <= 4 ? 0.24 : 0.28), sy = h * (n <= 4 ? 0.22 : 0.27) / 1.2;
      L.forEach(function (pp, i) {
        var X = cx + pp[0] * sx, Y = cy + pp[1] * sy;
        var col = n === 1 ? '#c83a2a' : ['#1f6aa8', '#2a8a4a', '#c83a2a'][(i + (n === 7 && i < 3 ? 2 : 0)) % 3];
        c.fillStyle = col; c.beginPath(); c.arc(X, Y, r, 0, 7); c.fill();
        c.fillStyle = '#fdf8ea'; c.beginPath(); c.arc(X, Y, r * 0.72, 0, 7); c.fill();
        c.fillStyle = col; c.beginPath(); c.arc(X, Y, r * 0.5, 0, 7); c.fill();
        c.fillStyle = '#fdf8ea'; c.beginPath(); c.arc(X, Y, r * 0.18, 0, 7); c.fill();
        if (n === 1) {
          c.strokeStyle = '#2a8a4a'; c.lineWidth = r * 0.08;
          for (var a = 0; a < 8; a++) {
            c.beginPath();
            c.arc(X + Math.cos(a * Math.PI / 4) * r * 0.62, Y + Math.sin(a * Math.PI / 4) * r * 0.62, r * 0.07, 0, 7);
            c.stroke();
          }
        }
      });
    } else if (k.s === 'b') {
      if (k.v === 1) { // il passero dell'uno di bambù
        c.fillStyle = '#2a8a4a'; c.beginPath(); c.ellipse(cx, cy + h * 0.05, w * 0.22, h * 0.17, -0.3, 0, 7); c.fill();
        c.fillStyle = '#c83a2a'; c.beginPath(); c.arc(cx + w * 0.17, cy - h * 0.14, w * 0.1, 0, 7); c.fill();
        c.fillStyle = '#e8a024'; c.beginPath(); c.moveTo(cx + w * 0.26, cy - h * 0.15); c.lineTo(cx + w * 0.36, cy - h * 0.12); c.lineTo(cx + w * 0.26, cy - h * 0.1); c.fill();
        c.fillStyle = '#1f6aa8'; c.beginPath(); c.moveTo(cx - w * 0.15, cy + h * 0.05); c.lineTo(cx - w * 0.38, cy + h * 0.25); c.lineTo(cx - w * 0.2, cy + h * 0.2); c.fill();
        c.fillStyle = '#1a1a1a'; c.beginPath(); c.arc(cx + w * 0.19, cy - h * 0.16, w * 0.025, 0, 7); c.fill();
      } else {
        var nb = k.v, cols = nb <= 3 ? nb : nb <= 6 ? Math.ceil(nb / 2) : 3, rows = Math.ceil(nb / cols);
        var bw = w * 0.13, bh = h * (rows === 1 ? 0.62 : rows === 2 ? 0.36 : 0.25);
        for (var i2 = 0; i2 < nb; i2++) {
          var col2 = i2 % cols, row = Math.floor(i2 / cols), rc = row === rows - 1 ? nb - row * cols : cols;
          var X2 = cx + (col2 - (rc - 1) / 2) * w * 0.25 - bw / 2;
          var Y2 = cy + (row - (rows - 1) / 2) * (bh + h * 0.05) - bh / 2;
          c.fillStyle = (nb === 5 || nb === 7 || nb === 9) && i2 === Math.floor(nb / 2) ? '#c83a2a' : '#2a8a4a';
          c.beginPath(); c.roundRect(X2, Y2, bw, bh, bw * 0.4); c.fill();
          c.fillStyle = 'rgba(255,255,255,.55)';
          c.fillRect(X2, Y2 + bh * 0.5 - 0.8, bw, 1.6);
          c.fillRect(X2 + bw * 0.38, Y2 + bh * 0.08, bw * 0.24, bh * 0.84);
        }
      }
    } else if (k.s === 'c') {
      c.fillStyle = '#1a2a4a'; c.font = '900 ' + (h * 0.36) + 'px ' + CJK; c.fillText(NUM[k.v - 1], cx, cy - h * 0.2);
      c.fillStyle = '#c83a2a'; c.font = '900 ' + (h * 0.38) + 'px ' + CJK; c.fillText('萬', cx, cy + h * 0.2);
    } else if (k.s === 'w') {
      c.fillStyle = '#1a2a4a'; c.font = '900 ' + (h * 0.56) + 'px ' + CJK; c.fillText(WIND[k.v], cx, cy + h * 0.02);
    } else if (k.s === 'g') {
      if (k.v === 0) { c.fillStyle = '#c83a2a'; c.font = '900 ' + (h * 0.6) + 'px ' + CJK; c.fillText('中', cx, cy + h * 0.02); }
      else if (k.v === 1) { c.fillStyle = '#2a8a4a'; c.font = '900 ' + (h * 0.56) + 'px ' + CJK; c.fillText('發', cx, cy + h * 0.02); }
      else {
        c.strokeStyle = '#1f6aa8'; c.lineWidth = m * 0.07;
        c.strokeRect(x + w * 0.16, y + h * 0.16, w * 0.68, h * 0.68);
        c.lineWidth = m * 0.03;
        c.strokeRect(x + w * 0.26, y + h * 0.26, w * 0.48, h * 0.48);
      }
    }
    c.restore();
  }
  function tileSprite(k, tw, th) {
    var key = k.s + k.v + '_' + Math.round(tw) + 'x' + Math.round(th);
    if (spriteCache[key]) return spriteCache[key];
    var d = geo.d, dpr = geo.dpr || 1;
    var cv = document.createElement('canvas');
    cv.width = Math.ceil((tw + d * 1.4) * dpr);
    cv.height = Math.ceil((th + d * 1.4) * dpr);
    var c = cv.getContext('2d');
    c.scale(dpr, dpr);
    var w = tw - 2, h = th - 2;
    c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.roundRect(d * 0.9, d * 1.1, w, h, w * 0.12); c.fill();
    c.fillStyle = '#1e7a4a'; c.beginPath(); c.roundRect(d * 0.55, d * 0.6, w, h, w * 0.12); c.fill();
    c.fillStyle = '#f4ecd6'; c.beginPath(); c.roundRect(d * 0.25, d * 0.3, w, h, w * 0.12); c.fill();
    var gr = c.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#fffef8'); gr.addColorStop(1, '#ece2c8');
    c.fillStyle = gr; c.beginPath(); c.roundRect(0, 0, w, h, w * 0.12); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.2;
    c.beginPath(); c.roundRect(1.5, 1.5, w - 3, h - 3, w * 0.1); c.stroke();
    face(c, k, w * 0.08, h * 0.08, w * 0.84, h * 0.84);
    spriteCache[key] = cv;
    return cv;
  }
  function isDark() { return document.documentElement.getAttribute('data-theme') !== 'light'; }
  function drawTable(W, H, dark) {
    // lacquered wood surround
    var wood = ctx.createRadialGradient(W / 2, 0, 60, W / 2, H / 2, Math.max(W, H));
    if (dark) { wood.addColorStop(0, '#4a2f18'); wood.addColorStop(1, '#20130a'); }
    else { wood.addColorStop(0, '#c99a5e'); wood.addColorStop(1, '#86602f'); }
    ctx.fillStyle = wood; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = dark ? 'rgba(0,0,0,.13)' : 'rgba(120,72,20,.10)';
    for (var wx = 0; wx < W; wx += 26) ctx.fillRect(wx, 0, 9, H);
    var t = geo.table; if (!t) return;
    // felt table with a wood rim and a gold inner line
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 10;
    ctx.fillStyle = dark ? '#2b1a0c' : '#7a5527';
    ctx.beginPath(); ctx.roundRect(t.x - 7, t.y - 7, t.w + 14, t.h + 14, 18); ctx.fill();
    ctx.restore();
    var felt = ctx.createRadialGradient(t.x + t.w / 2, t.y, 40, t.x + t.w / 2, t.y + t.h / 2, Math.max(t.w, t.h) * 0.75);
    if (dark) { felt.addColorStop(0, '#1d5240'); felt.addColorStop(1, '#0e2f23'); }
    else { felt.addColorStop(0, '#eef6ee'); felt.addColorStop(1, '#bcd8c2'); }
    ctx.fillStyle = felt;
    ctx.beginPath(); ctx.roundRect(t.x, t.y, t.w, t.h, 13); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(t.x, t.y, t.w, t.h, 13); ctx.clip();
    // woven lattice on the felt
    ctx.strokeStyle = dark ? 'rgba(255,255,255,.045)' : 'rgba(20,83,45,.07)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (var lx = t.x - t.h; lx < t.x + t.w; lx += 30) {
      ctx.moveTo(lx, t.y + t.h); ctx.lineTo(lx + t.h, t.y);
      ctx.moveTo(lx, t.y); ctx.lineTo(lx + t.h, t.y + t.h);
    }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = dark ? 'rgba(224,180,90,.55)' : 'rgba(20,83,45,.4)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(t.x + 7, t.y + 7, t.w - 14, t.h - 14, 9); ctx.stroke();
    // stacks of spare tiles where the felt is wide beside the board
    var C = geo.rot ? G.R : G.C;
    var sideSpace = (t.w - C * geo.tw) / 2;
    if (sideSpace > 104) {
      drawStack(t.x + sideSpace / 2, t.y + t.h / 2, dark);
      drawStack(t.x + t.w - sideSpace / 2, t.y + t.h / 2, dark);
    }
  }
  function drawStack(cx, cy, dark) {
    var w = Math.min(64, geo.tw * 1.5), h = w * 1.3;
    for (var i = 2; i >= 0; i--) {
      var x = cx - w / 2 + (i - 1) * 5, y = cy - h / 2 - i * 7;
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.beginPath(); ctx.roundRect(x + 3, y + 5, w, h, w * 0.12); ctx.fill();
      ctx.fillStyle = '#1e7a4a';
      ctx.beginPath(); ctx.roundRect(x, y, w, h, w * 0.12); ctx.fill();
      ctx.strokeStyle = 'rgba(247,239,219,.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(x + 6, y + 6, w - 12, h - 12, w * 0.09); ctx.stroke();
    }
    // one ivory tile face-up on top of the stack
    var fx = cx - w / 2, fy = cy - h / 2 - 22;
    ctx.drawImage(tileSprite({ s: 'd', v: 1 }, w, h), fx, fy, w + geo.d * 1.4, h + geo.d * 1.4);
  }
  function draw() {
    if (!G || !geo.vw) return;
    layout();
    var W = geo.vw, H = geo.vh, dark = isDark();
    ctx.setTransform(geo.dpr, 0, 0, geo.dpr, 0, 0);
    drawTable(W, H, dark);
    var tw = geo.tw, th = geo.th;
    var order = G.b.map(function (_, i) { return i; }).sort(function (a, b) {
      var p = cellXY(a), q = cellXY(b);
      return p.y - q.y || p.x - q.x;
    });
    order.forEach(function (i) {
      var k = G.b[i];
      if (!k) return;
      var p = cellXY(i), lift = i === G.sel && !reduced ? 4 : 0;
      ctx.drawImage(tileSprite(k, tw, th), p.x, p.y - lift, tw + geo.d * 1.4, th + geo.d * 1.4);
      var isSel = i === G.sel, isHint = G.hint && G.hint.indexOf(i) >= 0;
      if (isSel || isHint) {
        ctx.fillStyle = isSel ? 'rgba(255,196,60,.32)' : 'rgba(80,220,150,.30)';
        ctx.beginPath(); ctx.roundRect(p.x, p.y - lift, tw - 2, th - 2, tw * 0.12); ctx.fill();
        ctx.strokeStyle = isSel ? '#ffb400' : '#1d9e57';
        ctx.lineWidth = 2.5;
        ctx.setLineDash(isSel ? [] : [6, 4]);
        ctx.stroke(); ctx.setLineDash([]);
        // segno di forma: triangolo = selezionata, spunta = hint
        ctx.fillStyle = isSel ? '#ffb400' : '#1d9e57';
        ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
        if (isSel) {
          ctx.beginPath();
          ctx.moveTo(p.x + tw / 2 - 6, p.y - lift - 2);
          ctx.lineTo(p.x + tw / 2 + 6, p.y - lift - 2);
          ctx.lineTo(p.x + tw / 2, p.y - lift + 6);
          ctx.closePath(); ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(p.x + tw - 16, p.y + 9);
          ctx.lineTo(p.x + tw - 11, p.y + 14);
          ctx.lineTo(p.x + tw - 4, p.y + 4);
          ctx.stroke();
        }
      }
    });
    G.pop.forEach(function (pp) {
      var p = cellXY(pp.i), e = pp.t / 0.4;
      ctx.globalAlpha = Math.max(0, 1 - e);
      ctx.save();
      ctx.translate(p.x + tw / 2, p.y + th / 2 - e * 20);
      ctx.scale(1 + e * 0.3, 1 + e * 0.3);
      ctx.drawImage(tileSprite(pp.k, tw, th), -tw / 2, -th / 2, tw + geo.d * 1.4, th + geo.d * 1.4);
      ctx.restore();
      ctx.globalAlpha = 1;
    });
    G.links.forEach(function (l) {
      ctx.globalAlpha = Math.max(0, Math.min(1, 1 - l.t / 0.45));
      ctx.strokeStyle = '#ffd860'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.shadowColor = '#ffb000'; ctx.shadowBlur = reduced ? 0 : 12;
      ctx.beginPath();
      l.path.forEach(function (pp, k) {
        var q = pt(pp[0], pp[1]);
        if (k) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
      });
      ctx.stroke();
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    });
    if (cursorOn && state === 'playing') {
      var cp = cellXY(cursor);
      ctx.strokeStyle = dark ? '#ffffff' : '#14532d';
      ctx.lineWidth = 2.5; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.roundRect(cp.x - 3, cp.y - 3, tw + 4, th + 4, tw * 0.14); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // ── input ──
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'playing' || !G || G.over) return;
    var rect = canvas.getBoundingClientRect();
    var px = e.clientX - rect.left, py = e.clientY - rect.top;
    layout();
    for (var i = 0; i < G.b.length; i++) {
      if (!G.b[i]) continue;
      var q = cellXY(i);
      if (px >= q.x && px < q.x + geo.tw && py >= q.y && py < q.y + geo.th) {
        cursor = i; cursorOn = false;
        selectCell(i);
        return;
      }
    }
    if (G.sel >= 0) { G.sel = -1; announce('Selection cleared.'); }
  });
  function moveCursor(dx, dy) {
    // dx/dy visivi; con griglia ruotata si traducono in coordinate tavola
    var x = cursor % G.C, y = Math.floor(cursor / G.C);
    if (geo.rot) { var t = dx; dx = dy; dy = -t; }
    x = Math.min(G.C - 1, Math.max(0, x + dx));
    y = Math.min(G.R - 1, Math.max(0, y + dy));
    cursor = y * G.C + x;
    cursorOn = true;
    announce(tileName(G.b[cursor]) + ', row ' + (y + 1) + ', column ' + (x + 1) + '.');
  }
  document.addEventListener('keydown', function (e) {
    var code = e.code;
    if (code === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
    if (code === 'KeyM') { toggleSound(); return; }
    if (state === 'paused') {
      if (code === 'Escape' || code === 'KeyP' || code === 'Enter') { e.preventDefault(); resumeGame(); }
      return;
    }
    if (state !== 'playing' || !G) return;
    if (code === 'Escape' || code === 'KeyP') { e.preventDefault(); pauseGame(); }
    else if (code === 'KeyH') doHint();
    else if (code === 'KeyS') doShuffle();
    else if (code === 'KeyZ') doUndo();
    else if (code === 'ArrowLeft') { e.preventDefault(); moveCursor(-1, 0); }
    else if (code === 'ArrowRight') { e.preventDefault(); moveCursor(1, 0); }
    else if (code === 'ArrowUp') { e.preventDefault(); moveCursor(0, -1); }
    else if (code === 'ArrowDown') { e.preventDefault(); moveCursor(0, 1); }
    else if (code === 'Enter' || code === 'Space') {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
      e.preventDefault();
      cursorOn = true;
      selectCell(cursor);
    }
  });
  function toggleSound() {
    muted = !muted;
    store.set('muted', muted);
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    if (!muted) tone(660, 0.07, 'triangle', 0.08);
  }
  function blurBtn(e) { e.currentTarget.blur(); }
  $('btn-sound').addEventListener('click', function (e) { toggleSound(); blurBtn(e); });
  $('btn-pause').addEventListener('click', function (e) { pauseGame(); blurBtn(e); });
  $('btn-hint').addEventListener('click', function (e) { doHint(); blurBtn(e); });
  $('btn-shuffle').addEventListener('click', function (e) { doShuffle(); blurBtn(e); });
  $('btn-undo').addEventListener('click', function (e) { doUndo(); blurBtn(e); });
  $('btn-continue').addEventListener('click', continueGame);
  for (var si = 0; si < 3; si++) {
    (function (idx) {
      $('btn-size-' + idx).addEventListener('click', function () { startGame(idx); });
    })(si);
  }
  $('ov-primary').addEventListener('click', function () {
    if (overlayKind === 'pause') resumeGame();
    else startGame(sizeIdx);
  });
  $('ov-secondary').addEventListener('click', function () {
    if (overlayKind === 'pause') startGame(sizeIdx);
    else showMenu();
  });
  $('ov-menu').addEventListener('click', showMenu);
  // fullscreen: red button inside the game, menu included.
  // iPhone Safari has no element fullscreen: the button stays hidden.
  // If the request is refused (iframe without allowfullscreen) it hides.
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', function () { syncFs(); if (state !== 'menu') resize(); });
  document.addEventListener('webkitfullscreenchange', function () { syncFs(); if (state !== 'menu') resize(); });
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'playing') pauseGame();
  });
  window.addEventListener('blur', function () {
    if (state === 'playing') pauseGame();
  });
  window.addEventListener('resize', function () { if (state !== 'menu') resize(); });

  // ── loop ──
  function frame(ts) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0);
    lastTs = ts;
    if (!G || state === 'menu') return;
    if (state === 'playing' && !arrangeFrozen) {
      if (!G.over) {
        G.time += dt;
        G.comboT -= dt;
        if (G.comboT <= 0 && G.combo > 1) { G.combo = 0; updateHud(); }
        if (Math.floor(G.time) !== Math.floor(G.time - dt)) updateHud();
      }
      var anim = reduced ? 4 : 1;
      G.links.forEach(function (l) { l.t += dt * anim; });
      G.links = G.links.filter(function (l) { return l.t < 0.45; });
      G.pop.forEach(function (p) { p.t += dt * anim; });
      G.pop = G.pop.filter(function (p) { return p.t < 0.4; });
    }
    draw();
  }

  // ── hook per screenshot e prove ──
  function arrange(n) {
    newGame(n === 3 ? 2 : n === 2 ? 1 : 0);
    arrangeFrozen = true;
    showGame();
    var clear = [0, 10, 30, 40][n];
    for (var k = 0; k < clear; k++) {
      var m = findMove(G.b, G.C, G.R);
      if (!m) break;
      G.b[m[0]] = null; G.b[m[1]] = null; G.left -= 2;
    }
    var mv = findMove(G.b, G.C, G.R);
    if (mv && n === 1) { G.links.push({ path: mv[2], t: 0.05 }); G.sel = mv[0]; }
    if (mv && n === 2) G.hint = [mv[0], mv[1]];
    G.time = [0, 95, 260, 410][n];
    G.score = [0, 120, 410, 560][n];
    hideMsg(); updateHud(); draw();
  }
  window.__mc = {
    arrange: arrange,
    state: function () {
      return G ? {
        state: state, sizeIdx: sizeIdx, C: G.C, R: G.R, left: G.left,
        score: G.score, time: G.time, shuffles: G.shuffles, hints: G.hints,
        sel: G.sel, hint: G.hint, stuck: !!G.stuck, over: G.over,
        hist: G.hist.length, board: encode(G.b), combo: G.combo
      } : { state: state };
    },
    findMove: function () { var m = G && findMove(G.b, G.C, G.R); return m ? [m[0], m[1]] : null; },
    cellCenter: function (i) {
      layout();
      var p = cellXY(i);
      return { x: p.x + geo.tw / 2, y: p.y + geo.th / 2 };
    },
    tileAt: function (i) { return G && G.b[i] ? tileName(G.b[i]) : null; }
  };

  // ── avvio ──
  if (muted) {
    $('btn-sound').setAttribute('aria-pressed', 'false');
    $('btn-sound').setAttribute('aria-label', 'Sound off');
  }
  showMenu();
  requestAnimationFrame(frame);
})();
