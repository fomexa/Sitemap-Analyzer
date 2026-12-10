import React, { useMemo, useState } from "react";
import {
  Sparkles,
  Download,
  FileText,
  FileCode2,
  Table2,
  Loader2,
  AlertCircle,
  TrendingUp,
  Layers,
  ExternalLink,
  Upload,
} from "lucide-react";
import {
  ClusterSummaryMetric,
  FunnelStage,
  SearchIntent,
  StrategicInsightsReport,
  TrafficDataset,
} from "../types/seo";
import { formatCompactNumber } from "../utils/seoClassifier";
import {
  generateInsightsHtmlReport,
  generateInsightsMarkdown,
  InsightsExportContext,
} from "../utils/exportInsights";
import { cn } from "../lib/utils";

export interface InsightsPageRow {
  title: string;
  url: string;
  cluster: string;
  traffic: number;
  keywords?: number;
  topKeyword?: string;
  trafficDeltaPct?: number | null;
  funnelStage: FunnelStage;
  searchIntent: SearchIntent;
  lastmod?: string;
  priorityTag?: string;
}

interface InsightsPanelProps {
  domain: string;
  timeRangeLabel: string;
  totalUrls: number;
  hasTraffic: boolean;
  trafficDataset: TrafficDataset | null;
  clusterMetrics: ClusterSummaryMetric[];
  funnelCounts: Record<FunnelStage, number>;
  intentCounts: Record<SearchIntent, number>;
  pages: InsightsPageRow[];
  aiReport: StrategicInsightsReport | null;
  aiLoading: boolean;
  aiError: string | null;
  onGenerateAiReport: (language: "en" | "vi") => void;
  onOpenTrafficModal: () => void;
  onDownloadCsv: () => void;
  onDownloadXmind: () => void;
}

