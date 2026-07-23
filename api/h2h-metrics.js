// /api/h2h-metrics — usage counters for the multiplayer mode.
//
//   POST { event }            → increment a counter (fire-and-forget)
//   GET  ?key=<METRICS_KEY>   → read totals + the last 30 days
//
// Deliberately counters, not a per-event log: a log of every match would grow
// without bound and cost a Redis write per round, while the questions actually
// worth answering ("is anyone using this? are matches being finished?") are all
// aggregates. Two INCRs per event, no scanning, no cleanup job.
//
// Only the ENGINE client reports match-level events, so a 4-player match counts
// once rather than four times.
const { getRedis } = require("../lib/redis");
const { metricsKey } = require("../lib/h2h");
const { loadLocalEnv } = require("../lib/localenv");

// Anyone can POST here, so the counters are only as trustworthy as a public
// endpoint can be. The allow-list at least stops the key space being polluted
// with arbitrary strings.
const EVENTS = [
  "lobby_created",     // a lobby was opened
  "lobby_public",      // ...and advertised publicly
  "lobby_joined",      // someone joined an existing lobby
  "match_started",     // Start match pressed
  "match_completed",   // someone reached the target score
  "match_abandoned",   // ended because everyone else left
  "round_played",      // a round reached its end, however it ended
  "rematch",           // returned to the lobby for another go
];

const DAYS_RETURNED = 30;
const DAY_TTL_SECONDS = 60 * 60 * 24 * 120; // keep ~4 months of dailies

function today() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function daysBack(n) {
  const out = [];
  const now = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getTime() - i * 86400000);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t).value;
    out.push(`${get("year")}-${get("month")}-${get("day")}`);
  }
  return out;
}

module.exports = async (req, res) => {
  loadLocalEnv();
  res.setHeader("Cache-Control", "no-store");

  // ── Read ─────────────────────────────────────────────────────────────────
  if (req.method === "GET") {
    const secret = process.env.METRICS_KEY;
    if (!secret) return res.status(404).json({ error: "metrics reading is not configured" });
    if (((req.query || {}).key || "") !== secret) {
      return res.status(401).json({ error: "unauthorized" });
    }
    try {
      const redis = await getRedis();
      const totals = (await redis.hGetAll(metricsKey("total"))) || {};
      const dates = daysBack(DAYS_RETURNED);
      const daily = {};
      for (const d of dates) {
        const row = (await redis.hGetAll(metricsKey(d))) || {};
        if (Object.keys(row).length) daily[d] = row;
      }
      return res.status(200).json({ totals, daily });
    } catch (e) {
      return res.status(200).json({ totals: {}, daily: {}, degraded: true });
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

  const event = String(body.event || "");
  if (!EVENTS.includes(event)) return res.status(400).json({ error: "unknown event" });

  try {
    const redis = await getRedis();
    const day = metricsKey(today());
    await redis.hIncrBy(metricsKey("total"), event, 1);
    await redis.hIncrBy(day, event, 1);
    await redis.expire(day, DAY_TTL_SECONDS);
    return res.status(200).json({ ok: true });
  } catch (e) {
    // Metrics must never be the reason a match misbehaves.
    return res.status(200).json({ ok: false, degraded: true });
  }
};
