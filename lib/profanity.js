// Name filter for the PUBLIC lobby directory.
//
// Public lobbies show the host's chosen display name to strangers, which is the
// one place on the site where user-entered text reaches an audience. This is a
// deliberately modest defence: it stops casual abuse from being broadcast, and
// it will not stop someone determined. It runs server-side so the check can't be
// skipped by editing the client.
//
// Names are only filtered on registering a public lobby. Private lobbies and
// in-lobby display are untouched — you already chose who you're playing with.

// Common evasions folded back to plain letters before matching, so "f4wk" and
// "f@wk" and "fffawk" all collapse to the same thing.
const LEET = {
  "0": "o", "1": "i", "!": "i", "|": "i", "3": "e", "4": "a", "@": "a",
  "5": "s", "$": "s", "7": "t", "+": "t", "8": "b", "9": "g", "2": "z",
};

function normalizeName(raw) {
  let s = String(raw || "").toLowerCase();
  s = s.replace(/[0-9!|@$+]/g, (c) => LEET[c] || c);
  s = s.normalize("NFD").replace(/[̀-ͯ]/g, ""); // strip accents
  s = s.replace(/[^a-z]/g, "");                            // drop spaces/punctuation
  s = s.replace(/(.)\1{2,}/g, "$1$1");                     // fuuuuck -> fuuck
  return s;
}

// Fully flattened: every run of a letter becomes one. "fuuuuuck" -> "fuck".
// Only safe to match against blocklist entries that contain no doubled letters
// — flattening "boob" would give "bob", which is somebody's name.
function flatten(s) {
  return s.replace(/(.)\1+/g, "$1");
}

// Matched as substrings against the normalised name. Kept short and blunt on
// purpose; extend as needed rather than reaching for a giant dependency.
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

// A few short entries above would otherwise fire inside innocent words, so they
// only count when they aren't sitting in the middle of a longer real word.
const FALSE_POSITIVES = [
  "essex", "sussex", "middlesex", "sexton", "scunthorpe", "cockburn",
  "hancock", "peacock", "shitake", "analysis", "analyst", "analog",
  "assassin", "class", "grass", "pass", "bass", "cocktail", "dickens",
  "titan", "titus", "constitution", "penistone", "therapist", "grape",
  "grapes", "sextet", "cocker", "titles",
];

// Entries with no doubled letter can also be matched against a fully flattened
// name, which is what catches "fuuuuuck" without making "Bob" look like "boob".
const FLATTENABLE = BLOCKED.filter((w) => !/(.)\1/.test(w));
// The exclusions have to be flattened alongside the name, or "essex" becomes
// "esex" and stops matching the exclusion that exists to protect it.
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

module.exports = { isBlocked, normalizeName, BLOCKED, FALSE_POSITIVES };
