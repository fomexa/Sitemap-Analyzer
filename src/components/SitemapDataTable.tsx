import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  Download,
  Search,
  TrendingUp,
  X,
} from "lucide-react";
import { FunnelStage, SearchIntent } from "../types/seo";
import { cn } from "../lib/utils";

export interface SitemapTableRow {
  title: string;
  url: string;
  category: string;
  urlType: string;
  lastmod: string;
  funnelStage: FunnelStage;
  searchIntent: SearchIntent;
  priorityTag: string;
  traffic?: number;
  trafficValue?: number;
  trafficDeltaPct?: number | null;
  keywords?: number;
  topKeyword?: string;
  position?: number;
  referringDomains?: number;
  impressions?: number;
  userNote?: string;
}

interface SitemapDataTableProps {
  rows: SitemapTableRow[];
  hasTraffic: boolean;
  trafficSourceLabel?: string;
  copied: boolean;
  onCopyTable: () => void;
  onDownloadCSV: () => void;
  onOpenTrafficModal: () => void;
  onChangeUrlType?: (url: string, nextType: string) => void;
  extraToolbarActions?: React.ReactNode;
}

type SortKey =
  | "urlType"
  | "category"
  | "title"
  | "url"
  | "funnelStage"
  | "searchIntent"
  | "lastmod"
  | "priorityTag"
  | "traffic"
  | "trafficDeltaPct"
  | "trafficValue"
  | "keywords"
  | "topKeyword"
  | "position"
  | "referringDomains"
  | "impressions";

const STANDARD_URL_TYPES = [
  "Core page",
  "Page",
  "Category",
  "Post",
  "Product",
  "Service",
  "Use Case",
  "Case Studies",
  "Tag",
  "Author",
  "Other",
];

function getTypeCellStyle(rawType: string): {
  bg: string;
  text: string;
  caret: string;
} {
  const t = (rawType || "").trim().toLowerCase();
  if (t === "core page" || t === "core" || t === "home" || t === "homepage") {
    return { bg: "#0b5394", text: "#ffffff", caret: "#d9e6f2" };
  }
  if (t === "page" || t === "pages") {
    return { bg: "#cfe2f3", text: "#0b5394", caret: "#4a86e8" };
  }
  if (t === "category" || t === "categories") {
    return { bg: "#d0e0e3", text: "#2c5d6b", caret: "#5b8a97" };
  }
  if (t === "post" || t === "posts" || t === "blog" || t === "article" || t === "news") {
    return { bg: "#ffe599", text: "#664d03", caret: "#997404" };
  }
  if (t === "product" || t === "products" || t === "shop") {
    return { bg: "#d9ead3", text: "#274e13", caret: "#4f7d38" };
  }
  if (t === "service" || t === "services") {
    return { bg: "#d9d2e9", text: "#351c75", caret: "#674ea7" };
  }
  if (t === "case studies" || t === "case study" || t === "portfolio" || t === "ebook") {
    return { bg: "#fce5cd", text: "#783f04", caret: "#b45f06" };
  }
  if (t === "use case" || t === "landing" || t === "landing page") {
    return { bg: "#ead1dc", text: "#741b47", caret: "#a64d79" };
  }
  return { bg: "#efefef", text: "#374151", caret: "#6b7280" };
}

function getPriorityTagClasses(tag: string): string {
  switch (tag) {
    case "Must Build":
      return "bg-[#d9ead3] text-[#274e13]";
    case "Refresh":
      return "bg-[#ffe599] text-[#664d03]";
    case "Merge":
      return "bg-[#d9d2e9] text-[#351c75]";
    case "Prune":
      return "bg-[#f4cccc] text-[#990000]";
    case "Keep":
      return "bg-[#cfe2f3] text-[#0b5394]";
    default:
      return "text-gray-400";
  }
}

