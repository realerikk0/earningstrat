import { NextResponse } from "next/server";

const FMP_BASE_URL = "https://financialmodelingprep.com/stable";
const FMP_LEGACY_BASE_URL = "https://financialmodelingprep.com/api/v4";
const EARNINGS_PAGE_SIZE = 4000;
const MAX_EARNINGS_PAGES = 5;
const MAX_RANGE_DAYS = 7;
const UNIVERSE_REVALIDATE_SECONDS = 86_400;
const EARNINGS_REVALIDATE_SECONDS = 900;

const US_EXCHANGES = ["NASDAQ", "NYSE", "AMEX"] as const;
const NON_US_SUFFIXES = [
  ".AS",
  ".BA",
  ".BE",
  ".BK",
  ".BO",
  ".BR",
  ".CN",
  ".CO",
  ".DE",
  ".DU",
  ".F",
  ".HK",
  ".IL",
  ".IR",
  ".IS",
  ".JK",
  ".JO",
  ".KQ",
  ".KS",
  ".L",
  ".LS",
  ".MC",
  ".ME",
  ".MI",
  ".MX",
  ".NS",
  ".OL",
  ".PA",
  ".SA",
  ".SN",
  ".SS",
  ".ST",
  ".SW",
  ".SZ",
  ".T",
  ".TO",
  ".TWO",
  ".TW",
  ".V",
  ".VI",
  ".WA"
];

type FmpEarning = {
  symbol?: string;
  date?: string;
  time?: string | null;
  earningsTime?: string | null;
  timeOfDay?: string | null;
  session?: string | null;
  marketSession?: string | null;
  epsActual?: number | string | null;
  epsEstimated?: number | string | null;
  revenueActual?: number | string | null;
  revenueEstimated?: number | string | null;
  lastUpdated?: string | null;
};

type FmpConfirmedEarning = {
  symbol?: string;
  exchange?: string | null;
  time?: string | null;
  when?: string | null;
  date?: string | null;
  publicationDate?: string | null;
  title?: string | null;
  url?: string | null;
};

type EarningsSession = "pre-market" | "regular" | "after-hours" | "unknown";

type ConfirmedTiming = {
  time: string | null;
  when: string | null;
  exchange: string | null;
  title: string | null;
  url: string | null;
};

type FmpConstituent = {
  symbol?: string;
  name?: string;
  sector?: string | null;
};

type FmpScreenerCompany = {
  symbol?: string;
  companyName?: string;
  marketCap?: number | string | null;
  sector?: string | null;
  beta?: number | string | null;
  volume?: number | string | null;
  exchange?: string | null;
  exchangeShortName?: string | null;
  country?: string | null;
  isEtf?: boolean | string | null;
  isFund?: boolean | string | null;
  isActivelyTrading?: boolean | string | null;
};

type UniverseEntry = {
  symbol: string;
  companyName: string | null;
  sector: string | null;
  marketCap: number | null;
  beta: number | null;
  volume: number | null;
  exchange: string | null;
  importanceReasons: string[];
};

type NormalizedEarning = {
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
  status: "reported" | "upcoming";
};

class FmpRequestError extends Error {
  status: number;

  constructor(status: number, endpoint: string) {
    super(`FMP ${endpoint} request failed with status ${status}.`);
    this.status = status;
  }
}

function parseDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parsePage(value: string | null) {
  if (value === null || value === "") {
    return 0;
  }

  const page = Number(value);
  return Number.isInteger(page) && page >= 0 ? page : null;
}

function toNumber(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

function hasBlockedSuffix(symbol: string) {
  return NON_US_SUFFIXES.some((suffix) => symbol.endsWith(suffix));
}

function getRawEarningsTime(item: FmpEarning) {
  return item.time ?? item.earningsTime ?? item.timeOfDay ?? item.session ?? item.marketSession ?? null;
}

function parseClockMinutes(value: string) {
  const match = value.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b/i);
  if (!match) {
    return null;
  }

  const hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour > 23 || minute > 59) {
    return null;
  }

  const meridiem = match[3]?.toLowerCase().replaceAll(".", "");
  if (!meridiem) {
    return hour * 60 + minute;
  }

  const normalizedHour = meridiem === "pm" && hour < 12 ? hour + 12 : meridiem === "am" && hour === 12 ? 0 : hour;
  return normalizedHour * 60 + minute;
}