export const InsightsPanel: React.FC<InsightsPanelProps> = ({
  domain,
  timeRangeLabel,
  totalUrls,
  hasTraffic,
  trafficDataset,
  clusterMetrics,
  funnelCounts,
  intentCounts,
  pages,
  aiReport,
  aiLoading,
  aiError,
  onGenerateAiReport,
  onOpenTrafficModal,
  onDownloadCsv,
  onDownloadXmind,
}) => {
  const [language, setLanguage] = useState<"vi" | "en">("vi");

  const totalTraffic = useMemo(
    () => clusterMetrics.reduce((sum, c) => sum + c.traffic, 0),
    [clusterMetrics]
  );

  const topPages = useMemo(() => {
    const sorted = [...pages].sort((a, b) => {
      if (hasTraffic && b.traffic !== a.traffic) return b.traffic - a.traffic;
      return (b.lastmod || "").localeCompare(a.lastmod || "");
    });
    return sorted.slice(0, 20);
  }, [pages, hasTraffic]);

  const deadWeightClusters = useMemo(() => {
    if (!hasTraffic) return [];
    return clusterMetrics
      .filter((c) => c.urlCount >= 3 && c.trafficSharePct <= 1)
      .sort((a, b) => b.urlCount - a.urlCount)
      .slice(0, 8);
  }, [clusterMetrics, hasTraffic]);

  const top3ConcentrationPct = useMemo(() => {
    if (!hasTraffic || totalTraffic <= 0) return null;
    const sumTop3 = clusterMetrics.slice(0, 3).reduce((acc, c) => acc + c.traffic, 0);
    return Math.round((sumTop3 / totalTraffic) * 100);
  }, [clusterMetrics, hasTraffic, totalTraffic]);

  const buildExportContext = (): InsightsExportContext => ({
    domain,
    totalUrls,
    totalTraffic,
    hasTraffic,
    timeRangeLabel,
    clusterMetrics,
    funnelCounts,
    intentCounts,
    topPages,
    aiReport,
  });

  const handleDownloadHtmlReport = () => {
    const html = generateInsightsHtmlReport(buildExportContext());
    const blob = new Blob([html], { type: "text/html;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${domain}-seo-insights-report.html`;
    link.click();
  };

  const handleDownloadMarkdown = () => {
    const md = generateInsightsMarkdown(buildExportContext());
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${domain}-seo-insights-playbook.md`;
    link.click();
  };

  const maxBarValue = Math.max(
    1,
    ...clusterMetrics.map((c) => (hasTraffic ? c.traffic : c.urlCount))
  );

  const totalFunnel = Math.max(1, funnelCounts.TOFU + funnelCounts.MOFU + funnelCounts.BOFU);

  return (
    <div className="w-full h-full overflow-y-auto bg-gray-50/50">
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        {/* Top Action & Export Strip */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-gray-900">
              AI Strategic Insights &amp; Website Best Practices
            </h2>
            <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
              {domain} · {totalUrls.toLocaleString()} URLs in scope ({timeRangeLabel})
              {hasTraffic && trafficDataset
                ? ` · ${trafficDataset.sourceLabel} (${formatCompactNumber(totalTraffic)}/mo mapped)`
                : " · Upload Ahrefs/GSC traffic CSV to unlock 80/20 money-branch insights"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!hasTraffic && (
              <button
                type="button"
                onClick={onOpenTrafficModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Ahrefs / GSC CSV
              </button>
            )}

            <div className="inline-flex items-center rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLanguage("vi")}
                className={cn(
                  "px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer",
                  language === "vi" ? "bg-white text-gray-900 shadow-xs" : "text-gray-500 hover:text-gray-800"
                )}
              >
                Tiếng Việt
              </button>
              <button
                type="button"
                onClick={() => setLanguage("en")}
                className={cn(
                  "px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer",
                  language === "en" ? "bg-white text-gray-900 shadow-xs" : "text-gray-500 hover:text-gray-800"
                )}
              >
                English
              </button>
            </div>

            <button
              type="button"
              onClick={() => onGenerateAiReport(language)}
              disabled={aiLoading || totalUrls === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {aiLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Synthesizing Insights...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  {aiReport ? "Regenerate AI Playbook" : "Generate AI Insights & Best Practices"}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Multi-Format Report Exports */}
        <div className="bg-white rounded-xl border border-gray-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium text-gray-600">
            Export Insights &amp; Enriched Data:
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadHtmlReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-[#fff2cc] border border-[#e5c158] rounded-lg hover:bg-[#ffe8a3] transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-amber-900" />
              Executive Report (.html / PDF)
            </button>
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
            >
              <FileCode2 className="h-3.5 w-3.5 text-blue-600" />
              Playbook Brief (.md)
            </button>
            <button
              type="button"
              onClick={onDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
            >
              <Table2 className="h-3.5 w-3.5 text-emerald-600" />
              Enriched Dataset (.csv)
            </button>
            <button
              type="button"
              onClick={onDownloadXmind}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5 text-indigo-600" />
              Traffic-Enriched (.xmind)
            </button>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-xs font-medium text-gray-500">Analyzed URLs</div>
            <div className="mt-1 text-2xl font-bold text-gray-900 tabular-nums">
              {totalUrls.toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-gray-500 tabular-nums">
              Across {clusterMetrics.length} topic clusters
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-xs font-medium text-gray-500">Mapped Organic Traffic</div>
            <div className="mt-1 text-2xl font-bold text-gray-900 tabular-nums">
              {hasTraffic ? `${formatCompactNumber(totalTraffic)}/mo` : "Not uploaded"}
            </div>
            <div className="mt-1 text-xs text-gray-500 tabular-nums">
              {hasTraffic && top3ConcentrationPct !== null
                ? `Top 3 clusters drive ${top3ConcentrationPct}% of traffic`
                : "Upload Ahrefs/GSC CSV to inspect"}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-xs font-medium text-gray-500">Funnel Mix (TOFU / MOFU / BOFU)</div>
            <div className="mt-1 text-xl font-bold text-gray-900 tabular-nums">
              {Math.round((funnelCounts.TOFU / totalFunnel) * 100)}% /{" "}
              {Math.round((funnelCounts.MOFU / totalFunnel) * 100)}% /{" "}
              {Math.round((funnelCounts.BOFU / totalFunnel) * 100)}%
            </div>
            <div className="mt-1 text-xs text-gray-500 tabular-nums">
              {funnelCounts.TOFU} TOFU · {funnelCounts.MOFU} MOFU · {funnelCounts.BOFU} BOFU
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-xs font-medium text-gray-500">Search Intent Split</div>
            <div className="mt-1 text-sm font-semibold text-gray-900 tabular-nums leading-snug">
              Info {intentCounts.Informational} · Comm {intentCounts.Commercial}
            </div>
            <div className="mt-1 text-xs text-gray-500 tabular-nums">
              Trans {intentCounts.Transactional} · Nav {intentCounts.Navigational}
            </div>
          </div>
        </div>

        {/* AI Error Banner */}
        {aiError && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-red-900">AI Insights Synthesis Failed</div>
              <div className="text-xs mt-0.5">{aiError}</div>
            </div>
          </div>
        )}

        {/* AI Generated Playbook Section */}
        {aiReport && (
          <div className="space-y-5">
            {/* Executive Summary */}
            <div className="bg-white rounded-xl border border-blue-200/80 p-6">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-blue-600" />
                  Executive Summary
                </h3>
                <span className="text-xs text-gray-400 tabular-nums">
                  Generated {new Date(aiReport.generatedAt).toLocaleTimeString()}
                </span>
              </div>
              <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                {aiReport.executiveSummary}
              </p>
            </div>

            {/* 80/20 Pillar Analysis + Funnel Assessment */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                  80/20 Pillar &amp; Traffic Concentration
                </h3>
                <div className="text-sm font-semibold text-blue-800">
                  {aiReport.trafficAndPillarAnalysis.headline}
                </div>
                <p className="text-xs text-gray-600 leading-relaxed">
                  {aiReport.trafficAndPillarAnalysis.concentrationSummary}
                </p>

                <div className="divide-y divide-gray-100 border-t border-gray-100 pt-2">
                  {aiReport.trafficAndPillarAnalysis.topClusters.map((c, idx) => (
                    <div key={idx} className="py-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-gray-900">{c.cluster}</span>
                        <span className="text-[11px] font-medium text-blue-700">
                          {c.performanceRole}
                        </span>
                      </div>
                      <p className="text-xs text-gray-600 mt-1 leading-relaxed">{c.insight}</p>
                    </div>
                  ))}
                </div>

                {aiReport.trafficAndPillarAnalysis.underperformingAreas.length > 0 && (
                  <div className="pt-2 border-t border-gray-100">
                    <div className="text-xs font-semibold text-gray-800 mb-1.5">
                      Underperforming / Dead-Weight Areas
                    </div>
                    <ul className="space-y-1 text-xs text-gray-600 list-disc pl-4">
                      {aiReport.trafficAndPillarAnalysis.underperformingAreas.map((area, i) => (
                        <li key={i}>{area}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <Layers className="h-4 w-4 text-indigo-600" />
                  Funnel &amp; Search Intent Assessment
                </h3>
                <p className="text-xs text-gray-700 leading-relaxed">
                  {aiReport.funnelAndIntentAssessment.summary}
                </p>

                {aiReport.funnelAndIntentAssessment.conversionStrengths.length > 0 && (
                  <div className="pt-2 border-t border-gray-100">
                    <div className="text-xs font-semibold text-emerald-800 mb-1.5">
                      Conversion Strengths
                    </div>
                    <ul className="space-y-1 text-xs text-gray-600 list-disc pl-4">
                      {aiReport.funnelAndIntentAssessment.conversionStrengths.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiReport.funnelAndIntentAssessment.funnelGaps.length > 0 && (
                  <div className="pt-2 border-t border-gray-100">
                    <div className="text-xs font-semibold text-amber-800 mb-1.5">
                      Funnel &amp; Content Gaps
                    </div>
                    <ul className="space-y-1 text-xs text-gray-600 list-disc pl-4">
                      {aiReport.funnelAndIntentAssessment.funnelGaps.map((g, i) => (
                        <li key={i}>{g}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            {/* Website Best Practices Playbook */}
            <div className="bg-white rounded-xl border border-gray-200 p-6">
              <h3 className="text-base font-bold text-gray-900 mb-4">
                Website Best Practices Playbook ({aiReport.websiteBestPractices.length} Observed Patterns)
              </h3>
              <div className="divide-y divide-gray-100">
                {aiReport.websiteBestPractices.map((bp, idx) => (
                  <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-semibold text-blue-700 tabular-nums">
                        0{idx + 1}. {bp.pillar}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-gray-900">{bp.pattern}</div>
                    <p className="text-xs text-gray-600 leading-relaxed">
                      <strong className="text-gray-800">Observed Evidence:</strong> {bp.evidence}
                    </p>
                    <p className="text-xs text-gray-700 leading-relaxed">
                      <strong className="text-emerald-800">How to Replicate:</strong>{" "}
                      {bp.howToReplicate}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Actionable Recommendations Table */}
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100">
                <h3 className="text-base font-bold text-gray-900">
                  Prioritized Action Plan
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-xs">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold text-gray-500 uppercase">Priority</th>
                      <th className="px-4 py-3 text-left font-semibold text-gray-500 uppercase">Action</th>
                      <th className="px-4 py-3 text-left font-semibold text-gray-500 uppercase">Opportunity &amp; Rationale</th>
                      <th className="px-4 py-3 text-left font-semibold text-gray-500 uppercase">Target Cluster</th>
                      <th className="px-4 py-3 text-left font-semibold text-gray-500 uppercase">Next Step</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {aiReport.actionableRecommendations.map((rec, i) => (
                      <tr key={i} className="hover:bg-gray-50/70">
                        <td className="px-4 py-3 whitespace-nowrap font-semibold">
                          <span
                            className={cn(
                              rec.priority === "High"
                                ? "text-red-700"
                                : rec.priority === "Medium"
                                ? "text-amber-700"
                                : "text-gray-600"
                            )}
                          >
                            {rec.priority}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap font-medium text-blue-700">
                          {rec.actionType}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-gray-900">{rec.title}</div>
                          <div className="text-gray-500 mt-0.5 leading-relaxed">{rec.rationale}</div>
                        </td>
                        <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                          {rec.targetCluster}
                        </td>
                        <td className="px-4 py-3 text-gray-700 leading-relaxed">
                          {rec.suggestedNextStep}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Quantitative Breakdown: Cluster Bar Chart + Dead-Weight */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-bold text-gray-900">
                Topic Pillar Concentration ({hasTraffic ? "by Organic Traffic" : "by URL Volume"})
              </h3>
              <span className="text-xs text-gray-500 tabular-nums">
                Top {Math.min(12, clusterMetrics.length)} of {clusterMetrics.length} clusters
              </span>
            </div>
            <div className="space-y-3">
              {clusterMetrics.slice(0, 12).map((c) => {
                const metricVal = hasTraffic ? c.traffic : c.urlCount;
                const widthPct = Math.max(3, Math.round((metricVal / maxBarValue) * 100));
                return (
                  <div key={c.name}>
                    <div className="flex items-baseline justify-between gap-2 text-xs mb-1">
                      <span className="font-semibold text-gray-800 truncate">{c.name}</span>
                      <span className="text-gray-500 tabular-nums shrink-0">
                        {hasTraffic
                          ? `${formatCompactNumber(c.traffic)}/mo (${c.trafficSharePct}%) · ${c.urlCount} URLs`
                          : `${c.urlCount} URLs · T:${c.funnelCounts.TOFU} M:${c.funnelCounts.MOFU} B:${c.funnelCounts.BOFU}`}
                      </span>
                    </div>
                    <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-gray-900 mb-3">
                {hasTraffic ? "Zero / Low-Traffic Clusters" : "Funnel Distribution Detail"}
              </h3>
              {hasTraffic ? (
                deadWeightClusters.length > 0 ? (
                  <div className="divide-y divide-gray-100">
                    {deadWeightClusters.map((c) => (
                      <div key={c.name} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-gray-800 truncate">{c.name}</span>
                        <span className="text-gray-500 tabular-nums shrink-0">
                          {c.urlCount} URLs · {formatCompactNumber(c.traffic)}/mo
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-500 leading-relaxed">
                    All major clusters with 3+ URLs are generating meaningful organic traffic share.
                  </p>
                )
              ) : (
                <div className="space-y-3 text-xs">
                  {(["TOFU", "MOFU", "BOFU"] as FunnelStage[]).map((stage) => {
                    const count = funnelCounts[stage];
                    const pct = Math.round((count / totalFunnel) * 100);
                    return (
                      <div key={stage}>
                        <div className="flex justify-between mb-1">
                          <span className="font-semibold text-gray-800">{stage}</span>
                          <span className="text-gray-500 tabular-nums">
                            {count} URLs ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full",
                              stage === "BOFU"
                                ? "bg-emerald-600"
                                : stage === "MOFU"
                                ? "bg-amber-500"
                                : "bg-blue-500"
                            )}
                            style={{ width: `${Math.max(2, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {!hasTraffic && (
              <div className="pt-3 border-t border-gray-100 text-xs text-gray-500">
                Tip: Upload an Ahrefs Top Pages or GSC CSV to pinpoint which clusters produce 80% of organic traffic vs. dead-weight pages.
              </div>
            )}
          </div>
        </div>

        {/* Top Pages Table */}
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-gray-900">
              {hasTraffic ? "Top Organic Traffic Pages (Money Pages)" : "Recently Modified / Key URLs"}
            </h3>
            <span className="text-xs text-gray-500 tabular-nums">
              Showing top {topPages.length} URLs
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-xs">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-2.5 text-left font-semibold text-gray-500 uppercase">Page &amp; Full URL</th>
                  <th className="px-4 py-2.5 text-left font-semibold text-gray-500 uppercase">Cluster</th>
                  <th className="px-3 py-2.5 text-left font-semibold text-gray-500 uppercase">Funnel</th>
                  <th className="px-3 py-2.5 text-left font-semibold text-gray-500 uppercase">Intent</th>
                  {hasTraffic && (
                    <>
                      <th className="px-3 py-2.5 text-right font-semibold text-gray-500 uppercase">Traffic</th>
                      <th className="px-3 py-2.5 text-right font-semibold text-gray-500 uppercase">Delta</th>
                      <th className="px-3 py-2.5 text-right font-semibold text-gray-500 uppercase">Keywords</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {topPages.map((p, idx) => (
                  <tr key={idx} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900">{p.title}</div>
                      <a
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline break-all inline-flex items-center gap-1 mt-0.5"
                      >
                        <span>{p.url}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      {p.topKeyword && (
                        <div className="text-[11px] text-gray-500 mt-0.5">
                          Top keyword: <span className="font-medium text-gray-700">{p.topKeyword}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{p.cluster}</td>
                    <td className="px-3 py-3 text-gray-700 font-medium whitespace-nowrap">{p.funnelStage}</td>
                    <td className="px-3 py-3 text-gray-600 whitespace-nowrap">{p.searchIntent}</td>
                    {hasTraffic && (
                      <>
                        <td className="px-3 py-3 text-right font-semibold text-gray-900 tabular-nums whitespace-nowrap">
                          {p.traffic.toLocaleString()}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                          {typeof p.trafficDeltaPct === "number" ? (
                            <span
                              className={cn(
                                "font-semibold",
                                p.trafficDeltaPct > 0
                                  ? "text-emerald-700"
                                  : p.trafficDeltaPct < 0
                                  ? "text-red-700"
                                  : "text-gray-400"
                              )}
                            >
                              {p.trafficDeltaPct > 0 ? `+${p.trafficDeltaPct}%` : `${p.trafficDeltaPct}%`}
                            </span>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right text-gray-700 tabular-nums whitespace-nowrap">
                          {p.keywords !== undefined ? p.keywords.toLocaleString() : "—"}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
