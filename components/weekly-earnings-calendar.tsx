"use client";

import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarDays,
  RefreshCcw,
  Search
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

type EarningsStatus = "reported" | "upcoming";
type EarningsSession = "pre-market" | "regular" | "after-hours" | "unknown";

type Earning = {
  symbol: string;
  date: string;
  companyName: string | null;
  sector: string | null;
  marketCap: number | null;
  beta: number | null;
  volume: number | null;
  exchange: string | null;
  importanceReasons: string[];
  earningsSession: EarningsSession;
  earningsTime: string | null;
  epsActual: number | null;
  epsEstimated: number | null;
  revenueActual: number | null;
  revenueEstimated: number | null;
  lastUpdated: string | null;
  status: EarningsStatus;
};

type EarningsResponse = {
  data?: Earning[];
  meta?: {
    rawCount: number;
    filteredCount: number;
    universeSize: number;
    pagesFetched: number;
  };
  error?: string;
};

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const MAX_VISIBLE_PER_DAY = 5;

function startOfWeek(date: Date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  const day = copy.getDay();
  const distanceFromMonday = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + distanceFromMonday);
  return copy;
}

function addDays(date: Date, days: number) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function formatApiDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatMonthDay(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric"
  }).format(date);
}

function formatWeekRange(days: Date[]) {
  const [first] = days;
  const last = days[days.length - 1];
  const sameMonth = first.getMonth() === last.getMonth();
  const year = last.getFullYear();

  if (sameMonth) {
    return `${new Intl.DateTimeFormat("en-US", { month: "short" }).format(first)} ${first.getDate()} - ${last.getDate()}, ${year}`;
  }

  return `${formatMonthDay(first)} - ${formatMonthDay(last)}, ${year}`;
}

function formatNumber(value: number | null, options: Intl.NumberFormatOptions = {}) {
  if (value === null) {
    return "--";
  }

  return new Intl.NumberFormat("en-US", options).format(value);
}

function formatCurrency(value: number | null) {
  if (value === null) {
    return "--";
  }

  const absolute = Math.abs(value);
  if (absolute >= 1_000_000_000) {
    return `$${formatNumber(value / 1_000_000_000, {
      maximumFractionDigits: 2,
      minimumFractionDigits: 0
    })}B`;
  }

  if (absolute >= 1_000_000) {
    return `$${formatNumber(value / 1_000_000, {
      maximumFractionDigits: 2,
      minimumFractionDigits: 0
    })}M`;
  }

  return `$${formatNumber(value, {
    maximumFractionDigits: 0
  })}`;
}

function getStatusLabel(status: EarningsStatus) {
  return status === "reported" ? "Reported" : "Upcoming";
}

function getSessionLabel(session: EarningsSession) {
  const labels: Record<EarningsSession, string> = {
    "pre-market": "盘前",
    regular: "盘中",
    "after-hours": "盘后",
    unknown: "待定"
  };

  return labels[session];
}

function getSessionClasses(session: EarningsSession) {
  const classes: Record<EarningsSession, string> = {
    "pre-market": "bg-teal/10 text-teal ring-teal/20",
    regular: "bg-amber/15 text-amber ring-amber/25",
    "after-hours": "bg-coral/10 text-coral ring-coral/20",
    unknown: "bg-slate-100 text-slate-500 ring-slate-200"
  };

  return classes[session];
}

