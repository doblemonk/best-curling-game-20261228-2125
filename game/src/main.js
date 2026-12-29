// SWEEP DEBT — a curling game about borrowed heat.
// Every sweep melts the ice your next stone must cross. Ten ends, eight
// stones a side, six rival skips, twenty-four sheet conditions, and the
// hammer decides who pays the last debt of the end.
//
// Controls: 1/2/3 call the shot · ←/→ or mouse aim · ↑/↓ weight · Q/E curl
// SPACE (or click) release, then HOLD to sweep · M mute · Esc menu
import { RIVALS, CONDITIONS, SHOTS, PRACTICE_TARGETS, ENDS_PER_MATCH, STONES_PER_SIDE } from "./data.js";
import {
  SHEET, HOUSE_RINGS, makeRng, makeMelt, meltAt, applySweepMelt, refreeze,
  meltDebt, makeStone, releaseVelocity, stepStones, anyMoving, scoreEnd,
  throwOrder, nextHammer, aiChooseShot, practicePoints, MELT_CELL, MELT_COLS, MELT_ROWS,
} from "./engine.js";

const W = 1280, H = 720;
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
canvas.width = W; canvas.height = H;

const params = new URLSearchParams(location.search);
const shotMode = params.get("shot");
const seed = Number(params.get("seed") || 20261229) >>> 0;

const COL = {
  bg: "#0d1626", panel: "#16233a", panelEdge: "#2b4066", ink: "#eef4ff",
  dim: "#9db4d6", red: "#e83a4a", blue: "#3f8cff", gold: "#ffc94d",
  ice: "#dceefb", iceEdge: "#8fc3e8", melt: "#2e7fd9", good: "#41d98d",
};

const G = {
  screen: "menu", // menu | match | practice
  phase: "aim", // aim | aiThink | sliding | endBanner | matchEnd
  rng: makeRng(seed),
  rivalIndex: 0, unlocked: 0,
  end: 1, youScore: 0, rivalScore: 0, hammer: "you",
  stones: [], melt: makeMelt(), condition: CONDITIONS[0],
  order: [], turn: 0, thrownStone: null, trail: [], particles: [],
  shotId: "draw", aimX: SHEET.houseX, weight: 62, curl: 1,
  sweeping: false, aiPlan: null, aiTimer: 0, bannerTimer: 0,
  bannerText: "", bannerSub: "", lastCall: "", message: "",
  practiceLeft: 8, practiceScore: 0, practiceBest: 0,
  time: 0, frozen: false, muted: false, shake: 0, flash: null,
  endScores: [],
};
try { G.unlocked = Math.min(RIVALS.length - 1, Number(localStorage.getItem("sweepDebtUnlocked") || 0)); } catch { /* private mode */ }

const rival = () => RIVALS[G.rivalIndex];
const turnTeam = () => G.order[G.turn];
const stonesLeft = (team) => G.order.slice(G.turn).filter((t) => t === team).length;

