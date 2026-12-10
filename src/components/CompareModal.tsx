import React, { useMemo, useState } from "react";
import {
  X,
  GitCompare,
  Sparkles,
  Loader2,
  AlertCircle,
  Download,
  ExternalLink,
  Layers,
  Eye,
} from "lucide-react";
import {
  loadAnalysisPayload,
  SavedAnalysisRecord,
} from "../services/backlogService";
import { SitemapUrlMeta, generateCompetitorGap } from "../services/geminiService";
import {
  CompetitorGapReport,
  DiffStatus,
  FunnelStage,
} from "../types/seo";
import { classifyUrlFunnelAndIntent, normalizeUrlKey } from "../utils/seoClassifier";
import { generateCompetitorGapMarkdown } from "../utils/exportInsights";
import { cn } from "../lib/utils";

interface ActiveSnapshotOption {
  domain: string;
  title: string;
  treeData: any;
  urlMetaMap: Record<string, SitemapUrlMeta>;
}

interface CompareModalProps {
  open: boolean;
  onClose: () => void;
  backlogItems: SavedAnalysisRecord[];
  activeSnapshot: ActiveSnapshotOption | null;
  onApplyDiffOverlay: (diffMap: Record<string, DiffStatus>, label: string) => void;
}

interface ExtractedUrlRecord {
  url: string;
  normKey: string;
  title: string;
  cluster: string;
  lastmod?: string;
  funnelStage: FunnelStage;
}

function extractUrlRecords(
  treeData: any,
  urlMetaMap: Record<string, SitemapUrlMeta>
): ExtractedUrlRecord[] {
  const results: ExtractedUrlRecord[] = [];
  const walk = (node: any, clusterName: string) => {
    if (!node) return;
    if (node.url) {
      const meta = urlMetaMap[node.url];
      const { funnelStage } = classifyUrlFunnelAndIntent({
        url: node.url,
        title: node.name || "",
        clusterName,
      });
      results.push({
        url: node.url,
        normKey: normalizeUrlKey(node.url),
        title: node.name || node.url,
        cluster: clusterName || "General",
        lastmod: meta?.lastmod,
        funnelStage,
      });
    }
    if (Array.isArray(node.children)) {
      node.children.forEach((child: any) =>
        walk(child, clusterName || (child.url ? "Root" : child.name || "General"))
      );
    }
  };
  if (Array.isArray(treeData?.children)) {
    treeData.children.forEach((top: any) => walk(top, top.name || "General"));
  }
  return results;
}

function summarizeSiteForGap(
  domain: string,
  treeData: any,
  urlMetaMap: Record<string, SitemapUrlMeta>
) {
  const records = extractUrlRecords(treeData, urlMetaMap);
  const clusterMap = new Map<string, { urlCount: number; sampleUrls: string[] }>();
  const funnelCounts: Record<FunnelStage, number> = { TOFU: 0, MOFU: 0, BOFU: 0 };

  for (const r of records) {
    funnelCounts[r.funnelStage] += 1;
    const entry = clusterMap.get(r.cluster) || { urlCount: 0, sampleUrls: [] };
    entry.urlCount += 1;
    if (entry.sampleUrls.length < 3) entry.sampleUrls.push(r.url);
    clusterMap.set(r.cluster, entry);
  }

  const clusters = Array.from(clusterMap.entries())
    .map(([name, info]) => ({ name, ...info }))
    .sort((a, b) => b.urlCount - a.urlCount);

  return {
    domain,
    totalUrls: records.length,
    funnelCounts,
    clusters,
  };
}