export function WeeklyEarningsCalendar() {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [query, setQuery] = useState("");
  const [earnings, setEarnings] = useState<Earning[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastLoaded, setLastLoaded] = useState<Date | null>(null);
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [expandedDates, setExpandedDates] = useState<Set<string>>(() => new Set());

  const days = useMemo(
    () => Array.from({ length: 5 }, (_, index) => addDays(weekStart, index)),
    [weekStart]
  );

  const from = formatApiDate(days[0]);
  const to = formatApiDate(days[days.length - 1]);

  const loadEarnings = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/earnings?from=${from}&to=${to}&page=0`);
      const payload = (await response.json()) as EarningsResponse;

      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to load earnings.");
      }

      setEarnings(payload.data ?? []);
      setLastLoaded(new Date());
    } catch (requestError) {
      setEarnings([]);
      setError(requestError instanceof Error ? requestError.message : "Unable to load earnings.");
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void loadEarnings();
  }, [loadEarnings, refreshIndex]);

  useEffect(() => {
    setExpandedDates(new Set());
  }, [from, to, query]);

  const filteredEarnings = useMemo(() => {
    const cleanQuery = query.trim().toUpperCase();
    if (!cleanQuery) {
      return earnings;
    }

    return earnings.filter((earning) => {
      const companyName = earning.companyName?.toUpperCase() ?? "";
      return earning.symbol.includes(cleanQuery) || companyName.includes(cleanQuery);
    });
  }, [earnings, query]);

  const earningsByDate = useMemo(() => {
    return filteredEarnings.reduce<Record<string, Earning[]>>((groups, earning) => {
      groups[earning.date] = groups[earning.date] ?? [];
      groups[earning.date].push(earning);
      return groups;
    }, {});
  }, [filteredEarnings]);

  const selectedEarning = filteredEarnings[0] ?? null;
  const toggleDate = useCallback((dateKey: string) => {
    setExpandedDates((current) => {
      const next = new Set(current);
      if (next.has(dateKey)) {
        next.delete(dateKey);
      } else {
        next.add(dateKey);
      }
      return next;
    });
  }, []);

  return (
    <main className="min-h-screen bg-shell text-ink">
      <header className="sticky top-0 z-10 border-b border-line/80 bg-white/92 backdrop-blur-xl">
        <div className="mx-auto flex h-20 max-w-[1440px] items-center gap-4 px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-md border border-teal/20 bg-teal/10 text-teal">
              <BarChart3 aria-hidden className="h-5 w-5" strokeWidth={2.4} />
            </div>
            <div>
              <h1 className="text-[22px] font-semibold leading-none tracking-normal text-slate-950">
                EarningStrat
              </h1>
            </div>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <IconButton
              label="Previous week"
              onClick={() => setWeekStart((current) => addDays(current, -7))}
            >
              <ArrowLeft aria-hidden className="h-5 w-5" />
            </IconButton>
            <div className="flex h-11 items-center gap-3 rounded-md border border-line bg-white px-4 shadow-sm">
              <CalendarDays aria-hidden className="h-4 w-4 text-slate-500" />
              <span className="text-[15px] font-semibold text-slate-900">{formatWeekRange(days)}</span>
            </div>
            <IconButton
              label="Next week"
              onClick={() => setWeekStart((current) => addDays(current, 7))}
            >
              <ArrowRight aria-hidden className="h-5 w-5" />
            </IconButton>
          </div>

          <div className="ml-auto hidden w-[310px] items-center gap-2 rounded-md border border-line bg-white px-3 shadow-sm lg:flex">
            <Search aria-hidden className="h-4 w-4 text-slate-400" />
            <input
              aria-label="Search ticker"
              className="h-11 min-w-0 flex-1 bg-transparent text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400"
              placeholder="Search ticker or company..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          <IconButton label="Refresh earnings" onClick={() => setRefreshIndex((value) => value + 1)}>
            <RefreshCcw aria-hidden className={`h-5 w-5 ${loading ? "animate-spin" : ""}`} />
          </IconButton>
        </div>

        <div className="mx-auto flex max-w-[1440px] flex-col gap-3 border-t border-line/70 px-6 py-3 md:hidden">
          <div className="flex items-center justify-between gap-2">
            <IconButton
              label="Previous week"
              onClick={() => setWeekStart((current) => addDays(current, -7))}
            >
              <ArrowLeft aria-hidden className="h-5 w-5" />
            </IconButton>
            <div className="text-sm font-semibold text-slate-900">{formatWeekRange(days)}</div>
            <IconButton
              label="Next week"
              onClick={() => setWeekStart((current) => addDays(current, 7))}
            >
              <ArrowRight aria-hidden className="h-5 w-5" />
            </IconButton>
          </div>
          <div className="flex h-11 items-center gap-2 rounded-md border border-line bg-white px-3 shadow-sm">
            <Search aria-hidden className="h-4 w-4 text-slate-400" />
            <input
              aria-label="Search ticker"
              className="min-w-0 flex-1 bg-transparent text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400"
              placeholder="Search ticker or company..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {error ? (
          <StatePanel
            title="Earnings data is not connected yet"
            description={error}
            actionLabel="Try again"
            onAction={() => setRefreshIndex((value) => value + 1)}
          />
        ) : null}

        {!error && loading ? <LoadingCalendar /> : null}

        {!error && !loading ? (
          <>
            <div className="grid gap-0 overflow-hidden rounded-lg border border-line bg-white shadow-soft lg:grid-cols-5">
              {days.map((day, index) => {
                const dateKey = formatApiDate(day);
                const dayEarnings = earningsByDate[dateKey] ?? [];
                return (
                  <DayColumn
                    key={dateKey}
                    date={day}
                    weekday={WEEKDAYS[index]}
                    earnings={dayEarnings}
                    expanded={expandedDates.has(dateKey)}
                    onToggle={() => toggleDate(dateKey)}
                  />
                );
              })}
            </div>

            {filteredEarnings.length === 0 ? (
              <StatePanel
                compact
                title="No earnings found for this view"
                description={
                  query
                    ? `No major company matched "${query.trim()}".`
                    : "There are no major US-listed earnings on this week's calendar."
                }
              />
            ) : null}

            <Footer selectedEarning={selectedEarning} lastLoaded={lastLoaded} />
          </>
        ) : null}
      </section>
    </main>
  );
}

function DayColumn({
  date,
  weekday,
  earnings,
  expanded,
  onToggle
}: {
  date: Date;
  weekday: string;
  earnings: Earning[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const visible = expanded ? earnings : earnings.slice(0, MAX_VISIBLE_PER_DAY);
  const remaining = earnings.length - MAX_VISIBLE_PER_DAY;
  const hasMore = remaining > 0;

  return (
    <section className="min-h-[640px] border-line bg-white p-4 lg:border-r lg:last:border-r-0">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[12px] font-bold uppercase leading-none text-slate-800">{weekday}</h3>
          <p className="mt-1 text-[15px] font-semibold text-slate-950">{formatMonthDay(date)}</p>
        </div>
        <div className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
          {earnings.length}
        </div>
      </div>

      <div className="space-y-2">
        {visible.length > 0 ? (
          visible.map((earning) => <EarningCard key={`${earning.date}-${earning.symbol}`} earning={earning} />)
        ) : (
          <div className="rounded-md border border-dashed border-line bg-slate-50/60 px-3 py-8 text-center text-sm font-medium text-slate-400">
            No earnings
          </div>
        )}

        {hasMore ? (
          <button
            aria-expanded={expanded}
            className="flex h-10 w-full items-center justify-center rounded-md border border-transparent text-sm font-semibold text-slate-600 transition hover:border-line hover:bg-slate-50 hover:text-slate-950 focus:outline-none focus:ring-2 focus:ring-teal/30"
            type="button"
            onClick={onToggle}
          >
            {expanded ? "Show less" : `+ ${remaining} more`}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function EarningCard({ earning }: { earning: Earning }) {
  const reported = earning.status === "reported";
  const epsValue = reported ? earning.epsActual : earning.epsEstimated;
  const revenueValue = reported ? earning.revenueActual : earning.revenueEstimated;

  return (
    <article className="group rounded-md border border-line bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_10px_28px_rgba(15,23,42,0.08)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-[15px] font-bold leading-5 text-slate-950">{earning.symbol}</div>
          <div className="mt-0.5 truncate text-xs font-semibold text-slate-600">
            {earning.companyName ?? "Company name not provided"}
          </div>
          <div className="mt-0.5 text-[11px] font-medium text-slate-400">{getStatusLabel(earning.status)}</div>
        </div>
        <span
          className={`rounded-md px-2 py-1 text-[11px] font-bold ring-1 ${getSessionClasses(earning.earningsSession)}`}
          title={earning.earningsTime ?? "Earnings time not provided"}
        >
          {getSessionLabel(earning.earningsSession)}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-end gap-3">
        <Metric label={reported ? "EPS Act." : "EPS Est."} value={formatNumber(epsValue, { maximumFractionDigits: 2 })} />
        <span className="h-8 w-px bg-line" aria-hidden />
        <Metric label={reported ? "Rev. Act." : "Rev. Est."} value={formatCurrency(revenueValue)} />
      </div>
    </article>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] font-semibold text-slate-500">{label}</div>
      <div className="mt-1 text-[14px] font-semibold text-slate-950">{value}</div>
    </div>
  );
}

function Footer({
  selectedEarning,
  lastLoaded
}: {
  selectedEarning: Earning | null;
  lastLoaded: Date | null;
}) {
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-lg border border-line bg-white px-4 py-3 text-sm text-slate-600 shadow-sm lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-4">
        <span className="font-semibold text-slate-800">Status:</span>
        <LegendDot className="bg-emerald-300" label="Upcoming" />
        <LegendDot className="bg-slate-300" label="Reported" />
        <span className="hidden h-4 w-px bg-line sm:inline-block" aria-hidden />
        <span className="text-xs font-medium text-slate-500">Showing major US-listed stocks only</span>
      </div>
      <div className="text-xs font-medium text-slate-500">
        {selectedEarning
          ? `${selectedEarning.symbol} updated ${selectedEarning.lastUpdated ?? "not provided"}`
          : lastLoaded
            ? `Updated ${lastLoaded.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : "Waiting for data"}
      </div>
      <div className="hidden text-xs font-medium text-slate-500 lg:block">
        {selectedEarning
          ? lastLoaded
            ? `Loaded ${lastLoaded.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : "Waiting for data"
          : "Filtered by index membership, market cap, beta, and volume"}
      </div>
    </div>
  );
}

function LegendDot({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`h-2.5 w-2.5 rounded-full ${className}`} aria-hidden />
      <span className="text-xs font-medium text-slate-500">{label}</span>
    </span>
  );
}

function IconButton({
  label,
  onClick,
  children
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      aria-label={label}
      className="grid h-11 w-11 place-items-center rounded-md border border-line bg-white text-slate-700 shadow-sm transition hover:border-slate-300 hover:text-slate-950 focus:outline-none focus:ring-2 focus:ring-teal/35"
      type="button"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function StatePanel({
  title,
  description,
  actionLabel,
  onAction,
  compact = false
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border border-line bg-white text-center shadow-sm ${
        compact ? "mt-4 px-6 py-8" : "px-6 py-16"
      }`}
    >
      <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
      <p className="mx-auto mt-2 max-w-xl text-sm font-medium leading-6 text-slate-500">{description}</p>
      {actionLabel && onAction ? (
        <button
          className="mt-5 rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-400"
          type="button"
          onClick={onAction}
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

function LoadingCalendar() {
  return (
    <div className="grid gap-0 overflow-hidden rounded-lg border border-line bg-white shadow-soft lg:grid-cols-5">
      {Array.from({ length: 5 }).map((_, dayIndex) => (
        <section key={dayIndex} className="min-h-[640px] border-line p-4 lg:border-r lg:last:border-r-0">
          <div className="mb-5 flex items-start justify-between">
            <div>
              <div className="h-3 w-20 animate-pulse rounded bg-slate-100" />
              <div className="mt-2 h-4 w-16 animate-pulse rounded bg-slate-100" />
            </div>
            <div className="h-7 w-10 animate-pulse rounded-md bg-slate-100" />
          </div>
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((__, cardIndex) => (
              <div key={cardIndex} className="rounded-md border border-line p-3">
                <div className="flex justify-between">
                  <div className="h-4 w-16 animate-pulse rounded bg-slate-100" />
                  <div className="h-6 w-12 animate-pulse rounded bg-slate-100" />
                </div>
                <div className="mt-3 h-3 w-20 animate-pulse rounded bg-slate-100" />
                <div className="mt-5 grid grid-cols-2 gap-4">
                  <div className="h-8 animate-pulse rounded bg-slate-100" />
                  <div className="h-8 animate-pulse rounded bg-slate-100" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
