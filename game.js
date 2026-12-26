/* Ayam vs Bebek — Perang Telur di Kampung
   Game lempar telur bergiliran (mirip Dog vs Cat) dengan HTML, CSS, JavaScript murni. */
(() => {
'use strict';

// ================== KONSTANTA ==================
const W = 1000, H = 560, GY = 470;          // ukuran dunia & tinggi tanah
const G = 620;                              // gravitasi (px/s²)
const WIND_ACC = 150;                       // percepatan angin per 1 satuan
const MIN_SP = 220, MAX_SP = 920;           // kecepatan lempar
const FENCE = { x: 474, w: 52, top: 280 };  // pagar bambu tengah (tabrakan)
const TURN_TIME = 20;
const PHYS_DT = 1 / 120;
const DIFF = {
  mudah:  { a: 7.5, p: 0.09,  head: false },
  sedang: { a: 3.6, p: 0.045, head: false },
  sulit:  { a: 1.3, p: 0.018, head: true  },
};

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const rad = d => d * Math.PI / 180;

// ================== CANVAS ==================
const canvas = $('#c');
const ctx = canvas.getContext('2d');
const bgCanvas = document.createElement('canvas');
const bgCtx = bgCanvas.getContext('2d');
let scale = 1;

function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  scale = canvas.width / W;
  bgCanvas.width = canvas.width;
  bgCanvas.height = canvas.height;
  bgCtx.setTransform(scale, 0, 0, canvas.height / H, 0, 0);
  drawScenery(bgCtx);
  checkRotate();
}

// ================== SUARA (WebAudio) ==================
let actx = null, muted = false;
try { muted = localStorage.getItem('avb_mute') === '1'; } catch (e) {}
function ac() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (actx && actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'sine', vol = 0.15, slide = 0, delay = 0) {
  if (muted) return; const a = ac(); if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.linearRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2, freq = 800, delay = 0) {
  if (muted) return; const a = ac(); if (!a) return;
  const t = a.currentTime + delay;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = a.createBufferSource(); s.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = a.createGain(); g.gain.value = vol;
  s.connect(f).connect(g).connect(a.destination); s.start(t);
}
const sfx = {
  click: () => tone(660, 0.06, 'triangle', 0.1),
  throwS: () => { noise(0.18, 0.12, 2200); tone(300, 0.15, 'sine', 0.05, 250); },
  splat: () => { noise(0.28, 0.35, 600); tone(160, 0.15, 'sine', 0.12, -80); },
  ayam: () => { tone(820, 0.07, 'square', 0.07, -200); tone(620, 0.12, 'square', 0.07, -250, 0.09); },
  bebek: () => { tone(420, 0.16, 'sawtooth', 0.09, -160); tone(400, 0.16, 'sawtooth', 0.08, -170, 0.2); },
  heal: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.14, 'triangle', 0.1, 0, i * 0.08)); },
  power: () => { tone(300, 0.3, 'square', 0.06, 500); },
  tick: () => tone(1200, 0.04, 'square', 0.05),
  win: () => { [523, 659, 784, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'triangle', 0.12, 0, i * 0.13)); },
  lose: () => { [392, 349, 311, 262].forEach((f, i) => tone(f, 0.25, 'triangle', 0.1, 0, i * 0.2)); },
  rooster: () => { tone(500, 0.12, 'sawtooth', 0.06, 200); tone(700, 0.12, 'sawtooth', 0.06, 100, 0.13); tone(800, 0.5, 'sawtooth', 0.06, -300, 0.27); },
};

// ================== STATE GAME ==================
const game = {
  phase: 'menu',            // menu | aim | flying | after | over
  mode: '1p', diff: 'sedang', humanSide: 0,
  players: [], turn: 0, wind: 0, timer: TURN_TIME, usedItem: false,
  eggs: [], pending: [], particles: [], splats: [], texts: [],
  aim: null, ai: null, afterT: 0, shake: 0, paused: false, winner: -1,
  turnCount: 0, hintShown: 0, lastTick: 0,
};
const clouds = [];
for (let i = 0; i < 6; i++) clouds.push({ x: rand(0, W), y: rand(40, 190), s: rand(0.6, 1.3), v: rand(4, 10) });

function makePlayer(i, isAI) {
  return {
    i, kind: i === 0 ? 'ayam' : 'bebek', name: i === 0 ? 'Ayam' : 'Bebek',
    x: i === 0 ? 175 : 825, facing: i === 0 ? 1 : -1,
    hp: 100, shownHp: 100, lagHp: 100,
    items: { heal: 1, giant: 1, double: 1 }, giant: false, double: false,
    isAI, throwT: 0, hitT: 0, healT: 0,
  };
}

function hitboxes(p) {
  const f = p.facing;
  return p.kind === 'ayam'
    ? { head: { x: p.x + f * 15, y: GY - 84, r: 20 }, body: { x: p.x, y: GY - 42, r: 32 } }
    : { head: { x: p.x + f * 18, y: GY - 84, r: 19 }, body: { x: p.x, y: GY - 38, r: 34 } };
}
function throwOrigin(p) { return { x: p.x + p.facing * 30, y: GY - 80 }; }
function launchVel(p, angle, power) {
  const sp = MIN_SP + power * (MAX_SP - MIN_SP);
  return { vx: Math.cos(angle) * sp * p.facing, vy: -Math.sin(angle) * sp };
}
function stepEgg(e, dt, wind) {
  e.vx += wind * WIND_ACC * dt;
  e.vy += G * dt;
  e.x += e.vx * dt; e.y += e.vy * dt;
  e.age += dt;
}
function collide(e) {
  const r = e.r;
  for (const p of game.players) {
    if (p.hp <= 0) continue;
    if (p.i === e.owner && e.age < 0.4) continue;
    const hb = hitboxes(p);
    if (dist(e, hb.head) < hb.head.r + r * 0.8) return { type: 'hit', p, head: true };
    if (dist(e, hb.body) < hb.body.r + r * 0.8) return { type: 'hit', p, head: false };
  }
  if (e.x + r > FENCE.x && e.x - r < FENCE.x + FENCE.w && e.y + r > FENCE.top) return { type: 'fence' };
  if (e.y + r >= GY) return { type: 'ground' };
  if (e.x < -80 || e.x > W + 80) return { type: 'out' };
  return null;
}
function simulate(p, angle, power, wind, big) {
  const o = throwOrigin(p), v = launchVel(p, angle, power);
  const e = { x: o.x, y: o.y, vx: v.vx, vy: v.vy, r: big ? 15 : 9, owner: p.i, age: 0 };
  for (let k = 0; k < 1500; k++) {
    stepEgg(e, PHYS_DT, wind);
    const ev = collide(e);
    if (ev) return { ev, x: e.x, y: e.y };
  }
  return { ev: { type: 'out' }, x: e.x, y: e.y };
}

