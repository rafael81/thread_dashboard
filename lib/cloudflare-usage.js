"use strict";

// Cloudflare Workers usage vs. plan allowance (user 2026-12-01: "클라우드 플레어 사용량 정보도 외부 서비스 상태에 추가해.
// 과금 되기전에 임계치 확인하고 싶어"). Reads the account-wide Workers invocation analytics (GraphQL) for the
// current billing month and today (UTC), compares them with the Workers Paid (standard) included amounts and
// projects the month-end total. Billing is account-wide, so every script on the account is counted.
//
// Auth: CLOUDFLARE_API_TOKEN (Account Analytics:Read) if set, otherwise a fresh token from the local wrangler
// login (`wrangler auth token`, refreshes the OAuth token itself). The token is never stored or logged here.

const { execFile } = require("child_process");
const os = require("os");
const path = require("path");

const DEFAULTS = {
  accountId: "4b338b83a8203a5e95b896c58358918e",
  wranglerJs: path.join(os.homedir(), "Documents/fxtwitter/node_modules/wrangler/bin/wrangler.js"),
  // Workers Paid (standard usage model) monthly included amounts and overage prices (USD).
  includedRequests: 10_000_000,
  includedCpuMs: 30_000_000,
  pricePerMillionRequests: 0.3,
  pricePerMillionCpuMs: 0.02,
  freeDailyRequests: 100_000,
  warnRatio: 0.7,
  dangerRatio: 0.9,
  billingDay: 1,
};

function config(env = process.env) {
  const n = (v, d) => (Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v) : d);
  return {
    accountId: String(env.CLOUDFLARE_ACCOUNT_ID || DEFAULTS.accountId).trim(),
    apiToken: String(env.CLOUDFLARE_API_TOKEN || "").trim(),
    wranglerJs: String(env.CLOUDFLARE_WRANGLER_JS || DEFAULTS.wranglerJs),
    plan: String(env.CLOUDFLARE_WORKERS_PLAN || "paid").trim().toLowerCase() === "free" ? "free" : "paid",
    includedRequests: n(env.CLOUDFLARE_INCLUDED_REQUESTS, DEFAULTS.includedRequests),
    includedCpuMs: n(env.CLOUDFLARE_INCLUDED_CPU_MS, DEFAULTS.includedCpuMs),
    pricePerMillionRequests: n(env.CLOUDFLARE_PRICE_PER_M_REQUESTS, DEFAULTS.pricePerMillionRequests),
    pricePerMillionCpuMs: n(env.CLOUDFLARE_PRICE_PER_M_CPU_MS, DEFAULTS.pricePerMillionCpuMs),
    freeDailyRequests: n(env.CLOUDFLARE_FREE_DAILY_REQUESTS, DEFAULTS.freeDailyRequests),
    warnRatio: n(env.CLOUDFLARE_USAGE_WARN_RATIO, DEFAULTS.warnRatio),
    dangerRatio: n(env.CLOUDFLARE_USAGE_DANGER_RATIO, DEFAULTS.dangerRatio),
    billingDay: Math.min(28, Math.max(1, Math.round(n(env.CLOUDFLARE_BILLING_DAY, DEFAULTS.billingDay)))),
  };
}

// Billing period [start, end) in UTC, starting on `billingDay` of the month.
function billingPeriod(now, billingDay = 1) {
  const d = new Date(now);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth();
  if (d.getUTCDate() < billingDay) m -= 1;
  const start = Date.UTC(y, m, billingDay);
  const end = Date.UTC(y, m + 1, billingDay);
  return { start, end };
}

function wranglerToken(wranglerJs, timeoutMs = 20_000) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [wranglerJs, "auth", "token"], { timeout: timeoutMs, cwd: os.homedir(), env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" } }, (error, stdout) => {
      if (error) return reject(new Error(`wrangler auth token 실패: ${String(error.message).split("\n")[0]}`));
      const token = String(stdout).trim().split(/\s+/).filter((t) => /^[A-Za-z0-9._-]{30,}$/.test(t)).pop();
      if (!token) return reject(new Error("wrangler 로그인 토큰을 찾지 못함 (wrangler login 필요)"));
      resolve(token);
    });
  });
}

async function graphql(token, query, variables, timeoutMs = 15_000) {
  const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || (body.errors && body.errors.length)) {
    const msg = body?.errors?.[0]?.message || `HTTP ${res.status}`;
    throw new Error(`Cloudflare GraphQL: ${msg}`);
  }
  return body.data;
}

const INVOCATIONS_QUERY = `query($a:String!,$s:Time!,$e:Time!){viewer{accounts(filter:{accountTag:$a}){
  workersInvocationsAdaptive(limit:100,filter:{datetime_geq:$s,datetime_lt:$e}){sum{requests errors subrequests cpuTimeUs} dimensions{scriptName}}}}}`;

