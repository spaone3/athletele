/* fake-feed.js — OFFLINE test harness (Phase 1). Replays scripted comments into
 * the exact same seam the real TikTok bridge will use: window.StreamGame.onComment.
 * Nothing here talks to TikTok. Disable with ?feed=off.
 *
 * It is allowed to peek at the round's answer (via the onRoundStart hook) so it
 * can occasionally produce a CORRECT guess and exercise the solve/celebrate path.
 * The real feed will never do that — real viewers supply the guesses.
 */
(function () {
  "use strict";
  if (new URLSearchParams(location.search).get("feed") === "off") {
    console.log("[fake-feed] disabled (?feed=off)");
    return;
  }
  const G = window.StreamGame;

  const USERS = [
    "gridiron_gary", "tdmachine", "couch_gm", "pigskin_pete", "blitz_brenda",
    "hail_mary_hank", "fantasy_freak", "sunday_scaries", "redzone_rick", "audible_amy",
    "the_12th_man", "cheesehead99", "dubnation_dave", "gigem_grace", "boomer_sooner",
    "xX_sackmaster_Xx", "punt_god", "pylon_paula", "two_minute_drill", "gronk_spike",
  ];
  const NOISE = [
    "lol", "first", "🔥🔥🔥", "who is this", "🐐", "idk man", "too easy", "LETS GO",
    "hi from ohio", "run it back", "defense wins championships", "boooo", "W", "L",
    "he's a hall of famer", "no way", "🏈🏈", "throw it deep", "ez", "clueless chat",
  ];
  // Real players → recognised, shown as wrong guesses (keeps the feed alive).
  const WRONG_NAMES = [
    "Tom Brady", "Peyton Manning", "Aaron Rodgers", "Barry Sanders", "Jerry Rice",
    "Randy Moss", "Patrick Mahomes", "Josh Allen", "Derrick Henry", "Justin Jefferson",
    "Travis Kelce", "Saquon Barkley", "Odell Beckham", "Cam Newton", "Drew Brees",
  ];

  let timers = [];
  const clearTimers = () => { timers.forEach((t) => clearTimeout(t)); timers = []; };
  const rand = (a) => a[Math.floor(Math.random() * a.length)];
  const say = (username, text) => G.onComment({ username, text });

  function typo(s) {
    if (s.length < 5) return s;
    const i = 2 + Math.floor(Math.random() * (s.length - 3));
    return s.slice(0, i) + s.slice(i + 1); // drop a character
  }

  // The variants a "viewer" might type for the correct answer.
  function correctVariants(answer) {
    const name = answer.full_name;
    const out = [name, name.toLowerCase()];
    const parts = name.split(" ");
    if (parts.length > 1) out.push(parts[parts.length - 1]); // surname
    out.push(typo(name));
    const table = (window.STREAM_ALIASES || {}).nfl || {};
    for (const [k, v] of Object.entries(table)) if (v === name) out.push(k);
    return out;
  }

  G.setHook("onRoundStart", (answer) => {
    clearTimers();

    // Scatter noise + wrong-player guesses across the round.
    for (let t = 800; t < 58000; t += 1200 + Math.random() * 2600) {
      const at = t;
      timers.push(setTimeout(() => {
        if (Math.random() < 0.55) say(rand(USERS), rand(NOISE));
        else say(rand(USERS), rand(WRONG_NAMES));
      }, at));
    }

    // ~75% of rounds get solved by a correct guess at a random time.
    if (Math.random() < 0.75) {
      const when = 4000 + Math.random() * 42000;
      const variants = correctVariants(answer);
      timers.push(setTimeout(() => say(rand(USERS), rand(variants)), when));
    }
  });

  console.log("[fake-feed] armed — scripted comments will drive rounds");
})();