// ================== ALUR GAME ==================
function startGame() {
  const ai = game.mode === '1p';
  game.players = [makePlayer(0, ai && game.humanSide !== 0), makePlayer(1, ai && game.humanSide !== 1)];
  game.eggs = []; game.pending = []; game.particles = []; game.splats = []; game.texts = [];
  game.winner = -1; game.turnCount = 0; game.paused = false;
  game.turn = ai ? game.humanSide : 0;
  setNames();
  hideAll();
  sfx.rooster();
  beginTurn();
  tryLandscape();
}
function setNames() {
  const ps = game.players;
  ps.forEach(p => {
    let n = p.name;
    if (game.mode === '1p') n = p.isAI ? 'Komputer' : 'Kamu';
    $(`#hp${p.i} .pname`).textContent = n;
  });
}
function nameOf(p) {
  if (game.mode === '1p') return p.isAI ? 'Komputer' : 'Kamu';
  return p.name;
}
function beginTurn() {
  const p = game.players[game.turn];
  game.turnCount++;
  game.usedItem = false;
  game.wind = Math.random() < 0.15 ? 0 : Math.round(rand(-1, 1) * 10) / 10;
  game.timer = TURN_TIME; game.lastTick = TURN_TIME;
  game.aim = null; game.ai = null;
  game.phase = 'aim';
  for (const c of clouds) c.v = 5 + game.wind * 18;
  const label = game.mode === '1p' ? (p.isAI ? 'Giliran Komputer' : 'Giliranmu!') : `Giliran ${p.name}`;
  showBanner(label);
  if (p.isAI) game.ai = { t: 0, stage: 0 };
  else if (game.hintShown < 2) { game.hintShown++; $('#hint').classList.add('show'); }
  updateHUD(true);
}
function endTurn() {
  const dead = game.players.filter(p => p.hp <= 0);
  if (dead.length) { gameOver(); return; }
  game.turn = 1 - game.turn;
  beginTurn();
}
function gameOver() {
  game.phase = 'over';
  const alive = game.players.filter(p => p.hp > 0);
  game.winner = alive.length ? alive[0].i : -1;
  setTimeout(() => {
    const w = game.players[game.winner];
    let text, sub, emoji;
    if (!w) { text = 'Seri!'; sub = 'Dua-duanya kena telur 😆'; emoji = '🤝'; }
    else {
      emoji = w.kind === 'ayam' ? '🐔' : '🦆';
      if (game.mode === '1p') {
        text = w.isAI ? 'Yah, Kamu Kalah!' : 'Hore, Kamu Menang!';
        sub = w.isAI ? `Komputer (${w.name}) lebih jago kali ini. Coba lagi!` : `${w.name} juara kandang! Sisa darah: ${Math.ceil(w.hp)}`;
        (w.isAI ? sfx.lose : sfx.win)();
      } else {
        text = `${w.name} Menang!`;
        sub = `Sisa darah: ${Math.ceil(w.hp)}`;
        sfx.win();
      }
    }
    $('#winEmoji').textContent = emoji; $('#winText').textContent = text; $('#winSub').textContent = sub;
    $('#over').classList.add('show');
  }, 1500);
}

function doThrow(p, angle, power) {
  $('#hint').classList.remove('show');
  const big = p.giant; p.giant = false;
  spawnEgg(p, angle, power, big);
  if (p.double) {
    p.double = false;
    game.pending.push({ t: 0.45, fn: () => spawnEgg(p, angle + rad(2.5), power * 0.96, false) });
  }
  game.phase = 'flying'; game.aim = null;
  updateHUD();
}
function spawnEgg(p, angle, power, big) {
  const o = throwOrigin(p), v = launchVel(p, angle, power);
  game.eggs.push({ x: o.x, y: o.y, vx: v.vx, vy: v.vy, r: big ? 15 : 9, big, owner: p.i, age: 0, rot: 0, trail: [] });
  p.throwT = 0.35;
  sfx.throwS();
}

function useItem(p, type) {
  if (game.phase !== 'aim' || game.usedItem || p.items[type] <= 0) return false;
  p.items[type]--; game.usedItem = true;
  const hb = hitboxes(p);
  if (type === 'heal') {
    const before = p.hp; p.hp = Math.min(100, p.hp + 30);
    p.healT = 1.2;
    addText(p.x, GY - 135, `+${Math.round(p.hp - before)} Darah`, '#2fa52a', 1.4);
    for (let k = 0; k < 14; k++) game.particles.push({ x: p.x + rand(-30, 30), y: GY - rand(10, 90), vx: rand(-10, 10), vy: rand(-80, -40), life: 1.2, max: 1.2, color: '#ff4d6d', size: rand(7, 11), type: 'heart', g: 0 });
    sfx.heal();
  } else if (type === 'giant') {
    p.giant = true; addText(p.x, GY - 135, 'Telur Raksasa!', '#e27b12', 1.3); sfx.power();
  } else if (type === 'double') {
    p.double = true; addText(p.x, GY - 135, 'Lempar 2x!', '#2c7fb0', 1.3); sfx.power();
  }
  void hb;
  updateHUD();
  return true;
}

function onImpact(e, ev) {
  if (ev.type === 'out') return;
  splatFx(e.x, e.y, e.big, ev.type);
  if (ev.type === 'hit') {
    let dmg = ev.head ? 30 : Math.round(rand(17, 22));
    if (e.big) dmg = Math.round(dmg * 1.8);
    damage(ev.p, dmg, ev.head, false, e.big);
  } else {
    for (const p of game.players) {
      if (p.hp <= 0) continue;
      const d = dist(e, hitboxes(p).body);
      if (d < 75) damage(p, e.big ? 12 : 6, false, true, false);
    }
    if (ev.type === 'fence') addText(e.x, FENCE.top - 20, 'Kena pagar!', '#8a5a22', 0.9, 16);
  }
}
function damage(p, dmg, head, splash, big) {
  p.hp = Math.max(0, p.hp - dmg);
  p.hitT = 0.5;
  game.shake = Math.max(game.shake, head || big ? 10 : splash ? 3 : 6);
  const txt = head ? `KEPALA! -${dmg}` : splash ? `Kecipratan -${dmg}` : `-${dmg}`;
  addText(p.x, GY - 130, txt, head ? '#d8261b' : '#b5420c', 1.3, head ? 26 : 22);
  (p.kind === 'ayam' ? sfx.ayam : sfx.bebek)();
  const featherCol = p.kind === 'ayam' ? '#fff3df' : '#ffffff';
  for (let k = 0; k < (splash ? 4 : 10); k++) game.particles.push({ x: p.x + rand(-20, 20), y: GY - rand(30, 90), vx: rand(-120, 120), vy: rand(-180, -40), life: 1.4, max: 1.4, color: featherCol, size: rand(5, 9), type: 'feather', g: 140, rot: rand(0, 6), vr: rand(-6, 6) });
  if (p.hp <= 0) addText(p.x, GY - 165, 'K.O.!', '#d8261b', 2, 34);
  updateHUD();
}
function splatFx(x, y, big, kind) {
  sfx.splat();
  const n = big ? 22 : 14;
  for (let k = 0; k < n; k++) {
    const yolk = Math.random() < 0.55;
    game.particles.push({ x, y, vx: rand(-200, 200), vy: rand(-260, -40), life: rand(0.5, 0.9), max: 0.9, color: yolk ? '#ffc21a' : '#fffdf2', size: rand(2.5, big ? 7 : 5), type: 'dot', g: 700 });
  }
  for (let k = 0; k < 5; k++) game.particles.push({ x, y, vx: rand(-150, 150), vy: rand(-200, -60), life: 0.8, max: 0.8, color: '#f1e6cf', size: rand(4, 7), type: 'shell', g: 700, rot: rand(0, 6), vr: rand(-10, 10) });
  if (kind === 'ground' || kind === 'fence') {
    game.splats.push({ x, y: kind === 'ground' ? GY + 1 : y, s: big ? 1.6 : 1, life: 7, seed: Math.random() * 10, onFence: kind === 'fence' });
    if (game.splats.length > 25) game.splats.shift();
  }
}
function addText(x, y, text, color, life = 1.2, size = 22) {
  game.texts.push({ x, y, text, color, life, max: life, size });
}