function normalizeEarningsSession(...rawValues: Array<string | null | undefined>): EarningsSession {
  const cleanValues = rawValues.filter((value): value is string => Boolean(value));
  if (cleanValues.length === 0) {
    return "unknown";
  }

  const value = cleanValues.join(" ").toLowerCase().trim();
  if (/\b(bmo|before|pre[-\s]?market|premarket|before[-\s]?open|morning)\b/.test(value)) {
    return "pre-market";
  }

  if (/\b(during|regular|market[-\s]?hours|intraday)\b/.test(value)) {
    return "regular";
  }

  if (/\b(amc|after|post[-\s]?market|postmarket|after[-\s]?hours|after[-\s]?close|evening)\b/.test(value)) {
    return "after-hours";
  }

  const minutes = cleanValues.map(parseClockMinutes).find((item) => item !== null) ?? null;
  if (minutes === null) {
    return "unknown";
  }

  if (minutes < 9 * 60 + 30) {
    return "pre-market";
  }

  if (minutes <= 16 * 60) {
    return "regular";
  }

  return "after-hours";
}

function getSessionRank(session: EarningsSession) {
  const ranks: Record<EarningsSession, number> = {
    "pre-market": 0,
    regular: 1,
    "after-hours": 2,
    unknown: 3
  };

  return ranks[session];
}

function mergeUniverseEntry(
  universe: Map<string, UniverseEntry>,
  symbol: string | undefined,
  values: Partial<Omit<UniverseEntry, "symbol" | "importanceReasons">>,
  reason: string
) {
  if (!symbol) {
    return;
  }

  const normalizedSymbol = symbol.toUpperCase();
  if (hasBlockedSuffix(normalizedSymbol)) {
    return;
  }

  const existing = universe.get(normalizedSymbol);
  if (existing) {
    existing.companyName = existing.companyName ?? values.companyName ?? null;
    existing.sector = existing.sector ?? values.sector ?? null;
    existing.marketCap = existing.marketCap ?? values.marketCap ?? null;
    existing.beta = existing.beta ?? values.beta ?? null;
    existing.volume = existing.volume ?? values.volume ?? null;
    existing.exchange = existing.exchange ?? values.exchange ?? null;

    if (!existing.importanceReasons.includes(reason)) {
      existing.importanceReasons.push(reason);
    }
    return;
  }

  universe.set(normalizedSymbol, {
    symbol: normalizedSymbol,
    companyName: values.companyName ?? null,
    sector: values.sector ?? null,
    marketCap: values.marketCap ?? null,
    beta: values.beta ?? null,
    volume: values.volume ?? null,
    exchange: values.exchange ?? null,
    importanceReasons: [reason]
  });
}

async function fetchFmpArray(
  endpoint: string,
  apiKey: string,
  params: Record<string, string | number | boolean | null | undefined> = {},
  revalidate: number
) {
  const url = new URL(`${FMP_BASE_URL}/${endpoint}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  });
  url.searchParams.set("apikey", apiKey);

  const response = await fetch(url, {
    headers: {
      accept: "application/json"
    },
    next: {
      revalidate
    }
  });

  if (!response.ok) {
    throw new FmpRequestError(response.status, endpoint);
  }

  const payload = (await response.json()) as unknown;
  if (!Array.isArray(payload)) {
    throw new Error(`Unexpected FMP ${endpoint} response shape.`);
  }

  return payload;
}

async function fetchLegacyFmpArray(
  endpoint: string,
  apiKey: string,
  params: Record<string, string | number | boolean | null | undefined> = {},
  revalidate: number
) {
  const url = new URL(`${FMP_LEGACY_BASE_URL}/${endpoint}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  });
  url.searchParams.set("apikey", apiKey);

  const response = await fetch(url, {
    headers: {
      accept: "application/json"
    },
    next: {
      revalidate
    }
  });

  if (!response.ok) {
    throw new FmpRequestError(response.status, endpoint);
  }

  const payload = (await response.json()) as unknown;
  if (!Array.isArray(payload)) {
    throw new Error(`Unexpected FMP ${endpoint} response shape.`);
  }

  return payload;
}

