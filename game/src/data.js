// SWEEP DEBT — structured content: 6 rival skips, 24 sheet conditions, shot book.
// One mechanic drives everything: sweeping borrows heat from the ice. A swept
// stone runs farther and straighter, but the melt it leaves is a debt every
// later stone in the end must cross — slower, wobbling, curling off line.

export const TITLE = "SWEEP DEBT";
export const TAGLINE =
  "Every sweep melts the ice your next stone must cross — 10 ends, 8 stones a side, 6 rival skips, 24 sheet conditions, hammer in hand";

export const ENDS_PER_MATCH = 10;
export const STONES_PER_SIDE = 8;

// Rival skips, in tournament order. skill = aim error (lower is sharper),
// aggression = how often they call the takeout, sweep = how hard they borrow
// heat (and how much melt debt they leave you), patience = guard tendency.
export const RIVALS = [
  {
    id: "pip", name: "Pip Alden", title: "The Rink Rat", color: "#3f8cff",
    skill: 15, aggression: 0.25, sweep: 0.35, patience: 0.3,
    line: "First sheet of the day. Mind the puddles you make.",
    winLine: "You swept like you owned the ice. You do now.",
  },
  {
    id: "marta", name: "Marta Voss", title: "The Cartographer", color: "#38c6a5",
    skill: 11, aggression: 0.35, sweep: 0.5, patience: 0.65,
    line: "I map every melt line. Yours will be long.",
    winLine: "My map had no road through that. Well thrown.",
  },
  {
    id: "duke", name: "Duke Harrow", title: "The Hammer Thief", color: "#b06ee8",
    skill: 9, aggression: 0.7, sweep: 0.55, patience: 0.2,
    line: "Draw if you like. I brought a wrecking ball.",
    winLine: "Hammer's yours. Spend it better than I did.",
  },
  {
    id: "sable", name: "Sable Ivers", title: "The Cold Accountant", color: "#e8b13f",
    skill: 7, aggression: 0.45, sweep: 0.8, patience: 0.55,
    line: "Every sweep is a loan. I collect in the tenth.",
    winLine: "Ledger balanced — in your favour. Rare.",
  },
  {
    id: "rook", name: "Rook Callahan", title: "The Takeout Surgeon", color: "#e85d75",
    skill: 5.5, aggression: 0.85, sweep: 0.45, patience: 0.15,
    line: "Your shot rock is already a memory.",
    winLine: "Clean hands, clean house. I tip the broom.",
  },
  {
    id: "warden", name: "The Warden", title: "Keeper of the Last Ice", color: "#dfe7f2",
    skill: 4, aggression: 0.6, sweep: 0.95, patience: 0.7,
    line: "Ten ends. One sheet. Borrow nothing you cannot repay.",
    winLine: "The last ice is yours, skip. Guard it well.",
  },
];

// 24 sheet conditions. friction/curl/draft/melt are multipliers (draft is a
// lateral acceleration in px/s^2). One condition is drawn per end, seeded by
// match + end, so a tournament run is reproducible.
export const CONDITIONS = [
  { name: "Fresh Pebble", friction: 1.0, curl: 1.0, draft: 0, melt: 1.0, note: "Textbook ice. The debt is all yours." },
  { name: "Fast Glass", friction: 0.82, curl: 0.8, draft: 0, melt: 0.85, note: "Stones run long. Sweep late, if at all." },
  { name: "Heavy Frost", friction: 1.22, curl: 1.15, draft: 0, melt: 1.1, note: "Everything dies early. Borrow heat or fall short." },
  { name: "Arena Draft Left", friction: 1.0, curl: 1.0, draft: -7, melt: 1.0, note: "The doors breathe. Stones lean left." },
  { name: "Arena Draft Right", friction: 1.0, curl: 1.0, draft: 7, melt: 1.0, note: "The doors breathe. Stones lean right." },
  { name: "Warm House End", friction: 0.95, curl: 0.95, draft: 0, melt: 1.45, note: "Sun on the house. Melt spreads fast up there." },
  { name: "Cold Hack End", friction: 1.12, curl: 1.05, draft: 0, melt: 0.8, note: "Slow off the hack, honest at the house." },
  { name: "Coarse Pebble", friction: 1.1, curl: 1.35, draft: 0, melt: 0.95, note: "Big curl. Play the bend, fear the puddle." },
  { name: "Polished Lane", friction: 0.88, curl: 0.65, draft: 0, melt: 1.2, note: "Straight and slick — and melts like butter." },
  { name: "Flooded Sheet", friction: 1.06, curl: 1.0, draft: 0, melt: 1.6, note: "The ice remembers every brush stroke." },
  { name: "Deep Freeze", friction: 0.92, curl: 0.9, draft: 0, melt: 0.55, note: "Hard ice forgives sweeping. Mostly." },
  { name: "Spring Thaw", friction: 1.15, curl: 1.1, draft: 0, melt: 1.8, note: "April in the arena. Sweep and regret it." },
  { name: "Crosswind Fans", friction: 1.0, curl: 1.1, draft: -11, melt: 1.05, note: "The crowd is weather now." },
  { name: "Still Air", friction: 0.97, curl: 1.05, draft: 0, melt: 0.9, note: "No excuses. Pure line, pure weight." },
  { name: "Scarred Sheet", friction: 1.08, curl: 1.2, draft: 3, melt: 1.15, note: "Yesterday's final left its signature." },
  { name: "New Ice, First End", friction: 1.18, curl: 0.85, draft: 0, melt: 0.75, note: "Green ice, slow and stubborn." },
  { name: "Championship Ice", friction: 0.9, curl: 1.1, draft: 0, melt: 1.0, note: "Fast, true, and utterly unforgiving." },
  { name: "Humid Night", friction: 1.13, curl: 0.95, draft: -4, melt: 1.35, note: "Fog on the sheet. Debt compounds." },
  { name: "Dry Cold Snap", friction: 0.85, curl: 0.75, draft: 4, melt: 0.65, note: "Stones fly. Hands stay off the brooms." },
  { name: "Soft Centre", friction: 1.04, curl: 1.25, draft: 0, melt: 1.5, note: "The middle melts first. Guards suffer." },
  { name: "Hard Edges", friction: 0.94, curl: 0.8, draft: 0, melt: 0.85, note: "Wings stay true while the centre rots." },
  { name: "Late Sheet", friction: 1.16, curl: 1.3, draft: -5, melt: 1.25, note: "Eight ends of history under your feet." },
  { name: "Glazed Finish", friction: 0.8, curl: 0.6, draft: 0, melt: 1.1, note: "A mirror. Touch it and it remembers." },
  { name: "The Warden's Sheet", friction: 0.93, curl: 1.15, draft: 6, melt: 1.3, note: "His ice, his rules, your debt." },
];

// The three calls a skip can make. weight/curl are suggested starting points;
// the player can always override with the arrow keys.
export const SHOTS = [
  { key: "1", id: "draw", name: "DRAW", weight: 62, note: "Slide it into the house and sit." },
  { key: "2", id: "takeout", name: "TAKEOUT", weight: 88, note: "Smash their shot rock out." },
  { key: "3", id: "guard", name: "GUARD", weight: 48, note: "Park in front. Protect what counts." },
];

export const PRACTICE_TARGETS = [
  { name: "Button", radius: 20, points: 5 },
  { name: "Four-foot", radius: 42, points: 3 },
  { name: "Eight-foot", radius: 74, points: 2 },
  { name: "Twelve-foot", radius: 108, points: 1 },
];
