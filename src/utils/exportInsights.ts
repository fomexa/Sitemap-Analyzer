import {
  ClusterSummaryMetric,
  CompetitorGapReport,
  FunnelStage,
  SearchIntent,
  StrategicInsightsReport,
} from "../types/seo";
import { formatCompactNumber } from "./seoClassifier";

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface InsightsExportContext {
  domain: string;
  totalUrls: number;
  totalTraffic: number;
  hasTraffic: boolean;
  timeRangeLabel: string;
  clusterMetrics: ClusterSummaryMetric[];
  funnelCounts: Record<FunnelStage, number>;
  intentCounts: Record<SearchIntent, number>;
  topPages: Array<{
    title: string;
    url: string;
    cluster: string;
    traffic: number;
    keywords?: number;
    trafficDeltaPct?: number | null;
    funnelStage: FunnelStage;
    lastmod?: string;
  }>;
  aiReport: StrategicInsightsReport | null;
}

export function generateInsightsMarkdown(ctx: InsightsExportContext): string {
  const lines: string[] = [];
  lines.push(`# Website SEO & Structure Insights: ${ctx.domain}`);
  lines.push(`Generated: ${new Date().toLocaleString()} | Scope: ${ctx.totalUrls} URLs (${ctx.timeRangeLabel})`);
  if (ctx.hasTraffic) {
    lines.push(`Total Mapped Organic Traffic: **${ctx.totalTraffic.toLocaleString()}/mo**`);
  }
  lines.push("");

  if (ctx.aiReport) {
    lines.push("## Executive Summary");
    lines.push(ctx.aiReport.executiveSummary);
    lines.push("");

    lines.push("## 80/20 Traffic & Topic Pillar Analysis");
    lines.push(`**${ctx.aiReport.trafficAndPillarAnalysis.headline}**`);
    lines.push(ctx.aiReport.trafficAndPillarAnalysis.concentrationSummary);
    lines.push("");
    for (const c of ctx.aiReport.trafficAndPillarAnalysis.topClusters) {
      lines.push(`- **${c.cluster}** (${c.performanceRole}): ${c.insight}`);
    }
    if (ctx.aiReport.trafficAndPillarAnalysis.underperformingAreas.length > 0) {
      lines.push("");
      lines.push("### Underperforming / Dead-Weight Areas");
      for (const area of ctx.aiReport.trafficAndPillarAnalysis.underperformingAreas) {
        lines.push(`- ${area}`);
      }
    }
    lines.push("");

    lines.push("## Website Best Practices Playbook");
    for (const bp of ctx.aiReport.websiteBestPractices) {
      lines.push(`### ${bp.pillar}: ${bp.pattern}`);
      lines.push(`- **Evidence:** ${bp.evidence}`);
      lines.push(`- **How to Replicate:** ${bp.howToReplicate}`);
      lines.push("");
    }

    lines.push("## Funnel & Search Intent Assessment");
    lines.push(ctx.aiReport.funnelAndIntentAssessment.summary);
    lines.push("");
    if (ctx.aiReport.funnelAndIntentAssessment.conversionStrengths.length > 0) {
      lines.push("**Conversion Strengths:**");
      ctx.aiReport.funnelAndIntentAssessment.conversionStrengths.forEach((s) => lines.push(`- ${s}`));
      lines.push("");
    }
    if (ctx.aiReport.funnelAndIntentAssessment.funnelGaps.length > 0) {
      lines.push("**Funnel Gaps:**");
      ctx.aiReport.funnelAndIntentAssessment.funnelGaps.forEach((g) => lines.push(`- ${g}`));
      lines.push("");
    }

    lines.push("## Actionable Recommendations");
    lines.push("| Priority | Action | Title | Target Cluster | Next Step |");
    lines.push("|---|---|---|---|---|");
    for (const rec of ctx.aiReport.actionableRecommendations) {
      lines.push(
        `| ${rec.priority} | ${rec.actionType} | ${rec.title} | ${rec.targetCluster} | ${rec.suggestedNextStep} |`
      );
    }
    lines.push("");
  }

  lines.push("## Cluster Breakdown");
  lines.push("| Topic Cluster | URLs | Organic Traffic | Share | Keywords | Funnel (TOFU/MOFU/BOFU) |");
  lines.push("|---|---:|---:|---:|---:|---|");
  for (const c of ctx.clusterMetrics.slice(0, 25)) {
    lines.push(
      `| ${c.name} | ${c.urlCount} | ${ctx.hasTraffic ? c.traffic.toLocaleString() : "—"} | ${
        ctx.hasTraffic ? `${c.trafficSharePct}%` : "—"
      } | ${ctx.hasTraffic ? c.keywords.toLocaleString() : "—"} | ${c.funnelCounts.TOFU} / ${
        c.funnelCounts.MOFU
      } / ${c.funnelCounts.BOFU} |`
    );
  }
  lines.push("");

  if (ctx.topPages.length > 0) {
    lines.push(ctx.hasTraffic ? "## Top Organic Traffic Pages" : "## Representative Pages");
    lines.push("| Page | Cluster | Funnel | Traffic | Keywords | URL |");
    lines.push("|---|---|---|---:|---:|---|");
    for (const p of ctx.topPages.slice(0, 25)) {
      lines.push(
        `| ${p.title} | ${p.cluster} | ${p.funnelStage} | ${
          ctx.hasTraffic ? p.traffic.toLocaleString() : "—"
        } | ${p.keywords !== undefined ? p.keywords.toLocaleString() : "—"} | ${p.url} |`
      );
    }
  }

  return lines.join("\n");
}

