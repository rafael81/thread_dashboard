import React, { useMemo, useState } from "react";
import {
  BadgeCheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  Loader2Icon,
  MessagesSquareIcon,
  PauseCircleIcon,
  PlayCircleIcon,
  RefreshCwIcon,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatKstDateTime } from "@/lib/automation-metrics.mjs";

// 2026-12-01 (user "자동화/파란체크 자동댓글은 통합해줘" → "A 기본에 E, D 조합으로 만들어줘"):
// one 자동댓글 view = control strip (E) + key numbers and per-path lanes + unified list (A)
// + a collapsible 24h funnel with drop reasons (D).

const compact = (value) => Number(value || 0).toLocaleString("ko-KR");
const handleOf = (url) => String(url || "").match(/x\.com\/([^/]+)\/status/i)?.[1] || "";
const pct = (part, whole) => (whole ? `${((Number(part || 0) / Number(whole)) * 100).toFixed(1)}%` : "-");

const STAGE_TAG = { source: "원문 검수", prepost: "게시 직전", post: "게시" };

function pendingLabel(item) {
  if (item.status === "posting") return "게시 중";
  if (item.stage === "verification_required") return "확인 필요";
  if (item.stage === "held") return "보류";
  if (item.lastError) return "재시도 대기";
  return "게시 대기";
}

