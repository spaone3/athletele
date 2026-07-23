// Shared helpers for the daily community-counter endpoints (api/stats.js,
// api/record.js). Lives outside /api so Vercel never treats it as a route;
// it's bundled into each function via the relative import.
//
// Uses node-redis over the standard REDIS_URL connection string provisioned
// by the Vercel Redis integration. The client is created once per cold start
// and reused across warm invocations of the same function instance.
const { createClient } = require("redis");
const { loadLocalEnv } = require("./localenv");

let clientPromise = null;

function getRedis() {
  loadLocalEnv();
  // Without an explicit URL, node-redis silently falls back to localhost:6379
  // and retries forever — which floods `vercel dev` with ECONNREFUSED noise on
  // machines that have no local Redis. Fail fast instead; callers already
  // handle a rejection by returning their own error response.
  if (!process.env.REDIS_URL) {
    return Promise.reject(new Error("REDIS_URL is not set"));
  }
  if (!clientPromise) {
    const client = createClient({ url: process.env.REDIS_URL });
    client.on("error", (err) => console.error("Redis client error:", err));
    clientPromise = client
      .connect()
      .then(() => client)
      .catch((err) => {
        clientPromise = null; // let the next invocation retry a fresh connect
        throw err;
      });
  }
  return clientPromise;
}

const SPORTS = ["nba", "mlb", "nfl", "nhl"];
const POOLS = ["active", "alltime"];

// Must match the client's todayET() so the counter tracks the same daily
// puzzle everyone is seeing. The daily rolls over at midnight US Eastern;
// Intl handles EST/EDT. Vercel functions run in UTC, but the timeZone option
// makes this independent of the server's clock.
function todayET() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Key namespace: athletele:{sport}:{pool}:{date}
function baseKey(sport, pool) {
  return `athletele:${sport}:${pool}:${todayET()}`;
}

// Validate + normalize the sport/pool pair. Returns null if invalid.
function parseTarget(sport, pool) {
  sport = String(sport || "").toLowerCase();
  pool = String(pool || "active").toLowerCase();
  if (!SPORTS.includes(sport) || !POOLS.includes(pool)) return null;
  return { sport, pool };
}

module.exports = { getRedis, todayET, baseKey, parseTarget };
