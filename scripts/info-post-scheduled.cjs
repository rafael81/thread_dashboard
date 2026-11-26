"use strict";
// Timed publisher for pre-written info posts (user 2026-11-21: "나카타 글 terafabXai에 올려
// 다음주 일요일까지 게시글들 편성해. 근황글은 하루에 3개"). Called by
// scripts/daily-ten-local-publisher.cjs (launchd :01/:20/:31/:50) after the daily-ten slot.
// Publishes at most one due post per run: source.json must have autoPublish=true,
// status "scheduled", a passed factCheck matching the exact post.txt hash, and a scheduledAt
// that started no more than 45 minutes ago (missed posts are not burst-posted). Posting goes
// through info-posts/publish-info-root.cjs (headless 9444, @terafabXai check, receipt/intent
// files, mirror-history record); an intent without a receipt is never resent.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const base = path.join(root, ".data/story-drafts/info-posts");
const logFile = path.join(base, "scheduled-publisher.log");
const LATE_MS = 45 * 60000;
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const log = entry => fs.appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
const sha = text => crypto.createHash("sha256").update(text).digest("hex");

function dueRows(now = Date.now()) {
  const rows = [];
  for (const name of fs.readdirSync(base)) {
    const dir = path.join(base, name), file = path.join(dir, "source.json");
    if (!fs.existsSync(file)) continue;
    let source;
    try { source = read(file); } catch { continue; }
    if (source.autoPublish !== true || source.status !== "scheduled") continue;
    const at = Date.parse(source.scheduledAt);
    if (!Number.isFinite(at) || now < at) continue;
    rows.push({ dir, source, at, late: now - at > LATE_MS });
  }
  return rows.sort((a, b) => a.at - b.at);
}

function main(now = Date.now()) {
  if (!fs.existsSync(base)) return;
  const rows = dueRows(now);
  for (const row of rows.filter(r => r.late)) {
    const file = path.join(row.dir, "source.json"), source = read(file);
    Object.assign(source, { status: "missed", missedAt: new Date(now).toISOString() });
    fs.writeFileSync(file, JSON.stringify(source, null, 1) + "\n");
    log({ key: source.key, skipped: "missed_over_45min" });
  }
  const row = rows.find(r => !r.late);
  if (!row) return;
  const { dir, source } = row;
  const post = fs.readFileSync(path.join(dir, "post.txt"), "utf8").trim();
  if (fs.existsSync(path.join(dir, "root-receipt.json"))) return log({ key: source.key, skipped: "already_posted" });
  if (fs.existsSync(path.join(dir, "root-submit-intent.json"))) return log({ key: source.key, skipped: "unconfirmed_intent_reconcile_first" });
  if (!source.factCheck?.passed || source.factCheck.postSha256 !== sha(post) || source.postSha256 !== sha(post)) {
    return log({ key: source.key, skipped: "fact_check_missing_or_text_changed" });
  }
  const history = read(path.join(root, "mirror-history.json"));
  if (history.some(item => item.canonicalUrl === source.key || item.textSha256 === sha(post))) {
    return log({ key: source.key, skipped: "duplicate_in_history" });
  }
  const result = spawnSync(process.execPath, [path.join(base, "publish-info-root.cjs"), dir], { cwd: root, encoding: "utf8", timeout: 300000 });
  const tail = text => String(text || "").trim().split("\n").slice(-3).join("\n").slice(-600);
  if (result.status !== 0 || !fs.existsSync(path.join(dir, "root-receipt.json"))) {
    return log({ key: source.key, failed: true, status: result.status, stderr: tail(result.stderr), stdout: tail(result.stdout) });
  }
  const receipt = read(path.join(dir, "root-receipt.json"));
  const latest = read(path.join(dir, "source.json"));
  Object.assign(latest, { status: "posted", posted: true, postUrl: receipt.url, postedAt: receipt.verifiedAt, publishedBy: "local_launchd" });
  fs.writeFileSync(path.join(dir, "source.json"), JSON.stringify(latest, null, 1) + "\n");
  log({ key: source.key, posted: true, postUrl: receipt.url });
}

if (require.main === module) {
  try { main(); } catch (error) { log({ error: error.message }); process.exitCode = 1; }
}
module.exports = { main, dueRows };
