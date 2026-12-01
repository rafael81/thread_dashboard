// 성과 화면 (x-autopilot 성과 메뉴 포팅, 2026-12-01).
// 기간(오늘/7일/30일), 총 조회·평균 조회·반응률, 게시 시각별 평균 조회, 팔로워 추이, 시리즈별 성과, 정렬되는 글별 표.
import React, { useEffect, useMemo, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon, ExternalLinkIcon } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const fmtNum = (v) => (v == null ? "-" : Number(v).toLocaleString("ko-KR"));
const fmtCompact = (v) => {
  if (v == null) return "-";
  const n = Number(v);
  if (n >= 1e8) return `${(n / 1e8).toFixed(1).replace(/\.0$/, "")}억`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(1).replace(/\.0$/, "")}만`;
  return n.toLocaleString("ko-KR");
};
const fmtPct = (v, d = 1) => (v == null ? "-" : `${(v * 100).toFixed(d)}%`);
const fmtLocal = (iso) => (iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "-");
const fmtDay = (day) => (day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : "");
function fmtRelative(iso) {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}시간 전` : `${Math.round(h / 24)}일 전`;
}

const COLUMNS = [
  { key: "postedAt", label: "게시 시각", align: "left" },
  { key: "views", label: "조회" },
  { key: "likes", label: "좋아요" },
  { key: "replies", label: "답글" },
  { key: "reposts", label: "리포스트" },
  { key: "bookmarks", label: "북마크" },
  { key: "engagementRate", label: "반응률" },
];

const AXIS = { stroke: "var(--muted-foreground)", fontSize: 11, tickLine: false, axisLine: false };

