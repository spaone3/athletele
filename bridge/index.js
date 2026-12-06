/* Athletele LIVE — TikTok comment bridge.
 *
 * Reads comments from your TikTok LIVE and publishes them to the same Ably
 * channel the /stream overlay subscribes to. The overlay does all the matching,
 * moderation and scoring — this is a dumb, resilient pipe:
 *
 *   TikTok LIVE ──(tiktok-live-connector + signing service)──▶ this bridge
 *               ──(Ably: {username, text})──▶ /stream overlay
 *
 * Runs locally on your PC while you stream. NOT deployed (a Vercel function can't
 * hold a long-lived WebSocket). Node 18+.
 *
 *   node index.js            connect to TikTok and forward comments
 *   node index.js --replay   no TikTok — push scripted comments to Ably (test)
 */
import { readFileSync } from "node:fs";
import dotenv from "dotenv";
import * as Ably from "ably";
import {
  TikTokLiveConnection, WebcastEvent, ControlEvent,
  SignatureRateLimitError, UserOfflineError,
} from "tiktok-live-connector";

const CHANNEL = "athletele:live:stream";
const REPLAY = process.argv.includes("--replay");
const DEBUG = process.argv.includes("--debug");
const log = (...a) => console.log(new Date().toISOString(), ...a);

// Config precedence: a NON-EMPTY value in bridge/.env wins; otherwise fall back to
// the repo's .env.local (so local dev reuses the site's dev Ably key without
// copying secrets), then to the process environment. Blanking ABLY_API_KEY in
// bridge/.env is therefore a valid way to say "use whatever .env.local uses".
const parseEnvFile = (rel) => {
  try { return dotenv.parse(readFileSync(new URL(rel, import.meta.url))); } catch { return {}; }
};
const fileEnv = parseEnvFile("./.env");
const localEnv = parseEnvFile("../.env.local");
const pick = (k) => (fileEnv[k] || "").trim() || (localEnv[k] || "").trim() || (process.env[k] || "").trim();

const cfg = {
  username: pick("TIKTOK_USERNAME").replace(/^@+/, ""),
  ablyKey: pick("ABLY_API_KEY"),
  signApiKey: pick("SIGN_API_KEY") || undefined,
};
if (!cfg.ablyKey) { console.error("ABLY_API_KEY is required — see bridge/.env.example"); process.exit(1); }
if (!REPLAY && !cfg.username) { console.error("TIKTOK_USERNAME is required — see bridge/.env.example"); process.exit(1); }

// ── Ably (publish only; a persistent Realtime connection beats HTTP-per-comment) ──
const ably = new Ably.Realtime({ key: cfg.ablyKey, clientId: "athletele-bridge" });
const channel = ably.channels.get(CHANNEL);
ably.connection.on("connected", () => log("Ably connected → publishing to", CHANNEL));
ably.connection.on("failed", (s) => log("Ably connection failed:", s && s.reason && s.reason.message));

function publishComment(username, text) {
  channel.publish("comment", { username, text }).catch((e) => log("ably publish error:", e.message));
}
function publishBridgeStatus(status, detail) {
  channel.publish("bridge", { status, detail: detail || "", at: Date.now() }).catch(() => {});
}

if (REPLAY) runReplay();
else runLive();

// ── Replay: exercise the bridge → Ably → overlay path with no TikTok connection ──
function runReplay() {
  log("REPLAY mode — scripted comments to Ably every 1.5s (Ctrl+C to stop).");
  const users = ["gridiron_gary", "tdmachine", "pigskin_pete", "couch_gm", "redzone_rick", "audible_amy"];
  const texts = ["Patrick Mahomes", "mahomes", "the goat", "cmc", "tyreek", "Josh Allen", "lol 🔥",
    "gronk", "who is this", "derrick henry", "beast mode", "jamarr chase", "kelce"];
  let i = 0;
  setInterval(() => {
    const u = users[Math.floor(Math.random() * users.length)];
    const t = texts[i++ % texts.length];
    publishComment(u, t);
    log("replay →", "@" + u + ":", t);
  }, 1500);
}

