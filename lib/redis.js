// Shared helpers for the daily community-counter endpoints (api/stats.js,
// api/record.js). Lives outside /api so Vercel never treats it as a route;
// it's bundled into each function via the relative import.
//
// Uses node-redis over the standard REDIS_URL connection string provisioned
// by the Vercel Redis integration. The client is created once per cold start
// and reused across warm invocations of the same function instance.
const { createClient } = require("redis");

let clientPromise = null;

function getRedis() {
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

module.exports = { getRedis, todayUTC, baseKey, parseTarget };
