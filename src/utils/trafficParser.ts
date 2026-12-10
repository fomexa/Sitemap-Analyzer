import { TrafficDataset, TrafficMetrics } from "../types/seo";
import { normalizeUrlKey } from "./seoClassifier";

function decodeFileBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  // Detect UTF-16LE BOM (FF FE) or UTF-16BE BOM (FE FF) — Ahrefs frequently exports UTF-16LE TSV
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.slice(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.slice(2));
  }
  // Heuristic: many null bytes on odd positions indicates UTF-16LE without BOM
  let nullOdd = 0;
  const checkLen = Math.min(bytes.length, 200);
  for (let i = 1; i < checkLen; i += 2) {
    if (bytes[i] === 0) nullOdd++;
  }
  if (checkLen > 20 && nullOdd / (checkLen / 2) > 0.7) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  // Strip UTF-8 BOM if present
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.slice(3));
  }
  return new TextDecoder("utf-8").decode(bytes);
}

function detectDelimiter(headerLine: string): string {
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  const semiCount = (headerLine.match(/;/g) || []).length;
  if (tabCount >= commaCount && tabCount >= semiCount && tabCount > 0) return "\t";
  if (semiCount > commaCount && semiCount > 0) return ";";
  return ",";
}

function parseDelimitedText(text: string): string[][] {
  const cleanText = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!cleanText) return [];

  const firstNewline = cleanText.indexOf("\n");
  const firstLine = firstNewline === -1 ? cleanText : cleanText.slice(0, firstNewline);
  const delimiter = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = "";
      } else if (ch === "\n") {
        row.push(field.trim());
        if (row.some((c) => c.length > 0)) {
          rows.push(row);
        }
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  return rows;
}

function parseNumeric(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/[$€£¥,\s%]/g, "")
    .replace(/,/g, "")
    .trim();
  if (!cleaned || cleaned === "-" || cleaned === "n/a") return undefined;

  // Handle compact suffixes like 1.2K or 3.4M
  const suffixMatch = /^(-?\d+(?:\.\d+)?)([km])$/i.exec(cleaned);
  if (suffixMatch) {
    const base = parseFloat(suffixMatch[1]);
    const mult = suffixMatch[2].toLowerCase() === "m" ? 1_000_000 : 1_000;
    return Number.isFinite(base) ? Math.round(base * mult) : undefined;
  }

  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

function findColumnIndex(headers: string[], patterns: RegExp[]): number {
  for (const regex of patterns) {
    const idx = headers.findIndex((h) => regex.test(h));
    if (idx !== -1) return idx;
  }
  return -1;
}

export interface ParsedTrafficMapResult {
  sourceLabel: string;
  records: Record<string, TrafficMetrics>;
  totalRows: number;
  totalTraffic: number;
}

