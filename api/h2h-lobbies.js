// /api/h2h-lobbies — the public lobby directory.
//
//   GET                                  → { lobbies: [...] }
//   POST { action: "register", ... }     → advertise / refresh a lobby
//   POST { action: "unregister", lobby } → remove it
//
// Everything lives in ONE Redis hash so a directory read is a single command
// rather than a key scan. Hosts refresh their entry on a heartbeat while sitting
// in the lobby; anything that stops refreshing ages out, which is what stops a
// host who closed their tab from leaving a ghost entry forever.
//
// Lobbies are delisted while a match is running (the client unregisters on
// match start and re-registers on returning to the lobby), so every row in the
// directory is something you can actually join.
const { getRedis } = require("../lib/redis");
const { parseCode, directoryKey } = require("../lib/h2h");
const { isBlocked } = require("../lib/profanity");
const { loadLocalEnv } = require("../lib/localenv");

const DIRECTORY_KEY = directoryKey();
// A host refreshes every ~30s; anything quieter than this is presumed gone.
const STALE_MS = 75 * 1000;
// Belt and braces if every host vanishes at once and nothing triggers a sweep.
const DIRECTORY_TTL_SECONDS = 60 * 60 * 6;
const MAX_LISTED = 60;

const SPORTS = ["nba", "nfl", "mlb", "nhl"];
const POOLS = ["active", "alltime"];

function clampInt(v, lo, hi, dflt) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
}

// Only ever store a known shape — never whatever the client happened to send.
function sanitizeEntry(body, code) {
  const s = body.settings || {};
  const sport = SPORTS.includes(String(s.sport)) ? String(s.sport) : "nba";
  const pool = POOLS.includes(String(s.pool)) ? String(s.pool) : "active";
  return {
    code,
    host: String(body.host || "Player").slice(0, 14),
    sport,
    pool,
    era: clampInt(s.era, 0, 2100, 0),
    team: String(s.team || "").slice(0, 6),
    minPpg: clampInt(s.minPpg, 0, 60, 10),
    target: clampInt(s.target, 1, 15, 5),
    cooldown: clampInt(s.cooldown, 0, 15, 5),
    players: clampInt(body.players, 1, 8, 1),
    limit: clampInt(body.limit, 2, 8, 2),
    started: body.started === true, // match in progress — joinable, shown "in progress"
    updatedAt: Date.now(),
  };
}

module.exports = async (req, res) => {
  loadLocalEnv();
  res.setHeader("Cache-Control", "no-store");

  // ── Read the directory ───────────────────────────────────────────────────
  if (req.method === "GET") {
    try {
      const redis = await getRedis();
      const all = (await redis.hGetAll(DIRECTORY_KEY)) || {};
      const now = Date.now();
      const lobbies = [];
      const stale = [];
      for (const [code, raw] of Object.entries(all)) {
        let e;
        try { e = JSON.parse(raw); } catch { stale.push(code); continue; }
        if (!e || now - (e.updatedAt || 0) > STALE_MS) { stale.push(code); continue; }
        if (e.players >= e.limit) continue; // full — nothing to join
        lobbies.push(e);
      }
      // Opportunistic sweep; no cron needed to keep the directory honest.
      if (stale.length) redis.hDel(DIRECTORY_KEY, stale).catch(() => {});
      lobbies.sort((a, b) => b.updatedAt - a.updatedAt);
      return res.status(200).json({ lobbies: lobbies.slice(0, MAX_LISTED) });
    } catch (e) {
      // The directory is a convenience — never break Play a Friend over it.
      return res.status(200).json({ lobbies: [], degraded: true });
    }
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "GET or POST only" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  const code = parseCode(body.lobby);
  if (!code) return res.status(400).json({ error: "invalid lobby code" });

  try {
    const redis = await getRedis();

    if (body.action === "unregister") {
      await redis.hDel(DIRECTORY_KEY, code);
      return res.status(200).json({ ok: true });
    }

    if (body.action !== "register") {
      return res.status(400).json({ error: "unknown action" });
    }

    // The one place user text reaches strangers, so it's checked here rather
    // than in the browser where it could simply be skipped.
    if (isBlocked(body.host)) {
      return res.status(200).json({
        ok: false,
        rejected: "name",
        message: "That name can't be used for a public lobby — pick another.",
      });
    }

    const entry = sanitizeEntry(body, code);
    await redis.hSet(DIRECTORY_KEY, code, JSON.stringify(entry));
    await redis.expire(DIRECTORY_KEY, DIRECTORY_TTL_SECONDS);
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(200).json({ ok: false, degraded: true });
  }
};
