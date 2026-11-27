"use strict";
// Local (launchd) publisher for daily-ten fiction. User instruction 2026-11-03:
// "창작글 게시할때 gemini, codex 역할 제외" — no AI review or agent at publish time.
// Publishes only the currently due slot when its lineup item is `planned`, through
// scripts/publish-daily-ten.cjs (which keeps the account/text/duplicate/timing gates).
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { slotAt } = require("../lib/daily-publishing");
const root = path.resolve(__dirname, "..");
const base = path.join(root, ".data/story-drafts");
const lineupFile = path.join(base, "daily-ten", "lineup.json");
const logFile = path.join(base, "daily-ten", "local-publisher.log");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const log = entry => fs.appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");

function main() {
  const policy = read(path.join(base, "daily-ten-policy.json"));
  if (!policy.enabled) return log({ skipped: "policy_disabled" });
  const due = slotAt(Date.now(), policy);
  if (!due) return log({ skipped: "no_due_slot" });
  const key = `daily-ten:${due.operatingDate}:${String(due.slotNumber).padStart(2, "0")}`;
  const item = read(lineupFile).items.find(entry => entry.key === key);
  if (!item || item.status !== "planned") return log({ key, skipped: `lineup_${item?.status || "missing"}` });
  const dir = path.resolve(root, item.storyDir);
  if (fs.existsSync(path.join(dir, "final-verification.json"))) return log({ key, skipped: "already_verified" });
  const result = spawnSync(process.execPath, [path.join(root, "scripts/publish-daily-ten.cjs"), "publish", dir], { cwd: root, encoding: "utf8", timeout: 600000 });
  if (result.status !== 0) return log({ key, failed: true, status: result.status, stderr: tail(result.stderr), stdout: tail(result.stdout) });
  markPosted(key, dir, {});
}
const tail = text => String(text || "").trim().split("\n").slice(-3).join("\n").slice(-800);
function markPosted(key, dir, extra) {
  const final = read(path.join(dir, "final-verification.json"));
  const rootReceipt = read(path.join(dir, "root-receipt.json"));
  const lineup = read(lineupFile);
  const entry = lineup.items.find(candidate => candidate.key === key);
  Object.assign(entry, { status: "posted", postUrl: final.postUrl, replyUrl: final.replyUrl, postedAt: rootReceipt.verifiedAt, threadCompletedAt: final.verifiedAt, updatedAt: new Date().toISOString(), publishedBy: "local_launchd", ...extra });
  lineup.updatedAt = entry.updatedAt;
  const temporary = `${lineupFile}.local-publisher.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(lineup, null, 2) + "\n");
  fs.renameSync(temporary, lineupFile);
  log({ key, posted: true, postUrl: final.postUrl, replyUrl: final.replyUrl, ...extra });
}

// Reply recovery (2026-11-21, user "두개다 고쳐"): a root that posted but whose ending reply failed
// used to stay replyless once the slot passed. Retry it through `publish-daily-ten.cjs complete`
// (never posts a root) when: root receipt exists, no final verification, no unconfirmed reply
// intent, the slot is 45 min–12 h old, and fewer than 3 recovery attempts were made. One per run.
const recoveryFile = path.join(base, "daily-ten", "reply-recovery.json");
const MAX_RECOVERY_ATTEMPTS = 3, RECOVERY_WINDOW_MS = 12 * 3600000;
function recoverIncompleteReplies(dueKey) {
  const state = fs.existsSync(recoveryFile) ? read(recoveryFile) : {};
  const now = Date.now();
  for (const item of read(lineupFile).items) {
    if (item.status !== "planned" || item.key === dueKey || !item.storyDir || !item.scheduledAt) continue;
    const age = now - Date.parse(item.scheduledAt);
    if (!(age > 45 * 60000 && age < RECOVERY_WINDOW_MS)) continue;
    const dir = path.resolve(root, item.storyDir);
    if (!fs.existsSync(path.join(dir, "root-receipt.json")) || fs.existsSync(path.join(dir, "final-verification.json"))) continue;
    const record = state[item.key] || { attempts: 0 };
    if (fs.existsSync(path.join(dir, "reply-repair-submit-intent.json")) && !fs.existsSync(path.join(dir, "reply-receipt.json"))) {
      if (!record.blocked) { state[item.key] = { ...record, blocked: "unconfirmed_reply_intent", blockedAt: new Date().toISOString() }; fs.writeFileSync(recoveryFile, JSON.stringify(state, null, 2) + "\n"); log({ key: item.key, recovery: "blocked", reason: "unconfirmed_reply_intent" }); }
      continue;
    }
    if (record.attempts >= MAX_RECOVERY_ATTEMPTS) continue;
    state[item.key] = { attempts: record.attempts + 1, lastAt: new Date().toISOString() };
    fs.writeFileSync(recoveryFile, JSON.stringify(state, null, 2) + "\n");
    const result = spawnSync(process.execPath, [path.join(root, "scripts/publish-daily-ten.cjs"), "complete", dir], { cwd: root, encoding: "utf8", timeout: 600000 });
    if (result.status !== 0) { log({ key: item.key, recovery: "failed", attempt: record.attempts + 1, status: result.status, stderr: tail(result.stderr), stdout: tail(result.stdout) }); return; }
    markPosted(item.key, dir, { replyRecoveredBy: "local_launchd_reply_recovery", replyRecoveryAttempt: record.attempts + 1 });
    return;
  }
}
(async () => {
  // Legacy image-carousel stories (11:30/16:30/21:30) publish headless first.
  try { await require("./legacy-image-headless.cjs").main(); } catch (error) { log({ legacyError: error.message }); }
  try { main(); } catch (error) { log({ error: error.message }); process.exitCode = 1; }
  try {
    const policy = read(path.join(base, "daily-ten-policy.json"));
    const due = policy.enabled ? slotAt(Date.now(), policy) : null;
    if (policy.enabled) recoverIncompleteReplies(due ? `daily-ten:${due.operatingDate}:${String(due.slotNumber).padStart(2, "0")}` : null);
  } catch (error) { log({ recoveryError: error.message }); }
  // Pre-written scheduled info posts (근황글, user 2026-11-21) run after the daily-ten slot,
  // so both never hold the 9444 story browser at once.
  try { require("./info-post-scheduled.cjs").main(); } catch (error) { log({ infoPostError: error.message }); }
  // Billboard quotes under our viral posts (user 2026-11-25 "터진글도 광고판으로 사용해"); runs last so it never holds the story browser during a slot.
  try { await require("./billboard-dispatch.cjs").run(); } catch (error) { log({ billboardError: error.message }); }
})();
