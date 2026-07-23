// Shared helpers for head-to-head "Play a Friend" lobbies. Lives outside /api
// so Vercel never treats it as a route; it's bundled into each function via the
// relative import (same pattern as lib/redis.js).
//
// Lobby codes are short enough to read aloud over voice chat. The alphabet
// drops the characters people mishear or mistype (0/O, 1/I/L), so 5 characters
// still leaves ~28.6M combinations — collisions are handled by retrying at
// creation time, not by making the code longer.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

function generateCode() {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

// Normalize + validate a user-supplied lobby code. Returns null if it isn't a
// well-formed code, so callers can 400 rather than minting a token for a
// wildcard or an injected channel name.
function parseCode(raw) {
  const code = String(raw || "").trim().toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

// Preview deployments share Redis and Ably with production. Without this,
// testing on a branch would publish lobbies into the live public directory and
// let a preview client wander into a real match. Everything below is namespaced
// per environment so preview traffic is invisible to production and vice versa.
function envTag() {
  const env = process.env.VERCEL_ENV || "development";
  return env === "production" ? "" : `:${env}`;
}

// One Ably channel per lobby. Every token is scoped to exactly one of these,
// so a leaked token can only touch the lobby it was issued for.
//
// Deliberately NOT env-namespaced: the client builds this same string on its own
// (it has no way to know VERCEL_ENV), so tagging it here would desync the two and
// Ably would deny the capability. A preview/production code collision is ~1 in
// 28M and would merely place two testers in one room — the *directory* is
// namespaced, so they'd never find each other's public lobbies anyway.
function channelName(code) {
  return `athletele:h2h:${code}`;
}

// Redis key holding the lobby snapshot (params, roster, scores, answer queue,
// round number). Written by the acting engine once per round so a refresh — or
// a host who closes their tab — can resume without replaying the match.
function lobbyKey(code) {
  return `athletele:h2h${envTag()}:${code}:state`;
}

// The public lobby directory (one hash for the whole list).
function directoryKey() {
  return `athletele:h2h${envTag()}:public`;
}

// Rolling counters for how the mode is actually being used.
function metricsKey(scope) {
  return `athletele:h2h${envTag()}:metrics:${scope}`;
}

// Client IDs come from the browser (localStorage) so a player keeps the same
// presence identity across reconnects. Nothing is authenticated here — this
// only rejects shapes that would be awkward in a channel/presence namespace.
const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

function parseClientId(raw) {
  const id = String(raw || "").trim();
  return CLIENT_ID_RE.test(id) ? id : null;
}

// Lobbies are ephemeral: long enough to survive a full match plus a rematch or
// two, short enough that abandoned lobbies clean themselves up.
const LOBBY_TTL_SECONDS = 60 * 60 * 4;

module.exports = {
  CODE_LENGTH,
  generateCode,
  parseCode,
  channelName,
  lobbyKey,
  directoryKey,
  metricsKey,
  envTag,
  parseClientId,
  LOBBY_TTL_SECONDS,
};