// ================== AI ==================
function aiUpdate(dt) {
  const ai = game.ai; if (!ai) return;
  const p = game.players[game.turn], foe = game.players[1 - game.turn];
  ai.t += dt;
  if (ai.stage === 0 && ai.t > 0.9) {
    ai.stage = 1;
    // pakai item?
    if (p.items.heal && p.hp <= 55 && p.hp < foe.hp + 25) useItem(p, 'heal');
    else if (p.items.giant && (foe.hp <= 45 || Math.random() < 0.3)) useItem(p, 'giant');
    else if (p.items.double && Math.random() < 0.3) useItem(p, 'double');
  }
  if (ai.stage === 1 && ai.t > 1.4) {
    ai.stage = 2;
    const cfg = DIFF[game.diff];
    const target = hitboxes(foe);
    let best = null;
    for (let a = 22; a <= 80; a += 1.5) {
      for (let pw = 0.25; pw <= 1.0001; pw += 0.0125) {
        const r = simulate(p, rad(a), pw, game.wind, p.giant);
        let score;
        if (r.ev.type === 'hit' && r.ev.p === foe) score = 1000 + (r.ev.head && cfg.head ? 200 : 0) - Math.abs(a - 50);
        else if (r.ev.type === 'hit') score = -9999;
        else score = -dist(r, target.body);
        if (!best || score > best.score) best = { score, a, pw };
      }
    }
    const a = best.a + rand(-cfg.a, cfg.a);
    const pw = clamp(best.pw + rand(-cfg.p, cfg.p), 0.1, 1);
    ai.target = { angle: rad(clamp(a, 12, 85)), power: pw };
    ai.start = ai.t;
  }
  if (ai.stage === 2) {
    const k = clamp((ai.t - ai.start) / 0.8, 0, 1);
    const ease = 1 - Math.pow(1 - k, 3);
    game.aim = { angle: rad(45) + (ai.target.angle - rad(45)) * ease, power: ai.target.power * ease };
    if (k >= 1 && ai.t - ai.start > 1.0) { ai.stage = 3; doThrow(p, ai.target.angle, ai.target.power); }
  }
}

// ================== INPUT ==================
let drag = null;
function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}
function humanCanAim() {
  const p = game.players[game.turn];
  return game.phase === 'aim' && p && !p.isAI && !game.paused;
}
function aimFromDrag(d, p) {
  const dx = (d.sx - d.cx) * p.facing, dy = d.sy - d.cy;  // tarik ke belakang
  const len = Math.hypot(dx, dy);
  let ang = Math.atan2(-dy, Math.max(dx, 0.001));
  if (dx <= 0) ang = dy < 0 ? rad(85) : rad(10);
  ang = clamp(ang, rad(10), rad(85));
  return { angle: ang, power: clamp(len / 170, 0, 1) };
}
canvas.addEventListener('pointerdown', e => {
  ac();
  if (!humanCanAim()) return;
  const w = toWorld(e);
  drag = { sx: w.x, sy: w.y, cx: w.x, cy: w.y, id: e.pointerId };
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  game.aim = { angle: rad(45), power: 0 };
});
canvas.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const w = toWorld(e); drag.cx = w.x; drag.cy = w.y;
  if (humanCanAim()) game.aim = aimFromDrag(drag, game.players[game.turn]);
});
function endDrag(e, cancel) {
  if (!drag || e.pointerId !== drag.id) return;
  const p = game.players[game.turn];
  const a = aimFromDrag(drag, p);
  drag = null;
  if (!cancel && humanCanAim() && a.power > 0.06) doThrow(p, a.angle, a.power);
  else if (game.phase === 'aim') game.aim = null;
}
canvas.addEventListener('pointerup', e => endDrag(e, false));
canvas.addEventListener('pointercancel', e => endDrag(e, true));

$$('.item').forEach(b => b.addEventListener('click', () => {
  ac();
  const p = game.players[game.turn];
  if (!humanCanAim()) return;
  if (useItem(p, b.dataset.item)) sfx.click();
}));

// ================== UPDATE ==================
function update(dt, t) {
  for (const c of clouds) { c.x += c.v * dt * c.s; if (c.x > W + 120) c.x = -120; if (c.x < -120) c.x = W + 120; }
  for (const p of game.players) {
    p.throwT = Math.max(0, p.throwT - dt); p.hitT = Math.max(0, p.hitT - dt); p.healT = Math.max(0, p.healT - dt);
    p.shownHp += (p.hp - p.shownHp) * Math.min(1, dt * 8);
    if (p.lagHp > p.shownHp) p.lagHp = Math.max(p.shownHp, p.lagHp - dt * 25); else p.lagHp = p.shownHp;
  }
  game.shake = Math.max(0, game.shake - dt * 30);

  if (game.phase === 'aim') {
    const p = game.players[game.turn];
    if (p.isAI) aiUpdate(dt);
    else {
      game.timer -= dt;
      const sec = Math.ceil(game.timer);
      if (sec <= 5 && sec < game.lastTick && sec > 0) { game.lastTick = sec; sfx.tick(); }
      if (game.timer <= 0) {
        drag = null; game.aim = null;
        addText(p.x, GY - 135, 'Waktu habis!', '#d8261b', 1.2);
        game.phase = 'after'; game.afterT = 0.9;
      }
    }
  } else if (game.phase === 'flying') {
    for (const pd of game.pending) { pd.t -= dt; if (pd.t <= 0) { pd.fn(); pd.done = true; } }
    game.pending = game.pending.filter(pd => !pd.done);
    const steps = Math.max(1, Math.round(dt / PHYS_DT));
    const sdt = dt / steps;
    for (const e of game.eggs) {
      for (let s = 0; s < steps && !e.dead; s++) {
        stepEgg(e, sdt, game.wind);
        const ev = collide(e);
        if (ev) { e.dead = true; onImpact(e, ev); }
      }
      e.rot += dt * 12 * Math.sign(e.vx || 1);
      e.trail.push({ x: e.x, y: e.y }); if (e.trail.length > 10) e.trail.shift();
    }
    game.eggs = game.eggs.filter(e => !e.dead);
    if (!game.eggs.length && !game.pending.length) { game.phase = 'after'; game.afterT = 1.1; }
  } else if (game.phase === 'after') {
    game.afterT -= dt;
    if (game.afterT <= 0) endTurn();
  }

  for (const q of game.particles) {
    q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt;
    if (q.type === 'feather') { q.vx *= 0.97; q.vy = Math.min(q.vy, 50); }
    if (q.vr) q.rot += q.vr * dt;
    if (q.type !== 'feather' && q.type !== 'heart' && q.y > GY + 6) { q.y = GY + 6; q.vy *= -0.2; q.vx *= 0.6; }
  }
  game.particles = game.particles.filter(q => q.life > 0);
  for (const s of game.splats) s.life -= dt;
  game.splats = game.splats.filter(s => s.life > 0);
  for (const tx of game.texts) { tx.life -= dt; tx.y -= dt * 30; }
  game.texts = game.texts.filter(tx => tx.life > 0);
  updateHUD();
}

