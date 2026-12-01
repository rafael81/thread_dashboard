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
// The "2nd post" of a story = its first self-reply (reply_01), where the chain links are placed.
function storyFilesDone(r) {
  const dir = r.storyDir && path.join(root, r.storyDir);
  if (!dir || !fs.existsSync(dir)) return null;
  const replies = fs.readdirSync(dir).filter(f => /^reply_\d{2}\.txt$/.test(f)).length;
  const receipts = fs.readdirSync(dir).filter(f => f === "reply-receipt.json" || /^reply-receipt-\d{2}\.json$/.test(f)).length;
  return { dir, replies, receipts };
}
function secondPostUrl(r) {
  if (Array.isArray(r.replyUrls) && r.replyUrls[0]) return r.replyUrls[0];
  const f = storyFilesDone(r);
  if (!f || !fs.existsSync(path.join(f.dir, "reply-receipt.json"))) return null;
  try { return read(path.join(f.dir, "reply-receipt.json")).url || null; } catch { return null; }
}
// X snowflake id -> creation time (ms). Used to age billboards out without another fetch.
const createdMs = id => { try { return Number((BigInt(id) >> 22n) + 1288834974657n); } catch { return 0; } };
// 2026-11-27 user "72시간 지난 광고판은 빼도록 고쳐줘 … 과즙루피 계정도 동일하게": a billboard must itself be
// at most lookbackHours (72h) old; older ones are dropped even if they still have the most views.
const lookbackMs = policy => (policy?.autoBillboards?.lookbackHours ?? 72) * 3600e3;
const freshBillboards = (policy, now) => (policy.billboards || []).filter(u => now - createdMs(idOf(u)) <= lookbackMs(policy));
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
  const ids = new Set();
  for (const r of history) {
    const id = idOf(r.postUrl);
    if (!id || r.status !== "posted" || !String(r.postUrl).toLowerCase().includes(`/${handle}/status/`)) continue;
    if (!secondPostUrl(r)) continue; // 2026-11-27 chain mode: a hit must have a 2nd post (first self-reply)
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
  const ranked = [...ids].filter(id => now - createdMs(id) <= lookbackMs(policy))
    .filter(id => state.views[id] && state.views[id].views >= (auto.minViews ?? 0))
    .sort((a, b) => state.views[b].views - state.views[a].views).slice(0, auto.maxBillboards ?? 5);
  state.checkedAt = new Date(now).toISOString(); state.checked = list.length; state.failed = failed;
  fs.mkdirSync(path.dirname(autoStateFile), { recursive: true });
  fs.writeFileSync(autoStateFile + ".tmp", JSON.stringify(state, null, 2) + "\n"); fs.renameSync(autoStateFile + ".tmp", autoStateFile);
  // Fetch failures with an empty ranking keep the still-fresh previous billboards; aged-out ones are always removed.
  const next = ranked.length || !failed ? ranked.map(id => `https://x.com/${policy.handle}/status/${id}`) : freshBillboards(policy, now);
  const before = policy.billboards;
  if (next.join() === before.join()) return { unchanged: true, checked: list.length, failed };
  const latest = read(policyFile); // re-read right before writing
  latest.billboardPolicy = { ...latest.billboardPolicy, billboards: next, billboardsUpdatedAt: new Date(now).toISOString(),
    billboardsChosenBy: `auto: top ${auto.maxBillboards ?? 5} by fxtwitter views (own roots posted in the last ${auto.lookbackHours ?? 72}h only)` };
  fs.writeFileSync(policyFile + ".tmp", JSON.stringify(latest, null, 2) + "\n"); fs.renameSync(policyFile + ".tmp", policyFile);
  const added = next.filter(u => !before.includes(u)), removed = before.filter(u => !next.includes(u));
  log({ autoBillboards: next.map(u => ({ url: u, views: state.views[idOf(u)]?.views })), added, removed, checked: list.length, failed });
  return { updated: true, added, removed };
}

async function run(now = Date.now()) {
  try { await refreshBillboards(now); } catch (error) { log({ autoBillboardError: error.message }); }
  return main(Date.now());
}

