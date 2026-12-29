// SWEEP DEBT — pure engine: seeded RNG, stone physics, melt-debt ice,
// collisions and end scoring. No DOM here, so node --test can drive it all.
//
// Sheet geometry (pixels, shared with the renderer): the sheet is vertical,
// hack at the bottom, house at the top. Stones travel up (-y).
export const SHEET = {
  left: 430, right: 850, top: 26, bottom: 694,
  houseX: 640, houseY: 158, houseR: 108,
  hogY: 318, hackY: 646, stoneR: 17,
};
export const HOUSE_RINGS = [108, 74, 42, 20];

// Deterministic RNG (mulberry32) — same seed, same tournament.
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Melt-debt ice -----------------------------------------------------------
// A grid of heat over the sheet. Sweeping writes heat ahead of the stone;
// every later stone that crosses hot cells pays: extra friction and a wobble
// that bends it off line. Heat only fades between ends, never during one.
export const MELT_CELL = 26;
export const MELT_COLS = Math.ceil((SHEET.right - SHEET.left) / MELT_CELL);
export const MELT_ROWS = Math.ceil((SHEET.bottom - SHEET.top) / MELT_CELL);

export function makeMelt() {
  return new Float32Array(MELT_COLS * MELT_ROWS);
}

function meltIndex(x, y) {
  const c = Math.floor((x - SHEET.left) / MELT_CELL);
  const r = Math.floor((y - SHEET.top) / MELT_CELL);
  if (c < 0 || r < 0 || c >= MELT_COLS || r >= MELT_ROWS) return -1;
  return r * MELT_COLS + c;
}

export function meltAt(melt, x, y) {
  const i = meltIndex(x, y);
  return i < 0 ? 0 : melt[i];
}

// Brushes work the ice just ahead of the stone. amount is scaled by the
// sheet condition's melt multiplier at the call site.
export function applySweepMelt(melt, x, y, amount) {
  for (let dy = -MELT_CELL; dy <= 0; dy += MELT_CELL / 2) {
    for (let dx = -MELT_CELL; dx <= MELT_CELL; dx += MELT_CELL / 2) {
      const i = meltIndex(x + dx, y + dy - 14);
      if (i < 0) continue;
      const fall = 1 - Math.min(1, Math.hypot(dx, dy) / (MELT_CELL * 1.6));
      melt[i] = Math.min(1, melt[i] + amount * fall);
    }
  }
}

// Between ends the sheet is re-pebbled: most heat fades, a ghost remains.
export function refreeze(melt, keep = 0.18) {
  for (let i = 0; i < melt.length; i++) melt[i] *= keep;
}

export function meltDebt(melt) {
  let sum = 0;
  for (let i = 0; i < melt.length; i++) sum += melt[i];
  return Math.min(1, sum / (MELT_COLS * MELT_ROWS * 0.16));
}

// --- Stones ------------------------------------------------------------------
// team: "you" | "rival". curl: -1 (bends left) or +1 (bends right) — the
// rotation the thrower put on the handle.
export function makeStone(team, x, y, vx, vy, curl) {
  return { team, x, y, vx, vy, curl, moving: true, out: false, swept: 0 };
}

export function stoneSpeed(s) {
  return Math.hypot(s.vx, s.vy);
}

// Weight 0..100 maps to release speed. A draw (~62) should die near the
// house on fresh ice; a takeout (~88) arrives still carrying pace.
export function releaseVelocity(weight, aimX) {
  const speed = 150 + weight * 4.6; // px/s up the sheet
  const dx = aimX - SHEET.houseX;
  const run = SHEET.hackY - SHEET.houseY;
  const vx = (dx / run) * speed;
  return { vx, vy: -speed };
}

const BASE_FRICTION = 190; // px/s^2 on fresh pebble
const CURL_ACCEL = 15; // lateral bend at full rotation

// Advance every moving stone by dt. sweeping = the team of the stone in
// motion is brushing (only ever true for the just-thrown stone).
// Returns collision events [{a, b, power}] for sound/particles.
export function stepStones(stones, melt, condition, dt, sweepingTeam) {
  const events = [];
  for (const s of stones) {
    if (!s.moving || s.out) continue;
    const speed = stoneSpeed(s);
    if (speed < 4) { s.vx = 0; s.vy = 0; s.moving = false; continue; }
    const sweeping = sweepingTeam === s.team && s.thrown === true;
    const heat = meltAt(melt, s.x, s.y);
    // The debt: hot ice grabs the stone and wobbles it off its line.
    let friction = BASE_FRICTION * condition.friction * (1 + 1.7 * heat);
    if (sweeping) friction *= 0.62; // borrowed heat: the stone runs
    const ux = s.vx / speed, uy = s.vy / speed;
    s.vx -= ux * friction * dt;
    s.vy -= uy * friction * dt;
    // Curl grows as the stone slows; sweeping holds the line straighter.
    const curlNow = CURL_ACCEL * condition.curl * s.curl *
      Math.min(1, 190 / Math.max(60, speed)) * (sweeping ? 0.35 : 1);
    s.vx += curlNow * dt;
    // Arena draft + melt wobble (deterministic in position, so replays match).
    s.vx += condition.draft * dt;
    if (heat > 0.05) s.vx += Math.sin(s.y * 0.11 + s.x * 0.05) * heat * 46 * dt;
    if (sweeping) {
      s.swept += dt;
      applySweepMelt(melt, s.x, s.y, dt * 0.55 * condition.melt);
    }
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (s.x < SHEET.left - 6 || s.x > SHEET.right + 6 || s.y < SHEET.top - 30) {
      s.out = true; s.moving = false;
    }
  }
  // Stone-on-stone: equal mass, near-elastic, slight energy loss.
  for (let i = 0; i < stones.length; i++) {
    for (let j = i + 1; j < stones.length; j++) {
      const a = stones[i], b = stones[j];
      if (a.out || b.out) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const min = SHEET.stoneR * 2;
      if (dist === 0 || dist >= min) continue;
      const nx = dx / dist, ny = dy / dist;
      const overlap = (min - dist) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap;
      b.x += nx * overlap; b.y += ny * overlap;
      const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (rel <= 0) continue;
      const impulse = rel * 0.94;
      a.vx -= impulse * nx; a.vy -= impulse * ny;
      b.vx += impulse * nx; b.vy += impulse * ny;
      a.moving = stoneSpeed(a) >= 4;
      b.moving = stoneSpeed(b) >= 4;
      events.push({ a, b, power: rel });
    }
  }
  return events;
}