// --- audio: tiny synth, no assets -------------------------------------------
let audio = null;
function ensureAudio() {
  if (audio || G.muted) return;
  try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
}
function tone(freq, dur, type = "sine", gain = 0.06, slideTo = null) {
  if (!audio || G.muted) return;
  const t = audio.currentTime;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
}
function noiseBurst(dur, gain = 0.05, freq = 1800) {
  if (!audio || G.muted) return;
  const n = Math.floor(audio.sampleRate * dur);
  const buf = audio.createBuffer(1, n, audio.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = audio.createBufferSource(); src.buffer = buf;
  const f = audio.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq;
  const g = audio.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(audio.destination); src.start();
}
const sfx = {
  release: () => noiseBurst(0.35, 0.04, 700),
  sweep: () => noiseBurst(0.12, 0.025, 2400),
  hit: (p) => { tone(120 + p * 0.4, 0.14, "triangle", 0.1, 60); noiseBurst(0.08, 0.06, 900); },
  score: () => { tone(523, 0.16); setTimeout(() => tone(784, 0.22), 120); },
  bad: () => tone(196, 0.25, "sawtooth", 0.04, 147),
};

// --- match flow --------------------------------------------------------------
function conditionFor(end) {
  const idx = Math.abs((seed + G.rivalIndex * 7 + (end - 1) * 5) % CONDITIONS.length);
  return CONDITIONS[idx];
}

function startMatch(rivalIndex) {
  G.rivalIndex = rivalIndex;
  G.screen = "match";
  G.end = 1; G.youScore = 0; G.rivalScore = 0;
  G.hammer = "you"; G.endScores = [];
  G.melt = makeMelt();
  G.rng = makeRng(seed + rivalIndex * 101);
  G.message = rival().line;
  startEnd();
}

function startEnd() {
  G.stones = []; G.trail = []; G.particles = []; G.thrownStone = null;
  G.condition = conditionFor(G.end);
  refreeze(G.melt, G.end === 1 ? 0 : 0.18);
  G.order = throwOrder(G.hammer, STONES_PER_SIDE);
  G.turn = 0;
  beginTurn();
}

function beginTurn() {
  G.trail = [];
  const team = turnTeam();
  if (team === "you") {
    G.phase = "aim";
    setShot(G.shotId);
    G.aimX = SHEET.houseX;
    G.message = G.turn === G.order.length - 1 && G.hammer === "you"
      ? "Last stone. The hammer is yours — spend the ice wisely."
      : "Your stone. Call it, aim it, mind the melt.";
  } else {
    G.phase = "aiThink";
    G.aiTimer = 1.0;
    G.aiPlan = aiChooseShot(rival(), G.stones, {
      end: G.end, youScore: G.youScore, rivalScore: G.rivalScore,
    }, G.rng);
    G.lastCall = `${rival().name} calls ${G.aiPlan.shot.toUpperCase()}`;
    G.message = G.lastCall + "…";
  }
  announce();
}

function setShot(id) {
  G.shotId = id;
  const s = SHOTS.find((x) => x.id === id);
  if (s) G.weight = s.weight;
  if (id === "takeout") {
    const target = G.stones.filter((s2) => s2.team === "rival" && !s2.out)
      .sort((a, b) => Math.hypot(a.x - SHEET.houseX, a.y - SHEET.houseY) -
        Math.hypot(b.x - SHEET.houseX, b.y - SHEET.houseY))[0];
    if (target) G.aimX = target.x;
  }
}

function throwStone(team, aimX, weight, curl) {
  const v = releaseVelocity(weight, aimX);
  const s = makeStone(team, SHEET.houseX, SHEET.hackY, v.vx, v.vy, curl);
  s.thrown = true; s.collided = false;
  G.stones.push(s);
  G.thrownStone = s;
  G.trail = [{ x: s.x, y: s.y, swept: false }];
  G.phase = "sliding";
  sfx.release();
}

function finishThrow() {
  const s = G.thrownStone;
  if (s) {
    s.thrown = false;
    // Hog-line rule: a stone that never crosses and hits nothing is removed.
    if (!s.out && !s.collided && s.y > SHEET.hogY) {
      s.out = true;
      G.message = "Hogged! It never crossed the line — stone removed.";
      sfx.bad();
    } else if (s.swept > 0.25) {
      G.message = `Swept ${s.swept.toFixed(1)}s. That heat is debt now — watch the lane shine.`;
    }
  }
  G.thrownStone = null;
  G.sweeping = false;
  if (G.screen === "practice") return finishPracticeThrow();
  G.turn++;
  if (G.turn >= G.order.length) return finishEnd();
  beginTurn();
}

function finishEnd() {
  const r = scoreEnd(G.stones);
  G.endScores.push(r);
  if (r.team === "you") G.youScore += r.points;
  if (r.team === "rival") G.rivalScore += r.points;
  G.hammer = nextHammer(G.hammer, r.team);
  G.phase = "endBanner";
  G.bannerTimer = 3.0;
  if (!r.team) {
    G.bannerText = "BLANK END";
    G.bannerSub = `No score. ${G.hammer === "you" ? "You keep" : rival().name + " keeps"} the hammer.`;
  } else {
    G.bannerText = r.team === "you" ? `YOU +${r.points}` : `${rival().name.toUpperCase()} +${r.points}`;
    G.bannerSub = `End ${G.end} · ${G.youScore}–${G.rivalScore} · hammer to ${G.hammer === "you" ? "you" : rival().name}`;
    if (r.team === "you") sfx.score(); else sfx.bad();
  }
  announce();
}

function advanceAfterBanner() {
  const decided = G.end >= ENDS_PER_MATCH && G.youScore !== G.rivalScore;
  if (decided) {
    G.phase = "matchEnd";
    const won = G.youScore > G.rivalScore;
    G.bannerText = won ? "MATCH WON" : "MATCH LOST";
    G.bannerSub = won
      ? `${rival().winLine}  (${G.youScore}–${G.rivalScore})`
      : `${rival().name} takes it ${G.rivalScore}–${G.youScore}. The ice remembers. Rematch: R`;
    if (won && G.rivalIndex >= G.unlocked && G.rivalIndex < RIVALS.length - 1) {
      G.unlocked = G.rivalIndex + 1;
      try { localStorage.setItem("sweepDebtUnlocked", String(G.unlocked)); } catch { /* ignore */ }
    }
    if (won) sfx.score();
    announce();
    return;
  }
  G.end++;
  if (G.end > ENDS_PER_MATCH) G.message = "Tied after ten — extra end. Hammer stays where it is.";
  startEnd();
}

function startPractice() {
  G.screen = "practice";
  G.stones = []; G.melt = makeMelt(); G.condition = CONDITIONS[0];
  G.practiceLeft = 8; G.practiceScore = 0; G.end = 1;
  G.hammer = "you"; G.youScore = 0; G.rivalScore = G.practiceBest;
  G.phase = "aim"; setShot("draw"); G.aimX = SHEET.houseX;
  G.message = "Target practice: 8 stones, button pays 5. Sweeping still melts the lane.";
  announce();
}

function finishPracticeThrow() {
  const s = G.stones[G.stones.length - 1];
  if (s && !s.out) {
    const pts = practicePoints(s.x, s.y, PRACTICE_TARGETS);
    G.practiceScore += pts;
    G.message = pts ? `+${pts} — ${PRACTICE_TARGETS.find((t) => t.points === pts).name}.` : "No points. The melt lane is growing…";
    if (pts >= 3) sfx.score();
  }
  G.practiceLeft--;
  if (G.practiceLeft <= 0) {
    G.practiceBest = Math.max(G.practiceBest, G.practiceScore);
    G.phase = "matchEnd";
    G.bannerText = `PRACTICE ${G.practiceScore} PTS`;
    G.bannerSub = `Best ${G.practiceBest} · P to run it again · Esc for the tournament`;
    announce();
    return;
  }
  G.phase = "aim"; setShot("draw"); G.aimX = SHEET.houseX;
  announce();
}

function announce() {
  statusEl.textContent =
    `End ${G.end} of ${ENDS_PER_MATCH}. Score you ${G.youScore}, ${rival().name} ${G.rivalScore}. ` +
    `Hammer ${G.hammer === "you" ? "yours" : rival().name + "'s"}. ${G.message}`;
}

// --- update ------------------------------------------------------------------
const keys = new Set();
let mouseDown = false, sweepSfxAt = 0;

function aiSweeping(dt) {
  const s = G.thrownStone;
  if (!s || !G.aiPlan) return false;
  const speed = Math.hypot(s.vx, s.vy);
  // The rival brushes when their stone looks short, scaled by their style —
  // greedy sweepers leave you a flooded lane to cross.
  const wants = s.y > SHEET.houseY + 26 && speed < 300 && G.aiPlan.shot !== "takeout";
  return wants && G.rng() < G.aiPlan.sweepPlan + dt;
}

function update(dt) {
  G.time += dt;
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 3);
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  G.particles = G.particles.filter((p) => p.life > 0);
  if (G.screen === "menu" || G.frozen) return;

  if (G.phase === "aiThink") {
    G.aiTimer -= dt;
    if (G.aiTimer <= 0) {
      const p = G.aiPlan;
      throwStone("rival", p.aimX, p.weight, p.curl);
    }
    return;
  }
  if (G.phase === "endBanner") {
    G.bannerTimer -= dt;
    if (G.bannerTimer <= 0) advanceAfterBanner();
    return;
  }
  if (G.phase !== "sliding") return;

  const s = G.thrownStone;
  let sweepingTeam = null;
  if (s && s.team === "you" && (keys.has(" ") || mouseDown)) sweepingTeam = "you";
  if (s && s.team === "rival" && aiSweeping(dt)) sweepingTeam = "rival";
  G.sweeping = !!sweepingTeam;
  if (G.sweeping && G.time > sweepSfxAt) { sfx.sweep(); sweepSfxAt = G.time + 0.16; }

  const events = stepStones(G.stones, G.melt, G.condition, dt, sweepingTeam);
  for (const e of events) {
    e.a.collided = true; e.b.collided = true;
    if (e.power > 26) {
      sfx.hit(e.power);
      G.shake = Math.min(1, e.power / 220);
      G.flash = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2, t: 0.35, text: e.power > 150 ? "TAKEOUT!" : "CLACK!" };
      burst(G.flash.x, G.flash.y, 16, "#ffffff");
    }
  }
  if (s && !s.out) {
    G.trail.push({ x: s.x, y: s.y, swept: G.sweeping });
    if (G.trail.length > 420) G.trail.shift();
    if (G.sweeping) burst(s.x, s.y - 20, 2, "#bfe4ff", 60);
  }
  if (G.flash) { G.flash.t -= dt; if (G.flash.t <= 0) G.flash = null; }
  if (!anyMoving(G.stones)) finishThrow();
}