// 2026-11-27 user "두 계정 모두 그 방식으로 바꿔줘" (@b4s7s3 chain, replaces the root-level billboard quotes):
// when a new daily-ten story has finished its whole reply chain, post exactly TWO link-only replies (X renders a
// quote card), both under a story's 2nd post (its first self-reply), never under a root:
//   chain: under the 2nd post of the story posted right before it (reader finishes A -> sees B)
//   hit:   under the 2nd post of the most-viewed story of the last 72h (policy.billboards, first one that is not
//          the new story or the chain parent)
// Community/info posts are not stories and are not linked. Ledger entries carry kind chain|hit; targets quoted
// under the old root-level scheme are not quoted again. Every due target is handled per run.
function main(now = Date.now()) {
  const policy = read(policyFile).billboardPolicy;
  if (!policy?.enabled) return { skipped: "disabled" };
  const ledgerFile = path.join(base, "billboard/ledger.json");
  const ledger = fs.existsSync(ledgerFile) ? read(ledgerFile) : { entries: [] };
  const handlePath = `/${String(policy.handle).toLowerCase()}/status/`;
  const history = read(path.join(root, "mirror-history.json"));
  const lineup = read(path.join(base, "daily-ten/lineup.json")).items || [];
  const genreOf = new Map(lineup.map(i => [i.key, i.genre]));
  const stories = history.filter(r => r.status === "posted" && String(r.canonicalUrl || "").startsWith("daily-ten:")
    && String(r.postUrl || "").toLowerCase().includes(handlePath) && idOf(r.postUrl))
    .sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
  const finished = r => { const f = storyFilesDone(r); return Boolean(f && f.replies > 0 && f.receipts >= f.replies && secondPostUrl(r)); };
  const legacyDone = new Set(ledger.entries.filter(e => !e.kind).map(e => e.targetId));
  const doneKind = new Set(ledger.entries.filter(e => e.kind).map(e => `${e.targetId}:${e.kind}`));
  const byId = new Map(stories.map(r => [idOf(r.postUrl), r]));
  const results = [];
  for (const target of stories) {
    const targetId = idOf(target.postUrl);
    const age = now - Date.parse(target.completedAt);
    if (!(age >= (policy.minTargetAgeMinutes ?? 10) * 60e3 && age <= (policy.maxTargetAgeMinutes ?? 180) * 60e3)) continue;
    if (legacyDone.has(targetId) || !finished(target)) continue;
    if (policy.genres && !policy.genres.includes(genreOf.get(target.canonicalUrl))) continue;
    const prev = stories.filter(r => Date.parse(r.completedAt) < Date.parse(target.completedAt) && finished(r)).pop();
    const hitStory = (policy.billboards || []).map(u => byId.get(idOf(u)) || history.find(r => idOf(r.postUrl) === idOf(u)))
      .filter(r => r && secondPostUrl(r) && now - createdMs(idOf(r.postUrl)) <= lookbackMs(policy))
      .find(r => idOf(r.postUrl) !== targetId && r !== prev);
    const plan = [["chain", prev], ["hit", hitStory]];
    for (const [kind, parentStory] of plan) {
      if (!parentStory || doneKind.has(`${targetId}:${kind}`)) continue;
      const parentUrl = secondPostUrl(parentStory);
      const recordDir = path.join(base, "billboard", kstDate(Date.parse(target.completedAt)), targetId, kind);
      if (fs.existsSync(path.join(recordDir, "billboard-intent.json"))) continue; // unconfirmed: reconcile on X first
      if (process.env.BILLBOARD_DRY_RUN) { results.push({ dry: true, key: target.canonicalUrl, kind, parentStory: parentStory.canonicalUrl, parent: parentUrl, target: target.postUrl }); continue; }
      const result = spawnSync(process.execPath, [TOOL, root, policy.handle, parentUrl, target.postUrl, recordDir], { cwd: root, encoding: "utf8", timeout: 240000 });
      const receiptFile = path.join(recordDir, "billboard-receipt.json");
      if (result.status !== 0 || !fs.existsSync(receiptFile)) {
        log({ key: target.canonicalUrl, kind, parent: parentUrl, error: (result.stderr || "").slice(-600), stdout: (result.stdout || "").slice(-300) });
        results.push({ key: target.canonicalUrl, kind, error: true });
        continue;
      }
      const receipt = read(receiptFile);
      ledger.entries.push({ at: receipt.verifiedAt, key: target.canonicalUrl, targetId, kind, parentStory: parentStory.canonicalUrl, billboardUrl: parentUrl, replyUrl: receipt.url, quoteRendered: receipt.quoteRendered });
      doneKind.add(`${targetId}:${kind}`);
      fs.writeFileSync(ledgerFile + ".tmp", JSON.stringify(ledger, null, 2) + "\n"); fs.renameSync(ledgerFile + ".tmp", ledgerFile);
      log({ key: target.canonicalUrl, kind, parentStory: parentStory.canonicalUrl, parent: parentUrl, posted: receipt.url, quoteRendered: receipt.quoteRendered });
      results.push({ key: target.canonicalUrl, kind, posted: receipt.url });
    }
  }
  return results.length ? { results } : { skipped: "no_target" };
}
module.exports = { main, run, refreshBillboards };
if (require.main === module) {
  const fn = process.argv.includes("--refresh-only") ? refreshBillboards : run;
  fn().then(r => console.log(JSON.stringify(r)));
}
