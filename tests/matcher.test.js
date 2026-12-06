/* Node test harness for the LIVE stream matcher.
 *
 * Runs the ACTUAL browser modules (aliases.js, engine.js, matcher.js) in a vm
 * with a `window` shim, against the real web/data/nfl.json, so the test exercises
 * exactly the code the overlay ships. Run:  node tests/matcher.test.js
 *
 * Lives OUTSIDE web/ so it isn't deployed. Extend FIXTURE freely.
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const STREAM = path.join(__dirname, "..", "web", "stream");
const ctx = { console };
ctx.window = ctx; // window self-reference so both `window.X` and the modules agree
vm.createContext(ctx);
for (const f of ["aliases.js", "engine.js", "matcher.js"]) {
  vm.runInContext(fs.readFileSync(path.join(STREAM, f), "utf8"), ctx, { filename: f });
}
const E = ctx.window.StreamEngine;
const M = ctx.window.StreamMatcher;

const data = require(path.join(STREAM, "..", "data", "nfl.json"));
E.computeEligibility(data);
const pool = E.recognitionPool(data.players);
const index = M.buildIndex(pool);
const norm = E.normalize;

const careerYds = (p) => {
  let y = 0;
  for (const s of p.seasons) y += (s.pass_yds || 0) + (s.rush_yds || 0) + (s.rec_yds || 0);
  return y;
};

// ── Fixture ────────────────────────────────────────────────────────────────
// Stars used to auto-generate exact / lowercase / typo cases. All verified to
// exist in the data.
const STARS = [
  "Tom Brady", "Patrick Mahomes", "Aaron Rodgers", "Peyton Manning", "Drew Brees",
  "Josh Allen", "Lamar Jackson", "Justin Herbert", "Joe Burrow", "Jalen Hurts",
  "Dak Prescott", "Russell Wilson", "Cam Newton", "Brett Favre", "Dan Marino",
  "Adrian Peterson", "Marshawn Lynch", "Christian McCaffrey", "Barry Sanders",
  "Derrick Henry", "Saquon Barkley", "Calvin Johnson", "Randy Moss", "Larry Fitzgerald",
  "Tyreek Hill", "Justin Jefferson", "Davante Adams", "Julio Jones", "Jerry Rice",
  "Cooper Kupp", "Rob Gronkowski", "Travis Kelce", "Tony Gonzalez",
];

function dropChar(s, i) { return s.slice(0, i) + s.slice(i + 1); }
function typo(name) {
  // drop one letter from the surname
  const parts = name.split(" ");
  const last = parts[parts.length - 1];
  if (last.length < 5) return dropChar(name, 3);
  parts[parts.length - 1] = dropChar(last, 3);
  return parts.join(" ");
}

const FIXTURE = [];
const add = (input, want, opts = {}) => FIXTURE.push({ input, want, ...opts, cat: opts.cat || "misc" });

for (const s of STARS) {
  add(s, s, { cat: "exact" });
  add(s.toLowerCase(), s, { cat: "exact-lower" });
  add(typo(s), s, { cat: "typo" });
}

// Nicknames (alias table)
[
  ["tb12", "Tom Brady"], ["the goat", "Tom Brady"], ["showtime", "Patrick Mahomes"],
  ["mahomes", "Patrick Mahomes"], ["arod", "Aaron Rodgers"], ["beast mode", "Marshawn Lynch"],
  ["cmc", "Christian McCaffrey"], ["megatron", "Calvin Johnson"], ["cheetah", "Tyreek Hill"],
  ["gronk", "Rob Gronkowski"], ["king henry", "Derrick Henry"], ["ceedee", "CeeDee Lamb"],
  ["obj", "Odell Beckham"], ["fitz", "Larry Fitzgerald"], ["sweetness", "Walter Payton"],
  ["ap", "Adrian Peterson"], ["dak", "Dak Prescott"], ["jettas", "Justin Jefferson"],
].forEach(([i, w]) => add(i, w, { cat: "nickname" }));

// Unambiguous surnames — should resolve
[
  ["mahomes", "Patrick Mahomes"], ["gronkowski", "Rob Gronkowski"], ["favre", "Brett Favre"],
  ["marino", "Dan Marino"], ["roethlisberger", "Ben Roethlisberger"], ["mccaffrey", "Christian McCaffrey"],
  ["gurley", "Todd Gurley"], ["fitzgerald", "Larry Fitzgerald"], ["gronk", "Rob Gronkowski"],
].forEach(([i, w]) => add(i, w, { cat: "surname-ok" }));

// Ambiguous surnames / first names — should NOT match (too risky)
["smith", "williams", "johnson", "jones", "allen", "brown", "davis", "wilson",
 "patrick", "aaron", "josh", "mike", "the"].forEach((i) => add(i, null, { cat: "ambiguous-reject" }));

// Duplicate full names — must resolve to the PROMINENT player (career-yards floor)
[
  ["antonio brown", "Antonio Brown", 10000], ["adrian peterson", "Adrian Peterson", 15000],
  ["marvin harrison", "Marvin Harrison", 12000], ["michael pittman", "Michael Pittman", 8000],
  ["alex smith", "Alex Smith", 30000], ["mark ingram", "Mark Ingram", 9000],
].forEach(([i, w, minYds]) => add(i, w, { cat: "dup-prominence", minYds }));

// Punctuation / accents
[
  ["jamarr chase", "Ja'Marr Chase"], ["ja'marr chase", "Ja'Marr Chase"],
  ["aj brown", "A.J. Brown"], ["a.j. brown", "A.J. Brown"],
  ["deandre hopkins", "DeAndre Hopkins"], ["dk metcalf", "DK Metcalf"],
].forEach(([i, w]) => add(i, w, { cat: "punct" }));

// Noise — should NOT match
["lol", "first", "defense wins championships", "🔥🔥🔥", "who is this", "idk",
 "letsgo", "he's a hall of famer", "🐐", "w", "boooo", "throw it deep"].forEach((i) => add(i, null, { cat: "noise" }));

// ── Run ──────────────────────────────────────────────────────────────────
const byCat = {};
const fails = [];
for (const t of FIXTURE) {
  const res = M.match(t.input, index, "nfl");
  const got = res && res.player ? res.player.full_name : null;
  let pass;
  if (t.want === null) {
    pass = got === null;
  } else {
    pass = got !== null && norm(got) === norm(t.want);
    if (pass && t.minYds) pass = careerYds(res.player) >= t.minYds;
  }
  byCat[t.cat] = byCat[t.cat] || { pass: 0, total: 0 };
  byCat[t.cat].total++;
  if (pass) byCat[t.cat].pass++;
  else fails.push({ ...t, got, gotYds: res && res.player ? careerYds(res.player) : null, via: res && res.via, score: res && res.score });
}

const total = FIXTURE.length;
const passed = total - fails.length;
console.log("\n=== Matcher accuracy ===");
for (const [cat, r] of Object.entries(byCat)) {
  const pct = ((r.pass / r.total) * 100).toFixed(0);
  console.log(`  ${cat.padEnd(20)} ${r.pass}/${r.total}  ${pct}%`);
}
console.log(`  ${"TOTAL".padEnd(20)} ${passed}/${total}  ${((passed / total) * 100).toFixed(1)}%`);

if (fails.length) {
  console.log("\n--- Failures ---");
  for (const f of fails) {
    console.log(`  [${f.cat}] "${f.input}" want=${JSON.stringify(f.want)}${f.minYds ? " (>=" + f.minYds + "yd)" : ""} got=${JSON.stringify(f.got)}${f.gotYds != null ? " (" + f.gotYds + "yd)" : ""} via=${f.via} score=${f.score}`);
  }
}
process.exit(fails.length ? 1 : 0);
