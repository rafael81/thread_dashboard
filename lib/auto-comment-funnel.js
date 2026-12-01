"use strict";

// 24h funnel for the merged 자동댓글 view (user 2026-12-01 "A 기본에 E, D 조합으로 만들어줘"):
// how many candidates each stage received, how many were dropped and why, the last hour's output
// and how long a ready draft waited before it was posted. Read from the tail of mirror-events.jsonl
// with a streamed reader (the file is several GB), so callers should cache the result.

const fs = require("fs");
const readline = require("readline");

const DEFAULT_TAIL_BYTES = 260 * 1024 * 1024;
const TYPE_RE = /"type":"(terafabx_home_verified_(?:candidates_ingested|prepare_item_failed|stage1_draft_ready|comment_posted|write_quality_rejected|dead_target_discarded)|terafabx_comment_media_prepost_(?:passed|rejected)|terafabx_own_post_reply_(?:posted|write_quality_rejected))"/;

const FLAG_LABELS = {
  source_grounded: "근거 없는 내용",
  media_verified: "미디어 확인 실패",
  conversation_role_ok: "화자 역할 어긋남",
  direct_response_ok: "동문서답",
  context_complete: "문맥 부족",
  source_eligible: "대상 부적합",
  naturalness_ok: "부자연스러운 문장",
  non_tautological: "반복 맞장구",
};