async function invocations(token, accountId, start, end) {
  const data = await graphql(token, INVOCATIONS_QUERY, { a: accountId, s: new Date(start).toISOString(), e: new Date(end).toISOString() });
  const rows = data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive || [];
  const byScript = new Map();
  for (const row of rows) {
    const name = row.dimensions?.scriptName || "(unknown)";
    const s = byScript.get(name) || { script: name, requests: 0, errors: 0, subrequests: 0, cpuMs: 0 };
    s.requests += Number(row.sum?.requests || 0);
    s.errors += Number(row.sum?.errors || 0);
    s.subrequests += Number(row.sum?.subrequests || 0);
    s.cpuMs += Number(row.sum?.cpuTimeUs || 0) / 1000;
    byScript.set(name, s);
  }
  const scripts = [...byScript.values()].map((s) => ({ ...s, cpuMs: Math.round(s.cpuMs) })).sort((a, b) => b.cpuMs - a.cpuMs);
  const total = scripts.reduce((t, s) => ({ requests: t.requests + s.requests, errors: t.errors + s.errors, cpuMs: t.cpuMs + s.cpuMs }), { requests: 0, errors: 0, cpuMs: 0 });
  return { scripts, total };
}

function levelOf(ratio, cfg) {
  if (ratio >= 1) return "over";
  if (ratio >= cfg.dangerRatio) return "danger";
  if (ratio >= cfg.warnRatio) return "warn";
  return "ok";
}
const LEVEL_RANK = { ok: 0, warn: 1, danger: 2, over: 3 };
const worst = (...levels) => levels.reduce((a, b) => (LEVEL_RANK[b] > LEVEL_RANK[a] ? b : a), "ok");

function meter(used, included, projected, pricePerMillion, cfg) {
  const ratio = included ? used / included : 0;
  const projectedRatio = included ? projected / included : 0;
  return {
    used: Math.round(used),
    included,
    ratio,
    projected: Math.round(projected),
    projectedRatio,
    level: levelOf(ratio, cfg),
    projectedLevel: levelOf(projectedRatio, cfg),
    overageUsd: Math.max(0, used - included) / 1e6 * pricePerMillion,
    projectedOverageUsd: Math.max(0, projected - included) / 1e6 * pricePerMillion,
  };
}

async function fetchCloudflareUsage({ env = process.env, now = Date.now(), getToken } = {}) {
  const cfg = config(env);
  const token = cfg.apiToken || (getToken ? await getToken(cfg) : await wranglerToken(cfg.wranglerJs));
  const period = billingPeriod(now, cfg.billingDay);
  const dayStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  const rateWindowMs = 7 * 24 * 60 * 60 * 1000;
  const [month, today, recent] = await Promise.all([
    invocations(token, cfg.accountId, period.start, now),
    invocations(token, cfg.accountId, dayStart, now),
    invocations(token, cfg.accountId, now - rateWindowMs, now),
  ]);
  // Month-end projection = used so far + (last 7 days' average rate) x remaining time in the period.
  const remaining = Math.max(0, period.end - now);
  const project = (used, recentTotal) => used + (recentTotal / rateWindowMs) * remaining;
  const requests = meter(month.total.requests, cfg.includedRequests, project(month.total.requests, recent.total.requests), cfg.pricePerMillionRequests, cfg);
  const cpuMs = meter(month.total.cpuMs, cfg.includedCpuMs, project(month.total.cpuMs, recent.total.cpuMs), cfg.pricePerMillionCpuMs, cfg);
  const freeDaily = {
    used: today.total.requests,
    limit: cfg.freeDailyRequests,
    ratio: cfg.freeDailyRequests ? today.total.requests / cfg.freeDailyRequests : 0,
  };
  freeDaily.level = levelOf(freeDaily.ratio, cfg);
  const level = cfg.plan === "free" ? freeDaily.level : worst(requests.level, cpuMs.level);
  const projectedLevel = cfg.plan === "free" ? freeDaily.level : worst(requests.projectedLevel, cpuMs.projectedLevel);
  return {
    ok: true,
    checkedAt: new Date(now).toISOString(),
    plan: cfg.plan,
    accountId: cfg.accountId,
    tokenSource: cfg.apiToken ? "CLOUDFLARE_API_TOKEN" : "wrangler login",
    period: { start: new Date(period.start).toISOString(), end: new Date(period.end).toISOString(), elapsedRatio: (now - period.start) / (period.end - period.start) },
    thresholds: { warnRatio: cfg.warnRatio, dangerRatio: cfg.dangerRatio },
    level,
    projectedLevel,
    requests,
    cpuMs,
    estimatedOverageUsd: requests.overageUsd + cpuMs.overageUsd,
    projectedOverageUsd: requests.projectedOverageUsd + cpuMs.projectedOverageUsd,
    freeDaily,
    scripts: month.scripts,
    today: today.total,
    last7dDailyAvg: { requests: Math.round(recent.total.requests / 7), cpuMs: Math.round(recent.total.cpuMs / 7) },
  };
}

module.exports = { fetchCloudflareUsage, billingPeriod, config, levelOf, meter };
