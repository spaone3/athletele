// POST /api/record  { sport, pool, won }
// Records one finished daily play (and a solve, if won) into today's counters.
// The client gates this to once per browser per day per puzzle.
const { getRedis, baseKey, parseTarget, todayUTC } = require("../lib/redis");

// Keep counters ~120 days, then let them expire so Redis stays tidy.
const TTL_SECONDS = 60 * 60 * 24 * 120;

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "POST only" });
  }

  // req.body may arrive parsed (object) or raw (string) depending on runtime.
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  const target = parseTarget(body.sport, body.pool);
  if (!target) return res.status(400).json({ error: "invalid sport or pool" });
  const won = body.won === true || body.won === "true";

  const base = baseKey(target.sport, target.pool);
  try {
    const redis = await getRedis();
    const played = await redis.incr(`${base}:played`);
    await redis.expire(`${base}:played`, TTL_SECONDS);

    let correct;
    if (won) {
      correct = await redis.incr(`${base}:correct`);
      await redis.expire(`${base}:correct`, TTL_SECONDS);
    } else {
      correct = Number(await redis.get(`${base}:correct`)) || 0;
    }

    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      sport: target.sport,
      pool: target.pool,
      date: todayUTC(),
      played: Number(played) || 0,
      correct: Number(correct) || 0,
    });
  } catch (e) {
    return res.status(500).json({ error: "record failed" });
  }
};