export function anyMoving(stones) {
  return stones.some((s) => s.moving && !s.out);
}

// --- Scoring -----------------------------------------------------------------
// Only the team holding shot rock scores: one point per stone in the house
// closer to the button than the opponent's best.
export function scoreEnd(stones) {
  const inHouse = stones
    .filter((s) => !s.out)
    .map((s) => ({ team: s.team, d: Math.hypot(s.x - SHEET.houseX, s.y - SHEET.houseY) }))
    .filter((s) => s.d <= SHEET.houseR)
    .sort((p, q) => p.d - q.d);
  if (!inHouse.length) return { team: null, points: 0, shot: null };
  const team = inHouse[0].team;
  const oppBest = inHouse.find((s) => s.team !== team);
  const limit = oppBest ? oppBest.d : Infinity;
  const points = inHouse.filter((s) => s.team === team && s.d < limit).length;
  return { team, points, shot: inHouse[0] };
}

// Who throws next: the team without hammer opens the end, then alternate.
export function throwOrder(hammer, stonesPerSide) {
  const first = hammer === "you" ? "rival" : "you";
  const order = [];
  for (let i = 0; i < stonesPerSide; i++) order.push(first, hammer);
  return order;
}

// Hammer passes to the team that did not score; a blank end keeps it put.
export function nextHammer(hammer, scoredTeam) {
  if (!scoredTeam) return hammer;
  return scoredTeam === "you" ? "rival" : "you";
}

// --- AI skip -----------------------------------------------------------------
// Picks a call the way the rival's style dictates, then an aim point and
// weight with skill-scaled error. Returns {shot, aimX, weight, curl, sweepPlan}
// where sweepPlan is how eagerly they will brush their own stone.
export function aiChooseShot(rival, stones, ctx, rng) {
  const live = stones.filter((s) => !s.out);
  const yours = live.filter((s) => s.team === "you");
  const theirs = live.filter((s) => s.team === "rival");
  const dist = (s) => Math.hypot(s.x - SHEET.houseX, s.y - SHEET.houseY);
  const yourBest = yours.sort((p, q) => dist(p) - dist(q))[0];
  const theirBest = theirs.sort((p, q) => dist(p) - dist(q))[0];
  const youHoldShot = yourBest && dist(yourBest) <= SHEET.houseR &&
    (!theirBest || dist(yourBest) < dist(theirBest));
  const err = () => (rng() * 2 - 1) * rival.skill;
  const wErr = () => (rng() * 2 - 1) * rival.skill * 0.55;
  const lateAndLeading = ctx.end >= 8 && ctx.rivalScore > ctx.youScore;

  let shot = "draw";
  if (youHoldShot && rng() < rival.aggression + (lateAndLeading ? 0.25 : 0)) shot = "takeout";
  else if (theirBest && dist(theirBest) <= SHEET.houseR && rng() < rival.patience) shot = "guard";

  if (shot === "takeout" && yourBest) {
    return {
      shot, aimX: yourBest.x + err() * 0.6, weight: 90 + wErr(),
      curl: yourBest.x < SHEET.houseX ? -1 : 1, sweepPlan: rival.sweep * 0.5,
    };
  }
  if (shot === "guard" && theirBest) {
    return {
      shot, aimX: theirBest.x + err(), weight: 47 + wErr(),
      curl: theirBest.x < SHEET.houseX ? 1 : -1, sweepPlan: rival.sweep,
    };
  }
  // Draw: tuck beside/behind their own best, or take the button if open.
  const targetX = theirBest && dist(theirBest) <= SHEET.houseR
    ? theirBest.x + (theirBest.x < SHEET.houseX ? -34 : 34)
    : SHEET.houseX + (rng() * 2 - 1) * 26;
  return {
    shot: "draw", aimX: targetX + err(), weight: 62 + wErr(),
    curl: targetX < SHEET.houseX ? 1 : -1, sweepPlan: rival.sweep,
  };
}

// Practice scoring against the target rings.
export function practicePoints(x, y, targets) {
  const d = Math.hypot(x - SHEET.houseX, y - SHEET.houseY);
  for (const t of targets) if (d <= t.radius) return t.points;
  return 0;
}