export function parseTrafficText(rawText: string): ParsedTrafficMapResult {
  const rows = parseDelimitedText(rawText);
  if (rows.length < 2) {
    throw new Error("The uploaded file appears empty or has no data rows.");
  }

  const headers = rows[0].map((h) => h.toLowerCase().replace(/^["']|["']$/g, "").trim());

  const urlIdx = findColumnIndex(headers, [
    /^url$/,
    /^top pages$/,
    /^page$/,
    /^landing page$/,
    /^address$/,
    /url/,
    /page/,
  ]);

  if (urlIdx === -1) {
    throw new Error(
      "Could not detect a URL / Page column. Supported exports: Ahrefs Top Pages, SEMrush Organic Pages, or Google Search Console Pages CSV/TSV."
    );
  }

  const trafficIdx = findColumnIndex(headers, [
    /^current traffic$/,
    /^organic traffic$/,
    /^traffic$/,
    /^clicks$/,
    /^est\.?\s*traffic$/,
    /traffic(?!.*value)(?!.*change)(?!.*share)/,
    /clicks/,
  ]);

  const valueIdx = findColumnIndex(headers, [
    /traffic value/,
    /traffic cost/,
    /value/,
  ]);

  const keywordsIdx = findColumnIndex(headers, [
    /^current # of keywords$/,
    /^# of keywords$/,
    /^total keywords$/,
    /^keywords$/,
    /^number of keywords$/,
    /keywords/,
  ]);

  const topKwIdx = findColumnIndex(headers, [
    /^top keyword$/,
    /^current top keyword$/,
    /^main keyword$/,
    /^best keyword$/,
  ]);

  const posIdx = findColumnIndex(headers, [
    /^top keyword: position$/,
    /^current top keyword: position$/,
    /^position$/,
    /^avg\.?\s*position$/,
    /position/,
  ]);

  const rdIdx = findColumnIndex(headers, [
    /^referring domains$/,
    /^rd$/,
    /ref\.?\s*domains/,
  ]);

  const impIdx = findColumnIndex(headers, [/^impressions$/, /impressions/]);

  // Detect Ahrefs built-in "Previous traffic" or "Traffic change" columns if present in single export!
  const prevTrafficIdx = findColumnIndex(headers, [
    /^previous traffic$/,
    /^prev\.?\s*traffic$/,
  ]);
  const trafficChangeIdx = findColumnIndex(headers, [
    /^traffic change$/,
    /^change$/,
  ]);

  // Identify likely tool source
  let sourceLabel = "Organic Traffic CSV";
  const headerJoin = headers.join(" ");
  if (headerJoin.includes("top keyword") || headerJoin.includes("referring domains") || headerJoin.includes("traffic value")) {
    sourceLabel = "Ahrefs Top Pages";
  } else if (headerJoin.includes("impressions") && headerJoin.includes("clicks")) {
    sourceLabel = "Google Search Console";
  } else if (headerJoin.includes("traffic (%)") || headerJoin.includes("number of keywords")) {
    sourceLabel = "SEMrush Organic Pages";
  }

  const records: Record<string, TrafficMetrics> = {};
  let totalRows = 0;
  let totalTraffic = 0;

  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const rawUrl = (cols[urlIdx] || "").trim();
    if (!rawUrl || (!rawUrl.includes(".") && !rawUrl.startsWith("/"))) continue;

    const norm = normalizeUrlKey(rawUrl);
    if (!norm) continue;

    const traffic = Math.max(0, Math.round(parseNumeric(trafficIdx >= 0 ? cols[trafficIdx] : undefined) ?? 0));
    const trafficValue = parseNumeric(valueIdx >= 0 ? cols[valueIdx] : undefined);
    const keywords = parseNumeric(keywordsIdx >= 0 ? cols[keywordsIdx] : undefined);
    const topKeyword = topKwIdx >= 0 ? (cols[topKwIdx] || "").trim() || undefined : undefined;
    const position = parseNumeric(posIdx >= 0 ? cols[posIdx] : undefined);
    const referringDomains = parseNumeric(rdIdx >= 0 ? cols[rdIdx] : undefined);
    const impressions = parseNumeric(impIdx >= 0 ? cols[impIdx] : undefined);

    let previousTraffic = parseNumeric(prevTrafficIdx >= 0 ? cols[prevTrafficIdx] : undefined);
    const explicitChange = parseNumeric(trafficChangeIdx >= 0 ? cols[trafficChangeIdx] : undefined);
    if (previousTraffic === undefined && explicitChange !== undefined) {
      previousTraffic = Math.max(0, traffic - explicitChange);
    }

    let trafficDelta: number | undefined;
    let trafficDeltaPct: number | null | undefined;
    if (previousTraffic !== undefined) {
      trafficDelta = traffic - previousTraffic;
      trafficDeltaPct =
        previousTraffic > 0
          ? Math.round(((traffic - previousTraffic) / previousTraffic) * 100)
          : traffic > 0
          ? 100
          : 0;
    }

    // If duplicate normalized URL appears, keep the higher traffic row or aggregate
    const existing = records[norm];
    if (existing) {
      existing.traffic += traffic;
      if (keywords !== undefined) existing.keywords = (existing.keywords || 0) + keywords;
      if (trafficValue !== undefined) existing.trafficValue = (existing.trafficValue || 0) + trafficValue;
      if (previousTraffic !== undefined) {
        existing.previousTraffic = (existing.previousTraffic || 0) + previousTraffic;
        existing.trafficDelta = existing.traffic - existing.previousTraffic;
        existing.trafficDeltaPct =
          existing.previousTraffic > 0
            ? Math.round((existing.trafficDelta / existing.previousTraffic) * 100)
            : existing.traffic > 0
            ? 100
            : 0;
      }
    } else {
      records[norm] = {
        url: rawUrl,
        normalizedUrl: norm,
        traffic,
        ...(trafficValue !== undefined ? { trafficValue } : {}),
        ...(keywords !== undefined ? { keywords: Math.round(keywords) } : {}),
        ...(topKeyword ? { topKeyword } : {}),
        ...(position !== undefined ? { position } : {}),
        ...(referringDomains !== undefined ? { referringDomains: Math.round(referringDomains) } : {}),
        ...(impressions !== undefined ? { impressions: Math.round(impressions) } : {}),
        ...(previousTraffic !== undefined ? { previousTraffic: Math.round(previousTraffic) } : {}),
        ...(trafficDelta !== undefined ? { trafficDelta: Math.round(trafficDelta) } : {}),
        ...(trafficDeltaPct !== undefined ? { trafficDeltaPct } : {}),
      };
      totalRows += 1;
    }

    totalTraffic += traffic;
  }

  if (totalRows === 0) {
    throw new Error("No valid URL rows were parsed from the traffic file.");
  }

  return { sourceLabel, records, totalRows, totalTraffic };
}

export async function parseTrafficFile(file: File): Promise<ParsedTrafficMapResult> {
  const buffer = await file.arrayBuffer();
  const text = decodeFileBuffer(buffer);
  return parseTrafficText(text);
}

export function mergeTrafficDatasets(params: {
  primary: ParsedTrafficMapResult;
  primaryFileName: string;
  comparison?: ParsedTrafficMapResult | null;
  comparisonFileName?: string;
  periodLabel?: string;
  comparisonPeriodLabel?: string;
  sitemapUrlKeys: Set<string>;
}): TrafficDataset {
  const merged: Record<string, TrafficMetrics> = {};
  let totalTraffic = 0;
  let matchedUrlCount = 0;

  for (const [normKey, rec] of Object.entries(params.primary.records)) {
    const clone: TrafficMetrics = { ...rec };
    if (params.comparison) {
      const prevRec = params.comparison.records[normKey];
      const prevTraffic = prevRec ? prevRec.traffic : 0;
      clone.previousTraffic = prevTraffic;
      clone.trafficDelta = clone.traffic - prevTraffic;
      clone.trafficDeltaPct =
        prevTraffic > 0
          ? Math.round(((clone.traffic - prevTraffic) / prevTraffic) * 100)
          : clone.traffic > 0
          ? 100
          : 0;
    }
    merged[normKey] = clone;
    totalTraffic += clone.traffic;
    if (params.sitemapUrlKeys.has(normKey)) {
      matchedUrlCount += 1;
    }
  }

  // Also capture URLs that existed in comparison snapshot and dropped to 0 in primary
  if (params.comparison) {
    for (const [normKey, prevRec] of Object.entries(params.comparison.records)) {
      if (!merged[normKey] && params.sitemapUrlKeys.has(normKey)) {
        merged[normKey] = {
          url: prevRec.url,
          normalizedUrl: normKey,
          traffic: 0,
          previousTraffic: prevRec.traffic,
          trafficDelta: -prevRec.traffic,
          trafficDeltaPct: prevRec.traffic > 0 ? -100 : 0,
        };
        matchedUrlCount += 1;
      }
    }
  }

  return {
    sourceLabel: params.primary.sourceLabel,
    primaryFileName: params.primaryFileName,
    comparisonFileName: params.comparisonFileName,
    periodLabel: params.periodLabel,
    comparisonPeriodLabel: params.comparisonPeriodLabel,
    byNormalizedUrl: merged,
    totalRows: Object.keys(merged).length,
    totalTraffic,
    matchedUrlCount,
  };
}