function Section({ title, summary, open, onToggle, actions, children }) {
  return (
    <div className="min-w-0 rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <button type="button" className="flex min-w-0 items-center gap-2 text-left" onClick={onToggle} aria-expanded={open}>
          <ChevronDownIcon className={`size-4 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden="true" />
          <span className="font-medium">{title}</span>
          {summary ? <span className="truncate text-sm text-muted-foreground">{summary}</span> : null}
        </button>
        {actions}
      </div>
      {open ? <div className="min-w-0 overflow-x-auto border-t p-4">{children}</div> : null}
    </div>
  );
}

function PathToggle({ label, icon, enabled, busy, onClick }) {
  return (
    <Button type="button" size="sm" variant={enabled ? "secondary" : "outline"} disabled={busy} onClick={onClick}>
      {busy ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : icon}
      {label}
      <span className={`ml-1 rounded px-1.5 text-xs ${enabled ? "bg-emerald-600 text-white" : "bg-muted text-muted-foreground"}`}>
        {enabled ? "ON" : "OFF"}
      </span>
      {enabled ? <PauseCircleIcon className="size-3.5 opacity-60" aria-hidden="true" /> : <PlayCircleIcon className="size-3.5 opacity-60" aria-hidden="true" />}
    </Button>
  );
}

function Kpi({ label, value, hint, progress }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      {progress != null ? (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, progress)}%` }} />
        </div>
      ) : null}
      {hint ? <div className="mt-1 text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

function LaneRow({ icon, name, steps, note }) {
  return (
    <div className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2 text-sm font-medium">{icon}{name}</div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
        {steps.map(([label, value], index) => (
          <React.Fragment key={label}>
            {index ? <span aria-hidden="true">→</span> : null}
            <span>{label} <strong className="tabular-nums text-foreground">{compact(value)}</strong></span>
          </React.Fragment>
        ))}
        {note ? <span className="text-xs">· {note}</span> : null}
      </div>
    </div>
  );
}

function FunnelBody({ funnel, discovery, commentDiscovery }) {
  const s = funnel?.stages || {};
  const steps = [
    { label: "수집", value: s.collected },
    { label: "대상 선정", value: s.selected, drop: Math.max(0, Number(s.collected || 0) - Number(s.selected || 0)), dropLabel: "선정 제외" },
    { label: "초안 완성", value: s.drafted, drop: s.sourceRejected, dropLabel: "원문 검수 탈락" },
    { label: "게시 직전 통과", value: s.prepostPassed, drop: s.prepostRejected, dropLabel: "게시 직전 탈락" },
    { label: "게시", value: s.posted },
  ];
  const reasons = funnel?.reasons || [];
  const maxReason = Math.max(1, ...reasons.map((r) => r.count));
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {steps.map((step) => (
          <div key={step.label} className="rounded-lg bg-muted/40 p-3">
            <div className="text-xs text-muted-foreground">{step.label}</div>
            <div className="text-xl font-semibold tabular-nums">{compact(step.value)}</div>
            {step.drop ? <div className="text-xs text-red-600 dark:text-red-400">{step.dropLabel} {compact(step.drop)}</div> : <div className="text-xs">&nbsp;</div>}
          </div>
        ))}
      </div>
      <div className="grid gap-2">
        <div className="text-sm font-medium">가장 많이 떨어진 이유</div>
        {reasons.length ? reasons.map((reason) => (
          <div key={`${reason.stage}-${reason.label}`} className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-1.5">
              <Badge variant="outline" className="shrink-0 text-[11px] font-normal">{STAGE_TAG[reason.stage] || reason.stage}</Badge>
              <span className="truncate">{reason.label.replace(/^게시 직전 · /, "")}</span>
            </span>
            <span className="h-2 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full bg-red-500/70" style={{ width: `${(reason.count / maxReason) * 100}%` }} />
            </span>
            <span className="text-right tabular-nums">{compact(reason.count)}</span>
          </div>
        )) : <p className="text-sm text-muted-foreground">탈락 기록이 없습니다.</p>}
      </div>
      {discovery ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>최근 수집 스캔 {compact(discovery.scanned)}</span>
          <span>선정 {compact(discovery.personalSelected)}</span>
          <span>거부 {compact(discovery.rejected)}</span>
          <span>수율 {discovery.yieldRate != null ? `${Math.round(Number(discovery.yieldRate) * 100)}%` : "-"}</span>
          {commentDiscovery?.followingCount ? <span>팔로잉 {compact(commentDiscovery.followingCount)}</span> : null}
        </div>
      ) : null}
      {commentDiscovery ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>FxTwitter 팔로잉 순환 조회 (최근 24시간 원글)</span>
          <span>이번 조회 {compact(commentDiscovery.attemptedCount)}</span>
          <span>성공 {compact(commentDiscovery.succeededCount)}</span>
          <span>실패 {compact(commentDiscovery.failedCount)}</span>
          <span>백오프 {compact(commentDiscovery.backedOffCount)}</span>
          <span>후보 저장소 {compact(commentDiscovery.targetBacklogCount)}</span>
        </div>
      ) : null}
      {commentDiscovery?.lastError ? (
        <Alert variant="destructive">
          <AlertTitle>수집 부분 실패</AlertTitle>
          <AlertDescription className="break-all">{commentDiscovery.lastError}</AlertDescription>
        </Alert>
      ) : null}
      <p className="text-xs text-muted-foreground">
        최근 24시간 이벤트 로그 기준 · {funnel?.checkedAt ? `${formatKstDateTime(funnel.checkedAt)} 계산` : "계산 전"} · 5분 캐시
        {funnel?.coveredFrom ? ` · ${formatKstDateTime(funnel.coveredFrom)}부터 집계` : ""}
      </p>
    </div>
  );
}

function ListRow({ row }) {
  const kindBadge = row.kind === "posted"
    ? <Badge variant="secondary">게시</Badge>
    : row.kind === "pending"
      ? <Badge variant="outline">{row.label}</Badge>
      : <Badge variant="destructive">탈락</Badge>;
  const link = row.replyUrl || row.targetUrl;
  return (
    <article className="grid gap-1.5 px-4 py-3">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {kindBadge}
          <Badge variant="outline" className="font-normal">{row.path}</Badge>
          <span className="tabular-nums text-muted-foreground">{formatKstDateTime(row.at)}</span>
          {row.handle ? <span className="text-muted-foreground">@{row.handle}</span> : null}
          {row.manual ? <Badge variant="outline" className="font-normal">수동</Badge> : null}
        </div>
        {link ? (
          <Button variant="ghost" size="sm" asChild>
            <a href={link} target="_blank" rel="noreferrer">
              {row.replyUrl ? "X에서 보기" : "원글"}
              <ExternalLinkIcon data-icon="inline-end" />
            </a>
          </Button>
        ) : null}
      </div>
      {row.comment ? <p className="font-medium leading-relaxed">{row.comment}</p> : null}
      {row.context ? <p className="line-clamp-1 text-sm text-muted-foreground">원글: {row.context}</p> : null}
      {row.reason ? (
        <p className="text-sm text-red-600 dark:text-red-400" title={row.detail || ""}>
          {row.stage ? `${row.stage} · ` : ""}{String(row.reason || "").replace(/^게시 직전 · /, "")}
        </p>
      ) : null}
    </article>
  );
}

