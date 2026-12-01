import React from "react";
import { ActivityIcon, Loader2Icon, RefreshCwIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatKstDateTime } from "@/lib/automation-metrics.mjs";

const STATUS = {
  ok: { label: "정상", className: "bg-emerald-600 text-white hover:bg-emerald-600" },
  degraded: { label: "불안정", className: "bg-amber-500 text-white hover:bg-amber-500" },
  down: { label: "장애", className: "bg-red-600 text-white hover:bg-red-600" },
  idle: { label: "최근 호출 없음", className: "bg-muted text-muted-foreground hover:bg-muted" },
};

function ago(iso) {
  if (!iso) return "-";
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  return `${hours}시간 ${minutes % 60}분 전`;
}

function ServiceCard({ service, windowMinutes }) {
  const status = STATUS[service.status] || STATUS.idle;
  const total = service.okCount + service.errorCount;
  const rate = total ? Math.round((service.okCount / total) * 100) : null;
  return (
    <Card className="@container/card">
      <CardHeader className="gap-1">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-base">{service.name}</CardTitle>
          <Badge className={status.className}>{status.label}</Badge>
        </div>
        <CardDescription className="break-all">{service.host} · {service.purpose}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <div className="grid grid-cols-3 gap-2">
          <div>
            <div className="text-muted-foreground text-xs">최근 {windowMinutes}분 성공</div>
            <div className="text-lg font-semibold tabular-nums">{service.okCount}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs">실패</div>
            <div className={`text-lg font-semibold tabular-nums ${service.errorCount ? "text-red-600" : ""}`}>{service.errorCount}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs">성공률</div>
            <div className="text-lg font-semibold tabular-nums">{rate === null ? "-" : `${rate}%`}</div>
          </div>
        </div>
        {service.id === "conversation" ? (
          <div className="text-muted-foreground text-xs">
            최근 {windowMinutes}분 404 응답 {service.notFoundCount}건 · 404로 제외 중인 내 글 {service.ignoredRootCount ?? 0}개
          </div>
        ) : null}
        <div className="grid gap-1 text-xs">
          <div><span className="text-muted-foreground">마지막 성공 </span>{service.lastOkAt ? `${formatKstDateTime(service.lastOkAt)} (${ago(service.lastOkAt)})` : "-"}</div>
          {service.probe ? (
            <div>
              <span className="text-muted-foreground">실시간 점검 </span>
              {service.probe.ok ? `응답 ${service.probe.latencyMs}ms` : <span className="text-red-600">실패 ({service.probe.error})</span>}
            </div>
          ) : null}
          {service.lastErrorAt ? (
            <div className="break-all">
              <span className="text-muted-foreground">마지막 실패 </span>
              {formatKstDateTime(service.lastErrorAt)} ({ago(service.lastErrorAt)}) · {service.lastError}
            </div>
          ) : null}
        </div>
        {service.recentErrors?.length ? (
          <details className="text-xs">
            <summary className="text-muted-foreground cursor-pointer">최근 실패 {service.recentErrors.length}건</summary>
            <ul className="mt-1 grid gap-1">
              {service.recentErrors.map((item) => (
                <li key={`${item.ts}-${item.error}`} className="break-all">{formatKstDateTime(item.ts)} · {item.error}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}


const CF_LEVEL = {
  ok: { label: "여유", className: "bg-emerald-600 text-white hover:bg-emerald-600", bar: "bg-emerald-600" },
  warn: { label: "주의", className: "bg-amber-500 text-white hover:bg-amber-500", bar: "bg-amber-500" },
  danger: { label: "위험", className: "bg-red-600 text-white hover:bg-red-600", bar: "bg-red-600" },
  over: { label: "포함량 초과", className: "bg-red-700 text-white hover:bg-red-700", bar: "bg-red-700" },
};

const fmtInt = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString("ko-KR") : "-");
const fmtPct = (r) => (Number.isFinite(Number(r)) ? `${(Number(r) * 100).toFixed(1)}%` : "-");
const fmtUsd = (n) => `$${Number(n || 0).toFixed(2)}`;
const fmtBig = (n) => {
  const v = Number(n || 0);
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 1 : 2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return String(Math.round(v));
};

function UsageMeter({ title, unit, m, thresholds }) {
  const level = CF_LEVEL[m.level] || CF_LEVEL.ok;
  const usedPct = Math.min(100, m.ratio * 100);
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs tabular-nums">
          <span className="font-semibold">{fmtBig(m.used)}</span>
          <span className="text-muted-foreground"> / {fmtBig(m.included)} {unit} · 사용 {fmtPct(m.ratio)}</span>
        </div>
      </div>
      <div className="bg-muted relative h-2.5 w-full overflow-hidden rounded-full">
        <div className={`absolute inset-y-0 left-0 ${level.bar}`} style={{ width: `${usedPct}%` }} />
        {[thresholds.warnRatio, thresholds.dangerRatio].map((t) => (
          <div key={t} className="bg-foreground/40 absolute inset-y-0 w-px" style={{ left: `${t * 100}%` }} />
        ))}
      </div>
      <div className="text-muted-foreground flex flex-wrap justify-between gap-x-3 text-xs">
        <span>월말 예상 <span className={`font-medium ${m.projectedLevel === "ok" ? "text-foreground" : "text-red-600"}`}>{fmtBig(m.projected)} ({fmtPct(m.projectedRatio)})</span></span>
        {m.projectedOverageUsd > 0 ? <span className="text-red-600">예상 초과요금 {fmtUsd(m.projectedOverageUsd)}</span> : null}
      </div>
    </div>
  );
}

function CloudflareUsageCard({ cf }) {
  if (!cf) return null;
  if (!cf.ok) {
    return (
      <Card className="@container/card">
        <CardHeader className="gap-1">
          <div className="flex items-start justify-between gap-2">
            <CardTitle className="text-base">Cloudflare Workers 사용량</CardTitle>
            <Badge className={STATUS.down.className}>조회 실패</Badge>
          </div>
          <CardDescription className="break-all">{cf.error}</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  const level = CF_LEVEL[cf.level] || CF_LEVEL.ok;
  const proj = CF_LEVEL[cf.projectedLevel] || CF_LEVEL.ok;
  const periodEnd = new Date(Date.parse(cf.period.end) - 1);
  return (
    <Card className="@container/card">
      <CardHeader className="gap-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-base">Cloudflare Workers 사용량</CardTitle>
          <div className="flex gap-1">
            <Badge className={level.className}>현재 {level.label}</Badge>
            <Badge className={proj.className}>월말 예상 {proj.label}</Badge>
          </div>
        </div>
        <CardDescription>
          {cf.plan === "free" ? "Free 플랜 (하루 10만 요청)" : "Workers Paid 플랜 포함량 기준"} · 청구 기간 {cf.period.start.slice(0, 10)} ~ {periodEnd.toISOString().slice(0, 10)} (UTC, {fmtPct(cf.period.elapsedRatio)} 경과)
          · 주의 {Math.round(cf.thresholds.warnRatio * 100)}% / 위험 {Math.round(cf.thresholds.dangerRatio * 100)}%
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        {cf.stale ? <div className="text-xs text-amber-600">최신 조회 실패 · 이전 값 표시 중 ({cf.error})</div> : null}
        {cf.plan === "free" ? (
          <UsageMeter title="오늘 요청 (UTC)" unit="건" m={{ used: cf.freeDaily.used, included: cf.freeDaily.limit, ratio: cf.freeDaily.ratio, projected: cf.freeDaily.used, projectedRatio: cf.freeDaily.ratio, level: cf.freeDaily.level, projectedLevel: cf.freeDaily.level }} thresholds={cf.thresholds} />
        ) : (
          <>
            <UsageMeter title="CPU 시간" unit="ms" m={cf.cpuMs} thresholds={cf.thresholds} />
            <UsageMeter title="요청 수" unit="건" m={cf.requests} thresholds={cf.thresholds} />
          </>
        )}
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div>
            <div className="text-muted-foreground">오늘(UTC) 요청</div>
            <div className="font-semibold tabular-nums">{fmtInt(cf.today?.requests)}</div>
          </div>
          <div>
            <div className="text-muted-foreground">7일 평균 / 일</div>
            <div className="font-semibold tabular-nums">{fmtBig(cf.last7dDailyAvg?.requests)} 건 · {fmtBig(cf.last7dDailyAvg?.cpuMs)} ms</div>
          </div>
          <div>
            <div className="text-muted-foreground">현재 초과요금</div>
            <div className={`font-semibold tabular-nums ${cf.estimatedOverageUsd > 0 ? "text-red-600" : ""}`}>{fmtUsd(cf.estimatedOverageUsd)}</div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-muted-foreground">
              <tr className="text-left">
                <th className="py-1 pr-2 font-normal">워커 (이번 기간)</th>
                <th className="py-1 pr-2 text-right font-normal">요청</th>
                <th className="py-1 pr-2 text-right font-normal">CPU ms</th>
                <th className="py-1 text-right font-normal">CPU 비중</th>
              </tr>
            </thead>
            <tbody>
              {cf.scripts.map((s) => (
                <tr key={s.script} className="border-t">
                  <td className="py-1 pr-2 font-mono">{s.script}</td>
                  <td className="py-1 pr-2 text-right tabular-nums">{fmtInt(s.requests)}</td>
                  <td className="py-1 pr-2 text-right tabular-nums">{fmtInt(s.cpuMs)}</td>
                  <td className="py-1 text-right tabular-nums">{fmtPct(cf.cpuMs.used ? s.cpuMs / cf.cpuMs.used : 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="text-muted-foreground text-xs">
          {formatKstDateTime(cf.checkedAt)} 조회 ({ago(cf.checkedAt)}) · 10분 캐시 · 월말 예상 = 지금까지 + 최근 7일 평균 속도 × 남은 기간 · 계정 전체 워커 합산
        </div>
      </CardContent>
    </Card>
  );
}

export function ServiceStatusBoard({ data, loading, error, busy, onReload }) {
  const services = data?.services || [];
  return (
    <div className="grid gap-4 px-4 lg:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-muted-foreground flex items-center gap-2 text-sm">
          <ActivityIcon className="size-4" />
          {data?.checkedAt ? `${formatKstDateTime(data.checkedAt)} 기준 · 최근 ${data.windowMinutes}분 호출 기록과 실시간 점검` : "상태 확인 중"}
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={onReload}>
          {busy ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
          다시 점검
        </Button>
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>상태 조회 실패</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {loading && !services.length ? (
        <div className="text-muted-foreground text-sm">불러오는 중…</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 @xl/main:grid-cols-2 @5xl/main:grid-cols-3">
          {data?.cloudflare ? (
            <div className="@xl/main:col-span-2 @5xl/main:col-span-3">
              <CloudflareUsageCard cf={data.cloudflare} />
            </div>
          ) : null}
          {services.map((service) => (
            <ServiceCard key={service.id} service={service} windowMinutes={data.windowMinutes} />
          ))}
        </div>
      )}
    </div>
  );
}

export default ServiceStatusBoard;