async function buildImportantUniverse(apiKey: string) {
  const universe = new Map<string, UniverseEntry>();
  const [sp500, nasdaq100, dowJones] = await Promise.all([
    fetchFmpArray("sp500-constituent", apiKey, {}, UNIVERSE_REVALIDATE_SECONDS),
    fetchFmpArray("nasdaq-constituent", apiKey, {}, UNIVERSE_REVALIDATE_SECONDS),
    fetchFmpArray("dowjones-constituent", apiKey, {}, UNIVERSE_REVALIDATE_SECONDS)
  ]);

  (sp500 as FmpConstituent[]).forEach((company) => {
    mergeUniverseEntry(
      universe,
      company.symbol,
      {
        companyName: company.name ?? null,
        sector: company.sector ?? null
      },
      "S&P 500"
    );
  });

  (nasdaq100 as FmpConstituent[]).forEach((company) => {
    mergeUniverseEntry(
      universe,
      company.symbol,
      {
        companyName: company.name ?? null,
        sector: company.sector ?? null
      },
      "Nasdaq-100"
    );
  });

  (dowJones as FmpConstituent[]).forEach((company) => {
    mergeUniverseEntry(
      universe,
      company.symbol,
      {
        companyName: company.name ?? null,
        sector: company.sector ?? null
      },
      "Dow Jones"
    );
  });

  const screenerRequests = US_EXCHANGES.flatMap((exchange) => [
    {
      exchange,
      reason: "Large cap",
      params: {
        exchange,
        marketCapMoreThan: 10_000_000_000
      }
    },
    {
      exchange,
      reason: "High beta",
      params: {
        exchange,
        betaMoreThan: 2,
        marketCapMoreThan: 2_000_000_000
      }
    },
    {
      exchange,
      reason: "High volume",
      params: {
        exchange,
        volumeMoreThan: 10_000_000,
        marketCapMoreThan: 2_000_000_000
      }
    }
  ]);

  const screenerResults = await Promise.all(
    screenerRequests.map(async (request) => ({
      reason: request.reason,
      companies: (await fetchFmpArray(
        "company-screener",
        apiKey,
        {
          ...request.params,
          isActivelyTrading: true,
          isEtf: false,
          isFund: false,
          limit: 10_000
        },
        UNIVERSE_REVALIDATE_SECONDS
      )) as FmpScreenerCompany[]
    }))
  );

  screenerResults.forEach(({ reason, companies }) => {
    companies.forEach((company) => {
      const exchange = company.exchangeShortName ?? company.exchange ?? null;
      mergeUniverseEntry(
        universe,
        company.symbol,
        {
          companyName: company.companyName ?? null,
          sector: company.sector ?? null,
          marketCap: toNumber(company.marketCap),
          beta: toNumber(company.beta),
          volume: toNumber(company.volume),
          exchange
        },
        reason
      );
    });
  });

  return universe;
}

function addDaysIso(date: Date, days: number) {
  const copy = new Date(date);
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy.toISOString().slice(0, 10);
}

function getDateRange(from: string, to: string) {
  const dates: string[] = [];
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);

  for (let current = start; current <= end; current = new Date(current.getTime() + 86_400_000)) {
    dates.push(current.toISOString().slice(0, 10));
  }

  return dates;
}

async function fetchEarningsCalendar(apiKey: string, from: string, to: string) {
  const pages: FmpEarning[][] = [];

  for (let page = 0; page < MAX_EARNINGS_PAGES; page += 1) {
    const payload = (await fetchFmpArray(
      "earnings-calendar",
      apiKey,
      {
        from,
        to,
        page
      },
      EARNINGS_REVALIDATE_SECONDS
    )) as FmpEarning[];

    pages.push(payload);

    if (payload.length < EARNINGS_PAGE_SIZE) {
      break;
    }
  }

  return {
    items: pages.flat(),
    pagesFetched: pages.length
  };
}

async function fetchConfirmedTimings(apiKey: string, from: string, to: string) {
  const timings = new Map<string, ConfirmedTiming>();
  const dates = getDateRange(from, to);
  const dayResults = await Promise.all(
    dates.map(async (date) => {
      // The legacy confirmed endpoint returns the most useful same-day rows when queried as previous-day -> day.
      const previousDate = addDaysIso(new Date(`${date}T00:00:00.000Z`), -1);
      const rows = (await fetchLegacyFmpArray(
        "earning-calendar-confirmed",
        apiKey,
        {
          from: previousDate,
          to: date
        },
        EARNINGS_REVALIDATE_SECONDS
      )) as FmpConfirmedEarning[];

      return rows.filter((row) => row.date?.slice(0, 10) === date);
    })
  );

  dayResults.flat().forEach((row) => {
    if (!row.symbol || !row.date) {
      return;
    }

    timings.set(`${row.date.slice(0, 10)}:${row.symbol.toUpperCase()}`, {
      time: row.time ?? null,
      when: row.when ?? null,
      exchange: row.exchange ?? null,
      title: row.title ?? null,
      url: row.url ?? null
    });
  });

  return timings;
}

