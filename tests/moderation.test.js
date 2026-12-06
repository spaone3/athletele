/* Node test for the overlay's username screening. vm-loads the real browser
 * module. Run:  node tests/moderation.test.js
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "web", "stream", "moderation.js"), "utf8"), ctx, { filename: "moderation.js" });
const SM = ctx.window.StreamModeration;

const cases = [
  // clean usernames must pass
  ["gridiron_gary", false], ["couch_gm", false], ["coolfan88", false], ["the_12th_man", false],
  ["boomer_sooner", false], ["cheesehead99", false],
  // profanity / leetspeak / stretched must be blocked
  ["f4ggot", true], ["n1gga_lover", true], ["bigdick69", true], ["fuuuuck_you", true],
  ["sh!thead", true], ["c u n t", true], ["wh0re", true],
  // false positives must be PROTECTED (not blocked)
  ["scunthorpe_united", false], ["analyst_andy", false], ["hancock", false],
  ["assassin_main", false], ["dickens_fan", false], ["grasslands", false],
];

let fails = 0;
for (const [name, want] of cases) {
  const got = SM.isBlockedUser(name);
  if (got !== want) { fails++; console.log(`  FAIL "${name}" want blocked=${want} got=${got}`); }
}

// runtime blocklist
SM.blockUser("SpamBot42");
const rt1 = SM.isBlockedUser("spambot42") === true;
const rt2 = SM.maskUser("SpamBot42") === "[hidden]";
if (!rt1 || !rt2) { fails++; console.log(`  FAIL runtime block: exact=${rt1} mask=${rt2}`); }
SM.unblockUser("SpamBot42");
if (SM.isBlockedUser("SpamBot42")) { fails++; console.log("  FAIL runtime unblock"); }
// mask passthrough
if (SM.maskUser("gridiron_gary") !== "gridiron_gary") { fails++; console.log("  FAIL clean mask passthrough"); }

console.log(`\nmoderation: ${cases.length + 3 - fails}/${cases.length + 3} passed`);
process.exit(fails ? 1 : 0);
