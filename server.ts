import "dotenv/config";
import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { parseStringPromise } from "xml2js";
import zlib from "zlib";
import axios from "axios";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

let cachedAiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Gemini API key is not configured on the server. Please check your key in Settings > Secrets.");
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedAiClient;
}

function formatGeminiErrorMessage(err: any): string {
  const msg = err?.message || String(err);
  if (msg.includes("PERMISSION_DENIED") || msg.includes("API_KEY_INVALID") || err?.status === 403 || err?.status === 400) {
    return "Gemini API authorization failed. Please verify your API key in Settings > Secrets.";
  }
  if (msg.includes("RESOURCE_EXHAUSTED") || err?.status === 429) {
    return "Gemini API rate limit or quota exceeded. Please try again shortly or check your API key quota in Settings > Secrets.";
  }
  return msg || "Failed to generate categorization for the provided URLs.";
}

const categorizeTelemetry = {
  avgFirstTokenMs: 35000,
  avgMsPerUrl: 650,
  samples: 0,
};

function updateCategorizeTelemetry(firstTokenMs: number | null, chunkUrlCount: number, chunkDurationMs: number) {
  if (firstTokenMs !== null && firstTokenMs > 500 && firstTokenMs < 180000) {
    const alpha = categorizeTelemetry.samples === 0 ? 0.5 : 0.35;
    categorizeTelemetry.avgFirstTokenMs = Math.round(
      categorizeTelemetry.avgFirstTokenMs * (1 - alpha) + firstTokenMs * alpha
    );
  }
  const genMs = firstTokenMs !== null ? Math.max(500, chunkDurationMs - firstTokenMs) : chunkDurationMs * 0.7;
  if (chunkUrlCount > 0 && genMs > 300) {
    const observedMsPerUrl = Math.min(4000, Math.max(150, genMs / chunkUrlCount));
    const alpha = categorizeTelemetry.samples === 0 ? 0.5 : 0.4;
    categorizeTelemetry.avgMsPerUrl = Math.round(
      categorizeTelemetry.avgMsPerUrl * (1 - alpha) + observedMsPerUrl * alpha
    );
  }
  categorizeTelemetry.samples += 1;
}

async function generateChunkStreamWithRetry(
  ai: GoogleGenAI,
  prompt: string,
  callbacks: {
    onWait?: (elapsedMs: number) => void;
    onStream?: (info: { streamedChars: number; streamedUrls: number; firstTokenMs: number; elapsedMs: number }) => void;
    onRetryReset?: () => void;
  },
  maxRetries = 2
): Promise<{ text: string; firstTokenMs: number | null }> {
  let attempt = 0;
  while (true) {
    const attemptStart = Date.now();
    let firstTokenMs: number | null = null;
    let fullText = "";
    let lastEmitAt = 0;
    let lastReportedUrls = 0;

    const waitTimer = setInterval(() => {
      if (firstTokenMs === null) {
        callbacks.onWait?.(Date.now() - attemptStart);
      }
    }, 2000);

    try {
      const stream = await ai.models.generateContentStream({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: {
                type: Type.STRING,
                description: "The root node name (e.g., Website Name or Main Topic)",
              },
              children: {
                type: Type.ARRAY,
                description: "Main topic clusters",
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING, description: "Topic name" },
                    children: {
                      type: Type.ARRAY,
                      description: "Subtopics or specific pages",
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          name: { type: Type.STRING, description: "Subtopic or page name" },
                          url: { type: Type.STRING, description: "The exact URL of the page from the provided list" },
                        },
                        required: ["name", "url"],
                      },
                    },
                  },
                  required: ["name", "children"],
                },
              },
            },
            required: ["name", "children"],
          },
        },
      });

      for await (const chunk of stream) {
        const chunkText = chunk.text || "";
        if (!chunkText) continue;

        const now = Date.now();
        if (firstTokenMs === null) {
          firstTokenMs = now - attemptStart;
          clearInterval(waitTimer);
        }

        fullText += chunkText;
        const urlMatches = fullText.match(/"url"\s*:/g);
        const streamedUrls = urlMatches ? urlMatches.length : 0;

        if (streamedUrls > lastReportedUrls || now - lastEmitAt >= 600) {
          lastReportedUrls = streamedUrls;
          lastEmitAt = now;
          callbacks.onStream?.({
            streamedChars: fullText.length,
            streamedUrls,
            firstTokenMs,
            elapsedMs: now - attemptStart,
          });
        }
      }

      return { text: fullText, firstTokenMs };
    } catch (err: any) {
      const status = err?.status;
      const isRetryable = status === 429 || status === 500 || status === 503 || status === 504 || !status;
      if (!isRetryable || attempt >= maxRetries) {
        throw err;
      }
      attempt++;
      callbacks.onRetryReset?.();
      const delayMs = 1000 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    } finally {
      clearInterval(waitTimer);
    }
  }
}

const BROWSER_HEADER_STRATEGIES = [
  {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "text/xml,application/xml,application/xhtml+xml,text/html;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate, br",
    "Cache-Control": "no-cache",
    "Pragma": "no-cache",
    "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "sec-fetch-dest": "document",
    "sec-fetch-mode": "navigate",
    "sec-fetch-site": "none",
    "sec-fetch-user": "?1",
    "upgrade-insecure-requests": "1",
  },
  {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    "Accept": "text/xml,application/xml,application/xhtml+xml,text/html;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate",
  },
  {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0",
    "Accept": "text/xml,application/xml,application/xhtml+xml,text/html;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate",
  },
  {
    "User-Agent": "Mozilla/5.0 (compatible; SitemapParser/1.0)",
    "Accept": "*/*",
  },
];

function decodeResponseBuffer(data: any, encodingHeader?: string): string {
  let buffer = Buffer.from(data);
  const encoding = encodingHeader || "";

  if (encoding.includes("gzip") || (buffer.length > 2 && buffer[0] === 0x1f && buffer[1] === 0x8b)) {
    try {
      buffer = zlib.gunzipSync(buffer);
    } catch {
      // Keep original if decompression fails
    }
  } else if (encoding.includes("deflate")) {
    try {
      buffer = zlib.inflateSync(buffer);
    } catch {
      // Keep original
    }
  }

  return buffer.toString("utf-8");
}

async function fetchExactResource(targetUrl: string): Promise<{ status: number; finalUrl: string; text: string; error?: string }> {
  let normalizedUrl = targetUrl.trim();
  if (!/^https?:\/\//i.test(normalizedUrl)) {
    normalizedUrl = `https://${normalizedUrl}`;
  }

  let lastStatus = 0;
  let lastError: string | undefined;

  for (const headers of BROWSER_HEADER_STRATEGIES) {
    try {
      const response = await axios.get(normalizedUrl, {
        headers,
        timeout: 12000,
        responseType: "arraybuffer",
        maxRedirects: 5,
        validateStatus: () => true,
      });

      lastStatus = response.status;
      const finalUrl = response.request?.res?.responseUrl || normalizedUrl;

      if (response.status >= 200 && response.status < 300) {
        const text = decodeResponseBuffer(response.data, response.headers["content-encoding"]);
        return { status: response.status, finalUrl, text };
      }

      if (response.status === 404 || response.status === 410) {
        return { status: response.status, finalUrl, text: "" };
      }

      if (response.status !== 403 && response.status !== 401) {
        return { status: response.status, finalUrl, text: "" };
      }
    } catch (err: any) {
      lastError = err?.message || "Request failed";
    }
  }

  return { status: lastStatus || 0, finalUrl: normalizedUrl, text: "", error: lastError };
}

