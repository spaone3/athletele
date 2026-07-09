// GET /api/stats?sport=nba&pool=active
// Returns today's community counters for a given daily puzzle.
const { getRedis, baseKey, parseTarget, todayUTC } = require("../lib/redis");

module.exports = async (req, res) => {
  const q = req.query || {};
  const target = parseTarget(q.sport, q.pool);
  if (!target) return res.status(400).json({ error: "invalid sport or pool" });

  const base = baseKey(target.sport, target.pool);
  try {
    const redis = await getRedis();
    const [played, correct] = await redis.mGet([`${base}:played`, `${base}:correct`]);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      sport: target.sport,
      pool: target.pool,
      date: todayUTC(),
      played: Number(played) || 0,
      correct: Number(correct) || 0,
    });
  } catch (e) {
    return res.status(500).json({ error: "stats unavailable" });
  }
};
