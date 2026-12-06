// GET /api/ably-token?lobby=ABCDE&clientId=xxxxxxxx
// Mints a short-lived Ably token request scoped to a single head-to-head lobby.
//
// The root ABLY_API_KEY stays on the server and is never shipped to the browser.
// The client points the Ably SDK's `authUrl` at this endpoint; the SDK fetches a
// token request, exchanges it with Ably directly, and re-fetches automatically
// when the token nears expiry.
//
// Capabilities are deliberately narrow: publish/subscribe/presence on this one
// lobby's channel and nothing else. A token pulled out of someone's devtools is
// good for one lobby for one hour, not for the whole Ably app.
const Ably = require("ably");
const { parseCode, parseClientId, channelName } = require("../lib/h2h");
const { LIVE_CHANNEL, adminKeyValid } = require("../lib/live");
const { loadLocalEnv } = require("../lib/localenv");

const TOKEN_TTL_MS = 60 * 60 * 1000; // one hour — comfortably longer than a match

let rest = null;
function getAbly() {
  if (!rest) {
    loadLocalEnv();
    const key = process.env.ABLY_API_KEY;
    if (!key) throw new Error("ABLY_API_KEY is not set");
    rest = new Ably.Rest({ key });
  }
  return rest;
}

// Mint a token for the LIVE stream channel. The overlay gets subscribe-only; the
// admin room (and the operator's keyed overlay) gets publish too, but ONLY when a
// valid LIVE_ADMIN_KEY is presented. A token pulled from a viewer's devtools can
// therefore read the stream but never drive it.
async function liveToken(req, res) {
  loadLocalEnv(); // ensure LIVE_ADMIN_KEY is present before the key check (dev)
  const q = req.query || {};
  const clientId = parseClientId(q.clientId);
  if (!clientId) return res.status(400).json({ error: "invalid clientId" });
  const canPublish = adminKeyValid(q.key);
  const perms = canPublish ? ["subscribe", "publish"] : ["subscribe"];
  try {
    const tokenRequest = await getAbly().auth.createTokenRequest({
      clientId, ttl: TOKEN_TTL_MS, capability: { [LIVE_CHANNEL]: perms },
    });
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json(tokenRequest);
  } catch (e) {
    console.error("Ably live token request failed:", e);
    return res.status(500).json({ error: "token request failed" });
  }
}

module.exports = async (req, res) => {
  const q = req.query || {};

  // LIVE stream branch (overlay + admin). Everything below is the h2h path.
  if (q.live === "1" || q.live === "true") return liveToken(req, res);

  const code = parseCode(q.lobby);
  if (!code) return res.status(400).json({ error: "invalid lobby code" });

  // The browser supplies a stable per-device id so presence survives reconnects.
  const clientId = parseClientId(q.clientId);
  if (!clientId) return res.status(400).json({ error: "invalid clientId" });

  const channel = channelName(code);

  try {
    const tokenRequest = await getAbly().auth.createTokenRequest({
      clientId,
      ttl: TOKEN_TTL_MS,
      capability: { [channel]: ["publish", "subscribe", "presence"] },
    });

    // Tokens are per-client and short-lived — never let a CDN or browser reuse one.
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json(tokenRequest);
  } catch (e) {
    console.error("Ably token request failed:", e);
    return res.status(500).json({ error: "token request failed" });
  }
};
