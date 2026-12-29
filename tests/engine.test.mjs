import { test } from "node:test";
import assert from "node:assert/strict";
import { RIVALS, CONDITIONS, SHOTS, ENDS_PER_MATCH, STONES_PER_SIDE } from "../game/src/data.js";
import {
  SHEET, makeRng, makeMelt, meltAt, applySweepMelt, refreeze, meltDebt,
  makeStone, releaseVelocity, stepStones, anyMoving, scoreEnd, throwOrder,
  nextHammer, aiChooseShot, practicePoints,
} from "../game/src/engine.js";
import { PRACTICE_TARGETS } from "../game/src/data.js";

const FRESH = CONDITIONS[0];

function slide(weight, { sweep = false, melt = makeMelt(), aimX = SHEET.houseX, curl = 1, condition = FRESH } = {}) {
  const v = releaseVelocity(weight, aimX);
  const s = makeStone("you", SHEET.houseX, SHEET.hackY, v.vx, v.vy, curl);
  s.thrown = true;
  let guard = 0;
  while (anyMoving([s]) && guard++ < 3600) {
    stepStones([s], melt, condition, 1 / 60, sweep ? "you" : null);
  }
  return { s, melt };
}

test("content counts: 10 ends, 8 stones, 6 rivals, 24 conditions, 3 calls", () => {
  assert.equal(ENDS_PER_MATCH, 10);
  assert.equal(STONES_PER_SIDE, 8);
  assert.equal(RIVALS.length, 6);
  assert.equal(CONDITIONS.length, 24);
  assert.equal(SHOTS.length, 3);
  assert.equal(new Set(CONDITIONS.map((c) => c.name)).size, 24);
  assert.equal(new Set(RIVALS.map((r) => r.id)).size, 6);
});

test("seeded RNG is deterministic", () => {
  const a = makeRng(42), b = makeRng(42);
  for (let i = 0; i < 50; i++) assert.equal(a(), b());
});

test("a draw-weight stone dies in the house on fresh ice", () => {
  const { s } = slide(62);
  assert.ok(Math.hypot(s.x - SHEET.houseX, s.y - SHEET.houseY) < 40, `stopped at ${s.x},${s.y}`);
});

test("sweeping rescues a short stone but floods the lane (the debt)", () => {
  const dry = slide(52);
  const swept = slide(52, { sweep: true });
  assert.ok(swept.s.y < dry.s.y - 60, "swept stone runs farther");
  assert.ok(meltDebt(swept.melt) > 0.05, "sweeping leaves melt debt");
  assert.equal(meltDebt(dry.melt), 0);
});

test("the next stone pays: crossing melt stops it short", () => {
  const melt = makeMelt();
  slide(56, { sweep: true, melt }); // borrow heat, leave the lane wet
  const clean = slide(62);
  const debtor = slide(62, { melt });
  assert.ok(debtor.s.y > clean.s.y + 25,
    `debtor stopped ${debtor.s.y} vs clean ${clean.s.y}`);
});

test("sweeping a perfect draw ruins it — borrow only what you need", () => {
  const { s } = slide(62, { sweep: true });
  assert.ok(Math.hypot(s.x - SHEET.houseX, s.y - SHEET.houseY) > 60);
});

test("melt fades between ends but a ghost remains", () => {
  const melt = makeMelt();
  applySweepMelt(melt, SHEET.houseX, 400, 1);
  const before = meltAt(melt, SHEET.houseX, 380);
  assert.ok(before > 0);
  refreeze(melt);
  const after = meltAt(melt, SHEET.houseX, 380);
  assert.ok(after > 0 && after < before * 0.3);
});

test("takeout weight removes the shot rock", () => {
  const melt = makeMelt();
  const target = makeStone("rival", SHEET.houseX, SHEET.houseY, 0, 0, 1);
  target.moving = false;
  const v = releaseVelocity(88, SHEET.houseX);
  const s = makeStone("you", SHEET.houseX, SHEET.hackY, v.vx, v.vy, 1);
  s.thrown = true;
  const stones = [target, s];
  let guard = 0;
  while (anyMoving(stones) && guard++ < 3600) stepStones(stones, melt, FRESH, 1 / 60, null);
  const targetDist = Math.hypot(target.x - SHEET.houseX, target.y - SHEET.houseY);
  assert.ok(targetDist > SHEET.houseR || target.out, `target only moved to ${targetDist}`);
});

