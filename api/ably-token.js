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

module.exports = async (req, res) => {
  const q = req.query || {};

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
