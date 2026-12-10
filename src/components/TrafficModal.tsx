import React, { useRef, useState } from "react";
import {
  X,
  Upload,
  TrendingUp,
  CheckCircle2,
  AlertCircle,
  Trash2,
  FileSpreadsheet,
  ArrowRightLeft,
} from "lucide-react";
import { TrafficDataset } from "../types/seo";
import {
  mergeTrafficDatasets,
  ParsedTrafficMapResult,
  parseTrafficFile,
} from "../utils/trafficParser";
import { formatCompactNumber } from "../utils/seoClassifier";
import { cn } from "../lib/utils";

interface TrafficModalProps {
  open: boolean;
  onClose: () => void;
  sitemapUrlKeys: Set<string>;
  currentDataset: TrafficDataset | null;
  onApplyDataset: (dataset: TrafficDataset | null) => void;
}

export const TrafficModal: React.FC<TrafficModalProps> = ({
  open,
  onClose,
  sitemapUrlKeys,
  currentDataset,
  onApplyDataset,
}) => {
  const primaryInputRef = useRef<HTMLInputElement>(null);
  const comparisonInputRef = useRef<HTMLInputElement>(null);

  const [primaryParsed, setPrimaryParsed] = useState<ParsedTrafficMapResult | null>(null);
  const [primaryFileName, setPrimaryFileName] = useState<string>(
    currentDataset?.primaryFileName || ""
  );
  const [periodLabel, setPeriodLabel] = useState<string>(
    currentDataset?.periodLabel || "Current Period"
  );

  const [comparisonParsed, setComparisonParsed] = useState<ParsedTrafficMapResult | null>(null);
  const [comparisonFileName, setComparisonFileName] = useState<string>(
    currentDataset?.comparisonFileName || ""
  );
  const [comparisonPeriodLabel, setComparisonPeriodLabel] = useState<string>(
    currentDataset?.comparisonPeriodLabel || "Previous Period"
  );

  const [error, setError] = useState<string | null>(null);
  const [parsingSlot, setParsingSlot] = useState<"primary" | "comparison" | null>(null);

  if (!open) return null;

  const handleFileSelect = async (
    slot: "primary" | "comparison",
    file: File | undefined
  ) => {
    if (!file) return;
    setError(null);
    setParsingSlot(slot);
    try {
      const parsed = await parseTrafficFile(file);
      if (slot === "primary") {
        setPrimaryParsed(parsed);
        setPrimaryFileName(file.name);
      } else {
        setComparisonParsed(parsed);
        setComparisonFileName(file.name);
      }
    } catch (err: any) {
      setError(err?.message || "Could not parse the uploaded traffic file.");
    } finally {
      setParsingSlot(null);
    }
  };

  const countMatched = (parsed: ParsedTrafficMapResult | null): number => {
    if (!parsed) return 0;
    let count = 0;
    for (const key of Object.keys(parsed.records)) {
      if (sitemapUrlKeys.has(key)) count += 1;
    }
    return count;
  };

  const primaryMatched = countMatched(primaryParsed);

  const handleApply = () => {
    if (!primaryParsed) {
      onClose();
      return;
    }
    const merged = mergeTrafficDatasets({
      primary: primaryParsed,
      primaryFileName: primaryFileName || "traffic.csv",
      comparison: comparisonParsed,
      comparisonFileName: comparisonParsed ? comparisonFileName : undefined,
      periodLabel: periodLabel.trim() || undefined,
      comparisonPeriodLabel: comparisonParsed
        ? comparisonPeriodLabel.trim() || undefined
        : undefined,
      sitemapUrlKeys,
    });
    onApplyDataset(merged);
    onClose();
  };

  const handleClearTraffic = () => {
    setPrimaryParsed(null);
    setPrimaryFileName("");
    setComparisonParsed(null);
    setComparisonFileName("");
    setError(null);
    onApplyDataset(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-gray-900/35 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-50 text-emerald-700">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Organic Traffic Overlay (Ahrefs / SEMrush / GSC)
              </h2>
              <p className="text-xs text-gray-500">
                Map real monthly traffic, keywords, and period-over-period growth directly onto your sitemap mindmap
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {currentDataset && !primaryParsed && (
            <div className="p-3.5 rounded-lg bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-3">
              <div className="text-xs text-emerald-950 space-y-0.5">
                <div className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  Active Traffic Overlay: {currentDataset.sourceLabel} ({currentDataset.primaryFileName})
                </div>
                <div className="text-emerald-800/90 tabular-nums">
                  {currentDataset.matchedUrlCount} URLs matched in sitemap ·{" "}
                  {formatCompactNumber(currentDataset.totalTraffic)} total monthly traffic
                  {currentDataset.comparisonFileName
                    ? ` · Delta vs ${currentDataset.comparisonFileName}`
                    : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearTraffic}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 shrink-0 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
            </div>
          )}

          {/* Primary Traffic Upload */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm font-semibold text-gray-900">
                1. Primary Traffic Export (Required)
              </label>
              <span className="text-xs text-gray-500">
                CSV or TSV · UTF-8 &amp; UTF-16LE Ahrefs supported
              </span>
            </div>

            <input
              ref={primaryInputRef}
              type="file"
              accept=".csv,.tsv,.txt"
              className="hidden"
              onChange={(e) => {
                void handleFileSelect("primary", e.target.files?.[0]);
                e.target.value = "";
              }}
            />

            <button
              type="button"
              onClick={() => primaryInputRef.current?.click()}
              className={cn(
                "w-full border border-dashed rounded-xl p-4 text-left transition-colors flex items-center justify-between gap-4 cursor-pointer",
                primaryParsed
                  ? "border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50/70"
                  : "border-gray-300 bg-gray-50/60 hover:bg-blue-50/40 hover:border-blue-300"
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={cn(
                    "p-2 rounded-lg shrink-0",
                    primaryParsed ? "bg-emerald-100 text-emerald-700" : "bg-white border border-gray-200 text-gray-500"
                  )}
                >
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  {parsingSlot === "primary" ? (
                    <div className="text-sm font-medium text-blue-700">Parsing traffic file...</div>
                  ) : primaryParsed ? (
                    <>
                      <div className="text-sm font-semibold text-gray-900 truncate">
                        {primaryFileName}
                      </div>
                      <div className="text-xs text-emerald-800 tabular-nums mt-0.5">
                        {primaryParsed.sourceLabel} · {primaryParsed.totalRows.toLocaleString()} rows ·{" "}
                        <strong>{primaryMatched.toLocaleString()}</strong> matched to current sitemap ·{" "}
                        {formatCompactNumber(primaryParsed.totalTraffic)}/mo traffic
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-sm font-medium text-gray-800">
                        Upload Ahrefs Top Pages, SEMrush Organic Pages, or GSC Pages CSV/TSV
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        Auto-detects URL, Traffic/Clicks, Keywords, Top Keyword, Position &amp; Traffic Change columns
                      </div>
                    </>
                  )}
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-lg shrink-0">
                <Upload className="h-3.5 w-3.5" />
                {primaryParsed ? "Replace" : "Choose File"}
              </span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Primary Period Label (optional)
                </label>
                <input
                  type="text"
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  placeholder="e.g. Oct 2026 / Last 30 days"
                  className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Optional Comparison Snapshot */}
          <div className="pt-4 border-t border-gray-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
                <ArrowRightLeft className="h-4 w-4 text-blue-600" />
                2. Comparison Snapshot for Traffic Delta (Optional)
              </label>
              {comparisonParsed && (
                <button
                  type="button"
                  onClick={() => {
                    setComparisonParsed(null);
                    setComparisonFileName("");
                  }}
                  className="text-xs text-gray-500 hover:text-red-600 font-medium cursor-pointer"
                >
                  Clear comparison
                </button>
              )}
            </div>
            <p className="text-xs text-gray-500">
              Upload an earlier Ahrefs/GSC export (e.g. 3 or 6 months ago) to compute URL-level growth (`+42%`) and decay (`-35%`). Note: if your Ahrefs file already contains a &ldquo;Previous traffic&rdquo; or &ldquo;Traffic change&rdquo; column, delta is calculated automatically.
            </p>

            <input
              ref={comparisonInputRef}
              type="file"
              accept=".csv,.tsv,.txt"
              className="hidden"
              onChange={(e) => {
                void handleFileSelect("comparison", e.target.files?.[0]);
                e.target.value = "";
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <button
                type="button"
                onClick={() => comparisonInputRef.current?.click()}
                className="sm:col-span-2 border border-dashed border-gray-300 rounded-lg px-3.5 py-2.5 text-left hover:bg-gray-50 transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="text-xs font-medium text-gray-700 truncate">
                  {parsingSlot === "comparison"
                    ? "Parsing comparison file..."
                    : comparisonParsed
                    ? `${comparisonFileName} (${comparisonParsed.totalRows.toLocaleString()} rows)`
                    : "Upload previous period CSV/TSV..."}
                </span>
                <span className="text-xs font-semibold text-blue-600 shrink-0">Browse</span>
              </button>
              <input
                type="text"
                value={comparisonPeriodLabel}
                onChange={(e) => setComparisonPeriodLabel(e.target.value)}
                placeholder="e.g. Jul 2026"
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Supported Export Tip */}
          <div className="p-3.5 rounded-lg bg-gray-50 border border-gray-200/80 text-xs text-gray-600 space-y-1">
            <div className="font-semibold text-gray-800">How to export from Ahrefs in 10 seconds:</div>
            <p>
              Site Explorer &rarr; enter domain &rarr; <strong>Top pages</strong> &rarr; choose date / compare date &rarr; <strong>Export</strong> (UTF-8 or UTF-16 CSV). URLs are automatically normalized (ignoring http/https, www, and trailing slashes) to match your sitemap.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-gray-200 bg-gray-50 flex items-center justify-between gap-3">
          <div className="text-xs text-gray-500 tabular-nums">
            Current sitemap contains <strong>{sitemapUrlKeys.size.toLocaleString()}</strong> unique URLs
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-sm font-medium text-gray-600 hover:text-gray-900 rounded-lg hover:bg-gray-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={!primaryParsed}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Apply Traffic Overlay
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