interface ParsedUrlEntry {
  url: string;
  lastmod?: string;
}

async function parseXmlStructure(
  xmlText: string
): Promise<{ kind: "urlset" | "sitemapindex" | "none"; urls: string[]; entries: ParsedUrlEntry[] }> {
  const trimmed = xmlText.trim();
  if (!trimmed) return { kind: "none", urls: [], entries: [] };

  // Ignore HTML error/challenge pages disguised as 200
  const looksLikeHtml = /^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed);
  if (looksLikeHtml && !trimmed.includes("<urlset") && !trimmed.includes("<sitemapindex")) {
    return { kind: "none", urls: [], entries: [] };
  }

  try {
    const result = await parseStringPromise(trimmed, {
      explicitArray: true,
      trim: true,
      normalize: true,
      ignoreAttrs: true,
    });

    if (result?.sitemapindex && Array.isArray(result.sitemapindex.sitemap)) {
      const entries: ParsedUrlEntry[] = result.sitemapindex.sitemap
        .map((item: any) => ({
          url: item?.loc?.[0] ? String(item.loc[0]).trim() : "",
          lastmod: item?.lastmod?.[0] ? String(item.lastmod[0]).trim() : undefined,
        }))
        .filter((e: ParsedUrlEntry) => Boolean(e.url));
      if (entries.length > 0) {
        return { kind: "sitemapindex", urls: entries.map((e) => e.url), entries };
      }
    }

    if (result?.urlset && Array.isArray(result.urlset.url)) {
      const entries: ParsedUrlEntry[] = result.urlset.url
        .map((item: any) => ({
          url: item?.loc?.[0] ? String(item.loc[0]).trim() : "",
          lastmod: item?.lastmod?.[0] ? String(item.lastmod[0]).trim() : undefined,
        }))
        .filter((e: ParsedUrlEntry) => Boolean(e.url));
      if (entries.length > 0) {
        return { kind: "urlset", urls: entries.map((e) => e.url), entries };
      }
    }
  } catch {
    // Fall back to tag inspection + regex
  }

  // Regex fallback preserving <url> blocks with optional <lastmod>
  const urlBlockRegex = /<url\b[^>]*>([\s\S]*?)<\/url>/gi;
  const blockEntries: ParsedUrlEntry[] = [];
  let blockMatch;
  while ((blockMatch = urlBlockRegex.exec(trimmed)) !== null) {
    const block = blockMatch[1];
    const locM = /<loc>\s*(?:<!\[CDATA\[)?(https?:\/\/[^<\]]+)(?:\]\]>)?\s*<\/loc>/i.exec(block);
    if (locM?.[1]) {
      const lastmodM = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i.exec(block);
      blockEntries.push({
        url: locM[1].trim(),
        lastmod: lastmodM?.[1]?.trim(),
      });
    }
  }
  if (blockEntries.length > 0) {
    return {
      kind: "urlset",
      urls: blockEntries.map((e) => e.url),
      entries: blockEntries,
    };
  }

  const locRegex = /<loc>\s*(?:<!\[CDATA\[)?(https?:\/\/[^<\]]+)(?:\]\]>)?\s*<\/loc>/gi;
  const matches: string[] = [];
  let match;
  while ((match = locRegex.exec(trimmed)) !== null) {
    if (match[1]) matches.push(match[1].trim());
  }

  if (matches.length > 0) {
    const entries = matches.map((u) => ({ url: u }));
    if (trimmed.includes("<sitemapindex") || trimmed.includes("<sitemap>")) {
      return { kind: "sitemapindex", urls: matches, entries };
    }
    if (trimmed.includes("<urlset") || trimmed.includes("<url>")) {
      return { kind: "urlset", urls: matches, entries };
    }
  }

  return { kind: "none", urls: [], entries: [] };
}

interface DiscoveredSitemap {
  url: string;
  source: "default-path" | "robots.txt" | "sitemap-index" | "google-search";
  parentIndex?: string;
  urlCount?: number;
  status: "ready" | "blocked" | "error";
  note?: string;
}

async function discoverSitemapsViaGoogleSearch(bareHost: string): Promise<string[]> {
  const ai = getGeminiClient();
  const prompt = `Find all XML sitemap URLs for the website "${bareHost}" by searching Google using these exact search operators:
1. site:${bareHost} inurl:sitemap
2. site:${bareHost} filetype:xml

List every discovered sitemap URL belonging to ${bareHost} (for example: sitemap.xml, sitemap_index.xml, page-sitemap.xml, post-sitemap.xml, etc.). Return only real URLs found in search results.`;

  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
    },
  });

  const candidateSet = new Set<string>();
  const hostLower = bareHost.toLowerCase();

  const matchesHostAndSitemap = (rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl);
      const h = parsed.hostname.toLowerCase().replace(/^www\./, "");
      const isSameHost = h === hostLower || h.endsWith(`.${hostLower}`);
      const p = parsed.pathname.toLowerCase();
      const isSitemapLike = p.includes("sitemap") || p.endsWith(".xml") || p.endsWith(".xml.gz");
      return isSameHost && isSitemapLike;
    } catch {
      return false;
    }
  };

  // 1. Collect from groundingChunks
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) {
      const uri = chunk?.web?.uri;
      if (uri && matchesHostAndSitemap(uri)) {
        candidateSet.add(uri);
      }
    }
  }

  // 2. Collect from response.text
  if (response.text) {
    const urlRegex = /https?:\/\/[^\s"'<>)\]]+/gi;
    let m;
    while ((m = urlRegex.exec(response.text)) !== null) {
      const cleaned = m[0].replace(/[.,;:]+$/, "");
      if (matchesHostAndSitemap(cleaned)) {
        candidateSet.add(cleaned);
      }
    }
  }

  return Array.from(candidateSet);
}