// ================== HUD ==================
let lastHudKey = '';
function updateHUD(force) {
  const ps = game.players; if (!ps.length) return;
  ps.forEach(p => {
    const el = $(`#hp${p.i}`);
    const fill = el.querySelector('.fill');
    fill.style.width = clamp(p.shownHp, 0, 100) + '%';
    el.querySelector('.lag').style.width = clamp(p.lagHp, 0, 100) + '%';
    fill.classList.toggle('mid', p.hp <= 50 && p.hp > 25);
    fill.classList.toggle('low', p.hp <= 25);
    el.querySelector('.num').textContent = Math.ceil(p.hp);
    el.classList.toggle('active', game.turn === p.i && game.phase !== 'over');
  });
  const cur = ps[game.turn];
  const key = [game.turn, game.phase, game.wind, game.usedItem, cur.items.heal, cur.items.giant, cur.items.double, cur.giant, cur.double, Math.ceil(game.timer)].join('|');
  if (key === lastHudKey && !force) return;
  lastHudKey = key;
  $('#turnLabel').textContent = game.phase === 'over' ? 'Selesai!' :
    game.mode === '1p' ? (cur.isAI ? 'Giliran Komputer' : 'Giliranmu!') : `Giliran ${cur.name}`;
  // angin
  const w = game.wind;
  const wf = $('.wfill');
  wf.style.width = Math.abs(w) * 50 + '%';
  wf.style.left = w >= 0 ? '50%' : (50 - Math.abs(w) * 50) + '%';
  $('.wtext').textContent = w === 0 ? 'Tenang' : (w > 0 ? `${Math.abs(w).toFixed(1)} ➜` : `⬅ ${Math.abs(w).toFixed(1)}`);
  // timer
  const tm = $('#timer');
  const showTimer = game.phase === 'aim' && !cur.isAI;
  tm.classList.toggle('hide', !showTimer);
  tm.textContent = Math.max(0, Math.ceil(game.timer));
  tm.classList.toggle('warn', showTimer && game.timer <= 5);
  // item
  const items = $('#items');
  items.classList.toggle('right', game.turn === 1);
  $('#controls').classList.toggle('left', game.turn === 1);
  items.classList.toggle('off', !(game.phase === 'aim' && !cur.isAI) || game.usedItem);
  $$('.item').forEach(b => {
    const k = b.dataset.item;
    b.querySelector('.ct').textContent = cur.items[k];
    b.classList.toggle('used', cur.items[k] <= 0);
    b.classList.toggle('on', (k === 'giant' && cur.giant) || (k === 'double' && cur.double));
  });
}
function showBanner(text) {
  const b = $('#banner');
  b.textContent = text;
  b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
}