function burst(x, y, n, color, spread = 130) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * spread;
    G.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 0.4 + Math.random() * 0.4, color });
  }
}

// --- input -------------------------------------------------------------------
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}
canvas.addEventListener("mousemove", (e) => {
  const p = canvasPos(e);
  if (G.phase === "aim" && p.x > SHEET.left - 60 && p.x < SHEET.right + 60) {
    G.aimX = Math.max(SHEET.left + 24, Math.min(SHEET.right - 24, p.x));
  }
});
canvas.addEventListener("mousedown", (e) => {
  ensureAudio();
  mouseDown = true;
  const p = canvasPos(e);
  if (G.screen === "menu") return menuClick(p);
  if (G.phase === "aim" && p.x > 880) return panelClick(p);
  if (G.phase === "aim" && p.x >= SHEET.left && p.x <= SHEET.right) releasePlayerStone();
});
window.addEventListener("mouseup", () => { mouseDown = false; });
canvas.addEventListener("wheel", (e) => {
  if (G.phase === "aim") G.weight = clamp(G.weight - Math.sign(e.deltaY) * 2, 30, 100);
}, { passive: true });

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function releasePlayerStone() {
  if (G.phase !== "aim") return;
  throwStone("you", G.aimX, G.weight, G.curl);
}

function panelClick(p) {
  SHOTS.forEach((s, i) => {
    const y = 92 + i * 74;
    if (p.x > 896 && p.x < 1240 && p.y > y && p.y < y + 62) setShot(s.id);
  });
  if (p.y > 566 && p.y < 624 && p.x > 896 && p.x < 1240) releasePlayerStone();
}

function menuClick(p) {
  RIVALS.forEach((r, i) => {
    const x = 70 + (i % 3) * 392, y = 238 + Math.floor(i / 3) * 178;
    if (p.x > x && p.x < x + 368 && p.y > y && p.y < y + 156 && i <= G.unlocked) {
      ensureAudio(); startMatch(i);
    }
  });
  if (p.y > 612 && p.y < 664 && p.x > 70 && p.x < 430) startPractice();
}

window.addEventListener("keydown", (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if ([" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k)) e.preventDefault();
  if (e.repeat) { keys.add(k); return; }
  keys.add(k);
  ensureAudio();
  if (k === "m") { G.muted = !G.muted; return; }
  if (k === "Escape") { G.screen = "menu"; G.phase = "aim"; return; }
  if (G.screen === "menu") {
    if (k === "Enter") startMatch(G.unlocked);
    if (k === "p") startPractice();
    const n = Number(k);
    if (n >= 1 && n <= RIVALS.length && n - 1 <= G.unlocked) startMatch(n - 1);
    return;
  }
  if (k === "r" && G.screen === "match") return startMatch(G.rivalIndex);
  if (k === "p" && G.screen === "practice" && G.phase === "matchEnd") return startPractice();
  if (G.phase !== "aim") return;
  if (k === "1" || k === "2" || k === "3") setShot(SHOTS[Number(k) - 1].id);
  else if (k === "ArrowLeft" || k === "a") G.aimX = clamp(G.aimX - 7, SHEET.left + 24, SHEET.right - 24);
  else if (k === "ArrowRight" || k === "d") G.aimX = clamp(G.aimX + 7, SHEET.left + 24, SHEET.right - 24);
  else if (k === "ArrowUp" || k === "w") G.weight = clamp(G.weight + 2, 30, 100);
  else if (k === "ArrowDown" || k === "s") G.weight = clamp(G.weight - 2, 30, 100);
  else if (k === "q") G.curl = -1;
  else if (k === "e") G.curl = 1;
  else if (k === " " || k === "Enter") releasePlayerStone();
});
window.addEventListener("keyup", (e) => {
  keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
});

// --- rendering ---------------------------------------------------------------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color = COL.ink, align = "left", weight = 700) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = "alphabetic";
  ctx.fillText(str, x, y);
}
function wrap(str, x, y, maxW, size, color, lh = size + 5) {
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  const words = str.split(" ");
  let line = "", yy = y;
  for (const w of words) {
    if (ctx.measureText(line + w).width > maxW && line) {
      text(line.trim(), x, yy, size, color, "left", 600); yy += lh; line = "";
    }
    line += w + " ";
  }
  if (line.trim()) text(line.trim(), x, yy, size, color, "left", 600);
  return yy;
}

function drawBackdrop() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#12203a"); g.addColorStop(1, "#0a1322");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // arena crowd dots + boards glow
  for (let i = 0; i < 130; i++) {
    const x = (i * 97) % W, y = 8 + ((i * 53) % 26);
    ctx.fillStyle = `hsla(${(i * 47) % 360},55%,68%,0.5)`;
    ctx.beginPath(); ctx.arc(x, y, 2.4, 0, 7); ctx.fill();
  }
}

