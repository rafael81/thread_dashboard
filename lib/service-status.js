"use strict";

// External service health for the dashboard (user 2026-11-26: "대시보드에 외부 호출 서비스들 서비스 상태 볼수 있게 추가해줘").
// Health = recent mirror-events.jsonl outcomes per service + an optional live probe.

const fs = require("fs");

const WINDOW_MS = 60 * 60 * 1000;
const TAIL_BYTES = 8 * 1024 * 1024;

const isPolicyError = (error = "") => /제외|초과|불일치|탈락|정책|미검수|수동 검수|비어 있습니다|변경되어|포기|부적합|부자연/.test(String(error));
const isHttp404 = (error = "") => /HTTP 404|"code":\s*404/.test(String(error));

// Each service lists event types that count as a successful call and a classifier for failures.
const SERVICES = [
  {
    id: "fxtwitter",
    name: "fxtwitter 공개 API",
    host: "api.fxtwitter.com",
    purpose: "팔로잉 타임라인·글 상태·댓글 수 조회",
    ok: ["terafabx_fxtwitter_timeline_done", "terafabx_fxtwitter_following_sync_done", "terafabx_fxtwitter_comment_discovery_done"],
    error: (e) => {
      if (e.type === "terafabx_fxtwitter_timeline_error" || e.type === "terafabx_fxtwitter_following_sync_error") {
        // 404 = that profile has no recent posts; the service itself answered.
        return isHttp404(e.error) ? "ok" : "error";
      }
      return null;
    },
  },
  {
    id: "conversation",
    name: "댓글 수집 API (fxembed worker)",
    host: "fxembed-guest.spacexai.workers.dev",
    purpose: "내 글에 달린 댓글 목록 수집",
    ok: ["terafabx_fxtwitter_conversation_page"],
    error: (e) => {
      if (e.type === "terafabx_own_post_reply_conversation_api_fallback" || e.type === "terafabx_fxtwitter_conversation_page_partial") {
        return isHttp404(e.error) ? "notFound" : "error";
      }
      return null;
    },
  },
  {
    id: "gemini",
    name: "Gemini (웹 브라우저)",
    host: "gemini.google.com",
    purpose: "자동댓글 초안 생성·검수",
    ok: ["terafabx_gemini_generate_ok", "terafabx_gemini_review_ok", "terafabx_home_verified_gemini_review_ok", "terafabx_gemini_final_judge_ok"],
    error: (e) => {
      if (e.type === "terafabx_gemini_google_challenge") return "error";
      if (["terafabx_gemini_generate_error", "terafabx_gemini_review_error", "terafabx_home_verified_gemini_review_error"].includes(e.type)) {
        return isPolicyError(e.error) ? null : "error";
      }
      return null;
    },
  },
  {
    id: "claude",
    name: "Claude CLI",
    host: "claude (로컬 CLI → Anthropic API)",
    purpose: "원글·미디어 문맥 파악, 게시 직전 검수",
    ok: ["terafabx_comment_media_claude_context", "terafabx_comment_media_claude_judge"],
    error: (e) => {
      if (e.type === "terafabx_comment_media_claude_fallback" || e.type === "terafabx_comment_media_claude_judge_fallback") return "error";
      if ((e.type === "terafabx_comment_media_context_rejected" || e.type === "terafabx_comment_media_prepost_rejected")
        && /Claude .*실패/.test(String(e.error || ""))) return "error";
      return null;
    },
  },
  {
    id: "grok",
    name: "Grok",
    host: "grok.com",
    purpose: "댓글 초안·원글 문맥 보조",
    ok: ["terafabx_comment_grok_draft_ready"],
    error: (e) => {
      if (e.type === "terafabx_own_post_reply_root_context_grok_failed") {
        return /quota|timeout|Timeout|Command failed|HTTP|ECONN|실패/.test(String(e.error || "")) && !isPolicyError(e.error) ? "error" : null;
      }
      return null;
    },
  },
  {
    id: "x",
    name: "X 게시 (로그인 Chrome)",
    host: "x.com",
    purpose: "댓글·답글·썰 게시와 게시 확인",
    ok: ["terafabx_reply_verified", "terafabx_home_verified_comment_posted", "terafabx_own_post_reply_posted", "original_story_root_posted", "original_story_reply_posted", "billboard_quote_posted", "info_post_root_posted"],
    error: (e) => (e.type === "terafabx_error_screenshot" ? "error" : null),
  },
];