// ================== GAMBAR LATAR ==================
function circle(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
function ellipse(c, x, y, rx, ry, rot = 0) { c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); }
function bambooV(c, x, y, w, h, cut) {
  const g = c.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, '#a98536'); g.addColorStop(0.35, '#ecd486'); g.addColorStop(0.7, '#d2b25c'); g.addColorStop(1, '#94722a');
  c.fillStyle = g;
  c.beginPath();
  if (cut > 0) { c.moveTo(x, y + w * 0.6); c.lineTo(x + w, y); }
  else if (cut < 0) { c.moveTo(x, y); c.lineTo(x + w, y + w * 0.6); }
  else { c.moveTo(x, y); c.lineTo(x + w, y); }
  c.lineTo(x + w, y + h); c.lineTo(x, y + h); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(90,60,15,.55)'; c.lineWidth = 1; c.stroke();
  // ruas
  c.fillStyle = 'rgba(110,75,20,.55)';
  for (let ny = y + 24; ny < y + h - 6; ny += 36) { c.fillRect(x - 1, ny, w + 2, 2.5); }
  // lubang potongan
  if (cut !== 0) { c.fillStyle = 'rgba(80,50,10,.5)'; ellipse(c, x + w / 2, y + w * 0.3, w * 0.35, w * 0.18, cut > 0 ? -0.5 : 0.5); c.fill(); }
}
function bambooH(c, x, y, w, h) {
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#a98536'); g.addColorStop(0.4, '#ecd486'); g.addColorStop(1, '#94722a');
  c.fillStyle = g; c.fillRect(x, y, w, h);
  c.strokeStyle = 'rgba(90,60,15,.5)'; c.lineWidth = 1; c.strokeRect(x, y, w, h);
  c.fillStyle = 'rgba(110,75,20,.5)';
  for (let nx = x + 30; nx < x + w - 6; nx += 46) c.fillRect(nx, y - 1, 2.5, h + 2);
}
function rope(c, x, y, w) {
  c.strokeStyle = '#6b4a1e'; c.lineWidth = 2;
  for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(x - 1, y - 2 + k * 3); c.lineTo(x + w + 1, y + 1 + k * 3); c.stroke(); }
}
function lowFence(c, x0, x1) {
  for (let x = x0; x <= x1; x += 34) bambooV(c, x, 410 + ((x / 34) % 2) * 6, 9, 62 - ((x / 34) % 2) * 6, (x / 34) % 2 ? 1 : -1);
  bambooH(c, x0 - 6, 428, x1 - x0 + 20, 7);
  bambooH(c, x0 - 6, 449, x1 - x0 + 20, 7);
  for (let x = x0; x <= x1; x += 34) { rope(c, x, 428, 9); rope(c, x, 449, 9); }
}
function house(c, x, y, s, wall, roof, haze) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.fillStyle = wall; c.fillRect(-22, -26, 44, 26);
  c.fillStyle = roof; c.beginPath(); c.moveTo(-30, -24); c.lineTo(-14, -44); c.lineTo(14, -44); c.lineTo(30, -24); c.closePath(); c.fill();
  c.fillStyle = 'rgba(90,50,20,.6)'; c.fillRect(-5, -16, 10, 16); c.fillRect(-17, -19, 7, 7); c.fillRect(10, -19, 7, 7);
  if (haze) { c.fillStyle = haze; c.fillRect(-31, -45, 62, 46); }
  c.restore();
}
function palm(c, x, y, h, col, lean = 0.15) {
  c.strokeStyle = col.trunk; c.lineWidth = 5; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + h * lean, y - h * 0.5, x + h * lean * 1.4, y - h); c.stroke();
  const tx = x + h * lean * 1.4, ty = y - h;
  c.strokeStyle = col.leaf; c.lineWidth = 4;
  for (let k = 0; k < 7; k++) {
    const a = -Math.PI + (k / 6) * Math.PI; const L = h * 0.42;
    c.beginPath(); c.moveTo(tx, ty);
    c.quadraticCurveTo(tx + Math.cos(a) * L * 0.6, ty + Math.sin(a) * L * 0.6 - 8, tx + Math.cos(a) * L, ty + Math.sin(a) * L * 0.4 + 12);
    c.stroke();
  }
}
function drawScenery(c) {
  // langit pagi
  let g = c.createLinearGradient(0, 0, 0, 420);
  g.addColorStop(0, '#79c5ef'); g.addColorStop(0.45, '#bfe4f3'); g.addColorStop(0.78, '#ffe7b3'); g.addColorStop(1, '#ffcf88');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // matahari terbit
  const sx = 545, sy = 300;
  g = c.createRadialGradient(sx, sy, 20, sx, sy, 260);
  g.addColorStop(0, 'rgba(255,248,205,.95)'); g.addColorStop(0.3, 'rgba(255,226,150,.5)'); g.addColorStop(1, 'rgba(255,220,150,0)');
  c.fillStyle = g; c.fillRect(0, 0, W, 460);
  c.fillStyle = '#fff1b8'; circle(c, sx, sy, 44);
  c.fillStyle = '#ffdc6e'; circle(c, sx, sy, 36);
  // gunung jauh
  c.fillStyle = '#b6c9d6';
  c.beginPath(); c.moveTo(0, 390); c.quadraticCurveTo(80, 330, 170, 345); c.quadraticCurveTo(230, 330, 300, 380); c.lineTo(0, 400); c.fill();
  g = c.createLinearGradient(0, 200, 0, 400); g.addColorStop(0, '#7f9fbc'); g.addColorStop(1, '#a9c0cf');
  c.fillStyle = g;
  c.beginPath(); c.moveTo(130, 400);
  c.quadraticCurveTo(300, 260, 370, 232); c.lineTo(392, 232); c.quadraticCurveTo(470, 280, 545, 345);
  c.quadraticCurveTo(620, 270, 700, 212); c.lineTo(722, 212); c.quadraticCurveTo(820, 280, 1000, 390); c.lineTo(1000, 410); c.lineTo(130, 410); c.fill();
  // kabut
  g = c.createLinearGradient(0, 330, 0, 400); g.addColorStop(0, 'rgba(255,240,215,0)'); g.addColorStop(1, 'rgba(255,240,215,.7)');
  c.fillStyle = g; c.fillRect(0, 330, W, 75);
  // bukit hijau
  c.fillStyle = '#9fcb7f';
  c.beginPath(); c.moveTo(0, 395);
  for (let x = 0; x <= W; x += 50) c.quadraticCurveTo(x + 25, 380 + Math.sin(x) * 6, x + 50, 392);
  c.lineTo(W, 420); c.lineTo(0, 420); c.fill();
  // desa (rumah & kelapa di kejauhan)
  const haze = 'rgba(220,235,225,.35)';
  palm(c, 250, 404, 55, { trunk: '#8b7a56', leaf: '#5d8d4a' });
  palm(c, 640, 404, 60, { trunk: '#8b7a56', leaf: '#5d8d4a' }, -0.15);
  palm(c, 760, 404, 48, { trunk: '#8b7a56', leaf: '#5d8d4a' });
  [[200, 0.7, '#efd8b0', '#c4613f'], [300, 0.75, '#f3e2c2', '#b9543a'], [355, 0.6, '#e6cfa6', '#cf7046'],
   [610, 0.65, '#f0dcb8', '#b9543a'], [690, 0.75, '#ead3ab', '#c4613f'], [800, 0.6, '#f3e2c2', '#cf7046'], [430, 0.55, '#efd8b0', '#c4613f']]
    .forEach(([x, s, w, r]) => house(c, x, 408, s, w, r, haze));
  // sawah
  g = c.createLinearGradient(0, 402, 0, 432); g.addColorStop(0, '#b9df75'); g.addColorStop(1, '#a1d063');
  c.fillStyle = g; c.fillRect(0, 404, W, 30);
  c.strokeStyle = 'rgba(120,170,60,.6)'; c.lineWidth = 1;
  for (let y = 409; y < 432; y += 5) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  c.strokeStyle = 'rgba(160,130,80,.6)'; c.lineWidth = 2;
  for (let x = 60; x < W; x += 140) { c.beginPath(); c.moveTo(x, 404); c.lineTo(x - 30, 434); c.stroke(); }
  // rumput
  c.fillStyle = '#8fcd59'; c.fillRect(0, 430, W, GY - 430);
  // ====== kandang ayam (kiri) ======
  drawCoop(c);
  lowFence(c, 8, 320);
  // ====== kandang bebek (kanan) ======
  drawDuckShed(c);
  lowFence(c, 680, 992);
  // tanah halaman
  g = c.createLinearGradient(0, GY, 0, H); g.addColorStop(0, '#c99c5e'); g.addColorStop(1, '#a57843');
  c.fillStyle = g; c.fillRect(0, GY, W, H - GY);
  c.fillStyle = '#7fc04e';
  for (let x = 0; x < W; x += 14) { c.beginPath(); c.moveTo(x, GY + 1); c.lineTo(x + 4, GY - 7 - (x % 3) * 2); c.lineTo(x + 8, GY + 1); c.fill(); }
  c.fillStyle = 'rgba(120,80,40,.35)';
  for (let k = 0; k < 60; k++) { const x = (k * 137) % W, y = GY + 12 + ((k * 53) % 80); ellipse(c, x, y, 3 + (k % 3), 1.8); c.fill(); }
  // jerami & pakan di kandang ayam
  c.fillStyle = '#e8c45a';
  for (let k = 0; k < 18; k++) { c.save(); c.translate(40 + k * 14, GY + 22 + (k % 3) * 8); c.rotate((k % 5) - 2); c.fillRect(-6, -1, 12, 2); c.restore(); }
  c.fillStyle = '#f2d36b';
  for (let k = 0; k < 20; k++) circle(c, 250 + (k * 17) % 60, GY + 40 + (k * 7) % 14, 1.6);
  // kolam bebek
  c.fillStyle = '#8a6a3c'; ellipse(c, 880, 518, 100, 28); c.fill();
  g = c.createLinearGradient(0, 495, 0, 540); g.addColorStop(0, '#7fd0ef'); g.addColorStop(1, '#3b98c8');
  c.fillStyle = g; ellipse(c, 880, 517, 92, 23); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 2;
  [[850, 510, 18], [905, 522, 14], [880, 506, 10]].forEach(([x, y, r]) => { c.beginPath(); c.ellipse(x, y, r, r * 0.25, 0, 0, Math.PI); c.stroke(); });
  c.fillStyle = '#5fae4a'; ellipse(c, 935, 513, 9, 4); c.fill(); ellipse(c, 825, 522, 8, 3.5); c.fill();
  c.fillStyle = '#ff8fb1'; circle(c, 937, 511, 2.5);
  c.fillStyle = '#9b9488';
  [[785, 516], [790, 530], [975, 510], [972, 527], [880, 541], [830, 538], [930, 539]].forEach(([x, y]) => { ellipse(c, x, y, 7, 4); c.fill(); });
  // ====== PAGAR BAMBU TENGAH ======
  c.fillStyle = 'rgba(0,0,0,.18)'; ellipse(c, 500, GY + 4, 46, 7); c.fill();
  const poles = [[474, 13, 280, 1], [487, 13, 294, -1], [500, 13, 284, 1], [513, 13, 298, -1]];
  poles.forEach(([x, w, top, cut]) => bambooV(c, x, top, w, GY - top + 4, cut));
  bambooH(c, 464, 330, 72, 9); bambooH(c, 464, 412, 72, 9);
  poles.forEach(([x, w]) => { rope(c, x, 331, w); rope(c, x, 413, w); });
}
function drawCoop(c) {
  // tiang
  c.fillStyle = '#7a5226';
  [24, 60, 100, 130].forEach(x => c.fillRect(x, 380, 7, GY - 380));
  // lantai
  c.fillStyle = '#8f6430'; c.fillRect(14, 376, 128, 10);
  // dinding papan
  for (let k = 0; k < 8; k++) { c.fillStyle = k % 2 ? '#b07a3e' : '#a36f36'; c.fillRect(20 + k * 15, 322, 15, 56); }
  c.strokeStyle = 'rgba(70,40,10,.5)'; c.lineWidth = 1; c.strokeRect(20, 322, 120, 56);
  // pintu & jendela
  c.fillStyle = '#4a2c10'; c.beginPath(); c.moveTo(66, 378); c.lineTo(66, 352); c.arc(80, 352, 14, Math.PI, 0); c.lineTo(94, 378); c.fill();
  c.fillStyle = '#f0c95a'; c.fillRect(66, 370, 28, 8);
  // atap jerami
  const g = c.createLinearGradient(0, 270, 0, 330); g.addColorStop(0, '#e2bd63'); g.addColorStop(1, '#b98d3b');
  c.fillStyle = g; c.beginPath(); c.moveTo(4, 330); c.lineTo(80, 272); c.lineTo(156, 330); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(120,85,30,.6)'; c.lineWidth = 1.2;
  for (let k = 0; k < 14; k++) { const x = 12 + k * 10.5; c.beginPath(); c.moveTo(80, 275); c.lineTo(x, 330); c.stroke(); }
  c.fillStyle = '#9b7330'; c.fillRect(2, 328, 156, 5);
  // tangga
  c.strokeStyle = '#7a5226'; c.lineWidth = 4;
  c.beginPath(); c.moveTo(120, 384); c.lineTo(160, GY); c.moveTo(134, 384); c.lineTo(174, GY); c.stroke();
  c.lineWidth = 3;
  for (let k = 1; k < 5; k++) { const t = k / 5; c.beginPath(); c.moveTo(120 + 40 * t, 384 + 86 * t); c.lineTo(134 + 40 * t, 384 + 86 * t); c.stroke(); }
  // papan nama
  c.fillStyle = '#f7e2b2'; c.fillRect(30, 298, 100, 20); c.strokeStyle = '#7a5226'; c.lineWidth = 2; c.strokeRect(30, 298, 100, 20);
  c.fillStyle = '#7a3a12'; c.font = 'bold 13px "Baloo 2", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('KANDANG AYAM', 80, 309);
}
function drawDuckShed(c) {
  // dinding belakang
  for (let k = 0; k < 9; k++) { c.fillStyle = k % 2 ? '#a7743d' : '#9a6a35'; c.fillRect(860 + k * 15, 372, 15, GY - 372); }
  c.strokeStyle = 'rgba(70,40,10,.5)'; c.strokeRect(860, 372, 135, GY - 372);
  c.fillStyle = '#4a2c10'; c.fillRect(880, 410, 40, GY - 410);
  c.fillStyle = '#e8c45a'; c.fillRect(880, GY - 10, 40, 10);
  // atap miring
  c.fillStyle = '#c4613f';
  c.beginPath(); c.moveTo(845, 380); c.lineTo(1005, 352); c.lineTo(1005, 364); c.lineTo(845, 392); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(100,40,20,.5)'; c.lineWidth = 1;
  for (let k = 0; k < 10; k++) { const x = 850 + k * 16; c.beginPath(); c.moveTo(x, 380 - k * 2.8 + 0.5); c.lineTo(x, 392 - k * 2.8); c.stroke(); }
  // papan nama
  c.fillStyle = '#f7e2b2'; c.fillRect(874, 384, 114, 20); c.strokeStyle = '#7a5226'; c.lineWidth = 2; c.strokeRect(874, 384, 114, 20);
  c.fillStyle = '#7a3a12'; c.font = 'bold 13px "Baloo 2", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('KANDANG BEBEK', 931, 395);
}

