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

// Auto billboards (user 2026-11-26 "새로 뜬글을 목록에 자동으로 넣어서 광고판으로 써"): at most once per
// `refreshMinutes`, read fxtwitter views for our own roots from the last `lookbackHours` plus the current
// billboards, and keep the top `maxBillboards` with at least `minViews` as policy.billboards.
// Fetch failures keep the previous views; an empty result never clears the list.
const policyFile = path.join(base, "daily-ten-policy.json");
const autoStateFile = path.join(base, "billboard/auto-state.json");
async function fetchViews(id) {
  const res = await fetch(`https://api.fxtwitter.com/status/${id}`, { signal: AbortSignal.timeout(8000), headers: { "user-agent": "story-billboard/1.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const tweet = (await res.json()).tweet;
  if (!tweet || !Number.isFinite(Number(tweet.views))) throw new Error("no views");
  return { views: Number(tweet.views), likes: Number(tweet.likes || 0), handle: tweet.author?.screen_name };
}
async function refreshBillboards(now = Date.now()) {
  const policy = read(policyFile).billboardPolicy;
  const auto = policy?.autoBillboards;
  if (!policy?.enabled || !auto?.enabled) return { skipped: "auto_disabled" };
  const state = fs.existsSync(autoStateFile) ? read(autoStateFile) : { views: {} };
  if (state.checkedAt && now - Date.parse(state.checkedAt) < (auto.refreshMinutes ?? 60) * 60e3) return { skipped: "fresh" };
  const handle = String(policy.handle).toLowerCase();
  const history = read(path.join(root, "mirror-history.json"));
  const ids = new Set(policy.billboards.map(idOf).filter(Boolean));
  for (const r of history) {
    const id = idOf(r.postUrl);
    if (!id || r.status !== "posted" || !String(r.postUrl).toLowerCase().includes(`/${handle}/status/`)) continue;
    if (now - Date.parse(r.completedAt || r.postedAt || 0) <= (auto.lookbackHours ?? 72) * 3600e3) ids.add(id);
  }
  const list = [...ids]; let failed = 0;
  for (let i = 0; i < list.length; i += 6) {
    await Promise.all(list.slice(i, i + 6).map(async id => {
      try {
        const m = await fetchViews(id);
        if (String(m.handle).toLowerCase() !== handle) return;
        state.views[id] = { ...m, checkedAt: new Date(now).toISOString() };
      } catch { failed++; }
    }));
  }
  const maxAge = Math.max(auto.lookbackHours ?? 72, 24 * 30) * 3600e3; // forget stale non-billboard rows
  for (const [id, v] of Object.entries(state.views)) if (!ids.has(id) && now - Date.parse(v.checkedAt) > maxAge) delete state.views[id];
  const ranked = [...ids].filter(id => (state.views[id]?.views ?? 0) >= (auto.minViews ?? 300000))
    .sort((a, b) => state.views[b].views - state.views[a].views).slice(0, auto.maxBillboards ?? 5);
  state.checkedAt = new Date(now).toISOString(); state.checked = list.length; state.failed = failed;
  fs.mkdirSync(path.dirname(autoStateFile), { recursive: true });
  fs.writeFileSync(autoStateFile + ".tmp", JSON.stringify(state, null, 2) + "\n"); fs.renameSync(autoStateFile + ".tmp", autoStateFile);
  if (!ranked.length) return { skipped: "no_ranked", checked: list.length, failed };
  const next = ranked.map(id => `https://x.com/${policy.handle}/status/${id}`);
  const before = policy.billboards;
  if (next.join() === before.join()) return { unchanged: true, checked: list.length, failed };
  const latest = read(policyFile); // re-read right before writing
  latest.billboardPolicy = { ...latest.billboardPolicy, billboards: next, billboardsUpdatedAt: new Date(now).toISOString(),
    billboardsChosenBy: `auto: top ${auto.maxBillboards ?? 5} by fxtwitter views >= ${auto.minViews ?? 300000} (own roots last ${auto.lookbackHours ?? 72}h + previous billboards)` };
  fs.writeFileSync(policyFile + ".tmp", JSON.stringify(latest, null, 2) + "\n"); fs.renameSync(policyFile + ".tmp", policyFile);
  const added = next.filter(u => !before.includes(u)), removed = before.filter(u => !next.includes(u));
  log({ autoBillboards: next.map(u => ({ url: u, views: state.views[idOf(u)]?.views })), added, removed, checked: list.length, failed });
  return { updated: true, added, removed };
}

async function run(now = Date.now()) {
  try { await refreshBillboards(now); } catch (error) { log({ autoBillboardError: error.message }); }
  return main(Date.now());
}

function main(now = Date.now()) {
  const policy = read(policyFile).billboardPolicy;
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
module.exports = { main, run, refreshBillboards };
if (require.main === module) {
  const fn = process.argv.includes("--refresh-only") ? refreshBillboards : run;
  fn().then(r => console.log(JSON.stringify(r)));
}
