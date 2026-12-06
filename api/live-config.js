// /api/live-config — the LIVE stream's game settings, so a Live Studio browser
// refresh (or a freshly-opened overlay) picks up the current config.
//   GET                    → { config } | { config: null }   (open read)
//   POST { key, config }   → store  (admin-key gated)
const { getRedis } = require("../lib/redis");
const { configKey, sanitizeConfig, adminKeyValid } = require("../lib/live");
const { loadLocalEnv } = require("../lib/localenv");

const CONFIG_TTL_SECONDS = 60 * 60 * 24 * 2; // refreshed on every save

module.exports = async (req, res) => {
  loadLocalEnv();
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    try {
      const redis = await getRedis();
      const raw = await redis.get(configKey());
      return res.status(200).json({ config: raw ? JSON.parse(raw) : null });
    } catch (e) {
      return res.status(200).json({ config: null, degraded: true });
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

  const config = sanitizeConfig(body.config);
  try {
    const redis = await getRedis();
    await redis.set(configKey(), JSON.stringify(config), { EX: CONFIG_TTL_SECONDS });
    return res.status(200).json({ ok: true, config });
  } catch (e) {
    return res.status(200).json({ ok: false, degraded: true });
  }
};
