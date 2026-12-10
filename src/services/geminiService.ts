export interface DiscoveredSitemap {
  url: string;
  source: "default-path" | "robots.txt" | "sitemap-index" | "google-search";
  parentIndex?: string;
  urlCount?: number;
  status: "ready" | "blocked" | "error";
  note?: string;
}

export interface DiscoveryResult {
  sitemaps: DiscoveredSitemap[];
  saw403: boolean;
  domain: string;
}

export async function discoverSitemaps(
  domainOrUrl: string,
  onStage?: (stage: string) => void,
  onSitemapFound?: (sitemap: DiscoveredSitemap) => void
): Promise<DiscoveryResult> {
  const response = await fetch("/api/discover-sitemaps", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ domain: domainOrUrl }),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      errorBody.error || `Failed to scan domain (HTTP ${response.status}).`
    );
  }

  if (!response.body) {
    throw new Error("Streaming response not supported by the browser.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: DiscoveryResult | null = null;

  const processEventBlock = (block: string) => {
    const lines = block.split("\n");
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;

      const event = JSON.parse(jsonStr);
      if (event.type === "stage" && onStage) {
        onStage(event.stage);
      } else if (event.type === "sitemap" && onSitemapFound) {
        onSitemapFound(event.sitemap);
      } else if (event.type === "done") {
        finalResult = {
          sitemaps: event.sitemaps || [],
          saw403: Boolean(event.saw403),
          domain: event.domain || domainOrUrl,
        };
      } else if (event.type === "error") {
        throw new Error(event.error || "Failed to discover sitemaps.");
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";

    for (const part of parts) {
      if (part.trim()) {
        processEventBlock(part);
      }
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer);
  }

  return finalResult || { sitemaps: [], saw403: false, domain: domainOrUrl };
}

export interface SitemapUrlMeta {
  lastmod?: string;
  sourceSitemap?: string;
}

export async function fetchSitemapsBatch(urls: string[]): Promise<{
  urls: string[];
  urlMeta?: Record<string, SitemapUrlMeta>;
  count: number;
  failed: Array<{ url: string; error: string }>;
}> {
  const response = await fetch("/api/fetch-sitemaps-batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ urls }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Failed to fetch selected sitemaps (HTTP ${response.status}).`);
  }

  return data;
}

export interface CategorizeProgress {
  phase: "estimate" | "chunk-start" | "chunk-wait" | "chunk-stream" | "chunk-done";
  completed: number;
  current: number;
  total: number;
  processedUrls: number;
  totalUrls: number;
  chunkUrlCount: number;
  streamedUrlsInChunk?: number;
  streamedChars?: number;
  firstTokenMs?: number;
  elapsedMs?: number;
  totalElapsedMs?: number;
  lastChunkDurationMs?: number;
  avgFirstTokenMs?: number;
  avgMsPerUrl?: number;
  concurrency?: number;
}

export async function categorizeUrls(
  urls: string[],
  onProgress?: (progress: CategorizeProgress) => void
) {
  const response = await fetch("/api/categorize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ urls }),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      errorBody.error || `Failed to categorize URLs (HTTP ${response.status}).`
    );
  }

  if (!response.body) {
    throw new Error("Streaming response not supported by the browser.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: any = null;

  const processEventBlock = (block: string) => {
    const lines = block.split("\n");
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;

      const event = JSON.parse(jsonStr);
      if (event.type === "progress" && onProgress) {
        onProgress({
          phase: event.phase || "chunk-start",
          completed: event.completed ?? 0,
          current: event.current ?? 1,
          total: event.total ?? 1,
          processedUrls: event.processedUrls ?? 0,
          totalUrls: event.totalUrls ?? urls.length,
          chunkUrlCount: event.chunkUrlCount ?? urls.length,
          streamedUrlsInChunk: event.streamedUrlsInChunk,
          streamedChars: event.streamedChars,
          firstTokenMs: event.firstTokenMs,
          elapsedMs: event.elapsedMs,
          totalElapsedMs: event.totalElapsedMs,
          lastChunkDurationMs: event.lastChunkDurationMs,
          avgFirstTokenMs: event.avgFirstTokenMs,
          avgMsPerUrl: event.avgMsPerUrl,
          concurrency: event.concurrency,
        });
      } else if (event.type === "result") {
        finalResult = event.data;
      } else if (event.type === "error") {
        throw new Error(event.error || "Failed to categorize URLs.");
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";

    for (const part of parts) {
      if (part.trim()) {
        processEventBlock(part);
      }
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer);
  }

  if (!finalResult) {
    throw new Error("Failed to generate categorization for the provided URLs.");
  }

  return finalResult;
}

export async function generateStrategicInsights(payload: Record<string, any>) {
  const response = await fetch("/api/generate-insights", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Failed to generate insights (HTTP ${response.status}).`);
  }
  return data;
}

export async function generateCompetitorGap(payload: Record<string, any>) {
  const response = await fetch("/api/competitor-gap", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Failed to generate competitor gap analysis (HTTP ${response.status}).`);
  }
  return data;
}

