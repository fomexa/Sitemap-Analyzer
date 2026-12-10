export type FunnelStage = "TOFU" | "MOFU" | "BOFU";

export type SearchIntent =
  | "Informational"
  | "Commercial"
  | "Transactional"
  | "Navigational";

export type PriorityTag = "Must Build" | "Refresh" | "Merge" | "Keep" | "Prune";

export type DiffStatus = "added" | "updated" | "removed" | "unchanged";

export interface TrafficMetrics {
  url: string;
  normalizedUrl: string;
  traffic: number;
  trafficValue?: number;
  keywords?: number;
  topKeyword?: string;
  position?: number;
  referringDomains?: number;
  impressions?: number;
  previousTraffic?: number;
  trafficDelta?: number;
  trafficDeltaPct?: number | null;
}

export interface TrafficDataset {
  sourceLabel: string;
  primaryFileName: string;
  comparisonFileName?: string;
  periodLabel?: string;
  comparisonPeriodLabel?: string;
  byNormalizedUrl: Record<string, TrafficMetrics>;
  totalRows: number;
  totalTraffic: number;
  matchedUrlCount: number;
}

export interface ClusterSummaryMetric {
  name: string;
  urlCount: number;
  traffic: number;
  trafficSharePct: number;
  keywords: number;
  avgDeltaPct: number | null;
  recentUrlCount: number;
  funnelCounts: Record<FunnelStage, number>;
}

export interface StrategicInsightsReport {
  generatedAt: string;
  domain: string;
  executiveSummary: string;
  trafficAndPillarAnalysis: {
    headline: string;
    concentrationSummary: string;
    topClusters: Array<{
      cluster: string;
      insight: string;
      performanceRole: string;
    }>;
    underperformingAreas: string[];
  };
  websiteBestPractices: Array<{
    pillar: string;
    pattern: string;
    evidence: string;
    howToReplicate: string;
  }>;
  funnelAndIntentAssessment: {
    summary: string;
    conversionStrengths: string[];
    funnelGaps: string[];
  };
  actionableRecommendations: Array<{
    actionType: "Replicate" | "Outperform" | "New Opportunity" | "Refresh / Prune";
    title: string;
    priority: "High" | "Medium" | "Low";
    rationale: string;
    targetCluster: string;
    suggestedNextStep: string;
  }>;
}

export interface CompetitorGapReport {
  generatedAt: string;
  primaryDomain: string;
  competitorDomains: string[];
  executiveOverview: string;
  missingTopicClusters: Array<{
    clusterName: string;
    coveredBy: string[];
    estimatedImpact: "High" | "Medium" | "Low";
    whyItMatters: string;
    exampleCompetitorUrls: string[];
  }>;
  highIntentLandingPageGaps: Array<{
    pageIdea: string;
    funnelStage: FunnelStage;
    competitorExample: string;
    suggestedAngle: string;
  }>;
  roadmap90Days: Array<{
    phase: "Days 1–30" | "Days 31–60" | "Days 61–90";
    title: string;
    suggestedSlug: string;
    targetCluster: string;
    funnelStage: FunnelStage;
    priority: "High" | "Medium" | "Low";
  }>;
}