function normalize(
  item: FmpEarning,
  universe: Map<string, UniverseEntry>,
  confirmedTimings: Map<string, ConfirmedTiming>
): NormalizedEarning | null {
  if (!item.symbol || !item.date) {
    return null;
  }

  const symbol = item.symbol.toUpperCase();
  const universeEntry = universe.get(symbol);
  if (!universeEntry || hasBlockedSuffix(symbol)) {
    return null;
  }

  const epsActual = toNumber(item.epsActual);
  const revenueActual = toNumber(item.revenueActual);
  const date = item.date.slice(0, 10);
  const confirmedTiming = confirmedTimings.get(`${date}:${symbol}`);
  const earningsTime = confirmedTiming?.time ?? getRawEarningsTime(item) ?? confirmedTiming?.when ?? null;

  return {
    symbol,
    date,
    companyName: universeEntry.companyName,
    sector: universeEntry.sector,
    marketCap: universeEntry.marketCap,
    beta: universeEntry.beta,
    volume: universeEntry.volume,
    exchange: universeEntry.exchange,
    importanceReasons: universeEntry.importanceReasons,
    earningsSession: normalizeEarningsSession(confirmedTiming?.when, confirmedTiming?.time, getRawEarningsTime(item)),
    earningsTime,
    epsActual,
    epsEstimated: toNumber(item.epsEstimated),
    revenueActual,
    revenueEstimated: toNumber(item.revenueEstimated),
    lastUpdated: item.lastUpdated ?? null,
    status: epsActual !== null || revenueActual !== null ? "reported" : "upcoming"
  };
}

function dedupeEarnings(items: NormalizedEarning[]) {
  const bySymbolDate = new Map<string, NormalizedEarning>();

  items.forEach((item) => {
    const key = `${item.date}:${item.symbol}`;
    const existing = bySymbolDate.get(key);
    if (!existing) {
      bySymbolDate.set(key, item);
      return;
    }

    const existingCompleteness = [
      existing.epsActual,
      existing.epsEstimated,
      existing.revenueActual,
      existing.revenueEstimated
    ].filter((value) => value !== null).length;
    const itemCompleteness = [
      item.epsActual,
      item.epsEstimated,
      item.revenueActual,
      item.revenueEstimated
    ].filter((value) => value !== null).length;

    if (itemCompleteness > existingCompleteness) {
      bySymbolDate.set(key, item);
    }
  });

  return Array.from(bySymbolDate.values());
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const page = parsePage(searchParams.get("page"));
  const fromDate = parseDate(from);
  const toDate = parseDate(to);

  if (!fromDate || !toDate || !from || !to || page === null) {
    return NextResponse.json(
      { error: "Use from/to as YYYY-MM-DD and page as a non-negative number." },
      { status: 400 }
    );
  }

  const rangeDays = Math.floor((toDate.getTime() - fromDate.getTime()) / 86_400_000) + 1;
  if (rangeDays < 1 || rangeDays > MAX_RANGE_DAYS) {
    return NextResponse.json(
      { error: `Date range must be between 1 and ${MAX_RANGE_DAYS} days.` },
      { status: 400 }
    );
  }

  const apiKey = process.env.FMP_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Missing FMP_API_KEY. Add it to .env.local or Vercel env vars." },
      { status: 500 }
    );
  }

  try {
    const [universe, earningsResult, confirmedTimings] = await Promise.all([
      buildImportantUniverse(apiKey),
      fetchEarningsCalendar(apiKey, from, to),
      fetchConfirmedTimings(apiKey, from, to)
    ]);

    const data = dedupeEarnings(
      earningsResult.items
        .map((item) => normalize(item, universe, confirmedTimings))
        .filter((item): item is NormalizedEarning => item !== null)
    )
      .filter((item): item is NormalizedEarning => item !== null)
      .sort((a, b) => {
        if (a.date !== b.date) {
          return a.date.localeCompare(b.date);
        }

        const sessionDiff = getSessionRank(a.earningsSession) - getSessionRank(b.earningsSession);
        if (sessionDiff !== 0) {
          return sessionDiff;
        }

        const marketCapDiff = (b.marketCap ?? 0) - (a.marketCap ?? 0);
        if (marketCapDiff !== 0) {
          return marketCapDiff;
        }

        const volumeDiff = (b.volume ?? 0) - (a.volume ?? 0);
        if (volumeDiff !== 0) {
          return volumeDiff;
        }

        const aRevenue = a.revenueEstimated ?? a.revenueActual ?? 0;
        const bRevenue = b.revenueEstimated ?? b.revenueActual ?? 0;
        return bRevenue - aRevenue || a.symbol.localeCompare(b.symbol);
      });

    return NextResponse.json({
      data,
      meta: {
        rawCount: earningsResult.items.length,
        filteredCount: data.length,
        universeSize: universe.size,
        pagesFetched: earningsResult.pagesFetched,
        confirmedTimingCount: confirmedTimings.size,
        matchedTimingCount: data.filter((item) => item.earningsSession !== "unknown").length
      }
    });
  } catch (error) {
    if (error instanceof FmpRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    if (error instanceof Error && error.message.startsWith("Unexpected FMP")) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }

    return NextResponse.json({ error: "Unable to reach FMP right now." }, { status: 502 });
  }
}