function readRecentEvents(logPath, { bytes = TAIL_BYTES, sinceMs = 0 } = {}) {
  let fd;
  try {
    fd = fs.openSync(logPath, "r");
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    const lines = buffer.toString("utf8").split("\n");
    if (start > 0) lines.shift();
    const events = [];
    for (const line of lines) {
      if (!line) continue;
      // Cheap prefilter: only lines whose type belongs to a tracked service.
      if (!/"type":"(terafabx_|original_story_|billboard_|info_post_)/.test(line)) continue;
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      if (sinceMs && Date.parse(event.ts) < sinceMs) continue;
      events.push(event);
    }
    return events;
  } catch {
    return [];
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
  }
}

function summarizeService(service, events, { now = Date.now(), windowMs = WINDOW_MS } = {}) {
  const okTypes = new Set(service.ok);
  const since = now - windowMs;
  const summary = {
    okCount: 0,
    errorCount: 0,
    notFoundCount: 0,
    lastOkAt: null,
    lastErrorAt: null,
    lastError: null,
    recentErrors: [],
  };
  for (const event of events) {
    let outcome = okTypes.has(event.type) ? "ok" : service.error(event);
    if (!outcome) continue;
    const ts = Date.parse(event.ts);
    if (outcome === "ok") {
      if (!summary.lastOkAt || event.ts > summary.lastOkAt) summary.lastOkAt = event.ts;
      if (ts >= since) summary.okCount += 1;
      continue;
    }
    const message = String(event.error || event.type).slice(0, 240);
    if (outcome === "notFound") {
      if (ts >= since) summary.notFoundCount += 1;
      continue;
    }
    if (!summary.lastErrorAt || event.ts > summary.lastErrorAt) {
      summary.lastErrorAt = event.ts;
      summary.lastError = message;
    }
    if (ts >= since) {
      summary.errorCount += 1;
      summary.recentErrors.push({ ts: event.ts, error: message });
    }
  }
  summary.recentErrors = summary.recentErrors.slice(-5).reverse();
  return summary;
}

function classify(summary, probe) {
  if (probe && probe.ok === false) return "down";
  const total = summary.okCount + summary.errorCount;
  if (!total) return probe?.ok ? "ok" : "idle";
  if (summary.okCount === 0) return "down";
  if (summary.errorCount / total >= 0.3) return "degraded";
  // A burst of 404s for live posts usually means the worker itself hiccuped.
  if (summary.notFoundCount >= 5 && summary.notFoundCount > summary.okCount / 10) return "degraded";
  return "ok";
}

function buildServiceStatus({ events = [], probes = {}, extras = {}, now = Date.now(), windowMs = WINDOW_MS } = {}) {
  const services = SERVICES.map((service) => {
    const summary = summarizeService(service, events, { now, windowMs });
    const probe = probes[service.id] || null;
    return {
      id: service.id,
      name: service.name,
      host: service.host,
      purpose: service.purpose,
      status: classify(summary, probe),
      probe,
      ...summary,
      ...(extras[service.id] || {}),
    };
  });
  const counts = services.reduce((acc, item) => ({ ...acc, [item.status]: (acc[item.status] || 0) + 1 }), {});
  return { ok: true, checkedAt: new Date(now).toISOString(), windowMinutes: Math.round(windowMs / 60000), counts, services };
}

async function timedProbe(fn, timeoutMs = 8000) {
  const t0 = Date.now();
  try {
    const result = await Promise.race([
      fn(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs)),
    ]);
    return { ok: true, latencyMs: Date.now() - t0, detail: result || null, checkedAt: new Date().toISOString() };
  } catch (error) {
    return { ok: false, latencyMs: Date.now() - t0, error: String(error?.message || error).slice(0, 240), checkedAt: new Date().toISOString() };
  }
}

module.exports = {
  SERVICES,
  WINDOW_MS,
  readRecentEvents,
  summarizeService,
  classify,
  buildServiceStatus,
  timedProbe,
};
