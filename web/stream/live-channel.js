/* live-channel.js — connects the overlay and the admin room to the one LIVE Ably
 * channel. Reuses the site's Ably setup: a token from /api/ably-token?live=1
 * (subscribe-only, or publish too when a valid admin key is passed).
 *
 * window.LiveChannel.connect({ key, clientId, onMessage, onStatus })
 *   → { publish(name,data), close(), clientId }
 * Messages are dispatched by name: "config" | "control" | "comment" | "round".
 */
(function () {
  "use strict";
  const CHANNEL = "athletele:live:stream";
  const ABLY_SRC = "https://cdn.ably.com/lib/ably.min-2.js";

  function loadAbly() {
    if (window.Ably) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${ABLY_SRC}"]`);
      if (existing) { existing.addEventListener("load", resolve); existing.addEventListener("error", reject); return; }
      const s = document.createElement("script");
      s.src = ABLY_SRC; s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Ably SDK failed to load"));
      document.head.appendChild(s);
    });
  }

  const randomClientId = () => "live_" + Math.random().toString(36).slice(2, 10);

  async function connect(opts) {
    opts = opts || {};
    const clientId = opts.clientId || randomClientId();
    const authUrl = "/api/ably-token?live=1&clientId=" + encodeURIComponent(clientId) +
      (opts.key ? "&key=" + encodeURIComponent(opts.key) : "");
    await loadAbly();
    const client = new window.Ably.Realtime({ authUrl });
    const channel = client.channels.get(CHANNEL);
    if (opts.onStatus) client.connection.on((s) => opts.onStatus(s.current, s.reason));
    channel.subscribe((msg) => { if (opts.onMessage) opts.onMessage(msg.name, msg.data); });
    return {
      client, channel, clientId,
      publish: (name, data) => { try { channel.publish(name, data); } catch (e) {} },
      close: () => { try { client.close(); } catch (e) {} },
    };
  }

  window.LiveChannel = { connect, CHANNEL };
})();