export function generateInsightsHtmlReport(ctx: InsightsExportContext): string {
  const maxClusterVal = Math.max(
    1,
    ...ctx.clusterMetrics.map((c) => (ctx.hasTraffic ? c.traffic : c.urlCount))
  );

  const clusterBarsHtml = ctx.clusterMetrics
    .slice(0, 12)
    .map((c) => {
      const val = ctx.hasTraffic ? c.traffic : c.urlCount;
      const pct = Math.max(3, Math.round((val / maxClusterVal) * 100));
      const label = ctx.hasTraffic
        ? `${formatCompactNumber(c.traffic)}/mo (${c.trafficSharePct}%) · ${c.urlCount} URLs`
        : `${c.urlCount} URLs`;
      return `
        <div class="bar-row">
          <div class="bar-meta">
            <span class="bar-name">${escapeHtml(c.name)}</span>
            <span class="bar-val">${escapeHtml(label)}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        </div>`;
    })
    .join("");

  const topPagesHtml = ctx.topPages
    .slice(0, 20)
    .map(
      (p) => `
      <tr>
        <td><strong>${escapeHtml(p.title)}</strong><div class="url-sub"><a href="${escapeHtml(
        p.url
      )}" target="_blank">${escapeHtml(p.url)}</a></div></td>
        <td>${escapeHtml(p.cluster)}</td>
        <td>${escapeHtml(p.funnelStage)}</td>
        <td class="num">${ctx.hasTraffic ? p.traffic.toLocaleString() : "—"}</td>
        <td class="num">${p.keywords !== undefined ? p.keywords.toLocaleString() : "—"}</td>
      </tr>`
    )
    .join("");

  const aiSectionHtml = ctx.aiReport
    ? `
      <section class="section">
        <h2>Executive Summary</h2>
        <p class="lead">${escapeHtml(ctx.aiReport.executiveSummary)}</p>
      </section>

      <section class="section">
        <h2>80/20 Pillar &amp; Traffic Concentration</h2>
        <p class="subhead">${escapeHtml(ctx.aiReport.trafficAndPillarAnalysis.headline)}</p>
        <p>${escapeHtml(ctx.aiReport.trafficAndPillarAnalysis.concentrationSummary)}</p>
        <div class="grid-2">
          ${ctx.aiReport.trafficAndPillarAnalysis.topClusters
            .map(
              (c) => `
            <div class="box">
              <div class="kicker">${escapeHtml(c.performanceRole)}</div>
              <h3>${escapeHtml(c.cluster)}</h3>
              <p>${escapeHtml(c.insight)}</p>
            </div>`
            )
            .join("")}
        </div>
      </section>

      <section class="section">
        <h2>Website Best Practices Playbook</h2>
        <div class="stack">
          ${ctx.aiReport.websiteBestPractices
            .map(
              (bp, idx) => `
            <div class="box">
              <div class="kicker">0${idx + 1}. ${escapeHtml(bp.pillar)}</div>
              <h3>${escapeHtml(bp.pattern)}</h3>
              <p><strong>Observed Evidence:</strong> ${escapeHtml(bp.evidence)}</p>
              <p><strong>How to Replicate:</strong> ${escapeHtml(bp.howToReplicate)}</p>
            </div>`
            )
            .join("")}
        </div>
      </section>

      <section class="section">
        <h2>Actionable Recommendations</h2>
        <table>
          <thead>
            <tr>
              <th>Priority</th>
              <th>Action</th>
              <th>Recommendation</th>
              <th>Cluster</th>
              <th>Next Step</th>
            </tr>
          </thead>
          <tbody>
            ${ctx.aiReport.actionableRecommendations
              .map(
                (r) => `
              <tr>
                <td><strong>${escapeHtml(r.priority)}</strong></td>
                <td>${escapeHtml(r.actionType)}</td>
                <td><strong>${escapeHtml(r.title)}</strong><div class="muted">${escapeHtml(r.rationale)}</div></td>
                <td>${escapeHtml(r.targetCluster)}</td>
                <td>${escapeHtml(r.suggestedNextStep)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </section>
    `
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(ctx.domain)} — SEO Insights & Best Practices Report</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; background: #f8fafc; margin: 0; padding: 32px 20px; line-height: 1.55; }
  .page { max-width: 1020px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 36px 40px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 1px solid #e2e8f0; padding-bottom: 20px; margin-bottom: 24px; }
  h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.02em; }
  h2 { margin: 0 0 12px; font-size: 18px; color: #0f172a; }
  h3 { margin: 4px 0 6px; font-size: 15px; color: #0f172a; }
  .meta { color: #64748b; font-size: 13px; }
  .print-btn { background: #2563eb; color: #fff; border: none; border-radius: 8px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 28px; }
  .kpi { border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; background: #f8fafc; }
  .kpi-label { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; }
  .kpi-val { font-size: 22px; font-weight: 700; color: #0f172a; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .section { margin-bottom: 28px; padding-bottom: 24px; border-bottom: 1px solid #f1f5f9; }
  .section:last-child { border-bottom: none; margin-bottom: 0; padding-bottom: 0; }
  .lead { font-size: 15px; color: #334155; margin: 0; }
  .subhead { font-weight: 600; color: #1e40af; margin: 0 0 6px; }
  .grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin-top: 14px; }
  .stack { display: flex; flex-direction: column; gap: 12px; }
  .box { border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; background: #ffffff; }
  .kicker { font-size: 11px; font-weight: 600; color: #2563eb; margin-bottom: 2px; }
  .bar-row { margin-bottom: 10px; }
  .bar-meta { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 4px; }
  .bar-name { font-weight: 600; color: #1e293b; }
  .bar-val { color: #64748b; font-variant-numeric: tabular-nums; }
  .bar-track { height: 8px; background: #e2e8f0; border-radius: 999px; overflow: hidden; }
  .bar-fill { height: 100%; background: #2563eb; border-radius: 999px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; font-size: 11px; text-transform: uppercase; color: #64748b; padding: 8px 10px; border-bottom: 1px solid #cbd5e1; }
  td { padding: 10px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .url-sub a { color: #2563eb; font-size: 11px; word-break: break-all; text-decoration: none; }
  .muted { color: #64748b; font-size: 12px; margin-top: 2px; }
  @media print {
    body { background: #fff; padding: 0; }
    .page { border: none; padding: 0; }
    .print-btn { display: none; }
  }
</style>
</head>
<body>
  <div class="page">
    <div class="header">
      <div>
        <h1>${escapeHtml(ctx.domain)} — SEO Insights &amp; Best Practices</h1>
        <div class="meta">Generated ${escapeHtml(new Date().toLocaleString())} · Scope: ${escapeHtml(
    ctx.timeRangeLabel
  )}</div>
      </div>
      <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Analyzed URLs</div>
        <div class="kpi-val">${ctx.totalUrls.toLocaleString()}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Topic Pillars</div>
        <div class="kpi-val">${ctx.clusterMetrics.length}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Organic Traffic</div>
        <div class="kpi-val">${ctx.hasTraffic ? formatCompactNumber(ctx.totalTraffic) : "—"}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Funnel Mix (T/M/B)</div>
        <div class="kpi-val" style="font-size:17px">${ctx.funnelCounts.TOFU} / ${ctx.funnelCounts.MOFU} / ${ctx.funnelCounts.BOFU}</div>
      </div>
    </div>

    ${aiSectionHtml}

    <section class="section">
      <h2>Top Topic Pillars (${ctx.hasTraffic ? "by Organic Traffic" : "by URL Volume"})</h2>
      ${clusterBarsHtml}
    </section>

    <section class="section">
      <h2>${ctx.hasTraffic ? "Top Traffic URLs" : "Key Analyzed URLs"}</h2>
      <table>
        <thead>
          <tr>
            <th>Page &amp; URL</th>
            <th>Cluster</th>
            <th>Funnel</th>
            <th class="num">Traffic</th>
            <th class="num">Keywords</th>
          </tr>
        </thead>
        <tbody>${topPagesHtml}</tbody>
      </table>
    </section>
  </div>
</body>
</html>`;
}

export function generateCompetitorGapMarkdown(report: CompetitorGapReport): string {
  const lines: string[] = [];
  lines.push(`# Competitor Gap Report: ${report.primaryDomain} vs. ${report.competitorDomains.join(", ")}`);
  lines.push(`Generated: ${new Date(report.generatedAt).toLocaleString()}`);
  lines.push("");
  lines.push("## Executive Overview");
  lines.push(report.executiveOverview);
  lines.push("");
  lines.push("## Missing Topic Clusters");
  for (const c of report.missingTopicClusters) {
    lines.push(`### ${c.clusterName} (Impact: ${c.estimatedImpact})`);
    lines.push(`- **Covered by:** ${c.coveredBy.join(", ")}`);
    lines.push(`- **Why it matters:** ${c.whyItMatters}`);
    if (c.exampleCompetitorUrls.length > 0) {
      lines.push(`- **Examples:** ${c.exampleCompetitorUrls.join(", ")}`);
    }
    lines.push("");
  }
  lines.push("## High-Intent Landing Page Gaps");
  for (const g of report.highIntentLandingPageGaps) {
    lines.push(`- **${g.pageIdea}** (${g.funnelStage}) — ${g.suggestedAngle} _(Ref: ${g.competitorExample})_`);
  }
  lines.push("");
  lines.push("## 90-Day Prioritized Content Roadmap");
  lines.push("| Phase | Priority | Funnel | Target Cluster | Suggested Page Title | Slug |");
  lines.push("|---|---|---|---|---|---|");
  for (const item of report.roadmap90Days) {
    lines.push(
      `| ${item.phase} | ${item.priority} | ${item.funnelStage} | ${item.targetCluster} | ${item.title} | \`${item.suggestedSlug}\` |`
    );
  }
  return lines.join("\n");
}