// ================== GAMBAR KARAKTER ==================
function drawAyam(c, p, wingA, dead) {
  // kaki
  c.strokeStyle = '#e8961e'; c.lineWidth = 4; c.lineCap = 'round';
  c.beginPath(); c.moveTo(-8, -18); c.lineTo(-10, 0); c.moveTo(7, -18); c.lineTo(9, 0);
  c.moveTo(-10, 0); c.lineTo(-1, 0); c.moveTo(9, 0); c.lineTo(18, 0); c.stroke();
  // ekor
  [['#7a2b14', -0.6], ['#2f5a2e', -1.0], ['#a33b17', -1.35]].forEach(([col, a]) => {
    c.fillStyle = col; ellipse(c, -30, -60, 24, 8, a); c.fill();
  });
  // badan
  c.fillStyle = '#fffaf0'; c.strokeStyle = '#d9c29c'; c.lineWidth = 2;
  ellipse(c, 0, -42, 32, 27); c.fill(); c.stroke();
  // leher & kepala
  c.fillStyle = '#c8742f'; ellipse(c, 10, -64, 14, 17); c.fill();
  c.fillStyle = '#fffaf0'; circle(c, 15, -84, 18); c.stroke();
  // jengger
  c.fillStyle = '#e3262b';
  circle(c, 6, -101, 7); circle(c, 14, -105, 8); circle(c, 23, -101, 7);
  ellipse(c, 28, -71, 4.5, 7.5); c.fill();
  // paruh
  c.fillStyle = '#f6b40e'; c.beginPath(); c.moveTo(30, -89); c.lineTo(44, -84); c.lineTo(30, -79); c.closePath(); c.fill();
  drawEye(c, 21, -88, dead);
  // pipi
  c.fillStyle = 'rgba(255,120,120,.35)'; circle(c, 19, -78, 4);
  // sayap
  c.save(); c.translate(-4, -50); c.rotate(wingA);
  c.fillStyle = '#efd9b4'; c.strokeStyle = '#c8a874'; ellipse(c, -2, 9, 21, 12, 0.15); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(-14, 10); c.lineTo(8, 12); c.moveTo(-12, 15); c.lineTo(6, 17); c.stroke();
  c.restore();
}
function drawBebek(c, p, wingA, dead) {
  // kaki
  c.strokeStyle = '#ff8a1c'; c.lineWidth = 4; c.lineCap = 'round';
  c.beginPath(); c.moveTo(-8, -16); c.lineTo(-8, -2); c.moveTo(8, -16); c.lineTo(8, -2); c.stroke();
  c.fillStyle = '#ff8a1c';
  c.beginPath(); c.moveTo(-14, 0); c.lineTo(-2, 0); c.lineTo(-6, -5); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(2, 0); c.lineTo(16, 0); c.lineTo(10, -5); c.closePath(); c.fill();
  // badan
  c.fillStyle = '#ffffff'; c.strokeStyle = '#cfd6dc'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(-40, -52); c.quadraticCurveTo(-30, -40, -30, -36); c.lineTo(-26, -30); c.closePath(); c.fill(); c.stroke();
  ellipse(c, 0, -36, 36, 24); c.fill(); c.stroke();
  // leher & kepala
  ellipse(c, 15, -62, 11, 20); c.fill();
  circle(c, 18, -84, 17); c.stroke();
  // jambul kecil
  c.beginPath(); c.moveTo(8, -98); c.quadraticCurveTo(4, -110, 14, -104); c.stroke();
  // paruh
  c.fillStyle = '#ff9a1f'; c.strokeStyle = '#d9700a'; c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(29, -90); c.quadraticCurveTo(52, -92, 52, -84); c.quadraticCurveTo(50, -78, 29, -79); c.closePath(); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(31, -84.5); c.lineTo(50, -84.5); c.stroke();
  drawEye(c, 22, -89, dead);
  c.fillStyle = 'rgba(255,140,160,.35)'; circle(c, 20, -79, 4);
  // sayap
  c.save(); c.translate(-6, -44); c.rotate(wingA);
  c.fillStyle = '#eef1f4'; c.strokeStyle = '#c5ccd3'; c.lineWidth = 2;
  ellipse(c, -2, 8, 22, 12, 0.1); c.fill(); c.stroke();
  c.fillStyle = '#4a8fd6'; ellipse(c, 6, 11, 8, 4, 0.1); c.fill();
  c.restore();
}
function drawEye(c, x, y, dead) {
  if (dead) {
    c.strokeStyle = '#222'; c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x + 4, y + 4); c.moveTo(x + 4, y - 4); c.lineTo(x - 4, y + 4); c.stroke();
  } else {
    c.fillStyle = '#1d1d1d'; circle(c, x, y, 3.8);
    c.fillStyle = '#fff'; circle(c, x + 1.2, y - 1.3, 1.3);
  }
}
function drawCharacter(p, t) {
  const c = ctx, f = p.facing;
  const dead = p.hp <= 0;
  const win = game.phase === 'over' && game.winner === p.i;
  let x = p.x, y = GY;
  if (p.hitT > 0) x += Math.sin(p.hitT * 70) * 5 * (p.hitT / 0.5);
  if (win) y -= Math.abs(Math.sin(t * 6)) * 20;
  const bob = dead ? 0 : Math.sin(t * 4 + p.i * 2) * 1.6;
  // bayangan
  c.fillStyle = 'rgba(0,0,0,.2)'; ellipse(c, p.x, GY + 3, dead ? 46 : 34, 6); c.fill();
  // aura heal
  if (p.healT > 0) {
    const g = c.createRadialGradient(p.x, GY - 50, 10, p.x, GY - 50, 80);
    g.addColorStop(0, `rgba(120,255,140,${0.45 * p.healT})`); g.addColorStop(1, 'rgba(120,255,140,0)');
    c.fillStyle = g; circle(c, p.x, GY - 50, 80);
  }
  // aura item aktif
  if ((p.giant || p.double) && !dead) {
    c.strokeStyle = p.giant ? 'rgba(255,150,30,.7)' : 'rgba(60,150,230,.7)'; c.lineWidth = 3;
    c.setLineDash([6, 6]); c.lineDashOffset = -t * 30;
    c.beginPath(); c.ellipse(p.x, GY - 50, 50, 62, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
  }
  c.save();
  c.translate(x, y + bob);
  c.scale(f, 1);
  if (dead) { c.translate(0, -26); c.rotate(-1.4); }
  const wingA = p.throwT > 0 ? -1.6 * Math.sin((p.throwT / 0.35) * Math.PI) : (win ? -0.8 * Math.abs(Math.sin(t * 12)) : 0);
  if (p.kind === 'ayam') drawAyam(c, p, wingA, dead); else drawBebek(c, p, wingA, dead);
  // efek merah saat kena
  if (p.hitT > 0) {
    c.globalAlpha = p.hitT * 0.9; c.fillStyle = 'rgba(255,60,40,.55)';
    ellipse(c, 0, -40, 34, 27); c.fill(); circle(c, p.kind === 'ayam' ? 15 : 18, -84, 18);
    c.globalAlpha = 1;
  }
  c.restore();
}

function drawEggShape(c, x, y, r, rot, big) {
  c.save(); c.translate(x, y); c.rotate(rot);
  const g = c.createRadialGradient(-r * 0.3, -r * 0.4, 1, 0, 0, r * 1.2);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, big ? '#f0c98a' : '#e7d7b8');
  c.fillStyle = g; c.strokeStyle = 'rgba(140,100,50,.5)'; c.lineWidth = 1.2;
  c.beginPath(); c.ellipse(0, 0, r * 0.8, r * 1.05, 0, 0, Math.PI * 2); c.fill(); c.stroke();
  if (big) { c.fillStyle = 'rgba(200,120,40,.35)'; circle(c, -3, 3, 2); circle(c, 4, -4, 1.6); circle(c, 2, 6, 1.4); }
  c.restore();
}
function drawSplat(c, s) {
  const a = Math.min(1, s.life / 1.5);
  c.save(); c.globalAlpha = a; c.translate(s.x, s.y);
  if (!s.onFence) c.scale(1, 0.35);
  const R = 14 * s.s;
  c.fillStyle = 'rgba(255,253,240,.95)';
  c.beginPath();
  for (let k = 0; k <= 12; k++) {
    const ang = (k / 12) * Math.PI * 2;
    const rr = R * (1 + 0.35 * Math.sin(k * 2.3 + s.seed));
    k ? c.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr) : c.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
  }
  c.closePath(); c.fill();
  c.fillStyle = '#ffc21a'; circle(c, 1, 0, R * 0.45);
  c.fillStyle = 'rgba(255,255,255,.7)'; circle(c, -R * 0.12, -R * 0.12, R * 0.12);
  if (s.onFence) { c.fillStyle = 'rgba(255,240,200,.8)'; c.fillRect(-2, R * 0.6, 3, R * 0.9); }
  c.restore();
}
function drawAim(p) {
  const c = ctx, a = game.aim;
  const o = throwOrigin(p);
  const v = launchVel(p, a.angle, a.power);
  // titik lintasan (tanpa angin, sebagai panduan)
  const steps = 14;
  for (let k = 1; k <= steps; k++) {
    const tt = k * 0.035;
    const x = o.x + v.vx * tt, y = o.y + v.vy * tt + 0.5 * G * tt * tt;
    c.fillStyle = `rgba(255,255,255,${0.9 - k / steps * 0.8})`;
    circle(c, x, y, 3.2 - k * 0.12);
  }
  // panah kekuatan
  const len = 30 + a.power * 70;
  const col = a.power < 0.5 ? `hsl(${110 - a.power * 80},80%,45%)` : `hsl(${70 - (a.power - 0.5) * 140},90%,48%)`;
  c.save(); c.translate(o.x, o.y); c.scale(p.facing, 1); c.rotate(-a.angle);
  c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 8; c.lineCap = 'round';
  c.beginPath(); c.moveTo(0, 0); c.lineTo(len, 0); c.stroke();
  c.strokeStyle = col; c.lineWidth = 5;
  c.beginPath(); c.moveTo(0, 0); c.lineTo(len, 0); c.stroke();
  c.fillStyle = col; c.beginPath(); c.moveTo(len + 10, 0); c.lineTo(len - 2, -8); c.lineTo(len - 2, 8); c.closePath(); c.fill();
  c.restore();
  // teks
  c.font = 'bold 16px "Baloo 2", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const tx = p.x - p.facing * 10, ty = GY - 150;
  const label = `Kekuatan ${Math.round(a.power * 100)}%  ·  Sudut ${Math.round(a.angle * 180 / Math.PI)}°`;
  const w = c.measureText(label).width + 18;
  c.fillStyle = 'rgba(74,46,18,.8)'; roundRect(c, tx - w / 2, ty - 12, w, 24, 12); c.fill();
  c.fillStyle = '#fff'; c.fillText(label, tx, ty + 1);
}
function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function drawCloud(c, cl) {
  c.save(); c.translate(cl.x, cl.y); c.scale(cl.s, cl.s);
  c.fillStyle = 'rgba(255,255,255,.88)';
  circle(c, 0, 0, 22); circle(c, 24, -10, 26); circle(c, 50, 0, 20); circle(c, 26, 6, 20);
  c.fillStyle = 'rgba(255,225,190,.35)'; ellipse(c, 25, 14, 44, 7); c.fill();
  c.restore();
}