function TooltipBox({ active, payload, label, labelFormat, valueLabel, valueFormat = fmtNum }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">
      <div className="text-muted-foreground">{labelFormat ? labelFormat(label) : label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="mt-0.5 flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span>{valueLabel || p.name}</span>
          <span className="ml-auto pl-3 font-semibold tabular-nums">{p.value == null ? "-" : valueFormat(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

function TrendArea({ data, dataKey, label, labelFormat, height = 220 }) {
  const color = "var(--series-1)";
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`perf-fill-${dataKey}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.18} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="day" {...AXIS} tickFormatter={labelFormat} minTickGap={16} />
          <YAxis {...AXIS} width={52} domain={["dataMin - 5", "dataMax + 5"]} allowDecimals={false} tickFormatter={fmtNum} />
          <Tooltip cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }} content={<TooltipBox labelFormat={labelFormat} valueLabel={label} />} />
          <Area type="monotone" dataKey={dataKey} name={label} stroke={color} strokeWidth={2} fill={`url(#perf-fill-${dataKey})`} connectNulls
            dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function ColumnBars({ data, dataKey, xKey, label, labelFormat, valueFormat = fmtCompact, height = 220 }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey={xKey} {...AXIS} tickFormatter={labelFormat} interval="preserveStartEnd" />
          <YAxis {...AXIS} width={52} allowDecimals={false} tickFormatter={valueFormat} />
          <Tooltip cursor={{ fill: "var(--muted)" }} content={<TooltipBox labelFormat={labelFormat} valueLabel={label} valueFormat={fmtNum} />} />
          <Bar dataKey={dataKey} name={label} fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PerformanceBoard() {
  const [days, setDays] = useState("7");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [sort, setSort] = useState({ key: "views", dir: -1 });

  useEffect(() => {
    let alive = true;
    setData(null);
    const load = () => fetch(`/api/performance?days=${days}`)
      .then(async (r) => { const j = await r.json(); if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`); return j; })
      .then((d) => { if (alive) { setData(d); setError(""); } })
      .catch((e) => { if (alive) setError(e.message); });
    load();
    const t = setInterval(load, 60000);
    return () => { alive = false; clearInterval(t); };
  }, [days]);

  const rows = useMemo(() => {
    if (!data) return [];
    const v = (p) => (sort.key === "postedAt" ? p.postedAt : p[sort.key] ?? -1);
    return [...data.posts].sort((a, b) => (v(a) > v(b) ? 1 : v(a) < v(b) ? -1 : 0) * sort.dir);
  }, [data, sort]);

  const t = data?.totals;
  const hours = data ? Array.from({ length: 24 }, (_, h) => ({ hour: h, avgViews: data.byHour.find((x) => x.key === h)?.avgViews ?? null })) : [];
  const maxSeries = data ? Math.max(1, ...data.bySeries.map((s) => s.avgViews)) : 1;

  return (
    <div className="space-y-6 px-4 lg:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">성과</h2>
          <p className="text-sm text-muted-foreground">
            @{data?.handle || "terafabXai"} · 글 조회·반응과 팔로워 변화
            {data?.account ? ` · 팔로워 ${fmtNum(data.account.followers)}` : ""}
            {data?.lastCollectedAt ? ` · ${fmtRelative(data.lastCollectedAt)} 갱신` : ""}
          </p>
        </div>
        <Tabs value={days} onValueChange={setDays}>
          <TabsList>
            <TabsTrigger value="1">오늘</TabsTrigger>
            <TabsTrigger value="7">7일</TabsTrigger>
            <TabsTrigger value="30">30일</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
      {!data ? <PerfSkeleton /> : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="게시한 글" value={fmtNum(t.posts)} foot={`조회수 측정 ${t.measured}편`} />
            <Stat label="총 조회수" value={fmtCompact(t.views)} foot={`좋아요 ${fmtNum(t.likes)} · 답글 ${fmtNum(t.replies)}`} />
            <Stat label="글당 평균 조회" value={fmtCompact(t.avgViews)} foot={`북마크 ${fmtNum(t.bookmarks)} · 리포스트 ${fmtNum(t.reposts)}`} />
            <Stat label="반응률" value={fmtPct(t.engagementRate, 2)} foot="(좋아요+답글+리포스트+북마크) ÷ 조회" />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">게시 시각별 평균 조회</CardTitle>
                <CardDescription>한국 시간 · 글을 올린 시각 기준</CardDescription>
              </CardHeader>
              <CardContent>
                {data.byHour.length
                  ? <ColumnBars data={hours} dataKey="avgViews" xKey="hour" label="평균 조회" labelFormat={(h) => `${h}시`} />
                  : <ChartEmpty>조회수를 모으는 중입니다.</ChartEmpty>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">팔로워 추이</CardTitle>
                <CardDescription>하루 마지막 기록</CardDescription>
              </CardHeader>
              <CardContent>
                {data.followers.filter((d) => d.followers != null).length >= 2
                  ? <TrendArea data={data.followers} dataKey="followers" label="팔로워" labelFormat={fmtDay} />
                  : <ChartEmpty>팔로워 수는 30분마다 기록합니다. 이틀째부터 그래프가 그려집니다.</ChartEmpty>}
              </CardContent>
            </Card>
          </div>

          <Card className="gap-0 pb-0">
            <CardHeader className="pb-4">
              <CardTitle className="text-base">시리즈별 성과</CardTitle>
              <CardDescription>조회수를 잰 글만 · 평균 조회 높은 순</CardDescription>
            </CardHeader>
            <div className="divide-y border-t">
              {data.bySeries.length === 0 && <p className="px-6 py-4 text-sm text-muted-foreground">아직 측정된 글이 없습니다.</p>}
              {data.bySeries.map((s) => (
                <div key={s.key} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-4 px-6 py-3 text-sm">
                  <span className="truncate font-medium" title={s.key}>{s.key}</span>
                  <div className="flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full" style={{ width: `${(100 * s.avgViews) / maxSeries}%`, background: "var(--series-1)" }} />
                    </div>
                    <span className="w-16 text-right font-semibold tabular-nums">{fmtCompact(s.avgViews)}</span>
                  </div>
                  <span className="w-32 text-right text-xs text-muted-foreground tabular-nums">{s.posts}편 · 반응률 {fmtPct(s.engagementRate)}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle className="text-base">글별 성과</CardTitle>
              <CardAction className="text-xs text-muted-foreground">열 제목을 눌러 정렬</CardAction>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-6">글</TableHead>
                    {COLUMNS.map((c) => (
                      <TableHead key={c.key} className={c.align === "left" ? "" : "text-right"}>
                        <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? -s.dir : -1 }))}>
                          {c.label}
                          {sort.key === c.key ? (sort.dir < 0 ? <ArrowDownIcon className="size-3" /> : <ArrowUpIcon className="size-3" />) : <ChevronsUpDownIcon className="size-3 opacity-40" />}
                        </button>
                      </TableHead>
                    ))}
                    <TableHead className="pr-6" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow key={p.statusId}>
                      <TableCell className="max-w-[280px] pl-6">
                        <a href={p.url} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{p.preview || "(본문 없음)"}</a>
                        <p className="text-xs text-muted-foreground">{p.series}</p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{fmtLocal(p.postedAt)}</TableCell>
                      {["views", "likes", "replies", "reposts", "bookmarks"].map((k) => (
                        <TableCell key={k} className={`text-right tabular-nums ${k === "views" ? "font-semibold" : ""}`}>{p.measured ? fmtNum(p[k]) : <span className="text-muted-foreground">측정 전</span>}</TableCell>
                      ))}
                      <TableCell className="text-right tabular-nums">{fmtPct(p.engagementRate)}</TableCell>
                      <TableCell className="pr-6 text-right">
                        <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex text-muted-foreground hover:text-foreground" aria-label="X에서 보기"><ExternalLinkIcon className="size-4" /></a>
                      </TableCell>
                    </TableRow>
                  ))}
                  {rows.length === 0 && <TableRow><TableCell colSpan={COLUMNS.length + 2} className="h-24 text-center text-muted-foreground">이 기간에 게시한 글이 없습니다.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, foot }) {
  return (
    <Card className="gap-2">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl font-semibold tabular-nums">{value}</CardTitle>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground">{foot}</CardContent>
    </Card>
  );
}

function ChartEmpty({ children }) {
  return <div className="flex h-[220px] items-center justify-center rounded-lg border border-dashed px-6 text-center text-sm text-muted-foreground">{children}</div>;
}

function PerfSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><Skeleton className="h-72 rounded-xl" /><Skeleton className="h-72 rounded-xl" /></div>
    </div>
  );
}
