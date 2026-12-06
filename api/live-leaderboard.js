// /api/live-leaderboard — the persistent all-time board, keyed by TikTok handle.
//   GET ?limit=10                  → { top: [{ handle, display, points }] }  (open read)
//   POST { key, handle, display }  → +1 point                (admin-key gated)
//   POST { key, reset:true }       → wipe the board          (admin-key gated)
//
// Writes are gated so a viewer can't inflate scores; reads are open so the overlay
// (and anyone) can display it. Points are a plain count of correct guesses.
const { getRedis } = require("../lib/redis");
const { leaderboardKey, namesKey, adminKeyValid, parseHandle } = require("../lib/live");
const { loadLocalEnv } = require("../lib/localenv");

const MAX_LIMIT = 25;
const MAX_DISPLAY = 40;

module.exports = async (req, res) => {
  loadLocalEnv();
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    let limit = parseInt((req.query || {}).limit, 10);
    limit = Number.isFinite(limit) ? Math.min(MAX_LIMIT, Math.max(1, limit)) : 10;
    try {
      const redis = await getRedis();
      const rows = await redis.zRangeWithScores(leaderboardKey(), 0, limit - 1, { REV: true });
      const handles = rows.map((r) => r.value);
      const names = handles.length ? await redis.hmGet(namesKey(), handles) : [];
      const top = rows.map((r, i) => ({ handle: r.value, display: names[i] || r.value, points: r.score }));
      return res.status(200).json({ top });
    } catch (e) {
      return res.status(200).json({ top: [], degraded: true });
    }
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "GET or POST only" });
  }

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  if (!adminKeyValid(body.key)) return res.status(401).json({ error: "unauthorized" });

  try {
    const redis = await getRedis();
    if (body.reset === true) {
      await redis.del(leaderboardKey());
      await redis.del(namesKey());
      return res.status(200).json({ ok: true, reset: true });
    }
    const handle = parseHandle(body.handle);
    if (!handle) return res.status(400).json({ error: "invalid handle" });
    const display = String(body.display || handle).slice(0, MAX_DISPLAY);
    const points = await redis.zIncrBy(leaderboardKey(), 1, handle);
    await redis.hSet(namesKey(), handle, display);
    return res.status(200).json({ ok: true, points });
  } catch (e) {
    return res.status(200).json({ ok: false, degraded: true });
  }
};
