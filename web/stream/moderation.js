/* moderation.js — username screening for the overlay. Browser port of
 * lib/profanity.js (same list/logic the public-lobby name filter uses) plus a
 * hot-reloadable runtime blocklist for banning a specific troll mid-stream.
 *
 * The overlay only ever renders matched player names + usernames, so screening
 * usernames is the main safety surface: a clean guess from @slur_name would
 * otherwise print a slur on the broadcast. Blocked → shown as "[hidden]", but the
 * guess still counts. window.StreamModeration.
 *
 * This is a speed bump, not a wall (same stance as lib/profanity.js). Extend the
 * list rather than reaching for a dependency. Homoglyph slurs aren't fully caught.
 */
(function () {
  "use strict";

  const LEET = {
    "0": "o", "1": "i", "!": "i", "|": "i", "3": "e", "4": "a", "@": "a",
    "5": "s", "$": "s", "7": "t", "+": "t", "8": "b", "9": "g", "2": "z",
  };

  function normalizeName(raw) {
    let s = String(raw || "").toLowerCase();
    s = s.replace(/[0-9!|@$+]/g, (c) => LEET[c] || c);
    s = s.normalize("NFD").replace(/[̀-ͯ]/g, ""); // strip accents
    s = s.replace(/[^a-z]/g, "");                            // drop spaces/punct/zero-width
    s = s.replace(/(.)\1{2,}/g, "$1$1");                     // fuuuuck -> fuuck
    return s;
  }
  function flatten(s) { return s.replace(/(.)\1+/g, "$1"); }

  const BLOCKED = [
    "anal", "anus", "arsehole", "asshole", "bastard", "bitch", "blowjob",
    "boner", "boob", "bollock", "buttplug", "chink", "clit", "cock", "coon",
    "cunt", "dick", "dildo", "dyke", "ejacul", "fag", "fellat", "felch",
    "fuck", "gook", "handjob", "hitler", "incest", "jerkoff", "jizz", "kike",
    "kunt", "labia", "molest", "motherfuck", "nazi", "negro", "nigg", "nonce",
    "paedo", "pedo", "penis", "piss", "porn", "prick", "pube", "pussy",
    "queer", "rape", "rapist", "retard", "rimjob", "scrotum", "semen", "sex",
    "shit", "slut", "spastic", "sperm", "spic", "testicle", "titties", "tits",
    "tranny", "twat", "vagina", "wank", "whore", "wetback",
  ];
  const FALSE_POSITIVES = [
    "essex", "sussex", "middlesex", "sexton", "scunthorpe", "cockburn",
    "hancock", "peacock", "shitake", "analysis", "analyst", "analog",
    "assassin", "class", "grass", "pass", "bass", "cocktail", "dickens",
    "titan", "titus", "constitution", "penistone", "therapist", "grape",
    "grapes", "sextet", "cocker", "titles",
  ];
  const FLATTENABLE = BLOCKED.filter((w) => !/(.)\1/.test(w));
  const FLAT_FALSE_POSITIVES = FALSE_POSITIVES.map(flatten);

  function scrub(s, list) {
    let out = s;
    for (const safe of list) out = out.split(safe).join("");
    return out;
  }
  function isBlocked(raw) {
    const n = normalizeName(raw);
    if (!n) return false;
    if (BLOCKED.some((bad) => scrub(n, FALSE_POSITIVES).includes(bad))) return true;
    const hard = scrub(flatten(n), FLAT_FALSE_POSITIVES);
    return FLATTENABLE.some((bad) => hard.includes(bad));
  }

  // Runtime blocklist: exact (lowercased) handles for banning a specific user.
  const runtimeBlock = new Set();
  const key = (u) => String(u || "").trim().toLowerCase();
  function blockUser(u) { const k = key(u); if (k) runtimeBlock.add(k); }
  function unblockUser(u) { runtimeBlock.delete(key(u)); }
  function listBlocked() { return [...runtimeBlock]; }

  function isBlockedUser(username) {
    if (!username) return false;
    return runtimeBlock.has(key(username)) || isBlocked(username);
  }
  function maskUser(username) { return isBlockedUser(username) ? "[hidden]" : username; }

  window.StreamModeration = {
    isBlocked, isBlockedUser, maskUser, blockUser, unblockUser, listBlocked, normalizeName, BLOCKED,
  };
})();