export function AutoCommentBoard({
  homeVerified,
  terafabx,
  funnel,
  funnelLoading,
  onRefreshFunnel,
  comments = [],
  automationDate,
  availableDates = [],
  onDateChange,
  sort = "desc",
  onSortChange,
  actionBusy,
  actionBusyKey,
  onHomeVerifiedAction,
  onToggleOwnReply,
  onManualXHomeScan,
  ownPostReplySlot,
  liveBoardSlot,
}) {
  const [funnelOpen, setFunnelOpen] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [filter, setFilter] = useState("all");

  const hv = homeVerified?.status || homeVerified?.terafabx?.homeVerifiedComment || {};
  const ownEnabled = Boolean(terafabx?.comment?.enabled);
  const ownQueue = Number(terafabx?.ownPostReply?.pipeline?.durableXWriterQueueDepth || 0);
  const today = hv.daily?.date || automationDate;
  const ownToday = comments.filter((c) => c.source !== "home_verified_comment" && String(c.date || "") === today).length;
  const hvToday = Number(hv.postedToday || 0);
  const dailyTarget = Number(hv.dailyTarget || 0);
  const totalToday = hvToday + ownToday;
  const pendingRows = homeVerified?.pending || [];

  const rows = useMemo(() => {
    const posted = comments.map((c) => ({
      key: `p-${c.at}-${c.replyUrl || c.targetUrl}`,
      kind: "posted",
      at: c.at,
      path: c.source === "home_verified_comment" ? "파란체크" : "내 글 대댓글",
      handle: c.follower?.handle || handleOf(c.targetUrl),
      comment: c.comment,
      context: c.targetText,
      replyUrl: c.replyUrl,
      targetUrl: c.targetUrl,
      manual: c.manual,
    }));
    const pending = pendingRows.map((p) => ({
      key: `q-${p.id || p.targetUrl}`,
      kind: "pending",
      label: pendingLabel(p),
      at: p.at,
      path: "파란체크",
      handle: p.authorHandle || handleOf(p.targetUrl),
      comment: p.comment,
      targetUrl: p.targetUrl,
      reason: p.lastError ? String(p.lastError).slice(0, 160) : "",
    }));
    const rejected = (funnel?.recentRejects || []).map((r, index) => ({
      key: `r-${index}-${r.at}`,
      kind: "rejected",
      at: r.at,
      path: r.path === "own_post" ? "내 글 대댓글" : "파란체크",
      handle: handleOf(r.targetUrl),
      comment: r.comment,
      targetUrl: r.targetUrl,
      stage: r.stage,
      reason: r.reason,
      detail: r.detail,
    }));
    const pick = {
      all: [...posted, ...pending],
      home: [...posted, ...pending].filter((r) => r.path === "파란체크"),
      own: posted.filter((r) => r.path === "내 글 대댓글"),
      pending,
      rejected,
    }[filter] || posted;
    return [...pick].sort((a, b) => {
      const delta = new Date(a.at || 0).getTime() - new Date(b.at || 0).getTime();
      return sort === "asc" ? delta : -delta;
    }).slice(0, 300);
  }, [comments, pendingRows, funnel, filter, sort]);

  const chips = [
    ["all", "전체"],
    ["home", "파란체크"],
    ["own", "내 글 대댓글"],
    ["pending", `대기 ${compact(pendingRows.length)}`],
    ["rejected", "탈락"],
  ];
  const s = funnel?.stages || {};
  const hvBusy = (key) => actionBusyKey === `home-verified-${key}`;

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 px-4 lg:px-6">
      {/* E: control strip */}
      <Card className="py-4">
        <CardContent className="grid gap-3 px-4">
          <div className="flex flex-wrap items-center gap-2">
            <PathToggle
              label="파란체크 원글"
              icon={<BadgeCheckIcon data-icon="inline-start" />}
              enabled={Boolean(hv.enabled)}
              busy={actionBusy || hvBusy(hv.enabled ? "disable" : "enable")}
              onClick={() => onHomeVerifiedAction(hv.enabled ? "disable" : "enable")}
            />
            <PathToggle
              label="내 글 대댓글"
              icon={<MessagesSquareIcon data-icon="inline-start" />}
              enabled={ownEnabled}
              busy={actionBusy}
              onClick={() => onToggleOwnReply(!ownEnabled)}
            />
            <div className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
            <div className="flex items-center gap-1 rounded-md border p-0.5" role="group" aria-label="파란체크 게시 모드">
              <Button type="button" size="sm" aria-pressed={hv.prefillOnly !== false} variant={hv.prefillOnly !== false ? "default" : "ghost"} className="h-7" disabled={actionBusy} onClick={() => onHomeVerifiedAction("prefill_only")}>생성만</Button>
              <Button type="button" size="sm" aria-pressed={hv.prefillOnly === false} variant={hv.prefillOnly === false ? "default" : "ghost"} className="h-7" disabled={actionBusy} onClick={() => onHomeVerifiedAction("live")}>실게시</Button>
            </div>
            <Badge variant={hv.blocker ? "destructive" : "outline"} className="ml-auto">{hv.label || "대기"}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">수동 실행</span>
            {[
              ["discover", "후보 수집"],
              ["prepare", "준비 1회"],
              ["pump", "게시 큐 처리"],
              ["purge_dead_targets", "죽은 대상 정리"],
            ].map(([action, label]) => (
              <Button key={action} type="button" size="sm" variant="outline" disabled={actionBusy} onClick={() => onHomeVerifiedAction(action)}>
                {hvBusy(action) ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : null}
                {label}
              </Button>
            ))}
            <Button type="button" size="sm" variant="outline" disabled={actionBusy} onClick={onManualXHomeScan}>X 홈 1회 스캔</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setManualOpen((v) => !v)} aria-expanded={manualOpen}>
              <ChevronDownIcon data-icon="inline-start" className={manualOpen ? "" : "-rotate-90"} />
              내 글 대댓글 URL로 실행
            </Button>
          </div>
          {hv.blocker ? (
            <Alert variant="destructive">
              <AlertTitle>파란체크 차단</AlertTitle>
              <AlertDescription className="break-all">{hv.blocker}</AlertDescription>
            </Alert>
          ) : null}
          {manualOpen ? <div>{ownPostReplySlot}</div> : null}
        </CardContent>
      </Card>

      {/* A: key numbers */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi
          label="오늘 게시"
          value={`${compact(totalToday)}${dailyTarget ? ` / ${compact(dailyTarget)}` : ""}`}
          progress={dailyTarget ? (totalToday / dailyTarget) * 100 : null}
          hint={`파란체크 ${compact(hvToday)} · 대댓글 ${compact(ownToday)}`}
        />
        <Kpi label="게시 대기" value={compact(Number(hv.pendingCount || 0) + ownQueue)} hint={`파란체크 ${compact(hv.pendingCount)} · 대댓글 ${compact(ownQueue)}`} />
        <Kpi label="최근 1시간 게시" value={funnel ? `${compact(funnel.lastHourPosted)}건` : "-"} hint={`최소 간격 ${Math.round(Number(hv.minPostGapMs || 0) / 60000) || "-"}분`} />
        <Kpi
          label="초안 → 게시 대기시간"
          value={funnel?.draftToPostMedianMin != null ? `${compact(funnel.draftToPostMedianMin)}분` : "-"}
          hint={funnel ? `24시간 중간값 · ${compact(funnel.draftToPostSamples)}건` : "계산 중"}
        />
      </div>

      {/* A: per-path lanes */}
      <div className="divide-y rounded-xl border px-4">
        <LaneRow
          icon={<BadgeCheckIcon className="size-4" aria-hidden="true" />}
          name="파란체크 원글"
          steps={[["후보", hv.backlogCount], ["게시 대기", hv.pendingCount], ["오늘 게시", hvToday]]}
          note={funnel ? `24시간 게시 직전 탈락 ${compact(funnel.paths?.homeVerified?.rejected)}` : ""}
        />
        <LaneRow
          icon={<MessagesSquareIcon className="size-4" aria-hidden="true" />}
          name="내 글 대댓글"
          steps={[["게시 대기", ownQueue], ["오늘 게시", ownToday]]}
          note={funnel ? `24시간 게시 직전 탈락 ${compact(funnel.paths?.ownPost?.rejected)}` : ""}
        />
      </div>

      {/* D: funnel */}
      <Section
        title="24시간 퍼널"
        summary={funnel ? `수집 ${compact(s.collected)} → 게시 ${compact(s.posted)} (${pct(s.posted, s.collected)})` : "계산 중"}
        open={funnelOpen}
        onToggle={() => setFunnelOpen((v) => !v)}
        actions={(
          <Button type="button" size="sm" variant="ghost" disabled={funnelLoading} onClick={onRefreshFunnel}>
            <RefreshCwIcon data-icon="inline-start" className={funnelLoading ? "animate-spin" : ""} />
            다시 계산
          </Button>
        )}
      >
        <FunnelBody funnel={funnel} discovery={homeVerified?.lastDiscovery} commentDiscovery={terafabx?.commentDiscovery} />
      </Section>

      {/* E: live activity (detail) */}
      <Section title="실시간 파이프라인" summary="단계별 진행 상황 · 2초마다 갱신" open={liveOpen} onToggle={() => setLiveOpen((v) => !v)}>
        {liveBoardSlot}
      </Section>

      {/* A: unified list */}
      <div className="rounded-xl border">
        <div className="flex flex-col gap-3 border-b px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="댓글 목록 필터">
            {chips.map(([id, label]) => (
              <Button key={id} type="button" size="sm" role="tab" aria-selected={filter === id} variant={filter === id ? "secondary" : "ghost"} onClick={() => setFilter(id)}>
                {label}
              </Button>
            ))}
          </div>
          <div className="flex gap-2">
            <Select value={automationDate} onValueChange={onDateChange}>
              <SelectTrigger className="w-[150px]" size="sm" aria-label="게시 날짜">
                <SelectValue placeholder="날짜" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">전체 날짜</SelectItem>
                  {availableDates.map((date) => <SelectItem key={date} value={date}>{date}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={onSortChange}>
              <SelectTrigger className="w-[110px]" size="sm" aria-label="정렬">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="desc">최신순</SelectItem>
                <SelectItem value="asc">오래된순</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="px-4 py-2 text-xs text-muted-foreground">
          {filter === "rejected"
            ? "최근 24시간 탈락 (최대 60건, 날짜 필터 미적용)"
            : filter === "pending"
              ? "지금 게시 대기 중인 파란체크 초안 (날짜 필터 미적용)"
              : `게시 기록은 ${automationDate === "all" ? "전체 날짜" : automationDate} 기준 · 대기 초안 포함`}
          {` · ${compact(rows.length)}건`}
        </div>
        {rows.length ? (
          <div className="divide-y border-t">
            {rows.map((row) => <ListRow key={row.key} row={row} />)}
          </div>
        ) : (
          <div className="border-t p-6 text-sm text-muted-foreground">표시할 항목이 없습니다.</div>
        )}
      </div>
    </div>
  );
}
