// 성과 지표 (x-autopilot 성과 메뉴 포팅, 2026-12-01).
// fxtwitter 공개 API로 내 원글의 조회·반응과 계정 팔로워 수를 주기적으로 기록하고(브라우저 없이),
// 대시보드 "성과" 화면용으로 집계한다. 저장소는 JSON 파일 하나.
//  - 글: 올린 지 1일 안 30분, 3일 안 3시간, 7일 안 12시간, 30일 안 48시간 간격
//  - 계정: 30분마다 팔로워·팔로잉·글 수 한 줄 (30일 보관)
"use strict";

const fs = require("fs");
const path = require("path");

const DAY = 864e5;
const POST_WINDOW_MS = 30 * DAY;
const ACCOUNT_KEEP_MS = 45 * DAY;
const ACCOUNT_GAP_MS = 30 * 60e3;
const PER_RUN = 60;

function metricsDueGapMs(ageMs) {
  if (ageMs < DAY) return 30 * 60e3;
  if (ageMs < 3 * DAY) return 3 * 3600e3;
  if (ageMs < 7 * DAY) return 12 * 3600e3;
  return 48 * 3600e3;
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function createPerformanceStore(file) {
  const read = () => {
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      return { account: Array.isArray(data.account) ? data.account : [], posts: data.posts && typeof data.posts === "object" ? data.posts : {}, lastCollectedAt: data.lastCollectedAt || null };
    } catch {
      return { account: [], posts: {}, lastCollectedAt: null };
    }
  };
  const write = (data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  };
  return { read, write, file };
}

function statusIdOf(url) {
  return String(url || "").match(/\/status\/(\d+)/)?.[1] || "";
}

// roots: [{ statusId, postedAt }] (내 원글만)
async function collectPerformanceMetrics({ store, handle, roots, fetchJson, now = Date.now(), log = () => {} }) {
  const data = store.read();
  const result = { snapshot: false, posts: 0, errors: 0 };
  const lastSnap = data.account.at(-1);
  if (!lastSnap || now - Date.parse(lastSnap.at) >= ACCOUNT_GAP_MS - 60e3) {
    try {
      const r = await fetchJson(`/2/profile/${encodeURIComponent(handle)}`);
      const u = r?.user || {};
      if (u.followers != null) {
        data.account.push({ at: new Date(now).toISOString(), followers: num(u.followers), following: num(u.following), posts: num(u.statuses ?? u.tweets) });
        result.snapshot = true;
      }
    } catch (error) {
      result.errors++;
      log("performance_profile_error", { error: String(error.message).slice(0, 200) });
    }
  }
  data.account = data.account.filter((s) => now - Date.parse(s.at) < ACCOUNT_KEEP_MS);

  const due = roots
    .filter((r) => r.statusId && now - Date.parse(r.postedAt) < POST_WINDOW_MS)
    .filter((r) => {
      const last = data.posts[r.statusId]?.at;
      return !last || now - Date.parse(last) >= metricsDueGapMs(now - Date.parse(r.postedAt)) - 60e3;
    })
    // 측정 안 된 글 먼저, 그다음 최근 글
    .sort((a, b) => (Boolean(data.posts[a.statusId]) - Boolean(data.posts[b.statusId])) || (Date.parse(b.postedAt) - Date.parse(a.postedAt)))
    .slice(0, PER_RUN);
  for (const r of due) {
    let res;
    try { res = await fetchJson(`/2/status/${r.statusId}`); } catch (error) {
      result.errors++;
      if (/HTTP 429/.test(String(error.message))) break;
      continue;
    }
    const t = res?.status || res?.tweet;
    if (!t) { result.errors++; continue; }
    data.posts[r.statusId] = {
      at: new Date(now).toISOString(),
      views: num(t.views), likes: num(t.likes), replies: num(t.replies), retweets: num(t.retweets), quotes: num(t.quotes), bookmarks: num(t.bookmarks),
    };
    result.posts++;
  }
  for (const id of Object.keys(data.posts)) {
    if (now - Date.parse(data.posts[id].at) > 2 * POST_WINDOW_MS) delete data.posts[id];
  }
  if (result.posts) data.lastCollectedAt = new Date(now).toISOString();
  store.write(data);
  return result;
}

const kstDay = (iso) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
const kstHour = (iso) => Number(new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(11, 13));

function lastKstDays(n, now) {
  const today = kstDay(new Date(now).toISOString());
  const base = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(base - (n - 1 - i) * DAY).toISOString().slice(0, 10));
}

// roots: [{ statusId, url, postedAt, series, preview, ownReplies }]
function performanceReport({ store, roots, days = 7, now = Date.now() }) {
  const data = store.read();
  const since = now - days * DAY;
  const posts = roots
    .filter((r) => r.statusId && Date.parse(r.postedAt) > since)
    .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt))
    .map((r) => {
      const m = data.posts[r.statusId];
      // 답글 수에는 썰을 이어 쓴 내 답글도 들어 있다. 다른 사람 반응만 보려고 뺀다.
      const replies = m ? Math.max(0, m.replies - (r.ownReplies || 0)) : null;
      const engagements = m ? m.likes + replies + m.retweets + m.quotes + m.bookmarks : 0;
      return {
        statusId: r.statusId, url: r.url, postedAt: r.postedAt, series: r.series || "기타", preview: r.preview || "",
        measured: Boolean(m), measuredAt: m?.at || null,
        views: m ? m.views : null, likes: m ? m.likes : null, replies, reposts: m ? m.retweets + m.quotes : null, bookmarks: m ? m.bookmarks : null,
        engagements, engagementRate: m?.views ? engagements / m.views : null,
      };
    });
  const measured = posts.filter((p) => p.measured);
  const sum = (k) => measured.reduce((n, p) => n + (p[k] || 0), 0);
  const views = sum("views");
  const engagements = sum("engagements");
  const group = (keyOf) => {
    const m = new Map();
    for (const p of measured) {
      const k = keyOf(p);
      const g = m.get(k) || { key: k, posts: 0, views: 0, engagements: 0 };
      g.posts++; g.views += p.views || 0; g.engagements += p.engagements;
      m.set(k, g);
    }
    return [...m.values()].map((g) => ({ ...g, avgViews: Math.round(g.views / g.posts), engagementRate: g.views ? g.engagements / g.views : null }));
  };
  const followers = lastKstDays(Math.min(Math.max(days, 7), 30), now).map((day) => {
    const end = Date.parse(`${day}T00:00:00Z`) - 9 * 3600e3 + DAY;
    const snap = [...data.account].reverse().find((s) => Date.parse(s.at) < end);
    return { day, followers: snap && Date.parse(snap.at) > end - 2 * DAY ? snap.followers : null };
  });
  const latest = data.account.at(-1) || null;
  return {
    days,
    totals: {
      posts: posts.length, measured: measured.length, views, likes: sum("likes"), replies: sum("replies"), reposts: sum("reposts"), bookmarks: sum("bookmarks"),
      avgViews: measured.length ? Math.round(views / measured.length) : null, engagementRate: views ? engagements / views : null,
    },
    account: latest,
    posts,
    byHour: group((p) => kstHour(p.postedAt)).sort((a, b) => a.key - b.key),
    bySeries: group((p) => p.series || "기타").sort((a, b) => b.avgViews - a.avgViews),
    followers,
    lastCollectedAt: data.lastCollectedAt,
  };
}

module.exports = { createPerformanceStore, collectPerformanceMetrics, performanceReport, metricsDueGapMs, statusIdOf };
