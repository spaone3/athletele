// Shared helpers for the LIVE stream (overlay + /stream/admin + the api/live-*
// routes). Lives outside /api so Vercel never routes it; bundled via relative
// import, same pattern as lib/h2h.js and lib/redis.js.
const { envTag } = require("./h2h");

// One fixed Ably channel for the stream. Like h2h channelName(), it is
// deliberately NOT env-namespaced: the browser builds this same string and can't
// know VERCEL_ENV, so tagging it server-side would desync the two and Ably would
// deny the token's capability. There is only ever one operator, so no collision.
const LIVE_CHANNEL = "athletele:live:stream";

// Redis keys ARE env-namespaced so preview traffic can't pollute production.
function configKey() { return `athletele:live${envTag()}:config`; }
function leaderboardKey() { return `athletele:live${envTag()}:lb`; }      // sorted set: handle -> points
function namesKey() { return `athletele:live${envTag()}:lb:names`; }      // hash: handle -> display name

// Admin key check. Fails closed: no LIVE_ADMIN_KEY set ⇒ nobody is authorized.
// Length-then-xor compare to avoid leaking length/position via early return.
function adminKeyValid(provided) {
  const secret = process.env.LIVE_ADMIN_KEY;
  if (!secret) return false;
  const p = String(provided || "");
  if (p.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i++) diff |= p.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}

// TikTok handles (and our fake usernames): letters, digits, underscore, period.
const HANDLE_RE = /^[A-Za-z0-9_.]{1,40}$/;
function parseHandle(raw) {
  const h = String(raw || "").trim().replace(/^@+/, "");
  return HANDLE_RE.test(h) ? h : null;
}

// Config allow-lists + clamps. Nothing from the browser is trusted — a config
// POST is rebuilt into a known shape (same stance as h2h-lobbies sanitizeEntry).
const SPORTS = ["nba", "mlb", "nfl", "nhl"];
const POOLS = ["active", "alltime"];
function sanitizeConfig(raw) {
  raw = raw || {};
  const sport = SPORTS.includes(String(raw.sport)) ? String(raw.sport) : "nfl";
  const pool = POOLS.includes(String(raw.pool)) ? String(raw.pool) : "active";
  let era = parseInt(raw.era, 10);
  era = Number.isFinite(era) && era >= 1950 && era <= 2025 ? era : null;
  const team = typeof raw.team === "string" && /^[A-Za-z]{2,4}$/.test(raw.team) ? raw.team.toUpperCase() : null;
  let roundDuration = parseInt(raw.roundDuration, 10);
  roundDuration = Number.isFinite(roundDuration) ? Math.min(120, Math.max(20, roundDuration)) : 60;
  return { sport, pool, era, team, roundDuration, paused: !!raw.paused };
}

module.exports = {
  LIVE_CHANNEL, configKey, leaderboardKey, namesKey,
  adminKeyValid, parseHandle, sanitizeConfig, SPORTS, POOLS,
};
