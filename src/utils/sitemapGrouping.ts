import { SitemapUrlMeta } from "../services/geminiService";

function toTitleCase(raw: string): string {
  return raw
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function resolveSitemapGroupInfo(
  node: any,
  meta: SitemapUrlMeta | undefined,
  inferUrlTypeFn: (url: string, meta?: SitemapUrlMeta) => string
): {
  key: string;
  title: string;
  sourceFile?: string;
  isFromSitemapFile: boolean;
  sortWeight: number;
} {
  const rawSource = (meta?.sourceSitemap || "").trim();
  const sourceLower = rawSource.toLowerCase();

  // Extract meaningful sitemap type name from XML filename (e.g. page-sitemap.xml, post-sitemap2.xml, sitemap_products_1.xml)
  if (rawSource) {
    const cleaned = sourceLower
      .replace(/\.xml(\.gz)?$/i, "")
      .replace(/^wp[-_]?sitemap[-_]?/i, "")
      .replace(/^sitemap[-_]?/i, "")
      .replace(/[-_]?sitemap[-_]?\d*$/i, "")
      .replace(/[-_]?\d+$/i, "")
      .trim();

    const isGenericSitemap =
      !cleaned ||
      cleaned === "index" ||
      cleaned === "main" ||
      cleaned === "sitemap" ||
      cleaned === "site";

    if (!isGenericSitemap) {
      let label = toTitleCase(cleaned);
      let sortWeight = 50;

      if (cleaned === "page" || cleaned === "pages") {
        label = "Page Sitemap";
        sortWeight = 10;
      } else if (cleaned === "product" || cleaned === "products") {
        label = "Product Sitemap";
        sortWeight = 20;
      } else if (cleaned === "service" || cleaned === "services") {
        label = "Service Sitemap";
        sortWeight = 22;
      } else if (cleaned === "use-case" || cleaned === "use_case" || cleaned === "use-cases" || cleaned === "use_cases") {
        label = "Use Case Sitemap";
        sortWeight = 25;
      } else if (cleaned === "case-study" || cleaned === "case_study" || cleaned === "case-studies" || cleaned === "case_studies") {
        label = "Case Studies Sitemap";
        sortWeight = 28;
      } else if (cleaned === "category" || cleaned === "categories" || cleaned === "product_cat") {
        label = "Category Sitemap";
        sortWeight = 35;
      } else if (cleaned === "post" || cleaned === "posts" || cleaned === "blog") {
        label = "Post Sitemap";
        sortWeight = 40;
      } else if (cleaned === "tag" || cleaned === "tags" || cleaned === "post_tag") {
        label = "Tag Sitemap";
        sortWeight = 60;
      } else if (cleaned === "author" || cleaned === "authors") {
        label = "Author Sitemap";
        sortWeight = 65;
      } else if (!label.toLowerCase().includes("sitemap")) {
        label = `${label} Sitemap`;
      }

      return {
        key: `sm:${cleaned}`,
        title: label,
        sourceFile: rawSource,
        isFromSitemapFile: true,
        sortWeight,
      };
    }
  }

  // Fallback when all URLs came from a single generic sitemap.xml or direct paste: group by URL type
  const urlType = (node.customUrlType || inferUrlTypeFn(node.url, meta) || "Page").trim();
  const typeLower = urlType.toLowerCase();
  let sortWeight = 50;
  if (typeLower === "core page" || typeLower === "home") sortWeight = 5;
  else if (typeLower === "page") sortWeight = 10;
  else if (typeLower === "product") sortWeight = 20;
  else if (typeLower === "service") sortWeight = 22;
  else if (typeLower === "use case") sortWeight = 25;
  else if (typeLower === "case studies" || typeLower === "case study") sortWeight = 28;
  else if (typeLower === "category") sortWeight = 35;
  else if (typeLower === "post" || typeLower === "blog") sortWeight = 40;
  else if (typeLower === "tag") sortWeight = 60;
  else if (typeLower === "author") sortWeight = 65;

  const pluralTitle =
    typeLower === "core page"
      ? "Core Pages"
      : typeLower === "page"
      ? "Pages"
      : typeLower === "post"
      ? "Posts"
      : typeLower === "category"
      ? "Categories"
      : typeLower === "product"
      ? "Products"
      : typeLower === "service"
      ? "Services"
      : typeLower === "tag"
      ? "Tags"
      : typeLower === "author"
      ? "Authors"
      : urlType;

  return {
    key: `type:${typeLower}`,
    title: pluralTitle,
    sourceFile: rawSource || undefined,
    isFromSitemapFile: false,
    sortWeight,
  };
}

interface SitemapGroupBucket {
  key: string;
  title: string;
  sortWeight: number;
  isFromSitemapFile: boolean;
  sourceFiles: Set<string>;
  urlCount: number;
  topicOrder: string[];
  topics: Map<
    string,
    {
      name: string;
      children: any[];
    }
  >;
}

function rollupBranchMetrics(node: any, hasTraffic: boolean): void {
  if (!Array.isArray(node.children) || node.children.length === 0) return;

  for (const child of node.children) {
    rollupBranchMetrics(child, hasTraffic);
  }

  if (!hasTraffic) return;

  let sumTraffic = node.url && typeof node.traffic === "number" ? node.traffic : 0;
  let sumKeywords = node.url && typeof node.keywords === "number" ? node.keywords : 0;
  let sumPrev = node.url && typeof node.previousTraffic === "number" ? node.previousTraffic : 0;
  let hasPrev = node.url && typeof node.previousTraffic === "number";

  for (const child of node.children) {
    sumTraffic += typeof child.traffic === "number" ? child.traffic : 0;
    sumKeywords += typeof child.keywords === "number" ? child.keywords : 0;
    if (typeof child.previousTraffic === "number") {
      sumPrev += child.previousTraffic;
      hasPrev = true;
    }
  }

  node.traffic = sumTraffic;
  node.keywords = sumKeywords;
  if (hasPrev) {
    node.previousTraffic = sumPrev;
    node.trafficDelta = sumTraffic - sumPrev;
    node.trafficDeltaPct =
      sumPrev > 0
        ? Math.round(((sumTraffic - sumPrev) / sumPrev) * 100)
        : sumTraffic > 0
        ? 100
        : 0;
  }
}

function insertIntoTopicPath(
  container: Map<string, any>,
  order: string[],
  topicPath: string[],
  leafNode: any,
  idPrefix: string
) {
  const topicName = topicPath[0] || "General";
  let topicNode = container.get(topicName);
  if (!topicNode) {
    topicNode = {
      nodeId: `${idPrefix}::${topicName}`,
      nodeKind: "topic-cluster",
      name: topicName,
      children: [],
      _subMap: new Map<string, any>(),
      _subOrder: [] as string[],
    };
    container.set(topicName, topicNode);
    order.push(topicName);
  }

  if (topicPath.length <= 1) {
    topicNode.children.push({
      ...leafNode,
      nodeId: `${idPrefix}::${topicName}::${leafNode.url || leafNode.name}`,
    });
  } else {
    insertIntoTopicPath(
      topicNode._subMap,
      topicNode._subOrder,
      topicPath.slice(1),
      leafNode,
      `${idPrefix}::${topicName}`
    );
  }
}

function finalizeTopicNodes(
  container: Map<string, any>,
  order: string[]
): any[] {
  return order.map((key) => {
    const raw = container.get(key);
    const subClusters = finalizeTopicNodes(raw._subMap, raw._subOrder);
    const mergedChildren = [...subClusters, ...raw.children];
    return {
      nodeId: raw.nodeId,
      nodeKind: raw.nodeKind,
      name: raw.name,
      children: mergedChildren,
    };
  });
}

/**
 * Inserts a Sitemap Type node level directly beneath the root domain node,
 * before the AI-categorized topic clusters, so users can immediately see
 * which sitemap / URL architecture each topic & page belongs to.
 */
export function groupTreeBySitemapType(
  tree: any,
  urlMetaMap: Record<string, SitemapUrlMeta>,
  inferUrlTypeFn: (url: string, meta?: SitemapUrlMeta) => string,
  hasTraffic = false
): any {
  if (!tree || typeof tree !== "object") return tree;

  const buckets = new Map<string, SitemapGroupBucket>();

  const collectLeaves = (node: any, topicPath: string[], isRoot: boolean) => {
    if (!node || typeof node !== "object") return;

    const hasKids = Array.isArray(node.children) && node.children.length > 0;

    if (node.url) {
      const altUrl = node.url.endsWith("/") ? node.url.slice(0, -1) : `${node.url}/`;
      const meta = urlMetaMap[node.url] || urlMetaMap[altUrl];
      const info = resolveSitemapGroupInfo(node, meta, inferUrlTypeFn);

      let bucket = buckets.get(info.key);
      if (!bucket) {
        bucket = {
          key: info.key,
          title: info.title,
          sortWeight: info.sortWeight,
          isFromSitemapFile: info.isFromSitemapFile,
          sourceFiles: new Set<string>(),
          urlCount: 0,
          topicOrder: [],
          topics: new Map(),
        };
        buckets.set(info.key, bucket);
      }

      if (info.sourceFile) {
        bucket.sourceFiles.add(info.sourceFile);
      }
      bucket.urlCount += 1;

      // Strip children from leaf copy if a parent node also carried a URL
      const { children: _ignoredChildren, ...leafCopy } = node;
      const effectivePath = topicPath.length > 0 ? topicPath : ["General"];
      insertIntoTopicPath(
        bucket.topics,
        bucket.topicOrder,
        effectivePath,
        leafCopy,
        `sitemap::${info.key}`
      );
    }

    if (hasKids) {
      const nextPath = isRoot ? topicPath : [...topicPath, node.name || "General"];
      for (const child of node.children) {
        collectLeaves(child, nextPath, false);
      }
    }
  };

  collectLeaves(tree, [], true);

  if (buckets.size === 0) return tree;

  const sortedBuckets = Array.from(buckets.values()).sort(
    (a, b) => a.sortWeight - b.sortWeight || b.urlCount - a.urlCount || a.title.localeCompare(b.title)
  );

  const sitemapChildren = sortedBuckets.map((bucket) => {
    const files = Array.from(bucket.sourceFiles);
    let sourceDesc = "";
    if (bucket.isFromSitemapFile && files.length > 0) {
      sourceDesc = files.length === 1 ? files[0] : `${files[0]} (+${files.length - 1})`;
    } else if (files.length === 1) {
      sourceDesc = files[0];
    } else {
      sourceDesc = "URL pattern";
    }

    const urlLabel = `${bucket.urlCount} URL${bucket.urlCount === 1 ? "" : "s"}`;
    const sitemapSubtitle = sourceDesc ? `${sourceDesc} · ${urlLabel}` : urlLabel;

    const topicNodes = finalizeTopicNodes(bucket.topics, bucket.topicOrder);

    const groupNode: any = {
      nodeId: `sitemap::${bucket.key}`,
      nodeKind: "sitemap-type",
      name: bucket.title,
      sitemapSubtitle,
      sitemapFiles: files,
      urlCount: bucket.urlCount,
      children: topicNodes,
    };

    rollupBranchMetrics(groupNode, hasTraffic);
    return groupNode;
  });

  const nextRoot: any = {
    ...tree,
    nodeId: "root",
    children: sitemapChildren,
  };
  rollupBranchMetrics(nextRoot, hasTraffic);
  return nextRoot;
}
