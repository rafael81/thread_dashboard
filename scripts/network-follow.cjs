#!/usr/bin/env node
"use strict";
/**
 * Slow, steady follow worker for a second-account instance.
 *
 *   node scripts/network-follow.cjs build --registry <comment-language-accounts.json>
 *   node scripts/network-follow.cjs tick      (run every few minutes by launchd)
 *   node scripts/network-follow.cjs status
 *
 * Each due tick follows a batch (default 15, a few seconds apart), then waits an
 * hour; only inside active hours and under a daily cap. Any sign of an X follow limit pauses for 24h; a logged-out or wrong
 * account stops the worker. Uses the instance's headed Chrome (CHROME_PORT) in a
 * background tab and honours the server's Chrome lock file.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
loadEnv(path.join(ROOT, ".env"));
const WebSocket = require(path.join(ROOT, "node_modules", "ws"));

const HANDLE = String(process.env.X_HANDLE || "").replace(/^@/, "");
const CHROME_PORT = Number(process.env.CHROME_PORT || 9224);
const LOCK_PATH = process.env.TERAFABX_LOCK_PATH || path.join(os.tmpdir(), `terafabx-cdp${CHROME_PORT}.lock`);
const DIR = path.join(ROOT, ".data", "network-follow");
const STATE_PATH = path.join(DIR, "state.json");
const LOG_PATH = path.join(DIR, "follow.jsonl");
// User 2026-11-17: 15 per batch, one batch per hour (08-24 KST => max 240/day, under X's 400/day).
const BATCH_SIZE = Number(process.env.NETWORK_FOLLOW_BATCH || 15);
const BATCH_INTERVAL_MS = Number(process.env.NETWORK_FOLLOW_BATCH_INTERVAL_MIN || 60) * 60_000;
const IN_BATCH_GAP_MIN_MS = Number(process.env.NETWORK_FOLLOW_IN_BATCH_GAP_MIN_SEC || 6) * 1000;
const IN_BATCH_GAP_MAX_MS = Number(process.env.NETWORK_FOLLOW_IN_BATCH_GAP_MAX_SEC || 15) * 1000;
const DAILY_CAP = Number(process.env.NETWORK_FOLLOW_DAILY_CAP || 240);
const ACTIVE_START_HOUR = Number(process.env.NETWORK_FOLLOW_START_HOUR_KST || 8);
const ACTIVE_END_HOUR = Number(process.env.NETWORK_FOLLOW_END_HOUR_KST || 24);
const LIMIT_BACKOFF_MS = 24 * 3600_000;
const EXCLUDE = new Set(["terafabxai", HANDLE.toLowerCase()]);
const BAD_BIO = /광고|Promoted|성인|19금|야동|도박|카지노|토토|바카라|섹스|AV女優|アダルト|出会い|風俗|ギャンブル|カジノ|パパ活|副業で月|稼げる/i;

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
function kstParts(now = Date.now()) {
  const d = new Date(now + 9 * 3600_000);
  return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}
function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_PATH, "utf8")); } catch { return null; }
}
function writeState(state) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${STATE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, STATE_PATH);
}
function log(event) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(LOG_PATH, JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n");
}

function build(registryPath) {
  const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
  const rank = (a) => (a.language === "ja" ? 0 : a.language === "ko" ? 2 : 1);
  const rows = Object.values(registry.accounts || {})
    .filter((a) => a && a.handle && (a.following || a.follower) && !a.protected)
    .filter((a) => !EXCLUDE.has(String(a.handle).toLowerCase()))
    .filter((a) => !BAD_BIO.test(`${a.name || ""} ${a.bio || ""}`))
    .sort((a, b) => rank(a) - rank(b) || Number(Boolean(b.follower && b.following)) - Number(Boolean(a.follower && a.following)))
    .map((a) => ({ handle: a.handle, language: a.language || "unknown", following: Boolean(a.following), follower: Boolean(a.follower) }));
  const previous = readState();
  const done = new Set(Object.keys(previous?.done || {}));
  const state = {
    version: 1,
    account: HANDLE,
    source: "terafabXai following+followers",
    builtAt: new Date().toISOString(),
    queue: rows.filter((r) => !done.has(r.handle.toLowerCase())),
    done: previous?.done || {},
    daily: previous?.daily || {},
    nextAt: previous?.nextAt || null,
    pausedUntil: previous?.pausedUntil || null,
    stopped: previous?.stopped || null,
  };
  writeState(state);
  const by = (l) => state.queue.filter((r) => r.language === l).length;
  console.log(JSON.stringify({ queued: state.queue.length, ja: by("ja"), unknown: by("unknown"), ko: by("ko"), alreadyDone: done.size }));
}

function lockBusy() {
  try {
    const lock = JSON.parse(fs.readFileSync(LOCK_PATH, "utf8"));
    if (!lock.pid || lock.pid === process.pid) return false;
    process.kill(lock.pid, 0);
    return true;
  } catch { return false; }
}

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl, { perMessageDeflate: false });
  await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
  let id = 0; const pending = new Map();
  ws.on("message", (m) => { const d = JSON.parse(m); if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } });
  const send = (method, params = {}) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params })); });
  return { send, close: () => ws.close() };
}

const PAGE_PROBE = `(() => {
  const text = document.body?.innerText || "";
  const primary = document.querySelector('[data-testid="primaryColumn"]') || document;
  const me = document.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href') || null;
  const follow = primary.querySelector('[data-testid$="-follow"]');
  const unfollow = primary.querySelector('[data-testid$="-unfollow"]');
  const bio = primary.querySelector('[data-testid="UserDescription"]')?.innerText || "";
  const name = primary.querySelector('[data-testid="UserName"]')?.innerText || "";
  return {
    url: location.href, me,
    login: /\\/i\\/flow\\/login|\\/login/.test(location.pathname),
    missing: /This account doesn.t exist|계정이 존재하지 않습니다|アカウントは存在しません|Account suspended|계정이 정지|凍結/.test(text),
    locked: /Your account is (temporarily )?(locked|restricted)|계정이 (일시적으로 )?(잠|제한)|アカウントがロック/.test(text),
    // Only X's own toast/dialog text counts; bios can contain any words.
    limit: /unable to follow more|follow limit|rate limit|팔로우할 수 없|팔로우 한도|フォローできません|上限/i.test(
      [...document.querySelectorAll('[data-testid="toast"], [role="alert"], [role="alertdialog"], [data-testid="sheetDialog"]')].map((n) => n.innerText || "").join(" ")),
    protectedIcon: Boolean(primary.querySelector('[data-testid="icon-lock"], svg[aria-label="Protected account"], svg[aria-label="비공개 계정"]')),
    hasFollow: Boolean(follow), hasUnfollow: Boolean(unfollow),
    followLabel: follow ? (follow.getAttribute('aria-label') || follow.innerText || '') : '',
    bio: bio.slice(0, 200), name: name.slice(0, 80),
  };
})()`;

async function followOne(handle) {
  const version = await (await fetch(`http://127.0.0.1:${CHROME_PORT}/json/version`)).json();
  const browser = await cdp(version.webSocketDebuggerUrl);
  const created = await browser.send("Target.createTarget", { url: "about:blank", background: true });
  const targetId = created.result?.targetId;
  try {
    const tabs = await (await fetch(`http://127.0.0.1:${CHROME_PORT}/json/list`)).json();
    const tab = tabs.find((t) => t.id === targetId);
    const page = await cdp(tab.webSocketDebuggerUrl);
    const ev = async (expr) => (await page.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    await page.send("Page.enable");
    await page.send("Page.navigate", { url: `https://x.com/${handle}` });
    let probe = null;
    for (let i = 0; i < 12; i += 1) {
      await sleep(1000);
      probe = await ev(PAGE_PROBE);
      if (probe && (probe.hasFollow || probe.hasUnfollow || probe.missing || probe.login || probe.locked)) break;
    }
    if (!probe) return { result: "error", reason: "no_probe" };
    if (probe.login || !probe.me) return { result: "stop", reason: "logged_out", probe };
    if (probe.me.toLowerCase() !== `/${HANDLE.toLowerCase()}`) return { result: "stop", reason: `wrong_account ${probe.me}`, probe };
    if (probe.locked) return { result: "stop", reason: "account_locked", probe };
    if (probe.missing) return { result: "skip", reason: "missing_or_suspended" };
    if (probe.hasUnfollow) return { result: "skip", reason: "already_following" };
    if (probe.protectedIcon) return { result: "skip", reason: "protected" };
    if (BAD_BIO.test(`${probe.name} ${probe.bio}`)) return { result: "skip", reason: "bad_bio" };
    if (!probe.hasFollow) return { result: "skip", reason: "no_follow_button" };
    await ev(`(() => { const b = (document.querySelector('[data-testid="primaryColumn"]') || document).querySelector('[data-testid$="-follow"]'); b.scrollIntoView({block:"center"}); b.click(); return true; })()`);
    // The button can take several seconds to flip to "Following"; poll before judging.
    let after = null;
    for (let i = 0; i < 10; i += 1) {
      await sleep(1000);
      after = await ev(PAGE_PROBE);
      if (after?.limit) return { result: "limit", reason: "follow_limit_message", probe: after };
      if (after?.hasUnfollow) return { result: "followed" };
    }
    await page.send("Page.reload", {});
    await sleep(6000);
    after = await ev(PAGE_PROBE);
    if (after?.hasUnfollow) return { result: "followed" };
    return { result: "limit", reason: "follow_not_confirmed", probe: after };
  } finally {
    await browser.send("Target.closeTarget", { targetId }).catch(() => {});
    browser.close();
  }
}

async function tick() {
  const state = readState();
  if (!state) return console.log("no state; run build first");
  const now = Date.now();
  const { date, hour } = kstParts(now);
  const today = state.daily[date] || 0;
  const why =
    state.stopped ? `stopped: ${state.stopped}` :
    state.pausedUntil && Date.parse(state.pausedUntil) > now ? `paused until ${state.pausedUntil}` :
    hour < ACTIVE_START_HOUR || hour >= ACTIVE_END_HOUR ? `outside active hours (${hour}h KST)` :
    today >= DAILY_CAP ? `daily cap ${today}/${DAILY_CAP}` :
    state.nextAt && Date.parse(state.nextAt) > now ? `next at ${state.nextAt}` :
    !state.queue.length ? "queue empty" :
    lockBusy() ? "chrome lock busy" : null;
  if (why) return console.log(why);
  try { await fetch(`http://127.0.0.1:${CHROME_PORT}/json/version`, { signal: AbortSignal.timeout(3000) }); }
  catch { return console.log(`chrome ${CHROME_PORT} not reachable`); }

  fs.writeFileSync(LOCK_PATH, JSON.stringify({ at: new Date().toISOString(), pid: process.pid, action: "network_follow" }, null, 2));
  let followedThisBatch = 0;
  let halt = null;
  try {
    for (let attempts = 0; attempts < BATCH_SIZE * 3 && followedThisBatch < BATCH_SIZE && !halt; attempts += 1) {
      const fresh = readState() || state;
      if (!fresh.queue.length) { halt = "queue_empty"; break; }
      if ((fresh.daily[date] || 0) >= DAILY_CAP) { halt = "daily_cap"; break; }
      const row = fresh.queue[0];
      let outcome;
      try { outcome = await followOne(row.handle); }
      catch (error) { outcome = { result: "error", reason: error.message }; }
      const key = row.handle.toLowerCase();
      if (outcome.result === "followed" || outcome.result === "skip") {
        fresh.queue = fresh.queue.filter((r) => r.handle.toLowerCase() !== key);
        fresh.done[key] = { at: new Date().toISOString(), result: outcome.result, reason: outcome.reason || null, language: row.language };
      }
      if (outcome.result === "followed") {
        followedThisBatch += 1;
        fresh.daily[date] = (fresh.daily[date] || 0) + 1;
      } else if (outcome.result === "limit") {
        fresh.pausedUntil = new Date(Date.now() + LIMIT_BACKOFF_MS).toISOString();
        halt = "limit";
      } else if (outcome.result === "stop") {
        fresh.stopped = `${outcome.reason} at ${new Date().toISOString()}`;
        halt = "stop";
      } else if (outcome.result === "error") {
        halt = "error";
      }
      writeState(fresh);
      log({ handle: row.handle, language: row.language, ...outcome, probe: outcome.probe ? { url: outcome.probe.url, me: outcome.probe.me } : undefined, today: fresh.daily[date] || 0 });
      console.log(JSON.stringify({ handle: row.handle, result: outcome.result, reason: outcome.reason }));
      if (!halt) await sleep(rand(IN_BATCH_GAP_MIN_MS, IN_BATCH_GAP_MAX_MS));
    }
  } finally {
    try { if (JSON.parse(fs.readFileSync(LOCK_PATH, "utf8")).pid === process.pid) fs.unlinkSync(LOCK_PATH); } catch {}
  }
  const after = readState() || state;
  // An error retries in 10 minutes; otherwise the next batch is an hour later.
  after.nextAt = new Date(Date.now() + (halt === "error" ? 10 * 60_000 : BATCH_INTERVAL_MS)).toISOString();
  writeState(after);
  log({ batch: true, followed: followedThisBatch, halt, nextAt: after.nextAt, today: after.daily[date] || 0 });
  console.log(JSON.stringify({ batchFollowed: followedThisBatch, halt, nextAt: after.nextAt }));
}

function status() {
  const s = readState();
  if (!s) return console.log("no state");
  const done = Object.values(s.done || {});
  console.log(JSON.stringify({
    account: s.account, queued: s.queue.length,
    followed: done.filter((d) => d.result === "followed").length,
    skipped: done.filter((d) => d.result === "skip").length,
    daily: s.daily, nextAt: s.nextAt, pausedUntil: s.pausedUntil, stopped: s.stopped,
    next: s.queue.slice(0, 3).map((r) => `${r.handle}(${r.language})`),
  }, null, 2));
}

(async () => {
  if (!HANDLE) throw new Error("X_HANDLE is not set for this instance");
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "build") {
    const i = rest.indexOf("--registry");
    if (i < 0 || !rest[i + 1]) throw new Error("--registry <path> required");
    return build(rest[i + 1]);
  }
  if (cmd === "tick") return tick();
  if (cmd === "status") return status();
  console.log("usage: network-follow.cjs build --registry <file> | tick | status");
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