function drawSheet() {
  const { left, right, top, bottom } = SHEET;
  // boards
  ctx.fillStyle = "#274b78"; rr(left - 16, top - 8, right - left + 32, bottom - top + 16, 18); ctx.fill();
  const g = ctx.createLinearGradient(left, top, right, bottom);
  g.addColorStop(0, "#eaf6ff"); g.addColorStop(0.5, "#d7ecfc"); g.addColorStop(1, "#c4e2f7");
  ctx.fillStyle = g; rr(left, top, right - left, bottom - top, 12); ctx.fill();
  // pebble sparkle (deterministic)
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  for (let i = 0; i < 240; i++) {
    const x = left + ((i * 173) % (right - left)), y = top + ((i * 269) % (bottom - top));
    ctx.fillRect(x, y, 2, 2);
  }
  // melt-debt heat: shining blue puddles where brushes have borrowed heat
  for (let r = 0; r < MELT_ROWS; r++) {
    for (let c = 0; c < MELT_COLS; c++) {
      const heat = G.melt[r * MELT_COLS + c];
      if (heat < 0.04) continue;
      const x = left + c * MELT_CELL + MELT_CELL / 2;
      const y = top + r * MELT_CELL + MELT_CELL / 2;
      ctx.fillStyle = `rgba(38,110,205,${0.10 + heat * 0.38})`;
      ctx.beginPath();
      ctx.ellipse(x, y, MELT_CELL * (0.48 + heat * 0.3), MELT_CELL * 0.5, 0, 0, 7);
      ctx.fill();
      if (heat > 0.45) {
        ctx.strokeStyle = `rgba(190,230,255,${heat * 0.8})`; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(x, y, MELT_CELL * 0.42, MELT_CELL * 0.26, 0, 3.4, 5.6); ctx.stroke();
      }
    }
  }
  // house rings
  const ringCols = ["#2e6fd8", "#ffffff", "#e83a4a", "#ffffff"];
  HOUSE_RINGS.forEach((rad, i) => {
    ctx.fillStyle = ringCols[i];
    ctx.beginPath(); ctx.arc(SHEET.houseX, SHEET.houseY, rad, 0, 7); ctx.fill();
  });
  ctx.fillStyle = "#12203a";
  ctx.beginPath(); ctx.arc(SHEET.houseX, SHEET.houseY, 5, 0, 7); ctx.fill();
  // lines: tee, hog, hack, centre
  ctx.strokeStyle = "rgba(30,80,150,0.55)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(left, SHEET.houseY); ctx.lineTo(right, SHEET.houseY); ctx.stroke();
  ctx.strokeStyle = "#e83a4a"; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(left, SHEET.hogY); ctx.lineTo(right, SHEET.hogY); ctx.stroke();
  text("HOG LINE", right - 8, SHEET.hogY - 8, 12, "#c2273a", "right", 800);
  ctx.strokeStyle = "rgba(30,80,150,0.35)"; ctx.setLineDash([7, 9]);
  ctx.beginPath(); ctx.moveTo(SHEET.houseX, top + 6); ctx.lineTo(SHEET.houseX, bottom - 6); ctx.stroke();
  ctx.setLineDash([]);
  // hack
  ctx.fillStyle = "#33475f";
  rr(SHEET.houseX - 34, SHEET.hackY + 16, 68, 12, 5); ctx.fill();
  text("HACK", SHEET.houseX, SHEET.hackY + 44, 11, "#4a6a94", "center", 800);
}

