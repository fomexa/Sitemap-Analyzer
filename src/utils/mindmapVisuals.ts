import { formatCompactNumber } from "./seoClassifier";

export interface TreeVisualContext {
  hasTraffic: boolean;
  maxLeafTraffic: number;
  maxClusterTraffic: number;
  hasDiff: boolean;
  hasSitemapGroups: boolean;
}

export function inspectTreeVisualContext(root: any): TreeVisualContext {
  let hasTraffic = false;
  let maxLeafTraffic = 0;
  let maxClusterTraffic = 0;
  let hasDiff = false;
  let hasSitemapGroups = false;

  const walk = (node: any, isRoot = false) => {
    if (!node) return;
    if (node.nodeKind === "sitemap-type") {
      hasSitemapGroups = true;
    }
    if (
      node.diffStatus === "added" ||
      node.diffStatus === "updated" ||
      node.diffStatus === "removed"
    ) {
      hasDiff = true;
    }
    const traffic = typeof node.traffic === "number" ? node.traffic : 0;
    if (traffic > 0) {
      hasTraffic = true;
      const isCluster = !isRoot && Array.isArray(node.children) && node.children.length > 0;
      if (isCluster) {
        if (traffic > maxClusterTraffic) maxClusterTraffic = traffic;
      } else if (!isRoot && node.url) {
        if (traffic > maxLeafTraffic) maxLeafTraffic = traffic;
      }
    }
    if (Array.isArray(node.children)) {
      node.children.forEach((c: any) => walk(c, false));
    }
    if (Array.isArray(node._children)) {
      node._children.forEach((c: any) => walk(c, false));
    }
  };

  walk(root, true);
  return { hasTraffic, maxLeafTraffic, maxClusterTraffic, hasDiff, hasSitemapGroups };
}

export function getNodeVisualStyle(
  nodeData: any,
  hasChildren: boolean,
  isCollapsed: boolean,
  ctx: TreeVisualContext
): {
  circleColor: string;
  circleRadius: number;
  titlePrefix: string;
  metricSummary: string | null;
  metricColor: string;
} {
  let titlePrefix = "";
  if (nodeData.diffStatus === "added") titlePrefix = "[NEW] ";
  else if (nodeData.diffStatus === "updated") titlePrefix = "[UPD] ";
  else if (nodeData.diffStatus === "removed") titlePrefix = "[REM] ";

  if (nodeData.priorityTag) {
    titlePrefix += `[${nodeData.priorityTag}] `;
  }

  // Build concise inline traffic summary
  let metricSummary: string | null = null;
  let metricColor = "#475569";

  if (ctx.hasTraffic) {
    const t = typeof nodeData.traffic === "number" ? nodeData.traffic : 0;
    if (t > 0) {
      const parts: string[] = [`${formatCompactNumber(t)}/mo`];
      if (typeof nodeData.keywords === "number" && nodeData.keywords > 0) {
        parts.push(`${formatCompactNumber(nodeData.keywords)} kw`);
      }
      if (typeof nodeData.trafficDeltaPct === "number") {
        const sign = nodeData.trafficDeltaPct > 0 ? "+" : "";
        parts.push(`${sign}${nodeData.trafficDeltaPct}%`);
        metricColor =
          nodeData.trafficDeltaPct > 0
            ? "#047857"
            : nodeData.trafficDeltaPct < 0
            ? "#b91c1c"
            : "#475569";
      } else {
        metricColor = "#047857";
      }
      metricSummary = parts.join(" · ");
    } else if (!hasChildren && nodeData.url) {
      metricSummary = "0 traffic";
      metricColor = "#94a3b8";
    }
  }

  // Diff coloring takes priority when diff overlay is active
  if (ctx.hasDiff) {
    if (nodeData.diffStatus === "added") {
      return {
        circleColor: "#10b981",
        circleRadius: hasChildren ? 11 : 8.5,
        titlePrefix,
        metricSummary,
        metricColor,
      };
    }
    if (nodeData.diffStatus === "updated") {
      return {
        circleColor: "#d97706",
        circleRadius: hasChildren ? 11 : 8.5,
        titlePrefix,
        metricSummary,
        metricColor,
      };
    }
    if (nodeData.diffStatus === "removed") {
      return {
        circleColor: "#dc2626",
        circleRadius: hasChildren ? 11 : 8.5,
        titlePrefix,
        metricSummary,
        metricColor,
      };
    }
  }

  // Traffic heatmap coloring & proportional sizing
  if (ctx.hasTraffic && !isCollapsed) {
    const t = typeof nodeData.traffic === "number" ? nodeData.traffic : 0;
    const maxRef = hasChildren
      ? Math.max(1, ctx.maxClusterTraffic)
      : Math.max(1, ctx.maxLeafTraffic);
    const ratio = t / maxRef;

    if (t <= 0) {
      return {
        circleColor: hasChildren ? "#64748b" : "#94a3b8",
        circleRadius: hasChildren ? 10 : 6,
        titlePrefix,
        metricSummary,
        metricColor,
      };
    }

    if (ratio >= 0.5) {
      return {
        circleColor: "#dc2626", // Hot money branch / top page
        circleRadius: hasChildren ? 13.5 : 10,
        titlePrefix,
        metricSummary,
        metricColor,
      };
    }
    if (ratio >= 0.15) {
      return {
        circleColor: "#ea580c", // Strong contributor
        circleRadius: hasChildren ? 12 : 8.5,
        titlePrefix,
        metricSummary,
        metricColor,
      };
    }
    return {
      circleColor: "#16a34a", // Active organic traffic
      circleRadius: hasChildren ? 11 : 7.5,
      titlePrefix,
      metricSummary,
      metricColor,
    };
  }

  // Default colors
  const circleRadius = hasChildren ? 11 : 7;
  const circleColor = hasChildren
    ? isCollapsed
      ? "#f59e0b"
      : "#3b82f6"
    : "#10b981";

  return { circleColor, circleRadius, titlePrefix, metricSummary, metricColor };
}

/**
 * Recursively counts all leaf URLs under a branch node (including collapsed _children)
 * so every Topic/Category node accurately displays its URL count.
 */
export function countBranchUrls(node: any): number {
  if (!node || typeof node !== "object") return 0;
  const kids = node.children || node._children;
  if (!Array.isArray(kids) || kids.length === 0) {
    return node.url ? 1 : 0;
  }
  let total = node.url ? 1 : 0;
  for (const child of kids) {
    total += countBranchUrls(child);
  }
  return total;
}

/**
 * Formats a Sitemap Type subtitle (e.g. "case_studies-sitemap.xml · 30 URLs")
 * so the trailing "· N URLs" count is NEVER truncated even for long filenames.
 */
export function formatSitemapSubtitle(subtitle: string, maxChars = 38): string {
  if (!subtitle || subtitle.length <= maxChars) return subtitle;
  const sep = " · ";
  const sepIdx = subtitle.lastIndexOf(sep);
  if (sepIdx === -1) {
    return subtitle.slice(0, maxChars - 1) + "…";
  }
  const suffix = subtitle.slice(sepIdx); // e.g. " · 30 URLs"
  const availForPrefix = Math.max(8, maxChars - suffix.length - 1);
  return `${subtitle.slice(0, availForPrefix)}…${suffix}`;
}