// ================== RENDER ==================
function render(t) {
  const c = ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(bgCanvas, 0, 0);
  const sx = canvas.width / W, sy = canvas.height / H;
  let ox = 0, oy = 0;
  if (game.shake > 0) { ox = rand(-game.shake, game.shake); oy = rand(-game.shake, game.shake); }
  c.setTransform(sx, 0, 0, sy, ox * sx, oy * sy);
  // awan
  for (const cl of clouds) drawCloud(c, cl);
  // bekas telur pecah
  for (const s of game.splats) drawSplat(c, s);
  // karakter
  for (const p of game.players) drawCharacter(p, t);
  // panah giliran
  if (game.phase === 'aim' || game.phase === 'flying') {
    const p = game.players[game.turn];
    if (p) {
      const ay = GY - 132 + Math.sin(t * 6) * 5;
      c.fillStyle = '#ff7a1a'; c.strokeStyle = '#fff'; c.lineWidth = 2.5;
      c.beginPath(); c.moveTo(p.x - 11, ay - 12); c.lineTo(p.x + 11, ay - 12); c.lineTo(p.x, ay + 2); c.closePath(); c.fill(); c.stroke();
    }
  }
  // telur di tangan saat membidik
  if (game.phase === 'aim') {
    const p = game.players[game.turn];
    if (p && p.hp > 0) {
      const o = throwOrigin(p);
      drawEggShape(c, o.x, o.y + Math.sin(t * 5) * 1.5, p.giant ? 15 : 9, 0.3 * p.facing, p.giant);
      if (p.double) {
        c.font = 'bold 15px "Baloo 2", sans-serif'; c.fillStyle = '#2c7fb0'; c.textAlign = 'center';
        c.fillText('x2', o.x + p.facing * 18, o.y - 14);
      }
      if (game.aim) drawAim(p);
    }
  }
  // telur terbang
  for (const e of game.eggs) {
    for (let k = 0; k < e.trail.length; k++) {
      c.fillStyle = `rgba(255,255,255,${(k / e.trail.length) * 0.4})`;
      circle(c, e.trail[k].x, e.trail[k].y, e.r * 0.35 * (k / e.trail.length));
    }
    drawEggShape(c, e.x, e.y, e.r, e.rot, e.big);
  }
  // partikel
  for (const q of game.particles) {
    const a = clamp(q.life / q.max, 0, 1);
    c.globalAlpha = a;
    if (q.type === 'dot') { c.fillStyle = q.color; circle(c, q.x, q.y, q.size); }
    else if (q.type === 'feather' || q.type === 'shell') {
      c.save(); c.translate(q.x, q.y); c.rotate(q.rot); c.fillStyle = q.color;
      if (q.type === 'feather') { ellipse(c, 0, 0, q.size, q.size * 0.35); c.fill(); c.strokeStyle = 'rgba(150,120,80,.6)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(-q.size, 0); c.lineTo(q.size, 0); c.stroke(); }
      else { c.beginPath(); c.moveTo(-q.size, 0); c.lineTo(0, -q.size * 0.7); c.lineTo(q.size * 0.8, q.size * 0.3); c.closePath(); c.fill(); }
      c.restore();
    } else if (q.type === 'heart') {
      c.fillStyle = q.color; c.font = `${q.size * 2}px sans-serif`; c.textAlign = 'center'; c.fillText('❤', q.x, q.y);
    }
  }
  c.globalAlpha = 1;
  // teks melayang
  for (const tx of game.texts) {
    const a = clamp(tx.life / tx.max * 2, 0, 1);
    c.globalAlpha = a;
    c.font = `800 ${tx.size}px "Baloo 2", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 5; c.strokeStyle = '#fff'; c.strokeText(tx.text, tx.x, tx.y);
    c.fillStyle = tx.color; c.fillText(tx.text, tx.x, tx.y);
  }
  c.globalAlpha = 1;
}

// ================== LOOP ==================
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = now / 1000;
  if (!game.paused && game.players.length) update(dt, t);
  else for (const cl of clouds) { cl.x += cl.v * dt * cl.s; if (cl.x > W + 120) cl.x = -120; }
  render(t);
  requestAnimationFrame(loop);
}

// ================== MENU & TOMBOL ==================
function hideAll() { $$('.overlay').forEach(o => { if (o.id !== 'rotate') o.classList.remove('show'); }); }
function showMenuPage(id) { $$('.menu-page').forEach(p => p.classList.toggle('hidden', p.id !== id)); }
function toMenu() {
  hideAll(); showMenuPage('menuMain'); $('#menu').classList.add('show');
  game.phase = 'menu'; game.paused = false; game.players = []; game.eggs = []; game.texts = []; game.particles = []; game.splats = [];
  $('#hint').classList.remove('show');
  demoPlayers();
}
function demoPlayers() {
  // karakter tetap tampil di belakang menu
  game.players = [makePlayer(0, true), makePlayer(1, true)];
  game.turn = 0; game.phase = 'menu';
  updateHUD(true);
}
$('#btn1p').onclick = () => { sfx.click(); showMenuPage('menu1p'); };
$('#btn2p').onclick = () => { sfx.click(); game.mode = '2p'; startGame(); };
$('#btnHow').onclick = () => { sfx.click(); showMenuPage('menuHow'); };
$$('[data-back]').forEach(b => b.onclick = () => { sfx.click(); showMenuPage('menuMain'); });
$$('#pickSide .opt').forEach(b => b.onclick = () => {
  sfx.click(); $$('#pickSide .opt').forEach(x => x.classList.remove('sel')); b.classList.add('sel');
  game.humanSide = +b.dataset.side;
});
$$('#pickDiff .opt').forEach(b => b.onclick = () => {
  sfx.click(); $$('#pickDiff .opt').forEach(x => x.classList.remove('sel')); b.classList.add('sel');
  game.diff = b.dataset.diff;
});
$('#btnStart1p').onclick = () => { sfx.click(); game.mode = '1p'; startGame(); };
$('#btnPause').onclick = () => {
  if (game.phase === 'menu' || game.phase === 'over') return;
  sfx.click(); game.paused = true; drag = null; $('#pause').classList.add('show');
};
$('#btnResume').onclick = () => { sfx.click(); game.paused = false; $('#pause').classList.remove('show'); };
$('#btnRestart').onclick = () => { sfx.click(); startGame(); };
$('#btnToMenu').onclick = () => { sfx.click(); toMenu(); };
$('#btnAgain').onclick = () => { sfx.click(); startGame(); };
$('#btnOverMenu').onclick = () => { sfx.click(); toMenu(); };
function setSoundIcon() { $('#btnSound').textContent = muted ? '🔇' : '🔊'; }
$('#btnSound').onclick = () => {
  muted = !muted; setSoundIcon();
  try { localStorage.setItem('avb_mute', muted ? '1' : '0'); } catch (e) {}
  sfx.click();
};
$('#btnFull').onclick = () => {
  sfx.click();
  const d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else tryLandscape(true);
};
function tryLandscape(force) {
  const coarse = window.matchMedia('(pointer:coarse)').matches;
  if (!force && !coarse) return;
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return;
  try {
    const pr = req.call(el);
    if (pr && pr.then) pr.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} }).catch(() => {});
  } catch (e) {}
}
let rotateDismissed = false;
function checkRotate() {
  const portrait = window.innerHeight > window.innerWidth;
  const coarse = window.matchMedia('(pointer:coarse)').matches;
  $('#rotate').classList.toggle('show', portrait && coarse && !rotateDismissed);
}
$('#btnRotateOk').onclick = () => { rotateDismissed = true; checkRotate(); };
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (game.phase === 'aim' || game.phase === 'flying' || game.phase === 'after') && !game.paused) {
    game.paused = true; $('#pause').classList.add('show');
  }
});
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));
document.addEventListener('contextmenu', e => e.preventDefault());
if (document.fonts && document.fonts.ready) document.fonts.ready.then(resize);

// mulai
setSoundIcon();
resize();
demoPlayers();
requestAnimationFrame(loop);

// untuk pengujian
window.__avb = game;
})();
