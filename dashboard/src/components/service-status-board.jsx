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
          {services.map((service) => (
            <ServiceCard key={service.id} service={service} windowMinutes={data.windowMinutes} />
          ))}
        </div>
      )}
    </div>
  );
}

export default ServiceStatusBoard;
