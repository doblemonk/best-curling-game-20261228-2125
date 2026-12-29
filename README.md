# SWEEP DEBT

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/doblemonk/best-curling-game-20261228-2125/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/doblemonk/best-curling-game-20261228-2125/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

Built for the [make.fun best curling game bounty](https://make.fun/bounty/best-curling-game-20261228-2125).

**SWEEP DEBT: every sweep melts the ice your next stone must cross — 10 ends, 8 stones a side, 6 rival skips, 24 sheet conditions, hammer in hand**

One mechanic runs the whole match. Sweeping borrows heat from the ice: your
stone runs farther and holds its line — but the brush leaves a shining melt
lane behind it. Every later stone that crosses that lane grabs, slows and
wobbles off line. So each throw asks the same question: sweep now, or save
the ice for the hammer stone that decides the end? Your rival's sweepers
melt the same sheet, and greedy skips flood the lane you have to draw
through.

- **10 ends, 8 stones a side** — real curling flow: hammer alternates to
  the team that did not score, blank ends keep it, hog-line rule enforced,
  only the shot-rock team scores
- **3 calls a stone** — 1 DRAW, 2 TAKEOUT, 3 GUARD, with aim, weight and
  curl (Q/E), a dotted predicted line that bends over your own melt, and
  hold-to-sweep with a live brush trail
- **6 rival skips** in a tournament ladder — from Pip the Rink Rat to The
  Warden, each with their own aim, takeout appetite and sweeping greed
- **24 sheet conditions** — Fast Glass, Spring Thaw, Arena Draft, The
  Warden's Sheet… friction, curl, draft and melt rate change every end
- **Sweep-debt meter** and melt puddles on the sheet, so the price of every
  brush stroke is always visible; ice re-pebbles between ends, a ghost of
  the debt remains
- Target practice mode (8 stones, button pays 5), WebAudio stone clacks
  and brush swishes, seeded deterministic physics with a node test suite

Controls: 1/2/3 call the shot · ←/→ or mouse aim · ↑/↓ or wheel weight ·
Q/E curl · SPACE/click release, then hold to sweep · M mute · Esc menu.

Static files under `game/`, no build step, no network. Serve the folder
with any static server and open `index.html`. Engine tests:
`node --test tests/engine.test.mjs`.

Built for the make.fun "best curling game" bounty by @doblemonk.
