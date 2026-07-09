// Shared helpers for the daily community-counter endpoints (api/stats.js,
// api/record.js). Lives outside /api so Vercel never treats it as a route;
// it's bundled into each function via the relative import.
const { Redis } = require("@upstash/redis");

// Find the Upstash REST credentials regardless of the Vercel integration's
// env-var prefix. The connect flow lets you pick a Custom Prefix (STORAGE, KV,
// UPSTASH_REDIS, …), so rather than hard-code one, we check the well-known
// names first, then fall back to any var ending in the expected suffix.
function pickEnv(exactNames, suffix, exclude) {
  for (const name of exactNames) {
    if (process.env[name]) return process.env[name];
  }
  const key = Object.keys(process.env).find(
    (k) => k.endsWith(suffix) && (!exclude || !k.includes(exclude))
  );
  return key ? process.env[key] : undefined;
}

const redis = new Redis({
  url: pickEnv(["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL"], "REST_API_URL"),
  // Exclude READ_ONLY tokens — INCR needs full write access.
  token: pickEnv(["UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_TOKEN"], "REST_API_TOKEN", "READ_ONLY"),
});

const SPORTS = ["nba", "mlb", "nfl", "nhl"];
const POOLS = ["active", "alltime"];

// Must match the client's todayUTC() so the counter tracks the same daily
// puzzle everyone is seeing. Vercel functions run in UTC.
function todayUTC() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

// Key namespace: athletele:{sport}:{pool}:{date}
function baseKey(sport, pool) {
  return `athletele:${sport}:${pool}:${todayUTC()}`;
}

// Validate + normalize the sport/pool pair. Returns null if invalid.
function parseTarget(sport, pool) {
  sport = String(sport || "").toLowerCase();
  pool = String(pool || "active").toLowerCase();
  if (!SPORTS.includes(sport) || !POOLS.includes(pool)) return null;
  return { sport, pool };
}

module.exports = { redis, todayUTC, baseKey, parseTarget };