async function fetchWithFallbacks(targetUrl: string): Promise<string> {
  let normalizedUrl = targetUrl.trim();
  if (!/^https?:\/\//i.test(normalizedUrl)) {
    normalizedUrl = `https://${normalizedUrl}`;
  }

  const headerStrategies = [
    // Strategy 1: Realistic Desktop Chrome 131 on Windows 11
    {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Accept": "text/xml,application/xml,application/xhtml+xml,text/html;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
      "Cache-Control": "no-cache",
      "Pragma": "no-cache",
      "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"',
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "none",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
    },
    // Strategy 2: Realistic Safari on macOS
    {
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
      "Accept": "text/xml,application/xml,application/xhtml+xml,text/html;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate",
    },
    // Strategy 3: Realistic Firefox on Windows
    {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0",
      "Accept": "text/xml,application/xml,application/xhtml+xml,text/html;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate",
    },
    // Strategy 4: Clean generic request
    {
      "User-Agent": "Mozilla/5.0 (compatible; SitemapParser/1.0)",
      "Accept": "*/*",
    }
  ];

  let lastStatus = 0;
  let lastError: any = null;

  for (let i = 0; i < headerStrategies.length; i++) {
    const headers = headerStrategies[i];
    try {
      const response = await axios.get(normalizedUrl, {
        headers,
        timeout: 15000,
        responseType: "arraybuffer",
        maxRedirects: 5,
        validateStatus: () => true, // Don't throw on non-200 to inspect status
      });

      lastStatus = response.status;

      if (response.status >= 200 && response.status < 300) {
        let buffer = Buffer.from(response.data);
        const encoding = response.headers["content-encoding"] || "";

        // Handle decompression if needed
        if (encoding.includes("gzip") || (buffer.length > 2 && buffer[0] === 0x1f && buffer[1] === 0x8b)) {
          try {
            buffer = zlib.gunzipSync(buffer);
          } catch {
            // Keep original if decompression fails
          }
        } else if (encoding.includes("deflate")) {
          try {
            buffer = zlib.inflateSync(buffer);
          } catch {
            // Keep original
          }
        }

        const text = buffer.toString("utf-8");
        if (text && text.trim().length > 0) {
          return text;
        }
      }

      if (response.status === 403 || response.status === 401) {
        // Try next strategy
        continue;
      }
    } catch (err: any) {
      lastError = err;
      continue;
    }
  }

  // If URL doesn't look like a sitemap (e.g. user entered domain root), attempt /sitemap.xml
  if (!normalizedUrl.toLowerCase().includes("sitemap") && !normalizedUrl.toLowerCase().endsWith(".xml")) {
    const sitemapUrl = normalizedUrl.replace(/\/+$/, "") + "/sitemap.xml";
    try {
      return await fetchWithFallbacks(sitemapUrl);
    } catch {
      // Fall through to throw
    }
  }

  throw new Error(`HTTP error! status: ${lastStatus || 500}${lastStatus === 403 ? " (Forbidden - anti-bot protection)" : ""}${lastError ? " - " + lastError.message : ""}`);
}

function getSitemapFileName(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    const lastSeg = parsed.pathname.split("/").filter(Boolean).pop();
    return lastSeg || undefined;
  } catch {
    return undefined;
  }
}

interface SitemapUrlMetaRecord {
  lastmod?: string;
  sourceSitemap?: string;
}