export const CompareModal: React.FC<CompareModalProps> = ({
  open,
  onClose,
  backlogItems,
  activeSnapshot,
  onApplyDiffOverlay,
}) => {
  const [activeTab, setActiveTab] = useState<"diff" | "gap">("diff");

  // Snapshot selection options ("__ACTIVE__" or backlog item id)
  const snapshotOptions = useMemo(() => {
    const opts: Array<{ id: string; label: string; domain: string }> = [];
    if (activeSnapshot) {
      opts.push({
        id: "__ACTIVE__",
        label: `Current Open Analysis — ${activeSnapshot.domain}`,
        domain: activeSnapshot.domain,
      });
    }
    for (const item of backlogItems) {
      const d = new Date(item.createdAtMs).toLocaleDateString(undefined, {
        month: "short",
        day: "2-digit",
        year: "numeric",
      });
      opts.push({
        id: item.id,
        label: `${item.title} (${d} · ${item.urlCount} URLs)`,
        domain: item.domain,
      });
    }
    return opts;
  }, [activeSnapshot, backlogItems]);

  // Diff tab state
  const [baselineId, setBaselineId] = useState<string>("");
  const [targetId, setTargetId] = useState<string>("__ACTIVE__");
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffFilter, setDiffFilter] = useState<"all" | "added" | "updated" | "removed">("all");
  const [diffResult, setDiffResult] = useState<{
    baselineLabel: string;
    targetLabel: string;
    added: ExtractedUrlRecord[];
    updated: Array<ExtractedUrlRecord & { prevLastmod?: string }>;
    removed: ExtractedUrlRecord[];
    unchangedCount: number;
    diffMap: Record<string, DiffStatus>;
  } | null>(null);

  // Competitor Gap tab state
  const [primaryGapId, setPrimaryGapId] = useState<string>("__ACTIVE__");
  const [comp1Id, setComp1Id] = useState<string>("");
  const [comp2Id, setComp2Id] = useState<string>("");
  const [gapLang, setGapLang] = useState<"vi" | "en">("vi");
  const [gapLoading, setGapLoading] = useState(false);
  const [gapError, setGapError] = useState<string | null>(null);
  const [gapSummaryTable, setGapSummaryTable] = useState<
    Array<ReturnType<typeof summarizeSiteForGap>>
  >([]);
  const [gapReport, setGapReport] = useState<CompetitorGapReport | null>(null);

  if (!open) return null;

  const resolveSnapshot = async (
    id: string
  ): Promise<{ domain: string; label: string; treeData: any; urlMetaMap: Record<string, SitemapUrlMeta> }> => {
    if (id === "__ACTIVE__" && activeSnapshot) {
      return {
        domain: activeSnapshot.domain,
        label: `Current (${activeSnapshot.domain})`,
        treeData: activeSnapshot.treeData,
        urlMetaMap: activeSnapshot.urlMetaMap,
      };
    }
    const meta = backlogItems.find((b) => b.id === id);
    if (!meta) throw new Error("Selected snapshot could not be found.");
    const payload = await loadAnalysisPayload(id);
    return {
      domain: meta.domain,
      label: meta.title,
      treeData: payload.treeData,
      urlMetaMap: payload.urlMetaMap,
    };
  };

  const handleRunDiff = async () => {
    if (!baselineId || !targetId || baselineId === targetId) {
      setDiffError("Please pick two different snapshots to compare.");
      return;
    }
    setDiffLoading(true);
    setDiffError(null);
    try {
      const [base, target] = await Promise.all([
        resolveSnapshot(baselineId),
        resolveSnapshot(targetId),
      ]);

      const baseRecords = extractUrlRecords(base.treeData, base.urlMetaMap);
      const targetRecords = extractUrlRecords(target.treeData, target.urlMetaMap);

      const baseMap = new Map<string, ExtractedUrlRecord>();
      baseRecords.forEach((r) => baseMap.set(r.normKey, r));
      const targetMap = new Map<string, ExtractedUrlRecord>();
      targetRecords.forEach((r) => targetMap.set(r.normKey, r));

      const added: ExtractedUrlRecord[] = [];
      const updated: Array<ExtractedUrlRecord & { prevLastmod?: string }> = [];
      const removed: ExtractedUrlRecord[] = [];
      let unchangedCount = 0;
      const diffMap: Record<string, DiffStatus> = {};

      for (const rec of targetRecords) {
        const old = baseMap.get(rec.normKey);
        if (!old) {
          added.push(rec);
          diffMap[rec.normKey] = "added";
        } else if (old.lastmod && rec.lastmod && old.lastmod !== rec.lastmod) {
          updated.push({ ...rec, prevLastmod: old.lastmod });
          diffMap[rec.normKey] = "updated";
        } else {
          unchangedCount += 1;
          diffMap[rec.normKey] = "unchanged";
        }
      }

      for (const old of baseRecords) {
        if (!targetMap.has(old.normKey)) {
          removed.push(old);
          diffMap[old.normKey] = "removed";
        }
      }

      setDiffResult({
        baselineLabel: base.label,
        targetLabel: target.label,
        added,
        updated,
        removed,
        unchangedCount,
        diffMap,
      });
    } catch (err: any) {
      setDiffError(err?.message || "Failed to compare snapshots.");
    } finally {
      setDiffLoading(false);
    }
  };

  const handleRunCompetitorGap = async () => {
    const compIds = [comp1Id, comp2Id].filter(
      (id, i, arr) => Boolean(id) && id !== primaryGapId && arr.indexOf(id) === i
    );
    if (!primaryGapId || compIds.length === 0) {
      setGapError("Select your primary website and at least 1 competitor snapshot from Back Log.");
      return;
    }

    setGapLoading(true);
    setGapError(null);
    setGapReport(null);
    try {
      const [primarySnap, ...compSnaps] = await Promise.all([
        resolveSnapshot(primaryGapId),
        ...compIds.map((id) => resolveSnapshot(id)),
      ]);

      const primarySite = summarizeSiteForGap(
        primarySnap.domain,
        primarySnap.treeData,
        primarySnap.urlMetaMap
      );
      const competitors = compSnaps.map((s) =>
        summarizeSiteForGap(s.domain, s.treeData, s.urlMetaMap)
      );

      setGapSummaryTable([primarySite, ...competitors]);

      const aiGap = await generateCompetitorGap({
        primarySite,
        competitors,
        language: gapLang,
      });
      setGapReport(aiGap);
    } catch (err: any) {
      setGapError(err?.message || "Failed to generate competitor gap analysis.");
    } finally {
      setGapLoading(false);
    }
  };

  const visibleDiffRows = useMemo(() => {
    if (!diffResult) return [];
    const rows: Array<{
      status: "added" | "updated" | "removed";
      rec: ExtractedUrlRecord;
      detail?: string;
    }> = [];
    if (diffFilter === "all" || diffFilter === "added") {
      diffResult.added.forEach((r) => rows.push({ status: "added", rec: r, detail: r.lastmod?.split("T")[0] }));
    }
    if (diffFilter === "all" || diffFilter === "updated") {
      diffResult.updated.forEach((r) =>
        rows.push({
          status: "updated",
          rec: r,
          detail: `${r.prevLastmod?.split("T")[0] || "?"} → ${r.lastmod?.split("T")[0] || "?"}`,
        })
      );
    }
    if (diffFilter === "all" || diffFilter === "removed") {
      diffResult.removed.forEach((r) => rows.push({ status: "removed", rec: r, detail: "Removed from sitemap" }));
    }
    return rows;
  }, [diffResult, diffFilter]);

  const handleDownloadGapMd = () => {
    if (!gapReport) return;
    const md = generateCompetitorGapMarkdown(gapReport);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${gapReport.primaryDomain}-competitor-gap-roadmap.md`;
    link.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-gray-900/35 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600">
              <GitCompare className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Sitemap Diff Monitor &amp; Competitor Gap
              </h2>
              <p className="text-xs text-gray-500">
                Track what a website added, updated, or removed over time — or benchmark your site against competitors
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-6 pt-3 border-b border-gray-200 bg-gray-50/70 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("diff")}
            className={cn(
              "px-4 py-2 text-sm font-semibold border-b-2 transition-colors cursor-pointer",
              activeTab === "diff"
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-gray-500 hover:text-gray-800"
            )}
          >
            Sitemap Diff &amp; Change Monitor
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("gap")}
            className={cn(
              "px-4 py-2 text-sm font-semibold border-b-2 transition-colors cursor-pointer",
              activeTab === "gap"
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-gray-500 hover:text-gray-800"
            )}
          >
            Side-by-Side Competitor Gap
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {snapshotOptions.length < 2 ? (
            <div className="py-12 text-center space-y-2">
              <Layers className="h-10 w-10 text-gray-300 mx-auto" />
              <p className="text-sm font-semibold text-gray-800">
                Save at least 2 analyses in your Back Log to compare
              </p>
              <p className="text-xs text-gray-500 max-w-md mx-auto leading-relaxed">
                Analyze a competitor or save snapshots on different dates into your Back Log, then return here to run instant Sitemap Diffs or AI Competitor Gap Roadmaps.
              </p>
            </div>
          ) : activeTab === "diff" ? (
            <>
              {/* Diff Selector Bar */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-gray-50 p-4 rounded-xl border border-gray-200">
                <div className="md:col-span-5">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Baseline Snapshot (Earlier)
                  </label>
                  <select
                    value={baselineId}
                    onChange={(e) => setBaselineId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white text-gray-800"
                  >
                    <option value="">Select baseline snapshot...</option>
                    {snapshotOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-5">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Target Snapshot (Newer)
                  </label>
                  <select
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white text-gray-800"
                  >
                    <option value="">Select target snapshot...</option>
                    {snapshotOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <button
                    type="button"
                    onClick={handleRunDiff}
                    disabled={diffLoading || !baselineId || !targetId || baselineId === targetId}
                    className="w-full py-2 px-3 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-40 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {diffLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Compare"}
                  </button>
                </div>
              </div>

              {diffError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{diffError}</span>
                </div>
              )}

              {diffResult && (
                <div className="space-y-4">
                  {/* Diff Metrics + Highlight Action */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                      <button
                        type="button"
                        onClick={() => setDiffFilter("added")}
                        className={cn(
                          "px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer",
                          diffFilter === "added"
                            ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                            : "bg-white border-gray-200 text-emerald-700 hover:bg-emerald-50/50"
                        )}
                      >
                        +{diffResult.added.length} Added
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiffFilter("updated")}
                        className={cn(
                          "px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer",
                          diffFilter === "updated"
                            ? "bg-amber-50 border-amber-300 text-amber-800"
                            : "bg-white border-gray-200 text-amber-700 hover:bg-amber-50/50"
                        )}
                      >
                        {diffResult.updated.length} Updated (&lt;lastmod&gt;)
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiffFilter("removed")}
                        className={cn(
                          "px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer",
                          diffFilter === "removed"
                            ? "bg-red-50 border-red-300 text-red-800"
                            : "bg-white border-gray-200 text-red-700 hover:bg-red-50/50"
                        )}
                      >
                        −{diffResult.removed.length} Removed
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiffFilter("all")}
                        className={cn(
                          "px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer",
                          diffFilter === "all"
                            ? "bg-blue-50 border-blue-300 text-blue-800"
                            : "bg-white border-gray-200 text-gray-600"
                        )}
                      >
                        All Changes ({diffResult.added.length + diffResult.updated.length + diffResult.removed.length})
                      </button>
                      <span className="text-gray-400">
                        {diffResult.unchangedCount} unchanged
                      </span>
                    </div>

                    {activeSnapshot && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyDiffOverlay(
                            diffResult.diffMap,
                            `${diffResult.baselineLabel} → ${diffResult.targetLabel}`
                          );
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Highlight Diff on Mindmap
                      </button>
                    )}
                  </div>

                  {/* Diff Table */}
                  <div className="border border-gray-200 rounded-xl overflow-hidden">
                    <div className="max-h-96 overflow-y-auto">
                      <table className="min-w-full divide-y divide-gray-200 text-xs">
                        <thead className="bg-gray-50 sticky top-0">
                          <tr>
                            <th className="px-4 py-2.5 text-left font-semibold text-gray-500 uppercase">Status</th>
                            <th className="px-4 py-2.5 text-left font-semibold text-gray-500 uppercase">Page &amp; URL</th>
                            <th className="px-4 py-2.5 text-left font-semibold text-gray-500 uppercase">Cluster</th>
                            <th className="px-4 py-2.5 text-left font-semibold text-gray-500 uppercase">Detail</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 bg-white">
                          {visibleDiffRows.map((row, idx) => (
                            <tr key={idx} className="hover:bg-gray-50">
                              <td className="px-4 py-2.5 whitespace-nowrap font-bold">
                                <span
                                  className={cn(
                                    row.status === "added"
                                      ? "text-emerald-700"
                                      : row.status === "updated"
                                      ? "text-amber-700"
                                      : "text-red-700"
                                  )}
                                >
                                  {row.status === "added"
                                    ? "NEW"
                                    : row.status === "updated"
                                    ? "UPDATED"
                                    : "REMOVED"}
                                </span>
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="font-medium text-gray-900">{row.rec.title}</div>
                                <a
                                  href={row.rec.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-600 hover:underline break-all inline-flex items-center gap-1"
                                >
                                  <span>{row.rec.url}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                              </td>
                              <td className="px-4 py-2.5 text-gray-600 whitespace-nowrap">
                                {row.rec.cluster}
                              </td>
                              <td className="px-4 py-2.5 text-gray-500 tabular-nums whitespace-nowrap">
                                {row.detail || "—"}
                              </td>
                            </tr>
                          ))}
                          {visibleDiffRows.length === 0 && (
                            <tr>
                              <td colSpan={4} className="px-4 py-8 text-center text-gray-500">
                                No URL differences detected for this filter.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Competitor Gap Selectors */}
              <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Your Website (Primary)
                    </label>
                    <select
                      value={primaryGapId}
                      onChange={(e) => setPrimaryGapId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white text-gray-800"
                    >
                      <option value="">Select your website...</option>
                      {snapshotOptions.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Competitor #1 (Required)
                    </label>
                    <select
                      value={comp1Id}
                      onChange={(e) => setComp1Id(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white text-gray-800"
                    >
                      <option value="">Select competitor...</option>
                      {snapshotOptions.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Competitor #2 (Optional)
                    </label>
                    <select
                      value={comp2Id}
                      onChange={(e) => setComp2Id(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white text-gray-800"
                    >
                      <option value="">None</option>
                      {snapshotOptions.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="inline-flex items-center rounded-lg border border-gray-200 bg-white p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setGapLang("vi")}
                      className={cn(
                        "px-2.5 py-1 rounded-md font-medium cursor-pointer",
                        gapLang === "vi" ? "bg-blue-50 text-blue-700" : "text-gray-500"
                      )}
                    >
                      Tiếng Việt
                    </button>
                    <button
                      type="button"
                      onClick={() => setGapLang("en")}
                      className={cn(
                        "px-2.5 py-1 rounded-md font-medium cursor-pointer",
                        gapLang === "en" ? "bg-blue-50 text-blue-700" : "text-gray-500"
                      )}
                    >
                      English
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleRunCompetitorGap}
                    disabled={gapLoading || !primaryGapId || !comp1Id}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    {gapLoading ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Analyzing Competitor Gap...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        Run Side-by-Side AI Gap Analysis
                      </>
                    )}
                  </button>
                </div>
              </div>

              {gapError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{gapError}</span>
                </div>
              )}

              {/* Side-by-Side Structural Summary Table */}
              {gapSummaryTable.length > 0 && (
                <div className="border border-gray-200 rounded-xl overflow-hidden">
                  <table className="min-w-full divide-y divide-gray-200 text-xs">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-semibold text-gray-500 uppercase">Website</th>
                        <th className="px-3 py-2.5 text-right font-semibold text-gray-500 uppercase">URLs</th>
                        <th className="px-3 py-2.5 text-right font-semibold text-gray-500 uppercase">Clusters</th>
                        <th className="px-3 py-2.5 text-right font-semibold text-gray-500 uppercase">TOFU / MOFU / BOFU</th>
                        <th className="px-4 py-2.5 text-left font-semibold text-gray-500 uppercase">Top Pillars</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white">
                      {gapSummaryTable.map((site, idx) => (
                        <tr key={idx}>
                          <td className="px-4 py-3 font-semibold text-gray-900">
                            {site.domain}
                            {idx === 0 && (
                              <span className="ml-2 text-[11px] font-medium text-blue-700">
                                (Your Site)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">{site.totalUrls}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{site.clusters.length}</td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {site.funnelCounts.TOFU} / {site.funnelCounts.MOFU} / {site.funnelCounts.BOFU}
                          </td>
                          <td className="px-4 py-3 text-gray-600">
                            {site.clusters
                              .slice(0, 4)
                              .map((c) => `${c.name} (${c.urlCount})`)
                              .join(" · ")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* AI Gap Report */}
              {gapReport && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-gray-900">
                      AI Competitor Gap Report &amp; 90-Day Roadmap
                    </h3>
                    <button
                      type="button"
                      onClick={handleDownloadGapMd}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-[#fff2cc] border border-[#e5c158] rounded-lg hover:bg-[#ffe8a3] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export Roadmap (.md)
                    </button>
                  </div>

                  <p className="text-xs text-gray-700 leading-relaxed bg-blue-50/50 border border-blue-100 rounded-xl p-4">
                    {gapReport.executiveOverview}
                  </p>

                  {/* Missing Topic Clusters */}
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                      Missing Topic Clusters You Should Build
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {gapReport.missingTopicClusters.map((c, idx) => (
                        <div key={idx} className="p-4 rounded-xl border border-gray-200 bg-white space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-sm font-bold text-gray-900">{c.clusterName}</span>
                            <span
                              className={cn(
                                "text-[11px] font-semibold",
                                c.estimatedImpact === "High"
                                  ? "text-red-700"
                                  : c.estimatedImpact === "Medium"
                                  ? "text-amber-700"
                                  : "text-gray-500"
                              )}
                            >
                              {c.estimatedImpact} Impact
                            </span>
                          </div>
                          <div className="text-[11px] text-gray-500">
                            Covered by: {c.coveredBy.join(", ")}
                          </div>
                          <p className="text-xs text-gray-700 leading-relaxed">{c.whyItMatters}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* High-Intent BOFU Gaps */}
                  {gapReport.highIntentLandingPageGaps.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                        High-Intent Landing Page Gaps
                      </h4>
                      <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl bg-white">
                        {gapReport.highIntentLandingPageGaps.map((g, idx) => (
                          <div key={idx} className="p-3.5 text-xs space-y-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-semibold text-gray-900">{g.pageIdea}</span>
                              <span className="font-semibold text-emerald-700">{g.funnelStage}</span>
                            </div>
                            <div className="text-gray-600">{g.suggestedAngle}</div>
                            <div className="text-[11px] text-gray-400 break-all">
                              Ref: {g.competitorExample}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 90-Day Roadmap Table */}
                  <div className="border border-gray-200 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-xs font-bold text-gray-800">
                      90-Day Prioritized Content Roadmap
                    </div>
                    <table className="min-w-full divide-y divide-gray-200 text-xs">
                      <thead className="bg-gray-50/70">
                        <tr>
                          <th className="px-4 py-2 text-left font-semibold text-gray-500">Phase</th>
                          <th className="px-3 py-2 text-left font-semibold text-gray-500">Priority</th>
                          <th className="px-3 py-2 text-left font-semibold text-gray-500">Funnel</th>
                          <th className="px-4 py-2 text-left font-semibold text-gray-500">Page Title &amp; Suggested Slug</th>
                          <th className="px-4 py-2 text-left font-semibold text-gray-500">Cluster</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 bg-white">
                        {gapReport.roadmap90Days.map((item, idx) => (
                          <tr key={idx}>
                            <td className="px-4 py-2.5 font-semibold text-blue-700 whitespace-nowrap">
                              {item.phase}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap font-medium">
                              {item.priority}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-gray-600">
                              {item.funnelStage}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="font-semibold text-gray-900">{item.title}</div>
                              <div className="font-mono text-[11px] text-gray-500">
                                {item.suggestedSlug}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-gray-600 whitespace-nowrap">
                              {item.targetCluster}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