export const SitemapDataTable: React.FC<SitemapDataTableProps> = ({
  rows,
  hasTraffic,
  trafficSourceLabel,
  copied,
  onCopyTable,
  onDownloadCSV,
  onOpenTrafficModal,
  onChangeUrlType,
  extraToolbarActions,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: string } | null>(null);

  const typeOptions = useMemo(() => {
    const set = new Set<string>(STANDARD_URL_TYPES);
    for (const r of rows) {
      if (r.urlType) set.add(r.urlType);
    }
    return Array.from(set);
  }, [rows]);

  // Determine which optional rightmost columns have actual data
  const columnVisibility = useMemo(() => {
    let hasPriorityTag = false;
    let hasDelta = false;
    let hasTrafficValue = false;
    let hasTopKeyword = false;
    let hasPosition = false;
    let hasReferringDomains = false;
    let hasImpressions = false;
    let hasNote = false;

    for (const r of rows) {
      if (r.priorityTag) hasPriorityTag = true;
      if (typeof r.trafficDeltaPct === "number") hasDelta = true;
      if (typeof r.trafficValue === "number") hasTrafficValue = true;
      if (r.topKeyword) hasTopKeyword = true;
      if (typeof r.position === "number") hasPosition = true;
      if (typeof r.referringDomains === "number") hasReferringDomains = true;
      if (typeof r.impressions === "number") hasImpressions = true;
      if (r.userNote) hasNote = true;
    }

    return {
      hasPriorityTag,
      hasDelta,
      hasTrafficValue,
      hasTopKeyword,
      hasPosition,
      hasReferringDomains,
      hasImpressions,
      hasNote,
    };
  }, [rows]);

  const handleSort = (key: SortKey) => {
    if (sortKey !== key) {
      setSortKey(key);
      // Numeric metrics default descending so top performers appear first
      const numericKeys: SortKey[] = [
        "traffic",
        "trafficDeltaPct",
        "trafficValue",
        "keywords",
        "referringDomains",
        "impressions",
        "lastmod",
      ];
      setSortDir(numericKeys.includes(key) ? "desc" : "asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else {
      setSortKey(null);
      setSortDir("asc");
    }
  };

  const displayedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = q
      ? rows.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            r.url.toLowerCase().includes(q) ||
            r.category.toLowerCase().includes(q) ||
            r.urlType.toLowerCase().includes(q) ||
            (r.topKeyword && r.topKeyword.toLowerCase().includes(q)) ||
            (r.userNote && r.userNote.toLowerCase().includes(q))
        )
      : rows;

    if (sortKey) {
      const dir = sortDir === "asc" ? 1 : -1;
      list = [...list].sort((a, b) => {
        const av = a[sortKey];
        const bv = b[sortKey];
        if (typeof av === "number" || typeof bv === "number") {
          const na = typeof av === "number" ? av : -Infinity;
          const nb = typeof bv === "number" ? bv : -Infinity;
          return (na - nb) * dir;
        }
        return String(av ?? "").localeCompare(String(bv ?? ""), undefined, {
          numeric: true,
          sensitivity: "base",
        }) * dir;
      });
    }

    return list;
  }, [rows, searchQuery, sortKey, sortDir]);

  const renderSortHeader = (
    label: string,
    key: SortKey,
    options?: { isMetric?: boolean; widthClass?: string }
  ) => {
    const isActive = sortKey === key;
    return (
      <th
        key={key}
        onClick={() => handleSort(key)}
        className={cn(
          "py-2.5 px-3 text-center text-[13px] font-semibold text-white whitespace-nowrap select-none cursor-pointer transition-colors border-b border-r",
          options?.isMetric
            ? "bg-[#3367d6] hover:bg-[#2a56c6] border-[#264eb5] border-r-[#5a86e5]"
            : "bg-[#4285f4] hover:bg-[#357ae8] border-[#2f6fe0] border-r-[#6fa3f7]",
          options?.widthClass
        )}
      >
        <div className="inline-flex items-center justify-center gap-1">
          <span>{label}</span>
          {isActive ? (
            sortDir === "asc" ? (
              <ArrowUp className="h-3.5 w-3.5 text-white shrink-0" />
            ) : (
              <ArrowDown className="h-3.5 w-3.5 text-white shrink-0" />
            )
          ) : (
            <ArrowUpDown className="h-3 w-3 text-white/45 shrink-0" />
          )}
        </div>
      </th>
    );
  };

  const isCellSelected = (rowIdx: number, colKey: string) =>
    selectedCell?.row === rowIdx && selectedCell?.col === colKey;

  const cellHighlightOverlay = (rowIdx: number, colKey: string) =>
    isCellSelected(rowIdx, colKey) ? (
      <>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 border-2 border-[#1a73e8] z-10"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[3px] -right-[3px] w-[7px] h-[7px] bg-[#1a73e8] border border-white rounded-[1px] z-20"
        />
      </>
    ) : null;

  const totalColumns =
    7 +
    (columnVisibility.hasPriorityTag ? 1 : 0) +
    (hasTraffic ? 2 : 0) + // Organic Traffic + Keywords
    (hasTraffic && columnVisibility.hasDelta ? 1 : 0) +
    (hasTraffic && columnVisibility.hasTrafficValue ? 1 : 0) +
    (hasTraffic && columnVisibility.hasTopKeyword ? 1 : 0) +
    (hasTraffic && columnVisibility.hasPosition ? 1 : 0) +
    (hasTraffic && columnVisibility.hasReferringDomains ? 1 : 0) +
    (hasTraffic && columnVisibility.hasImpressions ? 1 : 0) +
    (columnVisibility.hasNote ? 1 : 0);

  return (
    <div className="w-full h-full flex flex-col bg-white">
      {/* Compact Spreadsheet Utility Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#f8f9fa] border-b border-[#dadce0] shrink-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search table rows..."
              className="pl-8 pr-7 py-1.5 text-xs bg-white border border-gray-300 rounded-md w-52 sm:w-64 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-gray-800 placeholder:text-gray-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <span className="text-xs text-gray-600 tabular-nums font-medium">
            {searchQuery
              ? `${displayedRows.length} of ${rows.length} URLs`
              : `${rows.length} URL${rows.length === 1 ? "" : "s"}`}
          </span>

          {!hasTraffic ? (
            <button
              type="button"
              onClick={onOpenTrafficModal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors cursor-pointer"
              title="Import Ahrefs / GSC CSV to populate URL metric columns on the right"
            >
              <TrendingUp className="h-3.5 w-3.5 shrink-0" />
              <span>+ Add URL Metrics (Ahrefs / GSC)</span>
            </button>
          ) : (
            <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
              Metrics Active{trafficSourceLabel ? ` · ${trafficSourceLabel}` : ""} (rightmost columns)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {extraToolbarActions}
          <button
            type="button"
            onClick={onCopyTable}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors cursor-pointer whitespace-nowrap"
            title="Copy as TSV — pastes directly into Google Sheets with matching columns"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-green-600" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-gray-600" />
            )}
            <span>{copied ? "Copied for Sheets!" : "Copy Table"}</span>
          </button>
          <button
            type="button"
            onClick={onDownloadCSV}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-[#fff2cc] border border-[#e5c158] rounded-md hover:bg-[#ffe8a3] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-amber-900" />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      {/* Google Sheets-style Grid */}
      <div className="flex-1 overflow-auto bg-white">
        <table className="min-w-full border-collapse table-auto text-[13px] text-[#1f2937]">
          <thead className="sticky top-0 z-20">
            <tr>
              {renderSortHeader("Type", "urlType", { widthClass: "w-[122px] min-w-[116px]" })}
              {renderSortHeader("Category Path", "category", { widthClass: "min-w-[185px]" })}
              {renderSortHeader("Title / Page Name", "title", { widthClass: "min-w-[215px]" })}
              {renderSortHeader("URL", "url", { widthClass: "min-w-[320px]" })}
              {renderSortHeader("Funnel", "funnelStage", { widthClass: "w-[86px] min-w-[82px]" })}
              {renderSortHeader("Search Intent", "searchIntent", { widthClass: "w-[124px] min-w-[116px]" })}
              {renderSortHeader("Last Modified", "lastmod", { widthClass: "w-[118px] min-w-[112px]" })}

              {/* Rightmost URL Metrics & Action Columns */}
              {hasTraffic &&
                renderSortHeader("Organic Traffic", "traffic", {
                  isMetric: true,
                  widthClass: "w-[128px] min-w-[116px]",
                })}
              {hasTraffic &&
                columnVisibility.hasDelta &&
                renderSortHeader("Traffic Delta", "trafficDeltaPct", {
                  isMetric: true,
                  widthClass: "w-[108px] min-w-[100px]",
                })}
              {hasTraffic &&
                columnVisibility.hasTrafficValue &&
                renderSortHeader("Traffic Value", "trafficValue", {
                  isMetric: true,
                  widthClass: "w-[112px] min-w-[104px]",
                })}
              {hasTraffic &&
                renderSortHeader("Keywords", "keywords", {
                  isMetric: true,
                  widthClass: "w-[96px] min-w-[88px]",
                })}
              {hasTraffic &&
                columnVisibility.hasTopKeyword &&
                renderSortHeader("Top Keyword", "topKeyword", {
                  isMetric: true,
                  widthClass: "min-w-[180px]",
                })}
              {hasTraffic &&
                columnVisibility.hasPosition &&
                renderSortHeader("Position", "position", {
                  isMetric: true,
                  widthClass: "w-[86px] min-w-[80px]",
                })}
              {hasTraffic &&
                columnVisibility.hasReferringDomains &&
                renderSortHeader("Ref. Domains", "referringDomains", {
                  isMetric: true,
                  widthClass: "w-[110px] min-w-[102px]",
                })}
              {hasTraffic &&
                columnVisibility.hasImpressions &&
                renderSortHeader("Impressions", "impressions", {
                  isMetric: true,
                  widthClass: "w-[112px] min-w-[104px]",
                })}
              {columnVisibility.hasPriorityTag &&
                renderSortHeader("Priority Tag", "priorityTag", {
                  isMetric: true,
                  widthClass: "w-[116px] min-w-[108px]",
                })}
              {columnVisibility.hasNote && (
                <th className="py-2.5 px-3 text-center text-[13px] font-semibold text-white whitespace-nowrap select-none bg-[#3367d6] border-b border-r border-[#264eb5] border-r-[#5a86e5] min-w-[180px]">
                  Note
                </th>
              )}
            </tr>
          </thead>

          <tbody>
            {displayedRows.map((row, idx) => {
              const typeColors = getTypeCellStyle(row.urlType);
              return (
                <tr key={`${row.url}-${idx}`} className="group hover:bg-[#f8fbff] transition-colors">
                  {/* 1. Type (Google Sheets color-coded dropdown cell) */}
                  <td
                    onClick={() => setSelectedCell({ row: idx, col: "urlType" })}
                    style={{ backgroundColor: typeColors.bg, color: typeColors.text }}
                    className="relative p-0 border-b border-r border-[#c8c8c8] align-middle whitespace-nowrap"
                  >
                    <div className="relative flex items-center w-full h-full min-h-[34px]">
                      {onChangeUrlType ? (
                        <select
                          aria-label={`URL type for ${row.title}`}
                          value={row.urlType}
                          onChange={(e) => onChangeUrlType(row.url, e.target.value)}
                          style={{ color: typeColors.text }}
                          className="appearance-none w-full h-full min-h-[34px] bg-transparent pl-3 pr-6 py-1.5 text-[13px] font-medium text-center cursor-pointer focus:outline-none"
                        >
                          {typeOptions.map((opt) => (
                            <option key={opt} value={opt} className="bg-white text-gray-900 font-normal">
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="w-full pl-3 pr-6 py-1.5 text-[13px] font-medium text-center">
                          {row.urlType}
                        </span>
                      )}
                      <svg
                        viewBox="0 0 10 6"
                        aria-hidden="true"
                        style={{ fill: typeColors.caret }}
                        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-[8px] h-[5px]"
                      >
                        <path d="M0 0.5L5 5.5L10 0.5H0Z" />
                      </svg>
                    </div>
                    {cellHighlightOverlay(idx, "urlType")}
                  </td>

                  {/* 2. Category Path */}
                  <td
                    onClick={() => setSelectedCell({ row: idx, col: "category" })}
                    className="relative px-2.5 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-[#1f2937] whitespace-nowrap align-middle"
                  >
                    {row.category}
                    {cellHighlightOverlay(idx, "category")}
                  </td>

                  {/* 3. Title / Page Name */}
                  <td
                    onClick={() => setSelectedCell({ row: idx, col: "title" })}
                    className="relative px-2.5 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-[#111827] align-middle"
                  >
                    <div className="leading-snug">{row.title}</div>
                    {cellHighlightOverlay(idx, "title")}
                  </td>

                  {/* 4. URL (Full URL, never truncated) */}
                  <td
                    onClick={() => setSelectedCell({ row: idx, col: "url" })}
                    className="relative px-2.5 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] align-middle"
                  >
                    <a
                      href={row.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#111827] hover:text-[#1a73e8] hover:underline break-all"
                    >
                      {row.url}
                    </a>
                    {cellHighlightOverlay(idx, "url")}
                  </td>

                  {/* 5. Funnel */}
                  <td
                    onClick={() => setSelectedCell({ row: idx, col: "funnelStage" })}
                    className="relative px-2.5 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-[#111827] text-center whitespace-nowrap align-middle"
                  >
                    {row.funnelStage}
                    {cellHighlightOverlay(idx, "funnelStage")}
                  </td>

                  {/* 6. Search Intent */}
                  <td
                    onClick={() => setSelectedCell({ row: idx, col: "searchIntent" })}
                    className="relative px-2.5 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-[#111827] text-center whitespace-nowrap align-middle"
                  >
                    {row.searchIntent}
                    {cellHighlightOverlay(idx, "searchIntent")}
                  </td>

                  {/* 7. Last Modified */}
                  <td
                    onClick={() => setSelectedCell({ row: idx, col: "lastmod" })}
                    className="relative px-2.5 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-[#111827] text-center tabular-nums whitespace-nowrap align-middle"
                  >
                    {row.lastmod || "—"}
                    {cellHighlightOverlay(idx, "lastmod")}
                  </td>

                  {/* Rightmost URL Metrics Columns */}
                  {hasTraffic && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "traffic" })}
                      className={cn(
                        "relative px-3 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-right tabular-nums whitespace-nowrap align-middle",
                        row.traffic && row.traffic > 0
                          ? "font-semibold text-[#111827] bg-[#f4fbf6]/70"
                          : "text-gray-400"
                      )}
                    >
                      {row.traffic !== undefined ? row.traffic.toLocaleString() : "0"}
                      {cellHighlightOverlay(idx, "traffic")}
                    </td>
                  )}

                  {hasTraffic && columnVisibility.hasDelta && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "trafficDeltaPct" })}
                      className="relative px-3 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-right tabular-nums whitespace-nowrap align-middle"
                    >
                      {typeof row.trafficDeltaPct === "number" ? (
                        <span
                          className={cn(
                            "font-semibold",
                            row.trafficDeltaPct > 0
                              ? "text-[#137333]"
                              : row.trafficDeltaPct < 0
                              ? "text-[#c5221f]"
                              : "text-gray-400"
                          )}
                        >
                          {row.trafficDeltaPct > 0
                            ? `+${row.trafficDeltaPct}%`
                            : `${row.trafficDeltaPct}%`}
                        </span>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                      {cellHighlightOverlay(idx, "trafficDeltaPct")}
                    </td>
                  )}

                  {hasTraffic && columnVisibility.hasTrafficValue && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "trafficValue" })}
                      className="relative px-3 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-right tabular-nums text-[#1f2937] whitespace-nowrap align-middle"
                    >
                      {typeof row.trafficValue === "number"
                        ? `$${row.trafficValue.toLocaleString()}`
                        : "—"}
                      {cellHighlightOverlay(idx, "trafficValue")}
                    </td>
                  )}

                  {hasTraffic && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "keywords" })}
                      className="relative px-3 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-right tabular-nums text-[#1f2937] whitespace-nowrap align-middle"
                    >
                      {row.keywords !== undefined ? row.keywords.toLocaleString() : "—"}
                      {cellHighlightOverlay(idx, "keywords")}
                    </td>
                  )}

                  {hasTraffic && columnVisibility.hasTopKeyword && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "topKeyword" })}
                      className="relative px-2.5 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-[#374151] align-middle"
                    >
                      {row.topKeyword || <span className="text-gray-300">—</span>}
                      {cellHighlightOverlay(idx, "topKeyword")}
                    </td>
                  )}

                  {hasTraffic && columnVisibility.hasPosition && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "position" })}
                      className="relative px-3 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-center tabular-nums text-[#1f2937] whitespace-nowrap align-middle"
                    >
                      {typeof row.position === "number" ? `#${row.position}` : "—"}
                      {cellHighlightOverlay(idx, "position")}
                    </td>
                  )}

                  {hasTraffic && columnVisibility.hasReferringDomains && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "referringDomains" })}
                      className="relative px-3 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-right tabular-nums text-[#1f2937] whitespace-nowrap align-middle"
                    >
                      {typeof row.referringDomains === "number"
                        ? row.referringDomains.toLocaleString()
                        : "—"}
                      {cellHighlightOverlay(idx, "referringDomains")}
                    </td>
                  )}

                  {hasTraffic && columnVisibility.hasImpressions && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "impressions" })}
                      className="relative px-3 py-1.5 border-b border-r border-[#d9d9d9] text-[13px] text-right tabular-nums text-[#1f2937] whitespace-nowrap align-middle"
                    >
                      {typeof row.impressions === "number"
                        ? row.impressions.toLocaleString()
                        : "—"}
                      {cellHighlightOverlay(idx, "impressions")}
                    </td>
                  )}

                  {columnVisibility.hasPriorityTag && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "priorityTag" })}
                      className={cn(
                        "relative px-2.5 py-1.5 border-b border-r border-[#d9d9d9] text-[12px] font-semibold text-center whitespace-nowrap align-middle",
                        row.priorityTag ? getPriorityTagClasses(row.priorityTag) : "text-gray-300"
                      )}
                    >
                      {row.priorityTag || "—"}
                      {cellHighlightOverlay(idx, "priorityTag")}
                    </td>
                  )}

                  {columnVisibility.hasNote && (
                    <td
                      onClick={() => setSelectedCell({ row: idx, col: "userNote" })}
                      className="relative px-2.5 py-1.5 border-b border-r border-[#d9d9d9] text-[12px] text-[#1d4ed8] align-middle"
                    >
                      {row.userNote || <span className="text-gray-300">—</span>}
                      {cellHighlightOverlay(idx, "userNote")}
                    </td>
                  )}
                </tr>
              );
            })}

            {displayedRows.length === 0 && (
              <tr>
                <td
                  colSpan={totalColumns}
                  className="px-6 py-10 text-center text-sm text-gray-500 border-b border-[#d9d9d9]"
                >
                  {searchQuery
                    ? `No rows match "${searchQuery}".`
                    : "No matching page URLs found."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
