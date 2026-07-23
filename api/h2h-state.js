// /api/h2h-state — the rejoin snapshot for a head-to-head lobby.
//
//   POST { lobby, state, remainingMs }  → store
//   GET  ?lobby=ABCDE                   → { state, remainingMs } | { state: null }
//
// The live match runs entirely over Ably; this is only so a player who
// refreshes, backgrounds their phone until the tab is discarded, or follows the
// link twice can drop back into the match already in progress. The acting
// engine writes one snapshot per round transition, so a whole match costs on
// the order of ten Redis commands.
//
// Timing is stored as an ABSOLUTE server deadline and read back as a REMAINING
// duration. That deliberately avoids trusting either side's wall clock: the
// client never has to reconcile its clock with anyone else's, it just receives
// "this round has 23.4 seconds left".
const { getRedis } = require("../lib/redis");
const { parseCode, lobbyKey, LOBBY_TTL_SECONDS } = require("../lib/h2h");
const { loadLocalEnv } = require("../lib/localenv");

// A lobby snapshot is small (settings, an id queue, scores). Cap it so a
// malformed or hostile POST can't push anything large into Redis.
const MAX_STATE_BYTES = 16 * 1024;

module.exports = async (req, res) => {
  loadLocalEnv();
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    const code = parseCode((req.query || {}).lobby);
    if (!code) return res.status(400).json({ error: "invalid lobby code" });
    try {
      const redis = await getRedis();
      const raw = await redis.get(lobbyKey(code));
      if (!raw) return res.status(200).json({ state: null });
      const stored = JSON.parse(raw);
      const remainingMs = stored.endsAt ? Math.max(0, stored.endsAt - Date.now()) : null;
      return res.status(200).json({ state: stored.state, remainingMs });
    } catch (e) {
      // A match in progress must not depend on this endpoint — callers treat a
      // failure as "no snapshot available" and carry on.
      return res.status(200).json({ state: null, degraded: true });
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
  if (!body.state || typeof body.state !== "object") {
    return res.status(400).json({ error: "missing state" });
  }

  const remainingMs = Number(body.remainingMs);
  const payload = JSON.stringify({
    state: body.state,
    endsAt: Number.isFinite(remainingMs) && remainingMs > 0 ? Date.now() + remainingMs : null,
  });
  if (payload.length > MAX_STATE_BYTES) {
    return res.status(413).json({ error: "state too large" });
  }

  try {
    const redis = await getRedis();
    await redis.set(lobbyKey(code), payload, { EX: LOBBY_TTL_SECONDS });
    return res.status(200).json({ ok: true });
  } catch (e) {
    // Same contract as GET: never let a snapshot failure break a live match.
    return res.status(200).json({ ok: false, degraded: true });
  }
};