test("scoring: only shot-rock team counts, blank end scores nobody", () => {
  const at = (team, dx, dy) => ({ team, x: SHEET.houseX + dx, y: SHEET.houseY + dy, out: false });
  assert.deepEqual(scoreEnd([at("you", 0, 300)]), { team: null, points: 0, shot: null });
  const r = scoreEnd([at("you", 5, 0), at("you", 30, 0), at("rival", 60, 0), at("you", 80, 0)]);
  assert.equal(r.team, "you");
  assert.equal(r.points, 2);
});

test("hammer: non-hammer opens, loser of the end takes it, blank keeps it", () => {
  const order = throwOrder("you", STONES_PER_SIDE);
  assert.equal(order.length, 16);
  assert.equal(order[0], "rival");
  assert.equal(order[15], "you");
  assert.equal(nextHammer("you", "you"), "rival");
  assert.equal(nextHammer("you", "rival"), "you");
  assert.equal(nextHammer("you", null), "you");
});

test("AI skips call shots inside sane bounds for every rival", () => {
  for (const rival of RIVALS) {
    const rng = makeRng(7);
    for (let i = 0; i < 40; i++) {
      const stones = [
        { team: "you", x: SHEET.houseX + (rng() - 0.5) * 80, y: SHEET.houseY + (rng() - 0.5) * 80, out: false },
        { team: "rival", x: SHEET.houseX + (rng() - 0.5) * 120, y: SHEET.houseY + 90, out: false },
      ];
      const plan = aiChooseShot(rival, stones, { end: 9, youScore: 4, rivalScore: 5 }, rng);
      assert.ok(["draw", "takeout", "guard"].includes(plan.shot));
      assert.ok(plan.weight > 30 && plan.weight < 105);
      assert.ok(plan.aimX > SHEET.left && plan.aimX < SHEET.right);
    }
  }
});

test("aggressive rivals take out more than patient ones", () => {
  const count = (rival) => {
    const rng = makeRng(99);
    let n = 0;
    for (let i = 0; i < 200; i++) {
      const stones = [{ team: "you", x: SHEET.houseX, y: SHEET.houseY, out: false }];
      if (aiChooseShot(rival, stones, { end: 5, youScore: 0, rivalScore: 0 }, rng).shot === "takeout") n++;
    }
    return n;
  };
  assert.ok(count(RIVALS[4]) > count(RIVALS[0]) + 40);
});

test("practice rings pay button-down", () => {
  assert.equal(practicePoints(SHEET.houseX, SHEET.houseY, PRACTICE_TARGETS), 5);
  assert.equal(practicePoints(SHEET.houseX + 100, SHEET.houseY, PRACTICE_TARGETS), 1);
  assert.equal(practicePoints(SHEET.houseX, SHEET.hackY, PRACTICE_TARGETS), 0);
});

test("full simulated end terminates with a legal score", () => {
  const rng = makeRng(2026);
  const melt = makeMelt();
  const stones = [];
  for (const team of throwOrder("you", STONES_PER_SIDE)) {
    const plan = aiChooseShot(RIVALS[2], stones.map((s) => ({ ...s, team: s.team === team ? "rival" : "you" })),
      { end: 3, youScore: 0, rivalScore: 0 }, rng);
    const v = releaseVelocity(plan.weight, plan.aimX);
    const s = makeStone(team, SHEET.houseX, SHEET.hackY, v.vx, v.vy, plan.curl);
    s.thrown = true;
    stones.push(s);
    let guard = 0;
    while (anyMoving(stones) && guard++ < 3600) {
      stepStones(stones, melt, FRESH, 1 / 60, rng() < 0.4 ? team : null);
    }
    s.thrown = false;
  }
  const r = scoreEnd(stones);
  assert.ok(r.points >= 0 && r.points <= STONES_PER_SIDE);
});