// ── Live: connect to TikTok with exponential-backoff reconnect + a watchdog ──
function runLive() {
  const MIN_BACKOFF = 2000, MAX_BACKOFF = 60000;
  let backoff = MIN_BACKOFF;
  let conn = null, connected = false, reconnecting = false;
  let lastComment = Date.now();

  function build() {
    const c = new TikTokLiveConnection(cfg.username, cfg.signApiKey ? { signApiKey: cfg.signApiKey } : {});
    c.on(WebcastEvent.CHAT, (data) => {
      lastComment = Date.now();
      const u = (data && data.user) || {};
      // The decoded proto puts the text in `content`; the handle may be uniqueId /
      // displayId, and we fall back to the display nickname so nothing is dropped.
      const handle = u.uniqueId || u.unique_id || u.displayId || u.display_id || u.nickname || "";
      const text = (data && (data.content || data.comment)) || "";
      if (DEBUG) log("·· chat.user =", JSON.stringify(u).slice(0, 300));
      if (handle && text) { publishComment(handle, text); log("chat @" + handle + ":", text.slice(0, 80)); }
      else log("chat skipped — handle:'" + handle + "' text:'" + text.slice(0, 40) + "'");
    });
    c.on(ControlEvent.CONNECTED, (state) => {
      connected = true; backoff = MIN_BACKOFF;
      log("Connected to @" + cfg.username + " (room " + ((state && state.roomId) || "?") + ")");
      publishBridgeStatus("connected");
    });
    c.on(ControlEvent.DISCONNECTED, () => { connected = false; log("Disconnected."); scheduleReconnect(); });
    c.on(ControlEvent.ERROR, (err) => log("Stream error:", (err && (err.info || err.message)) || err));
    c.on(WebcastEvent.STREAM_END, () => { connected = false; log("Stream ended."); publishBridgeStatus("stream_end"); scheduleReconnect(); });
    if (DEBUG) {
      // Layer by layer: is the socket even receiving bytes? decoding them? emitting events?
      let wsCount = 0;
      c.on(ControlEvent.WEBSOCKET_CONNECTED, () => log("·· websocket connected — raw messages should follow"));
      c.on(ControlEvent.WEBSOCKET_DATA, () => { if (++wsCount % 10 === 0) log("·· websocket messages received:", wsCount); });
      c.on(ControlEvent.DECODED_DATA, (...a) => log("·· decoded:", a.map((x) => (x && x.constructor && x.constructor.name) || typeof x).join(",")));
      c.on(WebcastEvent.ROOM_USER, (d) => log("·· room_user viewers=" + (d && d.viewerCount)));
      const others = { member: WebcastEvent.MEMBER, like: WebcastEvent.LIKE, social: WebcastEvent.SOCIAL,
        gift: WebcastEvent.GIFT, follow: WebcastEvent.FOLLOW, share: WebcastEvent.SHARE };
      for (const [label, ev] of Object.entries(others)) c.on(ev, (d) => log("·· " + label + " @" + (d && d.user && d.user.uniqueId)));
    }
    return c;
  }

  async function connect() {
    conn = build();
    try {
      await conn.connect();
    } catch (err) {
      if (err instanceof SignatureRateLimitError) {
        log("⚠️  Signing service rate-limited us (429). Backing off hard. A free EulerStream key (SIGN_API_KEY) raises the limit.");
        publishBridgeStatus("rate_limited");
        backoff = Math.max(backoff, 30000);
      } else if (err instanceof UserOfflineError) {
        log("@" + cfg.username + " isn't live right now — will keep checking.");
        publishBridgeStatus("offline");
        backoff = 20000;
      } else {
        log("Connect failed:", (err && err.message) || err);
      }
      scheduleReconnect();
    }
  }

  function scheduleReconnect() {
    if (reconnecting) return;
    reconnecting = true;
    try { conn && conn.disconnect(); } catch {}
    const wait = Math.min(MAX_BACKOFF, backoff) + Math.floor(Math.random() * 1000); // jitter
    log("Reconnecting in " + Math.round(wait / 1000) + "s…");
    setTimeout(() => {
      reconnecting = false;
      backoff = Math.min(MAX_BACKOFF, backoff * 2);
      connect();
    }, wait);
  }

  // Watchdog: a live room that goes 10 min without a single comment is usually a
  // silently-dead socket — force a reconnect.
  setInterval(() => {
    if (connected && Date.now() - lastComment > 10 * 60 * 1000) {
      log("Watchdog: 10 min with no comments — forcing reconnect.");
      scheduleReconnect();
    }
  }, 60 * 1000);

  log("Starting bridge for @" + cfg.username + (cfg.signApiKey ? " (with sign key)" : " (no sign key — shared rate-limited pool)"));
  connect();
}

process.on("SIGINT", () => { log("Shutting down."); try { ably.close(); } catch {} process.exit(0); });
