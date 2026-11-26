"use strict";
// Billboard dispatcher (user 2026-11-25 "터진글도 광고판으로 사용해").
// Called at the end of daily-ten-local-publisher.cjs. When a daily-ten story root has posted
// (and its reply is done), reply ONCE under one of our viral "billboard" posts with a quote of
// that new story, like @b4s7s3 does under his viral posts.
// Policy: daily-ten-policy.json.billboardPolicy
//   { enabled, handle, billboards: [statusUrl...], maxPerDay, minGapMinutes, minTargetAgeMinutes,
//     maxTargetAgeMinutes, genres: null | [genre...] }
// Ledger: .data/story-drafts/billboard/ledger.json. Record dirs: .data/story-drafts/billboard/<date>/<targetId>/
// An intent without a receipt is never retried automatically.
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const root = path.resolve(__dirname, "..");
const base = path.join(root, ".data/story-drafts");
const TOOL = "/Users/macmini/project/thread_dashboard/.data/story-drafts/daily-ten-tools/billboard-quote.cjs";
const read = f => JSON.parse(fs.readFileSync(f, "utf8"));
const kstDate = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const idOf = u => (String(u || "").match(/\/status\/(\d+)/) || [])[1];
const logFile = path.join(base, "billboard/dispatch.log");
const log = data => { fs.mkdirSync(path.dirname(logFile), { recursive: true }); fs.appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), ...data }) + "\n"); };

function main(now = Date.now()) {
  const policy = read(path.join(base, "daily-ten-policy.json")).billboardPolicy;
  if (!policy?.enabled) return { skipped: "disabled" };
  const ledgerFile = path.join(base, "billboard/ledger.json");
  const ledger = fs.existsSync(ledgerFile) ? read(ledgerFile) : { entries: [] };
  const today = kstDate(now);
  const todays = ledger.entries.filter(e => kstDate(Date.parse(e.at)) === today);
  if (todays.length >= (policy.maxPerDay ?? 5)) return { skipped: "daily_cap", count: todays.length };
  const last = ledger.entries.map(e => Date.parse(e.at)).sort((a, b) => b - a)[0];
  if (last && now - last < (policy.minGapMinutes ?? 120) * 60e3) return { skipped: "gap" };

  const billboardIds = new Set(policy.billboards.map(idOf));
  const done = new Set(ledger.entries.map(e => e.targetId));
  const lineup = read(path.join(base, "daily-ten/lineup.json")).items || [];
  const genreOf = new Map(lineup.map(i => [i.key, i.genre]));
  const history = read(path.join(root, "mirror-history.json"));
  const candidates = history.filter(r => {
    if (r.status !== "posted" || !String(r.canonicalUrl || "").startsWith("daily-ten:")) return false;
    const id = idOf(r.postUrl); if (!id || done.has(id) || billboardIds.has(id)) return false;
    const age = now - Date.parse(r.completedAt);
    if (!(age >= (policy.minTargetAgeMinutes ?? 10) * 60e3 && age <= (policy.maxTargetAgeMinutes ?? 180) * 60e3)) return false;
    if (policy.genres && !policy.genres.includes(genreOf.get(r.canonicalUrl))) return false;
    const dir = r.storyDir && path.join(root, r.storyDir);
    if (!dir || !fs.existsSync(path.join(dir, "reply-receipt.json"))) return false; // story reply must be done first
    if (fs.existsSync(path.join(base, "billboard", kstDate(Date.parse(r.completedAt)), id, "billboard-intent.json"))) return false;
    return true;
  }).sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  const target = candidates[0];
  if (!target) return { skipped: "no_target" };
  const uses = new Map(policy.billboards.map(u => [u, todays.filter(e => e.billboardUrl === u).length]));
  const billboard = [...uses.entries()].sort((a, b) => a[1] - b[1])[0][0];
  const targetId = idOf(target.postUrl);
  const recordDir = path.join(base, "billboard", kstDate(Date.parse(target.completedAt)), targetId);
  const result = spawnSync(process.execPath, [TOOL, root, policy.handle, billboard, target.postUrl, recordDir], { cwd: root, encoding: "utf8", timeout: 240000 });
  const receiptFile = path.join(recordDir, "billboard-receipt.json");
  if (result.status !== 0 || !fs.existsSync(receiptFile)) {
    log({ key: target.canonicalUrl, billboard, error: (result.stderr || "").slice(-600), stdout: (result.stdout || "").slice(-300) });
    return { error: true };
  }
  const receipt = read(receiptFile);
  ledger.entries.push({ at: receipt.verifiedAt, key: target.canonicalUrl, targetId, billboardUrl: billboard, replyUrl: receipt.url, quoteRendered: receipt.quoteRendered });
  fs.writeFileSync(ledgerFile + ".tmp", JSON.stringify(ledger, null, 2) + "\n"); fs.renameSync(ledgerFile + ".tmp", ledgerFile);
  log({ key: target.canonicalUrl, billboard, posted: receipt.url, quoteRendered: receipt.quoteRendered });
  return { posted: receipt.url };
}
module.exports = { main };
if (require.main === module) console.log(JSON.stringify(main()));
