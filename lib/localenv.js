// Dev-only: hydrate process.env from .env.local.
//
// `vercel dev` env-file handling varies by CLI version and link mode — a
// git/repo-linked project (.vercel/repo.json) doesn't pick up .env.local the way
// a project-linked one does, and sensitive Vercel variables can't be created in
// the Development environment at all, so `vercel env pull` can't supply them
// either. Reading the file ourselves sidesteps all of that.
//
// In production every variable is already injected by Vercel, so nothing here
// overwrites a real value: existing process.env entries always win, and the
// file simply doesn't exist on a deployed function.
const fs = require("fs");
const path = require("path");

let loaded = false;

function parse(raw) {
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    // Tolerate quoted values — people paste keys out of dashboards.
    const q = val[0];
    if (val.length >= 2 && (q === '"' || q === "'") && val[val.length - 1] === q) {
      val = val.slice(1, -1);
    }
    if (key && val) out[key] = val;
  }
  return out;
}

function loadLocalEnv() {
  if (loaded) return;
  loaded = true;
  // lib/ sits at the repo root, so ../ is the root in dev. cwd is the fallback
  // for whatever working directory the CLI happens to spawn functions from.
  const candidates = [
    path.join(__dirname, "..", ".env.local"),
    path.join(process.cwd(), ".env.local"),
  ];
  for (const file of candidates) {
    let raw;
    try { raw = fs.readFileSync(file, "utf8"); } catch { continue; }
    for (const [key, val] of Object.entries(parse(raw))) {
      if (!process.env[key]) process.env[key] = val;
    }
    return;
  }
}

module.exports = { loadLocalEnv, _parse: parse };