function reasonLabel(raw) {
  const text = String(raw || "");
  const flag = text.match(/게시 직전 원문·미디어 검수 탈락: ([a-z_]+)/);
  if (flag) return `게시 직전 · ${FLAG_LABELS[flag[1]] || flag[1]}`;
  const rules = [
    [/foreign_language_dominant/, "외국어 위주 글"],
    [/타인 글 영상 제외/, "타인 글 영상 제외"],
    [/인용글/, "인용글 제외"],
    [/sensitive_original_text/, "민감한 원글"],
    [/medical_sensitive_original/, "의료 관련 원글"],
    [/controversy_original/, "논란성 원글"],
    [/agent-browser|gm-[0-9a-f]{4}/, "Gemini 브라우저 오류"],
    [/미디어 10개 초과/, "미디어 10개 초과"],
    [/미디어 80MB 초과/, "미디어 80MB 초과"],
    [/외부 YouTube/, "외부 YouTube 영상"],
    [/temporal_audit_expired|재검수 유효시간 경과|검수 만료/, "시점 검수 만료"],
    [/원문 본문이 변경|부모 원글이 변경/, "원문 변경됨"],
    [/HTTP 404|NOT_FOUND|삭제/, "원글 삭제·접근 불가"],
    [/품질 게이트 탈락/, "품질 게이트 탈락"],
  ];
  for (const [re, label] of rules) if (re.test(text)) return label;
  return text.replace(/^Error:\s*/, "").slice(0, 40) || "알 수 없음";
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

async function computeAutoCommentFunnel(logPath, { now = Date.now(), hours = 24, tailBytes = DEFAULT_TAIL_BYTES, recentLimit = 60 } = {}) {
  const sinceMs = now - hours * 60 * 60 * 1000;
  const hourAgo = now - 60 * 60 * 1000;
  let size = 0;
  try { size = fs.statSync(logPath).size; } catch { return emptyFunnel(now, hours); }
  const start = Math.max(0, size - tailBytes);
  const funnel = emptyFunnel(now, hours);
  const reasons = new Map();
  const draftReadyAt = new Map();
  const waits = [];
  const recent = [];
  const addReason = (stage, raw) => {
    const label = reasonLabel(raw);
    const key = `${stage}\u0000${label}`;
    const row = reasons.get(key) || { stage, label, count: 0 };
    row.count += 1;
    reasons.set(key, row);
    return label;
  };
  const pushRecent = (event, path, stage, raw) => {
    recent.push({ at: event.ts, path, stage, targetUrl: event.targetUrl || event.url || "", reason: reasonLabel(raw), detail: String(raw || "").slice(0, 240), comment: event.reply || "" });
  };

  const input = fs.createReadStream(logPath, { start, encoding: "utf8" });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let first = start > 0;
  let firstTs = null;
  for await (const line of lines) {
    if (first) { first = false; continue; }
    const match = TYPE_RE.exec(line);
    if (!match) continue;
    const ts = Date.parse(line.slice(7, 31));
    if (!(ts >= sinceMs)) continue;
    if (firstTs == null) firstTs = ts;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    const type = match[1];
    switch (type) {
      case "terafabx_home_verified_candidates_ingested":
        funnel.stages.collected += Number(event.input || 0);
        funnel.stages.selected += Number(event.selected || 0);
        break;
      case "terafabx_home_verified_prepare_item_failed":
        funnel.stages.sourceRejected += 1;
        addReason("source", event.error || event.reason);
        pushRecent(event, "home_verified", "원문 검수", event.error || event.reason);
        break;
      case "terafabx_home_verified_stage1_draft_ready":
        funnel.stages.drafted += 1;
        if (event.targetUrl && !draftReadyAt.has(event.targetUrl)) draftReadyAt.set(event.targetUrl, ts);
        break;
      case "terafabx_comment_media_prepost_passed":
        funnel.stages.prepostPassed += 1;
        break;
      case "terafabx_comment_media_prepost_rejected":
        funnel.stages.prepostRejected += 1;
        addReason("prepost", event.error);
        break;
      case "terafabx_home_verified_write_quality_rejected":
        funnel.paths.homeVerified.rejected += 1;
        pushRecent(event, "home_verified", "게시 직전", event.error || (event.errors || []).join(","));
        break;
      case "terafabx_own_post_reply_write_quality_rejected":
        funnel.paths.ownPost.rejected += 1;
        pushRecent(event, "own_post", "게시 직전", event.error);
        break;
      case "terafabx_home_verified_dead_target_discarded":
        addReason("post", event.error || event.reason);
        pushRecent(event, "home_verified", "게시", event.error || event.reason);
        break;
      case "terafabx_home_verified_comment_posted": {
        funnel.paths.homeVerified.posted += 1;
        if (ts >= hourAgo) funnel.lastHourPosted += 1;
        const readyAt = draftReadyAt.get(event.targetUrl);
        if (readyAt) waits.push((ts - readyAt) / 60000);
        break;
      }
      case "terafabx_own_post_reply_posted":
        funnel.paths.ownPost.posted += 1;
        if (ts >= hourAgo) funnel.lastHourPosted += 1;
        break;
      default:
        break;
    }
  }
  funnel.stages.posted = funnel.paths.homeVerified.posted + funnel.paths.ownPost.posted;
  funnel.reasons = [...reasons.values()].sort((a, b) => b.count - a.count).slice(0, 12);
  const waitMedian = median(waits);
  funnel.draftToPostMedianMin = waitMedian == null ? null : Math.round(waitMedian);
  funnel.draftToPostSamples = waits.length;
  funnel.recentRejects = recent.slice(-recentLimit).reverse();
  // Earliest event actually read; later than the window start when the tail budget ran out.
  funnel.coveredFrom = firstTs == null ? null : new Date(firstTs).toISOString();
  return funnel;
}

function emptyFunnel(now, hours) {
  return {
    ok: true,
    checkedAt: new Date(now).toISOString(),
    hours,
    stages: { collected: 0, selected: 0, sourceRejected: 0, drafted: 0, prepostPassed: 0, prepostRejected: 0, posted: 0 },
    paths: { homeVerified: { posted: 0, rejected: 0 }, ownPost: { posted: 0, rejected: 0 } },
    lastHourPosted: 0,
    draftToPostMedianMin: null,
    draftToPostSamples: 0,
    reasons: [],
    recentRejects: [],
  };
}

module.exports = { computeAutoCommentFunnel, reasonLabel };