async function extractUrlsFromXml(
  xmlText: string,
  sourceUrl?: string
): Promise<{ type: string; urls: string[]; urlMeta: Record<string, SitemapUrlMetaRecord> }> {
  const sourceFile = getSitemapFileName(sourceUrl);
  const urlMeta: Record<string, SitemapUrlMetaRecord> = {};

  // First attempt XML parsing
  try {
    const result = await parseStringPromise(xmlText, {
      explicitArray: true,
      trim: true,
      normalize: true,
      ignoreAttrs: true,
    });

    // Check for standard urlset
    if (result.urlset && Array.isArray(result.urlset.url)) {
      const urls: string[] = [];
      for (const item of result.urlset.url) {
        if (item && item.loc && item.loc[0]) {
          const loc = String(item.loc[0]).trim();
          if (loc) {
            urls.push(loc);
            const lastmod = item?.lastmod?.[0] ? String(item.lastmod[0]).trim() : undefined;
            urlMeta[loc] = {
              ...(lastmod ? { lastmod } : {}),
              ...(sourceFile ? { sourceSitemap: sourceFile } : {}),
            };
          }
        }
      }
      if (urls.length > 0) {
        return { type: "urlset", urls, urlMeta };
      }
    }

    // Check for sitemapindex
    if (result.sitemapindex && Array.isArray(result.sitemapindex.sitemap)) {
      const childSitemapUrls: string[] = [];
      for (const item of result.sitemapindex.sitemap) {
        if (item && item.loc && item.loc[0]) {
          const loc = String(item.loc[0]).trim();
          if (loc) childSitemapUrls.push(loc);
        }
      }

      // Try fetching the URLs from child sitemaps (up to 6 to avoid timeouts)
      if (childSitemapUrls.length > 0) {
        const aggregatedUrls: string[] = [];
        const limit = Math.min(childSitemapUrls.length, 6);
        for (let i = 0; i < limit; i++) {
          const childSmUrl = childSitemapUrls[i];
          const childFile = getSitemapFileName(childSmUrl);
          try {
            const childXml = await fetchWithFallbacks(childSmUrl);
            const childResult = await parseStringPromise(childXml, { explicitArray: true });
            if (childResult.urlset && Array.isArray(childResult.urlset.url)) {
              for (const u of childResult.urlset.url) {
                if (u && u.loc && u.loc[0]) {
                  const loc = String(u.loc[0]).trim();
                  if (loc) {
                    aggregatedUrls.push(loc);
                    const lastmod = u?.lastmod?.[0] ? String(u.lastmod[0]).trim() : undefined;
                    urlMeta[loc] = {
                      ...(lastmod ? { lastmod } : {}),
                      ...(childFile ? { sourceSitemap: childFile } : {}),
                    };
                  }
                }
              }
            }
          } catch (e) {
            console.warn(`Could not resolve child sitemap ${childSmUrl}:`, e);
          }
        }

        if (aggregatedUrls.length > 0) {
          return { type: "urlset", urls: aggregatedUrls, urlMeta };
        }
        return { type: "sitemapindex", urls: childSitemapUrls, urlMeta };
      }
    }
  } catch (xmlError) {
    // If strict XML parse fails, fallback to regex extraction for resilient parsing
  }

  // Regex fallback for <url> blocks preserving <lastmod>
  const urlBlockRegex = /<url\b[^>]*>([\s\S]*?)<\/url>/gi;
  const blockMatches: string[] = [];
  let blockM;
  while ((blockM = urlBlockRegex.exec(xmlText)) !== null) {
    const block = blockM[1];
    const locM = /<loc>\s*(?:<!\[CDATA\[)?(https?:\/\/[^<\]]+)(?:\]\]>)?\s*<\/loc>/i.exec(block);
    if (locM?.[1]) {
      const loc = locM[1].trim();
      blockMatches.push(loc);
      const lastmodM = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i.exec(block);
      urlMeta[loc] = {
        ...(lastmodM?.[1] ? { lastmod: lastmodM[1].trim() } : {}),
        ...(sourceFile ? { sourceSitemap: sourceFile } : {}),
      };
    }
  }
  if (blockMatches.length > 0) {
    return { type: "urlset", urls: blockMatches, urlMeta };
  }

  // Regex fallback for <loc>...</loc>
  const locRegex = /<loc>(https?:\/\/[^<]+)<\/loc>/gi;
  const matches: string[] = [];
  let match;
  while ((match = locRegex.exec(xmlText)) !== null) {
    if (match[1]) {
      const loc = match[1].trim();
      matches.push(loc);
      if (sourceFile) urlMeta[loc] = { sourceSitemap: sourceFile };
    }
  }

  if (matches.length > 0) {
    return { type: "urlset", urls: matches, urlMeta };
  }

  // Plain-text line-by-line fallback
  const lines = xmlText.split(/\r?\n/).map(l => l.trim()).filter(l => /^https?:\/\/[^\s]+$/i.test(l));
  if (lines.length > 0) {
    return { type: "urlset", urls: lines, urlMeta };
  }

  throw new Error("No valid URLs found in XML or text");
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "50mb" }));
  app.use(express.text({ limit: "50mb" }));

  // API routes FIRST
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/api/fetch-sitemap", async (req, res) => {
    try {
      const { url } = req.body;
      if (!url) {
        return res.status(400).json({ error: "URL is required" });
      }

      const xml = await fetchWithFallbacks(url);
      const parsed = await extractUrlsFromXml(xml, url);

      res.json(parsed);
    } catch (error: any) {
      console.error("Error fetching sitemap:", error.message);
      const is403 = error.message?.includes("403");
      res.status(is403 ? 403 : 500).json({
        error: is403
          ? "Error fetching sitemap: HTTP error! status: 403. The website's server is blocking automated requests (anti-bot / Cloudflare). You can paste the sitemap XML or URLs directly."
          : `Failed to fetch or parse sitemap: ${error.message}`
      });
    }
  });

  app.post("/api/parse-sitemap", async (req, res) => {
    try {
      const rawContent = typeof req.body === "string" ? req.body : req.body?.content || req.body?.xml;
      if (!rawContent || !rawContent.trim()) {
        return res.status(400).json({ error: "XML or URL text content is required" });
      }

      const parsed = await extractUrlsFromXml(rawContent);
      res.json(parsed);
    } catch (error: any) {
      console.error("Error parsing provided sitemap content:", error.message);
      res.status(400).json({ error: `Failed to parse sitemap: ${error.message}` });
    }
  });

  app.post("/api/discover-sitemaps", async (req, res) => {
    const rawInput = (req.body?.domain || req.body?.url || "").trim();
    if (!rawInput) {
      return res.status(400).json({ error: "Domain or URL is required." });
    }

    let origin: string;
    let bareHost: string;
    try {
      const normalized = /^https?:\/\//i.test(rawInput) ? rawInput : `https://${rawInput}`;
      const parsed = new URL(normalized);
      origin = parsed.origin;
      bareHost = parsed.hostname.replace(/^www\./i, "");
    } catch {
      return res.status(400).json({ error: "Please enter a valid domain name or URL (e.g. example.com)." });
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, any>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const attemptedUrls = new Set<string>();
    const discoveredMap = new Map<string, DiscoveredSitemap>();
    let saw403 = false;

    const addDiscovered = (item: DiscoveredSitemap) => {
      if (!discoveredMap.has(item.url)) {
        discoveredMap.set(item.url, item);
        sendEvent({ type: "sitemap", sitemap: item });
      }
    };

    const inspectAndExpand = async (
      candidateUrl: string,
      source: DiscoveredSitemap["source"],
      parentIndex?: string,
      depth = 0
    ): Promise<void> => {
      const cleanUrl = candidateUrl.trim();
      if (!cleanUrl || attemptedUrls.has(cleanUrl)) return;
      attemptedUrls.add(cleanUrl);

      const resFetch = await fetchExactResource(cleanUrl);
      if (resFetch.finalUrl && resFetch.finalUrl !== cleanUrl) {
        attemptedUrls.add(resFetch.finalUrl);
      }

      if (resFetch.status === 403 || resFetch.status === 401) {
        saw403 = true;
        if (source === "robots.txt" || source === "sitemap-index" || source === "google-search") {
          addDiscovered({
            url: cleanUrl,
            source,
            parentIndex,
            status: "blocked",
            note: "Blocked by server (HTTP 403)",
          });
        }
        return;
      }

      if (resFetch.status < 200 || resFetch.status >= 300 || !resFetch.text) {
        if (source === "google-search" || source === "sitemap-index") {
          addDiscovered({
            url: cleanUrl,
            source,
            parentIndex,
            status: "error",
            note: resFetch.status ? `HTTP ${resFetch.status}` : (resFetch.error || "Unreachable"),
          });
        }
        return;
      }

      const structure = await parseXmlStructure(resFetch.text);
      const resolvedUrl = resFetch.finalUrl || cleanUrl;

      if (structure.kind === "sitemapindex") {
        if (depth < 2) {
          const children = structure.urls;
          const CONCURRENCY = 5;
          for (let i = 0; i < children.length; i += CONCURRENCY) {
            const batch = children.slice(i, i + CONCURRENCY);
            await Promise.all(
              batch.map((childUrl) => inspectAndExpand(childUrl, "sitemap-index", resolvedUrl, depth + 1))
            );
          }
        }
      } else if (structure.kind === "urlset") {
        addDiscovered({
          url: resolvedUrl,
          source,
          parentIndex,
          urlCount: structure.urls.length,
          status: "ready",
        });
      }
    };

    try {
      // Stage 1: Probe default sitemap paths
      sendEvent({
        type: "stage",
        stage: `Checking standard sitemap paths on ${bareHost} (/sitemap.xml, /sitemap_index.xml, ...)...`,
      });

      const defaultPaths = [
        "/sitemap.xml",
        "/sitemap_index.xml",
        "/wp-sitemap.xml",
        "/sitemap-index.xml",
        "/sitemap1.xml",
      ];

      await Promise.all(
        defaultPaths.map((p) => inspectAndExpand(`${origin}${p}`, "default-path"))
      );

      // Stage 2: Inspect robots.txt
      sendEvent({
        type: "stage",
        stage: `Inspecting ${origin}/robots.txt for Sitemap directives...`,
      });

      const robotsRes = await fetchExactResource(`${origin}/robots.txt`);
      if (robotsRes.status === 403 || robotsRes.status === 401) {
        saw403 = true;
      } else if (robotsRes.status >= 200 && robotsRes.status < 300 && robotsRes.text) {
        const robotsMatches: string[] = [];
        const sitemapDirectiveRegex = /^\s*sitemap:\s*(https?:\/\/[^\s#]+)/gim;
        let m;
        while ((m = sitemapDirectiveRegex.exec(robotsRes.text)) !== null) {
          if (m[1]) robotsMatches.push(m[1].trim());
        }
        if (robotsMatches.length > 0) {
          await Promise.all(
            robotsMatches.map((smUrl) => inspectAndExpand(smUrl, "robots.txt"))
          );
        }
      }

      // Stage 3: Automatic Google Search operator fallback if no ready sitemaps found
      const readyCount = Array.from(discoveredMap.values()).filter((s) => s.status === "ready").length;
      if (readyCount === 0) {
        sendEvent({
          type: "stage",
          stage: `Running Google Search discovery (site:${bareHost} inurl:sitemap / filetype:xml)...`,
        });

        try {
          const searchCandidates = await discoverSitemapsViaGoogleSearch(bareHost);
          if (searchCandidates.length > 0) {
            const CONCURRENCY = 4;
            for (let i = 0; i < searchCandidates.length; i += CONCURRENCY) {
              const batch = searchCandidates.slice(i, i + CONCURRENCY);
              await Promise.all(
                batch.map((cUrl) => inspectAndExpand(cUrl, "google-search"))
              );
            }
          }
        } catch (searchErr: any) {
          console.warn("Google Search fallback error:", searchErr?.message || searchErr);
        }
      }

      const finalSitemaps = Array.from(discoveredMap.values());
      sendEvent({
        type: "done",
        sitemaps: finalSitemaps,
        saw403,
        domain: bareHost,
      });
      res.end();
    } catch (error: any) {
      console.error("Error in /api/discover-sitemaps:", error?.message || error);
      sendEvent({ type: "error", error: error?.message || "Failed to discover sitemaps." });
      res.end();
    }
  });

  app.post("/api/fetch-sitemaps-batch", async (req, res) => {
    try {
      const { urls: sitemapUrls } = req.body || {};
      if (!Array.isArray(sitemapUrls) || sitemapUrls.length === 0) {
        return res.status(400).json({ error: "Please select at least one sitemap URL." });
      }

      const collectedUrls = new Set<string>();
      const urlMeta: Record<string, SitemapUrlMetaRecord> = {};
      const failed: Array<{ url: string; error: string }> = [];

      const collectFromSitemap = async (smUrl: string, depth = 0) => {
        const resFetch = await fetchExactResource(smUrl);
        if (resFetch.status < 200 || resFetch.status >= 300 || !resFetch.text) {
          failed.push({
            url: smUrl,
            error: resFetch.status ? `HTTP error! status: ${resFetch.status}` : (resFetch.error || "Failed to fetch"),
          });
          return;
        }

        const sourceFile = getSitemapFileName(resFetch.finalUrl || smUrl);
        const parsed = await parseXmlStructure(resFetch.text);
        if (parsed.kind === "urlset") {
          for (const entry of parsed.entries) {
            collectedUrls.add(entry.url);
            urlMeta[entry.url] = {
              lastmod: entry.lastmod || urlMeta[entry.url]?.lastmod,
              sourceSitemap: sourceFile || urlMeta[entry.url]?.sourceSitemap,
            };
          }
        } else if (parsed.kind === "sitemapindex" && depth < 1) {
          const limit = Math.min(parsed.urls.length, 5);
          await Promise.all(parsed.urls.slice(0, limit).map((child) => collectFromSitemap(child, depth + 1)));
        } else {
          // Fallback extract
          const fallback = await extractUrlsFromXml(resFetch.text, smUrl);
          for (const pageUrl of fallback.urls) {
            collectedUrls.add(pageUrl);
            if (fallback.urlMeta[pageUrl]) {
              urlMeta[pageUrl] = fallback.urlMeta[pageUrl];
            }
          }
        }
      };

      const CONCURRENCY = 4;
      for (let i = 0; i < sitemapUrls.length; i += CONCURRENCY) {
        const batch = sitemapUrls.slice(i, i + CONCURRENCY);
        await Promise.all(batch.map((smUrl: string) => collectFromSitemap(smUrl)));
      }

      const finalUrls = Array.from(collectedUrls);
      if (finalUrls.length === 0) {
        const has403 = failed.some((f) => f.error.includes("403"));
        return res.status(has403 ? 403 : 500).json({
          error: has403
            ? "Error fetching sitemap: HTTP error! status: 403. The website's server is blocking automated requests. You can open the sitemap link in your browser and paste the XML directly."
            : failed[0]?.error || "No URLs found in the selected sitemaps.",
        });
      }

      res.json({
        urls: finalUrls,
        urlMeta,
        count: finalUrls.length,
        failed,
      });
    } catch (error: any) {
      console.error("Error in /api/fetch-sitemaps-batch:", error?.message || error);
      res.status(500).json({ error: error?.message || "Failed to fetch selected sitemaps." });
    }
  });

  app.post("/api/categorize", async (req, res) => {
    const { urls } = req.body || {};
    if (!Array.isArray(urls) || urls.length === 0) {
      return res.status(400).json({ error: "A non-empty array of URLs is required." });
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, any>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const ai = getGeminiClient();

      // Normalize & deduplicate input URLs while preserving exact canonical strings
      const normalizeUrlForMatch = (raw: string): string => {
        const trimmed = String(raw || "").trim();
        if (!trimmed) return "";
        try {
          const parsed = new URL(trimmed);
          const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
          let pathname = decodeURIComponent(parsed.pathname).replace(/\/+$/, "");
          if (!pathname) pathname = "/";
          return `${host}${pathname}${parsed.search}`.toLowerCase();
        } catch {
          return trimmed.replace(/\/+$/, "").toLowerCase();
        }
      };

      const uniqueInputUrls: string[] = [];
      const seenInputNorms = new Set<string>();
      const exactInputSet = new Set<string>();
      const normToCanonical = new Map<string, string>();

      for (const raw of urls) {
        const cleaned = String(raw || "").trim();
        if (!cleaned) continue;
        const norm = normalizeUrlForMatch(cleaned);
        if (!norm || seenInputNorms.has(norm)) continue;
        seenInputNorms.add(norm);
        uniqueInputUrls.push(cleaned);
        exactInputSet.add(cleaned);
        normToCanonical.set(norm, cleaned);
      }

      const resolveCanonicalUrl = (candidate: unknown): string | null => {
        if (typeof candidate !== "string") return null;
        const trimmed = candidate.trim();
        if (!trimmed) return null;
        if (exactInputSet.has(trimmed)) return trimmed;
        const norm = normalizeUrlForMatch(trimmed);
        return normToCanonical.get(norm) || null;
      };

      const formatTitleFromSlug = (rawUrl: string): string => {
        try {
          const parsed = new URL(rawUrl);
          const segments = parsed.pathname.split("/").filter(Boolean);
          if (segments.length === 0) return parsed.hostname.replace(/^www\./, "");
          const slug = decodeURIComponent(segments[segments.length - 1])
            .replace(/\.(html?|php|aspx?)$/i, "")
            .replace(/[-_]+/g, " ")
            .replace(/\s+/g, " ")
            .trim();
          if (!slug) return parsed.hostname.replace(/^www\./, "");
          return slug.replace(/\b\w/g, (c) => c.toUpperCase());
        } catch {
          return rawUrl;
        }
      };

      const totalUrls = uniqueInputUrls.length;
      if (totalUrls === 0) {
        throw new Error("No valid URLs found to categorize.");
      }

      // Use <=70 URL chunks; for >50 URLs split cleanly so concurrency=2 finishes much faster
      const CHUNK_SIZE = totalUrls > 50 && totalUrls <= 100 ? Math.ceil(totalUrls / 2) : 70;
      const CONCURRENCY = 2;

      const chunks: string[][] = [];
      for (let i = 0; i < uniqueInputUrls.length; i += CHUNK_SIZE) {
        chunks.push(uniqueInputUrls.slice(i, i + CHUNK_SIZE));
      }

      const totalChunks = chunks.length;
      const chunkResults: Array<{ name?: string; children?: any[] } | null> = new Array(totalChunks).fill(null);
      const chunkStreamedUrls = new Array(totalChunks).fill(0);
      const chunkDoneFlags = new Array(totalChunks).fill(false);

      let completedChunks = 0;
      let lastError: any = null;
      let fatalAuthError: any = null;
      const jobStartedAt = Date.now();

      const getAggregatedProcessedUrls = () => {
        let total = 0;
        for (let idx = 0; idx < totalChunks; idx++) {
          total += chunkDoneFlags[idx]
            ? chunks[idx].length
            : Math.min(chunks[idx].length, chunkStreamedUrls[idx]);
        }
        return Math.min(totalUrls, total);
      };

      // Send calibrated server telemetry immediately so client ETA matches real model latency
      sendEvent({
        type: "progress",
        phase: "estimate",
        completed: 0,
        current: 1,
        total: totalChunks,
        processedUrls: 0,
        totalUrls,
        chunkUrlCount: chunks[0]?.length || 0,
        avgFirstTokenMs: categorizeTelemetry.avgFirstTokenMs,
        avgMsPerUrl: categorizeTelemetry.avgMsPerUrl,
        concurrency: Math.min(CONCURRENCY, totalChunks),
      });

      const processChunkAtIndex = async (idx: number) => {
        if (fatalAuthError) return;
        const chunkUrls = chunks[idx];
        const chunkIndex = idx + 1;
        const chunkStartedAt = Date.now();

        sendEvent({
          type: "progress",
          phase: "chunk-start",
          completed: completedChunks,
          current: chunkIndex,
          total: totalChunks,
          processedUrls: getAggregatedProcessedUrls(),
          totalUrls,
          chunkUrlCount: chunkUrls.length,
          avgFirstTokenMs: categorizeTelemetry.avgFirstTokenMs,
          avgMsPerUrl: categorizeTelemetry.avgMsPerUrl,
        });

        const prompt = `
I have a list of ${chunkUrls.length} URLs from a website's sitemap.
Please analyze these URLs and categorize them into a hierarchical topic structure (Mindmap).
The root should be the website's main topic or domain.
Then, create main topic clusters, and under each cluster, list every relevant page with its clean readable title ("name") and EXACT unmodified URL ("url").
Try to infer the topic from the URL path.

CRITICAL INSTRUCTION: You MUST include ALL ${chunkUrls.length} URLs provided below in your JSON output — do NOT omit, skip, merge, truncate, or modify any URL string. Every single URL below must appear verbatim in a leaf item's "url" field.

URLs (Part ${chunkIndex} of ${totalChunks} — ${chunkUrls.length} URLs):
${chunkUrls.join("\n")}
        `;

        try {
          const response = await generateChunkStreamWithRetry(ai, prompt, {
            onWait: (elapsedMs) => {
              sendEvent({
                type: "progress",
                phase: "chunk-wait",
                completed: completedChunks,
                current: chunkIndex,
                total: totalChunks,
                processedUrls: getAggregatedProcessedUrls(),
                totalUrls,
                chunkUrlCount: chunkUrls.length,
                elapsedMs,
                totalElapsedMs: Date.now() - jobStartedAt,
                avgFirstTokenMs: categorizeTelemetry.avgFirstTokenMs,
                avgMsPerUrl: categorizeTelemetry.avgMsPerUrl,
              });
            },
            onStream: ({ streamedChars, streamedUrls, firstTokenMs, elapsedMs }) => {
              chunkStreamedUrls[idx] = Math.min(chunkUrls.length, streamedUrls);
              sendEvent({
                type: "progress",
                phase: "chunk-stream",
                completed: completedChunks,
                current: chunkIndex,
                total: totalChunks,
                processedUrls: getAggregatedProcessedUrls(),
                totalUrls,
                chunkUrlCount: chunkUrls.length,
                streamedUrlsInChunk: chunkStreamedUrls[idx],
                streamedChars,
                firstTokenMs,
                elapsedMs,
                totalElapsedMs: Date.now() - jobStartedAt,
                avgFirstTokenMs: categorizeTelemetry.avgFirstTokenMs,
                avgMsPerUrl: categorizeTelemetry.avgMsPerUrl,
              });
            },
            onRetryReset: () => {
              chunkStreamedUrls[idx] = 0;
            },
          });

          if (response.text) {
            chunkResults[idx] = JSON.parse(response.text);
          }

          const chunkDurationMs = Date.now() - chunkStartedAt;
          updateCategorizeTelemetry(response.firstTokenMs, chunkUrls.length, chunkDurationMs);

          chunkDoneFlags[idx] = true;
          chunkStreamedUrls[idx] = chunkUrls.length;
          completedChunks += 1;

          sendEvent({
            type: "progress",
            phase: "chunk-done",
            completed: completedChunks,
            current: chunkIndex,
            total: totalChunks,
            processedUrls: getAggregatedProcessedUrls(),
            totalUrls,
            chunkUrlCount: chunkUrls.length,
            lastChunkDurationMs: chunkDurationMs,
            totalElapsedMs: Date.now() - jobStartedAt,
            avgFirstTokenMs: categorizeTelemetry.avgFirstTokenMs,
            avgMsPerUrl: categorizeTelemetry.avgMsPerUrl,
          });
        } catch (err: any) {
          console.error(`Error processing chunk ${chunkIndex}:`, err);
          lastError = err;
          if (
            err?.status === 400 ||
            err?.status === 403 ||
            err?.message?.includes("API_KEY_INVALID") ||
            err?.message?.includes("PERMISSION_DENIED")
          ) {
            fatalAuthError = err;
            return;
          }
          chunkDoneFlags[idx] = true;
          chunkStreamedUrls[idx] = chunkUrls.length;
          completedChunks += 1;
          sendEvent({
            type: "progress",
            phase: "chunk-done",
            completed: completedChunks,
            current: chunkIndex,
            total: totalChunks,
            processedUrls: getAggregatedProcessedUrls(),
            totalUrls,
            chunkUrlCount: chunkUrls.length,
            lastChunkDurationMs: Date.now() - chunkStartedAt,
            totalElapsedMs: Date.now() - jobStartedAt,
            avgFirstTokenMs: categorizeTelemetry.avgFirstTokenMs,
            avgMsPerUrl: categorizeTelemetry.avgMsPerUrl,
          });
        }
      };

      for (let startIdx = 0; startIdx < totalChunks; startIdx += CONCURRENCY) {
        if (fatalAuthError) break;
        const batchIndices: number[] = [];
        for (let k = startIdx; k < Math.min(startIdx + CONCURRENCY, totalChunks); k++) {
          batchIndices.push(k);
        }
        await Promise.all(batchIndices.map((idx) => processChunkAtIndex(idx)));
      }

      if (fatalAuthError) {
        throw fatalAuthError;
      }

      const unifiedRoot: { name: string; children: any[] } = {
        name: "Website Map",
        children: [],
      };
      const placedUrls = new Set<string>();

      const getOrCreateCluster = (clusterNameRaw: string) => {
        const cleanName = String(clusterNameRaw || "General").trim() || "General";
        let existing = unifiedRoot.children.find(
          (c: any) => c.name.toLowerCase() === cleanName.toLowerCase()
        );
        if (!existing) {
          existing = { name: cleanName, children: [] };
          unifiedRoot.children.push(existing);
        }
        return existing;
      };

      const mergeResultIntoUnified = (result: { name?: string; children?: any[] } | null, allowSetRootName: boolean) => {
        if (!result) return;
        if (allowSetRootName && result.name && unifiedRoot.name === "Website Map") {
          unifiedRoot.name = result.name;
        }
        if (!Array.isArray(result.children)) return;

        for (const cluster of result.children) {
          if (!cluster || typeof cluster !== "object") continue;
          const targetCluster = getOrCreateCluster(cluster.name);

          // Collect all leaf URL nodes inside this cluster (handles both flat and nested children)
          const collectClusterLeaves = (node: any) => {
            if (!node || typeof node !== "object") return;
            const canonical = resolveCanonicalUrl(node.url);
            if (canonical && !placedUrls.has(canonical)) {
              placedUrls.add(canonical);
              targetCluster.children.push({
                name: String(node.name || "").trim() || formatTitleFromSlug(canonical),
                url: canonical,
              });
            }
            if (Array.isArray(node.children)) {
              for (const child of node.children) {
                collectClusterLeaves(child);
              }
            }
          };

          if (Array.isArray(cluster.children)) {
            for (const child of cluster.children) {
              collectClusterLeaves(child);
            }
          }
          // Handle edge case where cluster node itself carried a valid URL
          const selfCanonical = resolveCanonicalUrl(cluster.url);
          if (selfCanonical && !placedUrls.has(selfCanonical)) {
            placedUrls.add(selfCanonical);
            targetCluster.children.push({
              name: String(cluster.name || "").trim() || formatTitleFromSlug(selfCanonical),
              url: selfCanonical,
            });
          }
        }
      };

      for (let idx = 0; idx < totalChunks; idx++) {
        mergeResultIntoUnified(chunkResults[idx], true);
      }

      // Pass 2: Automatically re-categorize any URLs omitted by the LLM or from a failed chunk
      const missingAfterPass1 = uniqueInputUrls.filter((u) => !placedUrls.has(u));
      if (missingAfterPass1.length > 0 && !fatalAuthError) {
        console.log(
          `[/api/categorize] Recovering ${missingAfterPass1.length} missed URLs out of ${totalUrls}...`
        );
        const RECOVERY_CHUNK_SIZE = 40;
        const recoveryChunks: string[][] = [];
        for (let i = 0; i < missingAfterPass1.length; i += RECOVERY_CHUNK_SIZE) {
          recoveryChunks.push(missingAfterPass1.slice(i, i + RECOVERY_CHUNK_SIZE));
        }

        const existingClusterNames = unifiedRoot.children
          .filter((c: any) => Array.isArray(c.children) && c.children.length > 0)
          .map((c: any) => c.name);

        for (let rIdx = 0; rIdx < recoveryChunks.length; rIdx += CONCURRENCY) {
          const batch = recoveryChunks.slice(rIdx, rIdx + CONCURRENCY);
          const batchResults = await Promise.all(
            batch.map(async (rUrls) => {
              const recoveryPrompt = `
You are completing a website sitemap mindmap. The following ${rUrls.length} URLs were missed in the first pass.
Assign EVERY SINGLE URL below to the most relevant existing topic cluster when appropriate, or create a concise new topic cluster if none fit.
${existingClusterNames.length > 0 ? `\nExisting topic clusters:\n- ${existingClusterNames.join("\n- ")}\n` : ""}
CRITICAL: Output ALL ${rUrls.length} URLs verbatim in the "url" field with clean readable titles in "name". Do NOT skip any URL.

URLs (${rUrls.length}):
${rUrls.join("\n")}
              `;
              try {
                const resp = await generateChunkStreamWithRetry(ai, recoveryPrompt, {}, 2);
                return resp.text ? JSON.parse(resp.text) : null;
              } catch (err) {
                console.error("Error in recovery categorization batch:", err);
                return null;
              }
            })
          );
          for (const resObj of batchResults) {
            mergeResultIntoUnified(resObj, true);
          }
        }
      }

      // Pass 3: Deterministic zero-loss safety net so 100% of input URLs are guaranteed in the final mindmap
      const stillMissing = uniqueInputUrls.filter((u) => !placedUrls.has(u));
      if (stillMissing.length > 0) {
        console.log(
          `[/api/categorize] Deterministically placing ${stillMissing.length} remaining URLs into best-fit clusters.`
        );
        const tokenize = (text: string): Set<string> =>
          new Set(
            String(text || "")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, " ")
              .split(/\s+/)
              .filter((w) => w.length >= 3 && !["www", "com", "org", "net", "http", "https", "the", "and", "for", "with", "how", "what", "best", "top", "guide"].includes(w))
          );

        const clusterProfiles = unifiedRoot.children
          .filter((c: any) => Array.isArray(c.children) && c.children.length > 0)
          .map((c: any) => {
            const nameTokens = tokenize(c.name);
            const memberTokens = new Set<string>();
            for (const ch of c.children.slice(0, 60)) {
              for (const tok of tokenize(`${ch.name || ""} ${ch.url || ""}`)) {
                memberTokens.add(tok);
              }
            }
            return { cluster: c, nameTokens, memberTokens };
          });

        for (const missingUrl of stillMissing) {
          placedUrls.add(missingUrl);
          const title = formatTitleFromSlug(missingUrl);
          const urlTokens = tokenize(`${title} ${missingUrl}`);

          let bestCluster: any = null;
          let bestScore = 0;
          for (const prof of clusterProfiles) {
            let score = 0;
            for (const tok of urlTokens) {
              if (prof.nameTokens.has(tok)) score += 3;
              else if (prof.memberTokens.has(tok)) score += 1;
            }
            if (score > bestScore) {
              bestScore = score;
              bestCluster = prof.cluster;
            }
          }

          const targetCluster = bestCluster || getOrCreateCluster("Additional Content & Articles");
          targetCluster.children.push({
            name: title,
            url: missingUrl,
          });
        }
      }

      // Prune any empty clusters left over after deduplication
      unifiedRoot.children = unifiedRoot.children.filter(
        (c: any) => Array.isArray(c.children) && c.children.length > 0
      );

      if (unifiedRoot.children.length === 0) {
        throw lastError || new Error("Failed to generate categorization for the provided URLs.");
      }

      sendEvent({ type: "result", data: unifiedRoot });
      res.end();
    } catch (error: any) {
      console.error("Error in /api/categorize:", error?.message || error);
      sendEvent({ type: "error", error: formatGeminiErrorMessage(error) });
      res.end();
    }
  });

  app.post("/api/generate-insights", async (req, res) => {
    try {
      const {
        domain,
        timeRangeLabel,
        totalUrls,
        hasTraffic,
        totalTraffic,
        clusterSummaries: rawClusterSummaries,
        clusterMetrics,
        topPages,
        recentPages,
        funnelCounts,
        intentCounts,
        language,
      } = req.body || {};

      const clusterSummaries = Array.isArray(rawClusterSummaries)
        ? rawClusterSummaries
        : Array.isArray(clusterMetrics)
        ? clusterMetrics
        : null;

      if (!domain || !clusterSummaries) {
        return res.status(400).json({ error: "Domain and clusterSummaries are required." });
      }

      const ai = getGeminiClient();
      const outputLang = language === "vi" ? "Vietnamese" : "English";

      const prompt = `You are a Principal SEO & Competitive Content Strategist.
Analyze the following structured website architecture and organic performance dataset for "${domain}" (Scope: ${timeRangeLabel || "All time"}, ${totalUrls || 0} URLs, Organic Traffic Data Attached: ${hasTraffic ? `Yes — ${totalTraffic} est. monthly organic traffic` : "No — structural & freshness analysis only"}).

Respond in ${outputLang}. Be concrete, evidence-based, and cite actual cluster names, URL patterns, and page examples from the dataset below. Never invent traffic numbers that are not in the data.

Funnel Stage Counts: ${JSON.stringify(funnelCounts || {})}
Search Intent Counts: ${JSON.stringify(intentCounts || {})}

Topic Pillars / Clusters (sorted by impact):
${JSON.stringify((clusterSummaries || []).slice(0, 25), null, 2)}

Top Pages:
${JSON.stringify((topPages || []).slice(0, 35), null, 2)}

Recently Published / Modified Pages:
${JSON.stringify((recentPages || []).slice(0, 20), null, 2)}

Deliver a sharp, executive-ready JSON analysis covering:
1. Executive Summary
2. 80/20 Traffic & Pillar Concentration (identify "money clusters", growth engines, and dead-weight clusters)
3. Website Best Practices Playbook (concrete winning formulas observed on this site: URL/silo design, high-performing content formats like calculators/use-cases/comparisons, publishing cadence, conversion paths, and exact steps to replicate them)
4. Funnel & Search Intent Assessment (TOFU/MOFU/BOFU balance, conversion strengths, and gaps)
5. Actionable Recommendations (Replicate, Outperform, New Opportunity, Refresh / Prune).`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              trafficAndPillarAnalysis: {
                type: Type.OBJECT,
                properties: {
                  headline: { type: Type.STRING },
                  concentrationSummary: { type: Type.STRING },
                  topClusters: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        cluster: { type: Type.STRING },
                        performanceRole: { type: Type.STRING },
                        insight: { type: Type.STRING },
                      },
                      required: ["cluster", "performanceRole", "insight"],
                    },
                  },
                  underperformingAreas: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ["headline", "concentrationSummary", "topClusters", "underperformingAreas"],
              },
              websiteBestPractices: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    pillar: { type: Type.STRING },
                    pattern: { type: Type.STRING },
                    evidence: { type: Type.STRING },
                    howToReplicate: { type: Type.STRING },
                  },
                  required: ["pillar", "pattern", "evidence", "howToReplicate"],
                },
              },
              funnelAndIntentAssessment: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  conversionStrengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                  funnelGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ["summary", "conversionStrengths", "funnelGaps"],
              },
              actionableRecommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    actionType: { type: Type.STRING },
                    title: { type: Type.STRING },
                    priority: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                    targetCluster: { type: Type.STRING },
                    suggestedNextStep: { type: Type.STRING },
                  },
                  required: [
                    "actionType",
                    "title",
                    "priority",
                    "rationale",
                    "targetCluster",
                    "suggestedNextStep",
                  ],
                },
              },
            },
            required: [
              "executiveSummary",
              "trafficAndPillarAnalysis",
              "websiteBestPractices",
              "funnelAndIntentAssessment",
              "actionableRecommendations",
            ],
          },
        },
      });

      const parsed = JSON.parse(response.text || "{}");
      res.json({
        ...parsed,
        domain,
        generatedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      console.error("Error in /api/generate-insights:", error?.message || error);
      res.status(500).json({ error: formatGeminiErrorMessage(error) });
    }
  });

  app.post("/api/competitor-gap", async (req, res) => {
    try {
      const { primarySite, competitors, language } = req.body || {};
      if (!primarySite || !Array.isArray(competitors) || competitors.length === 0) {
        return res.status(400).json({ error: "Primary site and at least one competitor are required." });
      }

      const ai = getGeminiClient();
      const outputLang = language === "vi" ? "Vietnamese" : "English";

      const prompt = `You are an SEO Content Director conducting a Side-by-Side Competitor Content Gap Audit.
Respond in ${outputLang}. Compare our primary website against the competitor websites below using their real analyzed sitemap topic clusters and representative URLs.

OUR PRIMARY WEBSITE:
${JSON.stringify(primarySite, null, 2)}

COMPETITORS:
${JSON.stringify(competitors.slice(0, 3), null, 2)}

Identify:
1. Executive Overview of how our content footprint compares to these competitors.
2. Missing Topic Clusters: Concrete content pillars competitors cover well that our website lacks or severely under-covers (include real example URLs from competitors).
3. High-Intent Landing Page Gaps: Specific MOFU/BOFU commercial pages (use cases, comparisons, calculators, case studies, services) we should create.
4. Prioritized 90-Day Content Roadmap split across "Days 1–30", "Days 31–60", and "Days 61–90" with suggested page title, clean URL slug, target cluster, funnel stage (TOFU/MOFU/BOFU), and priority (High/Medium/Low).`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveOverview: { type: Type.STRING },
              missingTopicClusters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    clusterName: { type: Type.STRING },
                    coveredBy: { type: Type.ARRAY, items: { type: Type.STRING } },
                    estimatedImpact: { type: Type.STRING },
                    whyItMatters: { type: Type.STRING },
                    exampleCompetitorUrls: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    "clusterName",
                    "coveredBy",
                    "estimatedImpact",
                    "whyItMatters",
                    "exampleCompetitorUrls",
                  ],
                },
              },
              highIntentLandingPageGaps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    pageIdea: { type: Type.STRING },
                    funnelStage: { type: Type.STRING },
                    competitorExample: { type: Type.STRING },
                    suggestedAngle: { type: Type.STRING },
                  },
                  required: ["pageIdea", "funnelStage", "competitorExample", "suggestedAngle"],
                },
              },
              roadmap90Days: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    phase: { type: Type.STRING },
                    title: { type: Type.STRING },
                    suggestedSlug: { type: Type.STRING },
                    targetCluster: { type: Type.STRING },
                    funnelStage: { type: Type.STRING },
                    priority: { type: Type.STRING },
                  },
                  required: [
                    "phase",
                    "title",
                    "suggestedSlug",
                    "targetCluster",
                    "funnelStage",
                    "priority",
                  ],
                },
              },
            },
            required: [
              "executiveOverview",
              "missingTopicClusters",
              "highIntentLandingPageGaps",
              "roadmap90Days",
            ],
          },
        },
      });

      const parsed = JSON.parse(response.text || "{}");
      res.json({
        ...parsed,
        primaryDomain: primarySite.domain,
        competitorDomains: competitors.map((c: any) => c.domain),
        generatedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      console.error("Error in /api/competitor-gap:", error?.message || error);
      res.status(500).json({ error: formatGeminiErrorMessage(error) });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