function drawTrail() {
  if (G.trail.length < 2) return;
  for (let i = 1; i < G.trail.length; i++) {
    const a = G.trail[i - 1], b = G.trail[i];
    if (b.swept) {
      // brush trail: twin glowing strokes either side of the stone's path
      ctx.strokeStyle = "rgba(255,201,77,0.85)"; ctx.lineWidth = 5; ctx.lineCap = "round";
      for (const off of [-15, 15]) {
        ctx.beginPath(); ctx.moveTo(a.x + off, a.y); ctx.lineTo(b.x + off, b.y); ctx.stroke();
      }
    } else {
      ctx.strokeStyle = "rgba(90,140,200,0.35)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
}

function drawStone(s) {
  if (s.out) return;
  const r = SHEET.stoneR;
  ctx.fillStyle = "rgba(20,50,90,0.28)";
  ctx.beginPath(); ctx.ellipse(s.x + 3, s.y + 6, r, r * 0.82, 0, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(s.x - 6, s.y - 7, 3, s.x, s.y, r + 2);
  g.addColorStop(0, "#f4f8fc"); g.addColorStop(0.7, "#b9c9d9"); g.addColorStop(1, "#7e96ad");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = "#5c748c"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = s.team === "you" ? COL.red : COL.blue;
  ctx.beginPath(); ctx.arc(s.x, s.y, r * 0.58, 0, 7); ctx.fill();
  // handle
  ctx.strokeStyle = "#26374c"; ctx.lineWidth = 4.5; ctx.lineCap = "round";
  const ang = s.curl * 0.7 + (s.moving ? G.time * 1.4 * s.curl : 0);
  ctx.beginPath();
  ctx.moveTo(s.x - Math.cos(ang) * 8, s.y - Math.sin(ang) * 8);
  ctx.lineTo(s.x + Math.cos(ang) * 8, s.y + Math.sin(ang) * 8);
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(s.x - 5, s.y - 6, 3, 0, 7); ctx.fill();
}

// A big readable curler: jacket, head, legs, broom on the ice.
function drawCurler(x, y, scale, jacket, opts = {}) {
  const { flip = 1, sweepPhase = 0, crouch = false, skin = "#f2c49b", hair = "#3a2a1c" } = opts;
  ctx.save();
  ctx.translate(x, y); ctx.scale(flip * scale, scale);
  const bob = crouch ? 8 : Math.sin(sweepPhase) * 2;
  // legs
  ctx.strokeStyle = "#22314a"; ctx.lineWidth = 9; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(0, -34 + bob); ctx.lineTo(-13, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -34 + bob); ctx.lineTo(15, -2); ctx.stroke();
  // shoes
  ctx.fillStyle = "#101c2e";
  rr(-22, -4, 17, 7, 3); ctx.fill(); rr(8, -6, 17, 7, 3); ctx.fill();
  // torso (jacket)
  ctx.fillStyle = jacket;
  rr(-15, -78 + bob, 32, 48, 12); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.fillRect(-2, -78 + bob, 5, 48);
  // head
  ctx.fillStyle = skin;
  ctx.beginPath(); ctx.arc(2, -94 + bob, 14, 0, 7); ctx.fill();
  ctx.fillStyle = hair;
  ctx.beginPath(); ctx.arc(0, -100 + bob, 14, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  rr(-14, -108 + bob, 30, 9, 4); ctx.fill();
  // eye
  ctx.fillStyle = "#1c2a3e";
  ctx.beginPath(); ctx.arc(10, -94 + bob, 2.2, 0, 7); ctx.fill();
  // arms to broom
  const swing = Math.sin(sweepPhase) * 10;
  ctx.strokeStyle = jacket; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(8, -68 + bob); ctx.lineTo(30, -44 + bob + swing * 0.4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(6, -60 + bob); ctx.lineTo(38, -26 + bob + swing * 0.5); ctx.stroke();
  // broom: shaft down to brush head on the ice ahead
  ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(24, -56 + bob + swing * 0.3); ctx.lineTo(52 + swing, 2); ctx.stroke();
  ctx.fillStyle = "#ffc94d";
  rr(38 + swing, -2, 30, 10, 4); ctx.fill();
  ctx.fillStyle = "#e09a2b";
  for (let i = 0; i < 5; i++) ctx.fillRect(41 + swing + i * 6, 7, 3, 6);
  ctx.restore();
}

function drawActors() {
  const s = G.thrownStone;
  if (G.phase === "sliding" && s && !s.out) {
    const jacket = s.team === "you" ? COL.red : rival().color;
    const ph = G.time * (G.sweeping ? 16 : 5);
    // two sweepers flanking the stone, brushes down when sweeping
    // sweepers peel off at the hog line so the house stays readable
    const sy = Math.max(s.y + 6, SHEET.hogY + 26);
    drawCurler(s.x - 62, sy, 1.05, jacket, { flip: 1, sweepPhase: ph, skin: "#f2c49b" });
    drawCurler(s.x + 62, sy, 1.05, jacket, { flip: -1, sweepPhase: ph + 2.4, skin: "#c98a5e", hair: "#14100c" });
    if (G.sweeping) {
      ctx.font = "900 26px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.lineWidth = 5; ctx.strokeStyle = "#7a4d08"; ctx.strokeText("SWEEP!", s.x, s.y - 122); text("SWEEP!", s.x, s.y - 122, 26, COL.gold, "center", 900);
    }
  }
  if (G.phase === "aim") {
    // thrower crouched at the hack with the stone
    drawCurler(SHEET.houseX - 58, SHEET.hackY + 26, 1.1, COL.red, { crouch: true, sweepPhase: 0 });
    drawStone({ team: "you", x: SHEET.houseX, y: SHEET.hackY, curl: G.curl, moving: false, out: false });
  }
  if (G.phase === "aiThink") {
    drawCurler(SHEET.houseX + 58, SHEET.hackY + 26, 1.1, rival().color,
      { crouch: true, flip: -1, skin: "#c98a5e", hair: "#14100c" });
    drawStone({ team: "rival", x: SHEET.houseX, y: SHEET.hackY, curl: 1, moving: false, out: false });
  }
  // skip standing by the house, broom as a target marker
  const skipJacket = turnTeamSafe() === "you" ? COL.red : rival().color;
  drawCurler(SHEET.right - 54, SHEET.houseY + 108, 0.92, skipJacket,
    { flip: -1, sweepPhase: G.time * 1.6, skin: "#f2c49b", hair: "#5a4632" });
}

function turnTeamSafe() {
  return G.order.length ? turnTeam() : "you";
}

function drawAimGuide() {
  if (G.phase !== "aim") return;
  // dotted predicted line with curl bend; melt on the lane bends it more
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  let x = SHEET.houseX, y = SHEET.hackY;
  const v = releaseVelocity(G.weight, G.aimX);
  let vx = v.vx, vy = v.vy;
  for (let i = 0; i < 90; i++) {
    const dt = 1 / 30;
    const speed = Math.hypot(vx, vy);
    if (speed < 30) break;
    const heat = meltAt(G.melt, x, y);
    const fr = 190 * G.condition.friction * (1 + 1.7 * heat);
    vx -= (vx / speed) * fr * dt; vy -= (vy / speed) * fr * dt;
    vx += 15 * G.condition.curl * G.curl * Math.min(1, 190 / Math.max(60, speed)) * dt;
    vx += G.condition.draft * dt;
    x += vx * dt; y += vy * dt;
    if (i % 3 === 0) { ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 7); ctx.fill(); }
    if (y < SHEET.top) break;
  }
  // predicted stop ring
  ctx.strokeStyle = COL.gold; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, 21, 0, 7); ctx.stroke();
  text("stops here", x + 26, y + 4, 13, "#7a5a10", "left", 800);
}

function panel(x, y, w, h) {
  ctx.fillStyle = "rgba(18,32,56,0.92)"; rr(x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = COL.panelEdge; ctx.lineWidth = 2; rr(x, y, w, h, 16); ctx.stroke();
}

function stonePips(x, y, left, color) {
  for (let i = 0; i < STONES_PER_SIDE; i++) {
    ctx.fillStyle = i < left ? color : "rgba(255,255,255,0.14)";
    ctx.beginPath(); ctx.arc(x + i * 24, y, 8.5, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 1.4; ctx.stroke();
  }
}

function drawLeftPanel() {
  panel(22, 22, 384, 676);
  text("SWEEP DEBT", 46, 72, 42, COL.ink, "left", 900);
  text("every sweep melts the ice your", 46, 100, 17, COL.dim, "left", 600);
  text("next stone must cross", 46, 122, 17, COL.dim, "left", 600);
  // end + hammer + score — always on screen
  ctx.fillStyle = "#0e1a30"; rr(42, 140, 344, 118, 14); ctx.fill();
  text(G.screen === "practice" ? "PRACTICE" : `END ${Math.min(G.end, ENDS_PER_MATCH)} / ${ENDS_PER_MATCH}`,
    62, 178, 27, COL.gold, "left", 900);
  text(G.hammer === "you" ? "🔨 HAMMER: YOU" : `🔨 HAMMER: ${rival().name.toUpperCase()}`,
    62, 208, 19, COL.ink, "left", 800);
  text(`YOU ${G.youScore}`, 62, 244, 30, COL.red, "left", 900);
  text(`${G.screen === "practice" ? G.practiceScore : G.rivalScore} ${G.screen === "practice" ? "PTS" : rival().name.split(" ").pop().toUpperCase()}`,
    366, 244, 30, COL.blue, "right", 900);
  // per-end score strip
  for (let i = 0; i < ENDS_PER_MATCH; i++) {
    const x = 46 + i * 36, r = G.endScores[i];
    ctx.fillStyle = i + 1 === G.end ? "#2b4066" : "#16233a";
    rr(x, 272, 30, 34, 7); ctx.fill();
    text(String(i + 1), x + 15, 288, 12, COL.dim, "center", 700);
    if (r && r.team) text(String(r.points), x + 15, 303, 14, r.team === "you" ? COL.red : COL.blue, "center", 900);
  }
  // stones remaining
  text("YOUR STONES", 46, 344, 15, COL.dim, "left", 800);
  stonePips(56, 368, G.screen === "practice" ? G.practiceLeft : stonesLeft("you"), COL.red);
  text(`${rival().name.toUpperCase()} · ${rival().title}`, 46, 410, 15, COL.dim, "left", 800);
  stonePips(56, 434, G.screen === "practice" ? 0 : stonesLeft("rival"), COL.blue);
  // sheet condition
  ctx.fillStyle = "#0e1a30"; rr(42, 462, 344, 104, 14); ctx.fill();
  text("SHEET CONDITION", 62, 490, 13, COL.dim, "left", 800);
  text(G.condition.name, 62, 518, 23, COL.ink, "left", 900);
  wrap(G.condition.note, 62, 544, 310, 15, COL.dim);
  // message / rival line
  wrap(G.message, 46, 604, 340, 17, "#cfe1f7", 22);
  text("M mute · Esc menu · R rematch", 46, 684, 13, COL.dim, "left", 600);
}

function drawRightPanel() {
  panel(874, 22, 384, 676);
  text("CALL THE SHOT", 898, 66, 24, COL.ink, "left", 900);
  SHOTS.forEach((s, i) => {
    const y = 196 + i * 74 - 104; // cards start under the heading
    const active = G.shotId === s.id && G.phase === "aim";
    ctx.fillStyle = active ? "#7a1f2b" : "#16233a";
    rr(896, y, 344, 62, 13); ctx.fill();
    ctx.strokeStyle = active ? COL.red : COL.panelEdge; ctx.lineWidth = 2.4;
    rr(896, y, 344, 62, 13); ctx.stroke();
    ctx.fillStyle = active ? COL.red : "#2b4066";
    ctx.beginPath(); ctx.arc(930, y + 31, 19, 0, 7); ctx.fill();
    text(s.key, 930, y + 39, 21, "#fff", "center", 900);
    text(s.name, 962, y + 30, 23, COL.ink, "left", 900);
    text(s.note, 962, y + 52, 14.5, COL.dim, "left", 600);
  });
  // weight + curl
  const wy = 330;
  text(`WEIGHT ${Math.round(G.weight)}`, 898, wy, 18, COL.ink, "left", 800);
  text(G.curl < 0 ? "CURL ◀ LEFT (Q)" : "CURL RIGHT ▶ (E)", 1240, wy, 18, COL.gold, "right", 800);
  ctx.fillStyle = "#0e1a30"; rr(896, wy + 12, 344, 22, 10); ctx.fill();
  const grad = ctx.createLinearGradient(896, 0, 1240, 0);
  grad.addColorStop(0, "#41d98d"); grad.addColorStop(0.62, "#ffc94d"); grad.addColorStop(1, "#e83a4a");
  ctx.fillStyle = grad; rr(896, wy + 12, 344 * (G.weight - 30) / 70, 22, 10); ctx.fill();
  text("guard", 900, wy + 54, 13, COL.dim, "left", 600);
  text("draw", 1068, wy + 54, 13, COL.dim, "center", 600);
  text("takeout", 1236, wy + 54, 13, COL.dim, "right", 600);
  // sweep-debt meter: the heart of the game
  const debt = meltDebt(G.melt);
  const dy = 428;
  ctx.fillStyle = "#0e1a30"; rr(896, dy, 344, 118, 14); ctx.fill();
  text("💧 SWEEP DEBT — MELT ON SHEET", 916, dy + 32, 16, COL.ink, "left", 900);
  ctx.fillStyle = "#16233a"; rr(916, dy + 46, 304, 20, 9); ctx.fill();
  ctx.fillStyle = debt > 0.55 ? "#e83a4a" : debt > 0.28 ? "#ffc94d" : "#2e7fd9";
  if (debt > 0.01) { rr(916, dy + 46, 304 * debt, 20, 9); ctx.fill(); }
  wrap(debt < 0.08 ? "Clean ice. Sweep freely — for now."
    : debt < 0.3 ? "The lane shines. Later stones grab and wobble."
    : debt < 0.55 ? "Heavy melt. Draws die in your own puddles."
    : "Flooded. The hammer pays for all of it.",
    916, dy + 92, 304, 15, COL.dim, 19);
  // release / sweep instruction
  const by = 566;
  const sliding = G.phase === "sliding";
  ctx.fillStyle = sliding ? (G.sweeping ? "#b57f14" : "#2b4066") : "#1d7a4c";
  rr(896, by, 344, 58, 14); ctx.fill();
  text(sliding
    ? (G.sweeping ? "SWEEPING — MELTING…" : "HOLD SPACE TO SWEEP")
    : G.phase === "aim" ? "SPACE / CLICK — RELEASE STONE" : "…",
    1068, by + 37, 19, "#fff", "center", 900);
  wrap("Aim ←/→ or mouse · weight ↑/↓ or wheel · sweep = longer + straighter now, slower + wobblier for every stone after.",
    898, 656, 344, 14.5, COL.dim, 19);
}

function drawBanner() {
  if (G.phase !== "endBanner" && G.phase !== "matchEnd") return;
  ctx.fillStyle = "rgba(8,16,30,0.72)"; ctx.fillRect(406, 268, 468, 168);
  ctx.strokeStyle = COL.gold; ctx.lineWidth = 3; rr(406, 268, 468, 168, 18); ctx.stroke();
  text(G.bannerText, 640, 344, 46, COL.ink, "center", 900);
  wrap(G.bannerSub, 440, 382, 400, 17, "#cfe1f7", 22);
  if (G.phase === "matchEnd") {
    text(G.screen === "practice" ? "P again · Esc tournament" : "R rematch · Esc tournament",
      640, 424, 16, COL.gold, "center", 800);
  }
}

function drawMenu() {
  drawBackdrop();
  text("SWEEP DEBT", 70, 96, 64, COL.ink, "left", 900);
  text("Every sweep melts the ice your next stone must cross.", 72, 132, 24, COL.gold, "left", 700);
  text("10 ends · 8 stones a side · 6 rival skips · 24 sheet conditions · hammer in hand",
    72, 164, 19, COL.dim, "left", 600);
  text("TOURNAMENT — beat a skip to unlock the next. Keys 1–6 or click.", 72, 208, 17, COL.dim, "left", 700);
  RIVALS.forEach((r, i) => {
    const x = 70 + (i % 3) * 392, y = 238 + Math.floor(i / 3) * 178;
    const locked = i > G.unlocked;
    panel(x, y, 368, 156);
    ctx.fillStyle = locked ? "#3a4a63" : r.color;
    ctx.beginPath(); ctx.arc(x + 52, y + 56, 34, 0, 7); ctx.fill();
    text(locked ? "?" : r.name.split(" ").map((w) => w[0]).join("").slice(0, 2),
      x + 52, y + 68, 26, "#fff", "center", 900);
    text(`${i + 1}. ${locked ? "Locked skip" : r.name}`, x + 102, y + 48, 24, COL.ink, "left", 900);
    text(locked ? "Win the match before this one." : r.title, x + 102, y + 76, 16, COL.dim, "left", 600);
    if (!locked) {
      const bars = [["AIM", 1 - r.skill / 18], ["TAKEOUT", r.aggression], ["SWEEP DEBT", r.sweep]];
      bars.forEach(([label, v], j) => {
        const by = y + 96 + j * 19;
        text(label, x + 102, by + 4, 11.5, COL.dim, "left", 800);
        ctx.fillStyle = "#0e1a30"; rr(x + 190, by - 7, 150, 11, 5); ctx.fill();
        ctx.fillStyle = r.color; rr(x + 190, by - 7, 150 * clamp(v, 0.05, 1), 11, 5); ctx.fill();
      });
    }
  });
  ctx.fillStyle = "#1d7a4c"; rr(70, 612, 360, 52, 13); ctx.fill();
  text("P — TARGET PRACTICE (8 stones)", 250, 646, 19, "#fff", "center", 900);
  text("Draw / takeout / guard · hold to sweep · the melt you leave is the price",
    1210, 646, 17, COL.dim, "right", 600);
}

function draw() {
  ctx.save();
  if (G.shake > 0) ctx.translate((Math.random() - 0.5) * G.shake * 7, (Math.random() - 0.5) * G.shake * 7);
  if (G.screen === "menu") { drawMenu(); ctx.restore(); return; }
  drawBackdrop();
  drawLeftPanel();
  drawSheet();
  drawTrail();
  drawAimGuide();
  for (const s of G.stones) drawStone(s);
  drawActors();
  for (const p of G.particles) {
    ctx.fillStyle = p.color; ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (G.flash) { ctx.font = "900 30px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.lineWidth = 6; ctx.strokeStyle = "#7a4d08"; ctx.strokeText(G.flash.text, G.flash.x, G.flash.y - 44); text(G.flash.text, G.flash.x, G.flash.y - 44, 30, COL.gold, "center", 900); }
  drawRightPanel();
  drawBanner();
  ctx.restore();
}

// --- staged screenshot scenes (?shot=cover|takeout|tournament|hammer) -------
// Real game state rendered by the real renderer — frozen mid-action so the
// first screen reads in seconds: sheet, house, both teams, brush trail,
// end / hammer / score.
function stageStone(team, x, y, curl = 1) {
  const s = makeStone(team, x, y, 0, 0, curl);
  s.moving = false;
  G.stones.push(s);
  return s;
}
function meltLane(x, yFrom, yTo, amount) {
  for (let y = yFrom; y > yTo; y -= 12) applySweepMelt(G.melt, x + Math.sin(y * 0.02) * 9, y, amount);
}

function stageShot(name) {
  G.frozen = true;
  if (name === "tournament") {
    G.screen = "menu"; G.unlocked = 3;
    return;
  }
  startMatch(name === "hammer" ? 5 : 2);
  G.frozen = true;
  if (name === "cover") {
    G.end = 7; G.youScore = 5; G.rivalScore = 4; G.hammer = "you";
    G.endScores = [
      { team: "you", points: 2 }, { team: "rival", points: 1 }, { team: "you", points: 1 },
      { team: "rival", points: 2 }, { team: "you", points: 2 }, { team: "rival", points: 1 },
    ];
    G.condition = CONDITIONS[9]; // Flooded Sheet
    G.stones = [];
    stageStone("rival", 612, 138); stageStone("you", 668, 176, -1);
    stageStone("rival", 700, 112); stageStone("you", 588, 206, -1);
    stageStone("rival", 640, 262); // guard
    stageStone("you", 560, 292, -1);
    meltLane(636, 640, 400, 0.2);
    meltLane(598, 640, 470, 0.13);
    const s = stageStone("you", 616, 414, -1);
    s.moving = true; s.thrown = true; s.vy = -210; s.swept = 1.4;
    G.thrownStone = s;
    G.order = throwOrder("you", STONES_PER_SIDE); G.turn = 11;
    G.phase = "sliding"; G.sweeping = true; G.shotId = "draw"; G.weight = 58; G.curl = -1;
    G.trail = [];
    for (let y = 640; y >= 414; y -= 9) {
      G.trail.push({ x: 640 - (640 - y) * 0.077 + Math.sin(y * 0.03) * 4, y, swept: y < 540 });
    }
    G.message = "End 7, hammer yours. Sweep this draw home — and flood the lane Duke must cross.";
    burst(616, 388, 22, "#bfe4ff", 90);
  } else if (name === "takeout") {
    G.end = 4; G.youScore = 3; G.rivalScore = 3; G.hammer = "rival";
    G.endScores = [{ team: "you", points: 2 }, { team: "rival", points: 3 }, { team: "you", points: 1 }];
    G.condition = CONDITIONS[16]; // Championship Ice
    G.stones = [];
    const target = stageStone("rival", 636, 150);
    stageStone("you", 694, 196, -1); stageStone("rival", 584, 196);
    stageStone("you", 640, 268, -1);
    meltLane(652, 640, 470, 0.18);
    const s = stageStone("you", 633, 204, -1);
    s.moving = true; s.thrown = true; s.vy = -320; s.collided = true;
    target.vy = -160; target.moving = true;
    G.thrownStone = s;
    G.order = throwOrder("rival", STONES_PER_SIDE); G.turn = 8;
    G.phase = "sliding"; G.sweeping = false; G.shotId = "takeout"; G.weight = 88;
    G.trail = [];
    for (let y = 640; y >= 204; y -= 10) G.trail.push({ x: 640 - (640 - y) * 0.013, y, swept: false });
    G.flash = { x: 635, y: 180, t: 9, text: "TAKEOUT!" };
    G.message = "Shot rock removed. No sweep, no debt — pure weight.";
    burst(635, 180, 26, "#ffffff", 150);
  } else if (name === "hammer") {
    G.end = 10; G.youScore = 6; G.rivalScore = 6; G.hammer = "you";
    G.endScores = [
      { team: "you", points: 1 }, { team: "rival", points: 2 }, { team: "you", points: 2 },
      { team: "rival", points: 1 }, { team: null, points: 0 }, { team: "you", points: 1 },
      { team: "rival", points: 2 }, { team: "you", points: 2 }, { team: "rival", points: 1 },
    ];
    G.condition = CONDITIONS[23]; // The Warden's Sheet
    G.stones = [];
    stageStone("rival", 628, 146); stageStone("you", 672, 168, -1);
    stageStone("rival", 690, 118); stageStone("you", 592, 182, -1);
    stageStone("rival", 640, 252); stageStone("you", 566, 286, -1);
    stageStone("rival", 716, 210);
    meltLane(630, 640, 300, 0.4);
    meltLane(668, 640, 380, 0.26);
    G.order = throwOrder("you", STONES_PER_SIDE); G.turn = 15;
    G.phase = "aim"; G.shotId = "draw"; G.weight = 60; G.curl = -1; G.aimX = 612;
    G.message = "Tenth end, 6–6, last stone, hammer in hand. The lane is flooded — draw through your own debt.";
  }
  announce();
}

// --- boot --------------------------------------------------------------------
if (shotMode) stageShot(shotMode);
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!G.frozen) update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
