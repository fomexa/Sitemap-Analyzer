import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import {
  categorizeUrls,
  discoverSitemaps,
  fetchSitemapsBatch,
  generateStrategicInsights,
  DiscoveredSitemap,
  SitemapUrlMeta,
  CategorizeProgress,
} from "./services/geminiService";
import {
  deleteAnalysisFromBacklog,
  loadAnalysisPayload,
  saveAnalysisToBacklog,
  SavedAnalysisRecord,
  SavedViewMode,
  subscribeToBacklog,
  updateAnalysisMeta,
} from "./services/backlogService";
import { auth, signInWithGoogle, signOutUser } from "./firebase";
import { generateStandaloneHtml } from "./utils/exportHtml";
import { generateXMindBlob } from "./utils/exportXmind";
import { groupTreeBySitemapType } from "./utils/sitemapGrouping";
import {
  classifyUrlFunnelAndIntent,
  formatCompactNumber,
  normalizeUrlKey,
} from "./utils/seoClassifier";
import {
  ClusterSummaryMetric,
  DiffStatus,
  FunnelStage,
  PriorityTag,
  SearchIntent,
  StrategicInsightsReport,
  TrafficDataset,
} from "./types/seo";
import { BilateralMindmap } from "./components/BilateralMindmap";
import { VerticalMindmap } from "./components/VerticalMindmap";
import { RightMindmap } from "./components/RightMindmap";
import { BestPracticesModal } from "./components/BestPracticesModal";
import { BacklogDrawer } from "./components/BacklogDrawer";
import { TrafficModal } from "./components/TrafficModal";
import { InsightsPanel, InsightsPageRow } from "./components/InsightsPanel";
import { ClusterEditorPanel } from "./components/ClusterEditorPanel";
import { CompareModal } from "./components/CompareModal";
import { SitemapDataTable, SitemapTableRow } from "./components/SitemapDataTable";
import ForceGraph2D from "react-force-graph-2d";
import ForceGraph3D from "react-force-graph-3d";
import html2canvas from "html2canvas";
import { Loader2, Search, AlertCircle, Map as MapIcon, LayoutTemplate, Copy, Check, Download, ChevronDown, ChevronUp, FileText, Globe, Upload, ExternalLink, X, Filter, BookOpen, Calendar, Clock, History, BookmarkPlus, BookmarkCheck, TrendingUp, Sparkles, SlidersHorizontal, GitCompare, Maximize2, Minimize2, Layers } from "lucide-react";
import { cn } from "./lib/utils";

type ViewMode =
  | "horizontal-mindmap"
  | "right-mindmap"
  | "vertical-mindmap"
  | "table"
  | "insights"
  | "editor"
  | "2d-tree"
  | "3d-tree";
type InputTab = "url" | "direct";
type TimeRangePreset = "all" | "7d" | "30d" | "3m" | "6m" | "12m" | "custom";
type TrafficFilterPreset =
  | "all"
  | "with-traffic"
  | "top-20"
  | "zero-traffic"
  | "growing"
  | "declining";

const ALL_FUNNEL_STAGES: FunnelStage[] = ["TOFU", "MOFU", "BOFU"];
const ALL_SEARCH_INTENTS: SearchIntent[] = [
  "Informational",
  "Commercial",
  "Transactional",
  "Navigational",
];
const ALL_PRIORITY_TAGS: PriorityTag[] = [
  "Must Build",
  "Refresh",
  "Merge",
  "Keep",
  "Prune",
];

function toSavedViewMode(mode: ViewMode): SavedViewMode {
  if (mode === "insights" || mode === "editor") return "horizontal-mindmap";
  return mode;
}

function isDirectSitemapUrl(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed) return false;
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(normalized);
    const pathLower = parsed.pathname.toLowerCase();
    return (
      pathLower.endsWith(".xml") ||
      pathLower.endsWith(".xml.gz") ||
      pathLower.endsWith(".txt") ||
      pathLower.includes("sitemap")
    );
  } catch {
    return false;
  }
}

function formatSitemapSource(item: DiscoveredSitemap): string {
  if (item.source === "sitemap-index" && item.parentIndex) {
    try {
      const parentPath = new URL(item.parentIndex).pathname;
      return `From ${parentPath}`;
    } catch {
      return "From sitemap index";
    }
  }
  switch (item.source) {
    case "default-path":
      return "Standard path";
    case "robots.txt":
      return "Found in robots.txt";
    case "google-search":
      return "Found via Google Search";
    default:
      return "Discovered";
  }
}

function formatTitleCase(slug: string): string {
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

const CORE_PAGE_SLUGS = new Set([
  "about",
  "about-us",
  "aboutus",
  "contact",
  "contact-us",
  "contactus",
  "booking",
  "book",
  "book-a-call",
  "book-call",
  "book-now",
  "faq",
  "faqs",
  "pricing",
  "plans",
  "demo",
  "get-started",
  "privacy",
  "privacy-policy",
  "terms",
  "terms-of-service",
  "terms-and-conditions",
]);

function inferUrlType(rawUrl: string, meta?: SitemapUrlMeta): string {
  const sourceSm = meta?.sourceSitemap?.toLowerCase() || "";
  let parsedSegments: string[] | null = null;
  try {
    const parsed = new URL(rawUrl);
    parsedSegments = parsed.pathname.split("/").filter(Boolean);
  } catch {
    parsedSegments = null;
  }

  // Homepage and classic single-segment core pages (when not explicitly from post/category/tag/product sitemap)
  const isNonPageSitemap =
    sourceSm.includes("post") ||
    sourceSm.includes("categor") ||
    sourceSm.includes("tag") ||
    sourceSm.includes("product") ||
    sourceSm.includes("author");

  if (!isNonPageSitemap && parsedSegments) {
    if (parsedSegments.length === 0) return "Core page";
    if (parsedSegments.length === 1 && CORE_PAGE_SLUGS.has(parsedSegments[0].toLowerCase())) {
      return "Core page";
    }
  }

  if (sourceSm) {
    const cleaned = sourceSm
      .replace(/\.xml(\.gz)?$/i, "")
      .replace(/[-_]?sitemap[-_]?\d*$/i, "")
      .replace(/^wp[-_]?sitemap[-_]?/i, "")
      .replace(/^sitemap[-_]?/i, "")
      .trim();
    if (cleaned && cleaned !== "index" && cleaned !== "main") {
      if (cleaned === "posts" || cleaned === "post") return "Post";
      if (cleaned === "pages" || cleaned === "page") return "Page";
      if (cleaned === "categories" || cleaned === "category") return "Category";
      if (cleaned === "tags" || cleaned === "tag") return "Tag";
      if (cleaned === "products" || cleaned === "product") return "Product";
      return formatTitleCase(cleaned);
    }
  }

  if (parsedSegments) {
    if (parsedSegments.length === 0) return "Core page";
    const first = parsedSegments[0].toLowerCase();
    if (first === "blog" || first === "posts" || first === "post" || first === "articles" || first === "news" || /^\d{4}$/.test(first)) {
      return parsedSegments.length === 1 ? "Page" : "Post";
    }
    if (first === "category" || first === "categories") return "Category";
    if (first === "tag" || first === "tags") return "Tag";
    if (first === "service" || first === "services") return "Service";
    if (first === "product" || first === "products" || first === "shop") return "Product";
    if (first === "use-case" || first === "use-cases") return "Use Case";
    if (first === "case-study" || first === "case-studies" || first === "case_studies") return "Case Studies";
    if (first === "ebook" || first === "ebooks") return "Ebook";
    if (first === "author" || first === "authors") return "Author";
    if (parsedSegments.length === 1) return "Page";
    return formatTitleCase(first);
  }
  return "Page";
}

function extractSitePrefix(rawInput: string, treeData: any, fallbackUrl?: string): string {
  const tryHost = (candidate: string): string | null => {
    const trimmed = candidate.trim();
    if (!trimmed) return null;
    try {
      const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const parsed = new URL(normalized);
      if (parsed.hostname && parsed.hostname.includes(".")) {
        return parsed.hostname.replace(/^www\./i, "").toLowerCase();
      }
    } catch {
      // ignore
    }
    return null;
  };

  const host =
    tryHost(rawInput) ||
    (fallbackUrl ? tryHost(fallbackUrl) : null) ||
    (treeData?.name
      ? String(treeData.name)
          .toLowerCase()
          .replace(/[^a-z0-9.-]+/g, "-")
          .replace(/^-+|-+$/g, "")
      : null);

  return host || "website";
}

function matchesTimeRange(
  lastmodStr: string | undefined,
  timeRange: TimeRangePreset,
  customStart: string,
  customEnd: string
): boolean {
  if (timeRange === "all") return true;
  if (!lastmodStr) return false;

  const parsedTime = Date.parse(lastmodStr);
  if (Number.isNaN(parsedTime)) return false;

  const now = new Date();
  if (timeRange === "7d") {
    return parsedTime >= now.getTime() - 7 * 24 * 60 * 60 * 1000;
  }
  if (timeRange === "30d") {
    return parsedTime >= now.getTime() - 30 * 24 * 60 * 60 * 1000;
  }
  if (timeRange === "3m") {
    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - 3);
    return parsedTime >= cutoff.getTime();
  }
  if (timeRange === "6m") {
    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - 6);
    return parsedTime >= cutoff.getTime();
  }
  if (timeRange === "12m") {
    const cutoff = new Date(now);
    cutoff.setFullYear(cutoff.getFullYear() - 1);
    return parsedTime >= cutoff.getTime();
  }
  if (timeRange === "custom") {
    if (customStart) {
      const startMs = new Date(`${customStart}T00:00:00`).getTime();
      if (!Number.isNaN(startMs) && parsedTime < startMs) return false;
    }
    if (customEnd) {
      const endMs = new Date(`${customEnd}T23:59:59.999`).getTime();
      if (!Number.isNaN(endMs) && parsedTime > endMs) return false;
    }
    return true;
  }

  return true;
}

const ETA_STORAGE_KEY = "sitemap_mindmap_eta_calibration_v1";

interface EtaCalibration {
  avgFirstTokenMs: number;
  avgMsPerUrl: number;
}

const DEFAULT_ETA_CALIBRATION: EtaCalibration = {
  avgFirstTokenMs: 35000,
  avgMsPerUrl: 650,
};

function loadEtaCalibration(): EtaCalibration {
  try {
    const raw = localStorage.getItem(ETA_STORAGE_KEY);
    if (!raw) return DEFAULT_ETA_CALIBRATION;
    const parsed = JSON.parse(raw);
    const avgFirstTokenMs = Number(parsed?.avgFirstTokenMs);
    const avgMsPerUrl = Number(parsed?.avgMsPerUrl);
    if (
      Number.isFinite(avgFirstTokenMs) &&
      avgFirstTokenMs >= 2000 &&
      avgFirstTokenMs <= 120000 &&
      Number.isFinite(avgMsPerUrl) &&
      avgMsPerUrl >= 150 &&
      avgMsPerUrl <= 4000
    ) {
      return { avgFirstTokenMs, avgMsPerUrl };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_ETA_CALIBRATION;
}

function saveEtaCalibration(cal: EtaCalibration) {
  try {
    localStorage.setItem(ETA_STORAGE_KEY, JSON.stringify(cal));
  } catch {
    // ignore storage errors
  }
}

function getChunkPlan(urlCount: number) {
  const safeCount = Math.max(1, urlCount);
  const chunkSize = safeCount > 50 && safeCount <= 100 ? Math.ceil(safeCount / 2) : 70;
  const chunks: number[] = [];
  let rem = safeCount;
  while (rem > 0) {
    const len = Math.min(chunkSize, rem);
    chunks.push(len);
    rem -= len;
  }
  return { chunkSize, chunks, concurrency: Math.min(2, chunks.length) };
}

function estimateCategorizeMs(urlCount: number, cal: EtaCalibration = loadEtaCalibration()): number {
  const { chunks, concurrency } = getChunkPlan(urlCount);
  let totalMs = 0;
  for (let i = 0; i < chunks.length; i += concurrency) {
    const waveChunks = chunks.slice(i, i + concurrency);
    const maxUrlsInWave = Math.max(...waveChunks);
    totalMs += cal.avgFirstTokenMs + maxUrlsInWave * cal.avgMsPerUrl;
  }
  return Math.max(8000, totalMs);
}

function estimateFetchBatchMs(sitemapCount: number): number {
  const count = Math.max(1, sitemapCount);
  return Math.max(1800, Math.ceil(count / 4) * 2000);
}

function estimateDirectContentUrlCount(rawText: string): number {
  const locMatches = rawText.match(/<loc>/gi);
  if (locMatches && locMatches.length > 0) return locMatches.length;
  const lineMatches = rawText
    .split(/\r?\n/)
    .filter((l) => /^https?:\/\/\S+/i.test(l.trim()));
  return Math.max(1, lineMatches.length);
}

function formatRemainingDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe >= 3600) {
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    return `${h}h ${m}m`;
  }
  if (safe >= 60) {
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${m}m ${s}s`;
  }
  return `${safe}s`;
}

interface AnalysisEtaState {
  remainingSeconds: number | null;
  elapsedSeconds: number;
  totalEstimatedSeconds: number | null;
  progressPercent: number;
  almostDone: boolean;
  waitingForStream: boolean;
  sitemapCount: number | null;
  processedUrls: number;
  totalUrls: number | null;
  currentChunk: number;
  totalChunks: number;
}

const AUTOSAVE_STORAGE_KEY = "sitemap_mindmap_autosave_v1";

function loadAutoSavePref(): boolean {
  try {
    const raw = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (raw === "false") return false;
  } catch {
    // ignore
  }
  return true;
}

function summarizeTreeCounts(tree: any): { urlCount: number; clusterCount: number; firstUrl?: string } {
  let urlCount = 0;
  let firstUrl: string | undefined;
  const walk = (node: any) => {
    if (!node || typeof node !== "object") return;
    if (node.url) {
      urlCount += 1;
      if (!firstUrl) firstUrl = String(node.url);
    }
    if (Array.isArray(node.children)) {
      node.children.forEach(walk);
    }
  };
  walk(tree);
  const clusterCount = Array.isArray(tree?.children) ? tree.children.length : 0;
  return { urlCount, clusterCount, firstUrl };
}

export default function App() {
  const [inputTab, setInputTab] = useState<InputTab>("url");
  const [url, setUrl] = useState("");
  const [directContent, setDirectContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discoveryCompleted, setDiscoveryCompleted] = useState(false);
  const [discoveredSitemaps, setDiscoveredSitemaps] = useState<DiscoveredSitemap[]>([]);
  const [selectedSitemapUrls, setSelectedSitemapUrls] = useState<string[]>([]);
  const [discoverySaw403, setDiscoverySaw403] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [treeData, setTreeData] = useState<any>(null);
  const [urlMetaMap, setUrlMetaMap] = useState<Record<string, SitemapUrlMeta>>({});
  const [step, setStep] = useState<string>("");
  const [viewMode, setViewMode] = useState<ViewMode>("horizontal-mindmap");
  const [copied, setCopied] = useState(false);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [bestPracticesOpen, setBestPracticesOpen] = useState(false);
  const [timeRange, setTimeRange] = useState<TimeRangePreset>("all");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [selectedUrlTypes, setSelectedUrlTypes] = useState<string[]>([]);
  const [trafficFilter, setTrafficFilter] = useState<TrafficFilterPreset>("all");
  const [selectedFunnelStages, setSelectedFunnelStages] = useState<FunnelStage[]>([]);
  const [selectedSearchIntents, setSelectedSearchIntents] = useState<SearchIntent[]>([]);
  const [selectedPriorityTags, setSelectedPriorityTags] = useState<PriorityTag[]>([]);
  const [isInputScrolledOut, setIsInputScrolledOut] = useState(false);
  const [isExportScrolledOut, setIsExportScrolledOut] = useState(false);
  const [isInputMinimized, setIsInputMinimized] = useState(false);
  const [selectorDrawerOpen, setSelectorDrawerOpen] = useState(false);
  const [isCanvasFullscreen, setIsCanvasFullscreen] = useState(false);
  const [groupBySitemapType, setGroupBySitemapType] = useState(true);

  // SEO Intelligence: Organic Traffic Overlay, AI Playbook, Diff & Competitor Gap
  const [trafficDataset, setTrafficDataset] = useState<TrafficDataset | null>(null);
  const [trafficModalOpen, setTrafficModalOpen] = useState(false);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [insightsReport, setInsightsReport] = useState<StrategicInsightsReport | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);
  const [diffOverlayMap, setDiffOverlayMap] = useState<Record<string, DiffStatus> | null>(null);
  const [diffOverlayLabel, setDiffOverlayLabel] = useState<string>("");

  const [analysisEta, setAnalysisEta] = useState<AnalysisEtaState>({
    remainingSeconds: null,
    elapsedSeconds: 0,
    totalEstimatedSeconds: null,
    progressPercent: 0,
    almostDone: false,
    waitingForStream: false,
    sitemapCount: null,
    processedUrls: 0,
    totalUrls: null,
    currentChunk: 0,
    totalChunks: 0,
  });

  // Firebase Auth & Back Log state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [backlogOpen, setBacklogOpen] = useState(false);
  const [backlogItems, setBacklogItems] = useState<SavedAnalysisRecord[]>([]);
  const [backlogLoading, setBacklogLoading] = useState(false);
  const [backlogError, setBacklogError] = useState<string | null>(null);
  const [activeAnalysisId, setActiveAnalysisId] = useState<string | null>(null);
  const [openingAnalysisId, setOpeningAnalysisId] = useState<string | null>(null);
  const [savingToBacklog, setSavingToBacklog] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(() => loadAutoSavePref());
  const activeSitemapsRef = useRef<string[]>([]);
  const autoSaveRef = useRef<boolean>(autoSaveEnabled);
  useEffect(() => {
    autoSaveRef.current = autoSaveEnabled;
  }, [autoSaveEnabled]);

  const headerRef = useRef<HTMLElement>(null);
  const inputSectionRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fg2dRef = useRef<any>(null);
  const fg3dRef = useRef<any>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 500 });

  const etaRuntimeRef = useRef({
    startTime: 0,
    targetEndTime: 0,
    totalEstimatedMs: 0,
    aiStartTime: 0,
    streamingStartTime: 0,
    expectedFirstTokenTime: 0,
    avgFirstTokenMs: DEFAULT_ETA_CALIBRATION.avgFirstTokenMs,
    avgMsPerUrl: DEFAULT_ETA_CALIBRATION.avgMsPerUrl,
    concurrency: 1,
    completedChunks: 0,
    currentChunk: 0,
    totalChunks: 0,
    processedUrls: 0,
    totalUrls: 0,
    sitemapCount: 0,
  });

  useEffect(() => {
    if (!loading) return;

    const updateEtaDisplay = () => {
      const rt = etaRuntimeRef.current;
      if (!rt.startTime || !rt.targetEndTime) return;

      const now = Date.now();
      const elapsedSeconds = Math.max(0, Math.floor((now - rt.startTime) / 1000));
      const inAiPhase = rt.aiStartTime > 0;
      const isWaitingForStream = inAiPhase && rt.streamingStartTime === 0 && rt.processedUrls === 0;
      const allUrlsMapped = rt.totalUrls > 0 && rt.processedUrls >= rt.totalUrls && rt.completedChunks >= rt.totalChunks;

      // If AI is still thinking before first token beyond expected TTFT, re-project dynamically instead of sticking at 95%
      if (isWaitingForStream && rt.expectedFirstTokenTime > 0 && now > rt.expectedFirstTokenTime - 2000) {
        const remainingWaveGenMs =
          Math.ceil(Math.max(1, rt.totalUrls) / Math.max(1, rt.concurrency)) * rt.avgMsPerUrl;
        rt.expectedFirstTokenTime = now + 5000;
        rt.targetEndTime = now + 5000 + remainingWaveGenMs;
        rt.totalEstimatedMs = (now - rt.startTime) + 5000 + remainingWaveGenMs;
      }

      // If streaming tokens but slightly behind projected clock, gently re-anchor using live URL rate instead of jumping to 0s
      if (!allUrlsMapped && inAiPhase && !isWaitingForStream && rt.targetEndTime - now < 2500) {
        const remUrls = Math.max(1, rt.totalUrls - rt.processedUrls);
        const liveElapsedGen = Math.max(1000, now - rt.streamingStartTime);
        const liveMsPerUrl =
          rt.processedUrls >= 2
            ? Math.min(4000, Math.max(180, liveElapsedGen / rt.processedUrls))
            : rt.avgMsPerUrl / Math.max(1, rt.concurrency);
        const remEstMs = Math.max(4000, remUrls * liveMsPerUrl);
        rt.targetEndTime = now + remEstMs;
        rt.totalEstimatedMs = (now - rt.startTime) + remEstMs;
      }

      const remainingMs = Math.max(0, rt.targetEndTime - now);
      const totalMs = Math.max(rt.totalEstimatedMs, 5000);

      let progressPercent = 5;
      if (allUrlsMapped) {
        progressPercent = 98;
      } else if (!inAiPhase) {
        const fetchPct = Math.min(10, Math.max(4, Math.round(((now - rt.startTime) / 4000) * 8)));
        progressPercent = fetchPct;
      } else if (isWaitingForStream) {
        const waitDenom = Math.max(8000, rt.avgFirstTokenMs);
        const waitRatio = Math.min(1, Math.max(0, (now - rt.aiStartTime) / waitDenom));
        progressPercent = Math.round(10 + waitRatio * 14); // 10% -> 24% during initial AI thinking
      } else {
        const urlRatio = rt.totalUrls > 0 ? Math.min(1, rt.processedUrls / rt.totalUrls) : 0;
        progressPercent = Math.round(25 + urlRatio * 71); // 25% -> 96% cleanly tracking mapped URLs
      }

      const almostDone = allUrlsMapped;
      const remainingSeconds = almostDone ? 0 : Math.max(1, Math.ceil(remainingMs / 1000));

      setAnalysisEta((prev) => ({
        ...prev,
        remainingSeconds,
        elapsedSeconds,
        totalEstimatedSeconds: Math.max(1, Math.round(totalMs / 1000)),
        progressPercent,
        almostDone,
        waitingForStream: isWaitingForStream,
        sitemapCount: rt.sitemapCount > 0 ? rt.sitemapCount : prev.sitemapCount,
        processedUrls: rt.processedUrls,
        totalUrls: rt.totalUrls > 0 ? rt.totalUrls : prev.totalUrls,
        currentChunk: rt.currentChunk,
        totalChunks: rt.totalChunks,
      }));
    };

    updateEtaDisplay();
    const intervalId = window.setInterval(updateEtaDisplay, 500);
    return () => window.clearInterval(intervalId);
  }, [loading]);

  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextW = Math.round(entry.contentRect.width);
        const nextH = Math.round(entry.contentRect.height);
        setDimensions((prev) =>
          prev.width === nextW && prev.height === nextH
            ? prev
            : { width: nextW, height: nextH }
        );
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [viewMode, treeData, isInputMinimized, isCanvasFullscreen]);

  useEffect(() => {
    if (!treeData && isCanvasFullscreen) {
      setIsCanvasFullscreen(false);
    }
  }, [treeData, isCanvasFullscreen]);

  useEffect(() => {
    if (!isCanvasFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isCanvasFullscreen]);

  useEffect(() => {
    const checkScrollPosition = () => {
      const headerHeight = headerRef.current?.getBoundingClientRect().height || 72;
      if (inputSectionRef.current) {
        const rect = inputSectionRef.current.getBoundingClientRect();
        const scrolledOut = rect.bottom <= headerHeight + 16;
        setIsInputScrolledOut(scrolledOut);
        if (!scrolledOut && !isInputMinimized) {
          setSelectorDrawerOpen(false);
        }
      }
      if (containerRef.current) {
        const canvasRect = containerRef.current.getBoundingClientRect();
        setIsExportScrolledOut(canvasRect.top <= headerHeight + 8);
      }
    };

    checkScrollPosition();
    window.addEventListener("scroll", checkScrollPosition, { passive: true });
    window.addEventListener("resize", checkScrollPosition, { passive: true });
    return () => {
      window.removeEventListener("scroll", checkScrollPosition);
      window.removeEventListener("resize", checkScrollPosition);
    };
  }, [treeData, discoveredSitemaps.length, isInputMinimized]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setBacklogItems([]);
        setBacklogLoading(false);
        setBacklogError(null);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    if (!user.emailVerified) {
      setBacklogError("Please sign in with a verified Google account to sync your Back Log.");
      return;
    }

    setBacklogLoading(true);
    setBacklogError(null);
    const unsubscribe = subscribeToBacklog(
      user.uid,
      (items) => {
        setBacklogItems(items);
        setBacklogLoading(false);
      },
      (err) => {
        setBacklogLoading(false);
        setBacklogError(
          err.message.includes("Quota exceeded")
            ? "Firestore daily free quota exceeded. Quota resets tomorrow."
            : "Could not load Back Log right now. Please try again."
        );
      }
    );
    return () => unsubscribe();
  }, [authReady, user]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const anyOverlayOpen =
          selectorDrawerOpen ||
          filterMenuOpen ||
          downloadMenuOpen ||
          bestPracticesOpen ||
          backlogOpen ||
          trafficModalOpen ||
          compareModalOpen;
        if (anyOverlayOpen) {
          setSelectorDrawerOpen(false);
          setFilterMenuOpen(false);
          setDownloadMenuOpen(false);
          setBestPracticesOpen(false);
          setBacklogOpen(false);
          setTrafficModalOpen(false);
          setCompareModalOpen(false);
        } else if (isCanvasFullscreen) {
          setIsCanvasFullscreen(false);
        }
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-filter-dropdown]")) {
        setFilterMenuOpen(false);
      }
      if (!target?.closest("[data-export-dropdown]")) {
        setDownloadMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handleClickOutside);
    };
  }, [
    selectorDrawerOpen,
    filterMenuOpen,
    downloadMenuOpen,
    bestPracticesOpen,
    backlogOpen,
    trafficModalOpen,
    compareModalOpen,
    isCanvasFullscreen,
  ]);

  const isDirectXmlInput = useMemo(() => isDirectSitemapUrl(url), [url]);

  const initEtaSession = useCallback((sitemapCount: number, estimatedUrls: number, includesFetch: boolean) => {
    const now = Date.now();
    const cal = loadEtaCalibration();
    const plan = getChunkPlan(estimatedUrls);
    const fetchMs = includesFetch ? estimateFetchBatchMs(sitemapCount) : 0;
    const aiMs = estimateCategorizeMs(estimatedUrls, cal);
    const totalMs = fetchMs + aiMs;

    etaRuntimeRef.current = {
      startTime: now,
      targetEndTime: now + totalMs,
      totalEstimatedMs: totalMs,
      aiStartTime: includesFetch ? 0 : now,
      streamingStartTime: 0,
      expectedFirstTokenTime: includesFetch ? 0 : now + cal.avgFirstTokenMs,
      avgFirstTokenMs: cal.avgFirstTokenMs,
      avgMsPerUrl: cal.avgMsPerUrl,
      concurrency: plan.concurrency,
      completedChunks: 0,
      currentChunk: 0,
      totalChunks: plan.chunks.length,
      processedUrls: 0,
      totalUrls: estimatedUrls,
      sitemapCount,
    };

    setAnalysisEta({
      remainingSeconds: Math.ceil(totalMs / 1000),
      elapsedSeconds: 0,
      totalEstimatedSeconds: Math.max(1, Math.round(totalMs / 1000)),
      progressPercent: 5,
      almostDone: false,
      waitingForStream: !includesFetch,
      sitemapCount: sitemapCount > 0 ? sitemapCount : null,
      processedUrls: 0,
      totalUrls: estimatedUrls > 0 ? estimatedUrls : null,
      currentChunk: 0,
      totalChunks: plan.chunks.length,
    });
  }, []);

  const resetEtaSession = useCallback(() => {
    etaRuntimeRef.current = {
      startTime: 0,
      targetEndTime: 0,
      totalEstimatedMs: 0,
      aiStartTime: 0,
      streamingStartTime: 0,
      expectedFirstTokenTime: 0,
      avgFirstTokenMs: DEFAULT_ETA_CALIBRATION.avgFirstTokenMs,
      avgMsPerUrl: DEFAULT_ETA_CALIBRATION.avgMsPerUrl,
      concurrency: 1,
      completedChunks: 0,
      currentChunk: 0,
      totalChunks: 0,
      processedUrls: 0,
      totalUrls: 0,
      sitemapCount: 0,
    };
    setAnalysisEta({
      remainingSeconds: null,
      elapsedSeconds: 0,
      totalEstimatedSeconds: null,
      progressPercent: 0,
      almostDone: false,
      waitingForStream: false,
      sitemapCount: null,
      processedUrls: 0,
      totalUrls: null,
      currentChunk: 0,
      totalChunks: 0,
    });
  }, []);

  const flashSaveFeedback = useCallback((text: string) => {
    setSaveFeedback(text);
    window.setTimeout(() => {
      setSaveFeedback((curr) => (curr === text ? null : curr));
    }, 3000);
  }, []);

  const handleToggleAutoSave = useCallback((next: boolean) => {
    setAutoSaveEnabled(next);
    try {
      localStorage.setItem(AUTOSAVE_STORAGE_KEY, String(next));
    } catch {
      // ignore
    }
  }, []);

  const persistSnapshotToBacklog = useCallback(
    async (
      targetTree: any,
      targetMeta: Record<string, SitemapUrlMeta>,
      sourceInputStr: string,
      sitemapList: string[],
      preferredMode: ViewMode
    ) => {
      if (!targetTree || !auth.currentUser?.emailVerified) return null;
      setSavingToBacklog(true);
      setBacklogError(null);
      try {
        const { urlCount, clusterCount, firstUrl } = summarizeTreeCounts(targetTree);
        const domain = extractSitePrefix(sourceInputStr, targetTree, firstUrl);
        const id = await saveAnalysisToBacklog({
          domain,
          sourceInput: sourceInputStr || domain,
          sitemapUrls: sitemapList,
          urlCount,
          clusterCount,
          viewMode: toSavedViewMode(preferredMode),
          treeData: targetTree,
          urlMetaMap: targetMeta,
        });
        setActiveAnalysisId(id);
        flashSaveFeedback("Saved to Back Log");
        return id;
      } catch (err: any) {
        const msg = err?.message || "Could not save analysis to Back Log.";
        setBacklogError(
          msg.includes("Quota exceeded")
            ? "Firestore daily free quota exceeded. Quota resets tomorrow."
            : msg.startsWith("{")
            ? "Permission error while saving to Back Log. Please sign in again."
            : msg
        );
        return null;
      } finally {
        setSavingToBacklog(false);
      }
    },
    [flashSaveFeedback]
  );

  const handleSignIn = useCallback(async () => {
    setAuthBusy(true);
    setBacklogError(null);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      if (err?.code !== "auth/popup-closed-by-user") {
        setBacklogError(err?.message || "Google sign-in failed. Please try again.");
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
      setActiveAnalysisId(null);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSaveCurrentToBacklog = useCallback(async () => {
    if (!treeData || savingToBacklog) return;
    if (!auth.currentUser) {
      setAuthBusy(true);
      setBacklogError(null);
      try {
        const cred = await signInWithGoogle();
        if (!cred.user?.emailVerified) {
          setBacklogOpen(true);
          return;
        }
      } catch (err: any) {
        if (err?.code !== "auth/popup-closed-by-user") {
          setBacklogError(err?.message || "Google sign-in failed.");
          setBacklogOpen(true);
        }
        return;
      } finally {
        setAuthBusy(false);
      }
    }
    await persistSnapshotToBacklog(
      treeData,
      urlMetaMap,
      url,
      activeSitemapsRef.current,
      viewMode
    );
  }, [treeData, savingToBacklog, persistSnapshotToBacklog, urlMetaMap, url, viewMode]);

  const handleOpenSavedAnalysis = useCallback(async (item: SavedAnalysisRecord) => {
    setOpeningAnalysisId(item.id);
    setBacklogError(null);
    setError(null);
    try {
      const payload = await loadAnalysisPayload(item.id);
      setTreeData(payload.treeData);
      setUrlMetaMap(payload.urlMetaMap);
      setUrl(item.sourceInput || item.domain);
      setViewMode(item.viewMode);
      setTimeRange("all");
      setCustomStartDate("");
      setCustomEndDate("");
      setSelectedUrlTypes([]);
      setTrafficFilter("all");
      setSelectedFunnelStages([]);
      setSelectedSearchIntents([]);
      setSelectedPriorityTags([]);
      setTrafficDataset(null);
      setInsightsReport(null);
      setInsightsError(null);
      setDiffOverlayMap(null);
      setDiffOverlayLabel("");
      activeSitemapsRef.current = item.sitemapUrls || [];
      setActiveAnalysisId(item.id);
      setBacklogOpen(false);
      setSelectorDrawerOpen(false);
    } catch (err: any) {
      setBacklogError(
        err?.message?.startsWith("{")
          ? "Could not open this saved analysis due to permissions."
          : err?.message || "Failed to load saved analysis."
      );
    } finally {
      setOpeningAnalysisId(null);
    }
  }, []);

  const handleUpdateSavedMeta = useCallback(async (id: string, title: string, note: string) => {
    setBacklogError(null);
    try {
      await updateAnalysisMeta(id, { title, note });
    } catch (err: any) {
      setBacklogError(err?.message?.startsWith("{") ? "Permission denied while updating." : err?.message || "Update failed.");
    }
  }, []);

  const handleDeleteSavedAnalysis = useCallback(async (id: string) => {
    setBacklogError(null);
    try {
      await deleteAnalysisFromBacklog(id);
      setActiveAnalysisId((curr) => (curr === id ? null : curr));
    } catch (err: any) {
      setBacklogError(err?.message?.startsWith("{") ? "Permission denied while deleting." : err?.message || "Delete failed.");
    }
  }, []);

  const processUrls = async (
    urlsToProcess: string[],
    meta?: Record<string, SitemapUrlMeta>,
    sourceSitemaps: string[] = [],
    sourceInputOverride?: string
  ) => {
    if (!urlsToProcess || urlsToProcess.length === 0) {
      throw new Error("No valid URLs found to process");
    }

    const now = Date.now();
    const cal = loadEtaCalibration();
    const exactUrlCount = urlsToProcess.length;
    const plan = getChunkPlan(exactUrlCount);
    const exactTotalChunks = plan.chunks.length;
    const aiEstMs = estimateCategorizeMs(exactUrlCount, cal);

    const rt = etaRuntimeRef.current;
    rt.aiStartTime = now;
    rt.streamingStartTime = 0;
    rt.expectedFirstTokenTime = now + cal.avgFirstTokenMs;
    rt.avgFirstTokenMs = cal.avgFirstTokenMs;
    rt.avgMsPerUrl = cal.avgMsPerUrl;
    rt.concurrency = plan.concurrency;
    rt.totalUrls = exactUrlCount;
    rt.totalChunks = exactTotalChunks;
    rt.completedChunks = 0;
    rt.currentChunk = 1;
    rt.processedUrls = 0;
    rt.targetEndTime = now + aiEstMs;
    rt.totalEstimatedMs = Math.max(rt.startTime ? (now - rt.startTime) + aiEstMs : aiEstMs, aiEstMs);

    setAnalysisEta((prev) => ({
      ...prev,
      totalUrls: exactUrlCount,
      processedUrls: 0,
      currentChunk: 1,
      totalChunks: exactTotalChunks,
      waitingForStream: true,
      remainingSeconds: Math.ceil(aiEstMs / 1000),
      totalEstimatedSeconds: Math.max(1, Math.round(rt.totalEstimatedMs / 1000)),
      almostDone: false,
    }));

    setStep(`Categorizing ${exactUrlCount} URLs with AI (${exactTotalChunks > 1 ? `${exactTotalChunks} parallel batches` : "preparing AI stream"})...`);
    const categorizedData = await categorizeUrls(urlsToProcess, (progress: CategorizeProgress) => {
      const currentRt = etaRuntimeRef.current;
      const eventNow = Date.now();

      if (progress.avgFirstTokenMs && progress.avgMsPerUrl) {
        currentRt.avgFirstTokenMs = progress.avgFirstTokenMs;
        currentRt.avgMsPerUrl = progress.avgMsPerUrl;
        saveEtaCalibration({
          avgFirstTokenMs: progress.avgFirstTokenMs,
          avgMsPerUrl: progress.avgMsPerUrl,
        });
      }
      if (progress.concurrency) {
        currentRt.concurrency = progress.concurrency;
      }

      currentRt.currentChunk = progress.current;
      currentRt.totalChunks = progress.total;
      currentRt.completedChunks = progress.completed;
      currentRt.processedUrls = progress.processedUrls;
      currentRt.totalUrls = progress.totalUrls;

      if (progress.phase === "estimate") {
        const calFromServer: EtaCalibration = {
          avgFirstTokenMs: progress.avgFirstTokenMs || currentRt.avgFirstTokenMs,
          avgMsPerUrl: progress.avgMsPerUrl || currentRt.avgMsPerUrl,
        };
        const refinedAiMs = estimateCategorizeMs(progress.totalUrls, calFromServer);
        currentRt.expectedFirstTokenTime = eventNow + calFromServer.avgFirstTokenMs;
        currentRt.targetEndTime = eventNow + refinedAiMs;
        currentRt.totalEstimatedMs = (eventNow - currentRt.startTime) + refinedAiMs;
      } else if (progress.phase === "chunk-wait") {
        if (currentRt.processedUrls === 0 && currentRt.streamingStartTime === 0) {
          setStep(`Waiting for AI model response (${progress.totalUrls} URLs)...`);
        }
      } else if (progress.phase === "chunk-stream") {
        if (currentRt.streamingStartTime === 0) {
          currentRt.streamingStartTime = eventNow;
        }
        setStep(
          `Categorizing ${progress.totalUrls} URLs with AI (${progress.processedUrls} of ${progress.totalUrls} URLs mapped)...`
        );

        const remainingUrls = Math.max(0, progress.totalUrls - progress.processedUrls);
        if (remainingUrls === 0) {
          currentRt.targetEndTime = eventNow + 1500;
        } else if (progress.processedUrls >= 3) {
          const streamElapsedMs = Math.max(500, eventNow - currentRt.streamingStartTime);
          const liveWallMsPerUrl = streamElapsedMs / progress.processedUrls;
          const baselineWallMsPerUrl = currentRt.avgMsPerUrl / Math.max(1, currentRt.concurrency);
          const blendedMsPerUrl = liveWallMsPerUrl * 0.7 + baselineWallMsPerUrl * 0.3;

          const extraWaveWait =
            progress.total > currentRt.concurrency &&
            progress.completed < progress.total - currentRt.concurrency
              ? currentRt.avgFirstTokenMs * 0.65
              : 0;

          const remMs = Math.max(2500, remainingUrls * blendedMsPerUrl + extraWaveWait);
          currentRt.targetEndTime = eventNow + remMs;
          currentRt.totalEstimatedMs = (eventNow - currentRt.startTime) + remMs;
        }
      } else if (progress.phase === "chunk-done") {
        const remainingUrls = Math.max(0, progress.totalUrls - progress.processedUrls);
        if (remainingUrls === 0 && progress.completed >= progress.total) {
          currentRt.targetEndTime = eventNow + 1000;
          setStep(`Finalizing mindmap for ${progress.totalUrls} URLs...`);
        } else if (remainingUrls > 0) {
          const elapsedAiMs = Math.max(1000, eventNow - currentRt.aiStartTime);
          const measuredMsPerUrl = elapsedAiMs / Math.max(1, progress.processedUrls);
          const actualScaledRemainingMs = measuredMsPerUrl * remainingUrls;
          const baselineRemainingMs = estimateCategorizeMs(remainingUrls, {
            avgFirstTokenMs: currentRt.avgFirstTokenMs,
            avgMsPerUrl: currentRt.avgMsPerUrl,
          });
          const blendedRemainingMs = Math.max(
            3000,
            actualScaledRemainingMs * 0.6 + baselineRemainingMs * 0.4
          );
          currentRt.targetEndTime = eventNow + blendedRemainingMs;
          currentRt.totalEstimatedMs = (eventNow - currentRt.startTime) + blendedRemainingMs;
        }
      }
    });

    const nextMeta = meta || {};
    activeSitemapsRef.current = sourceSitemaps;
    setUrlMetaMap(nextMeta);
    setTimeRange("all");
    setCustomStartDate("");
    setCustomEndDate("");
    setSelectedUrlTypes([]);
    setTrafficFilter("all");
    setSelectedFunnelStages([]);
    setSelectedSearchIntents([]);
    setSelectedPriorityTags([]);
    setTrafficDataset(null);
    setInsightsReport(null);
    setInsightsError(null);
    setDiffOverlayMap(null);
    setDiffOverlayLabel("");
    setActiveAnalysisId(null);
    setTreeData(categorizedData);
    setStep("");
    setSelectorDrawerOpen(false);

    if (auth.currentUser?.emailVerified && autoSaveRef.current) {
      void persistSnapshotToBacklog(
        categorizedData,
        nextMeta,
        sourceInputOverride ?? url,
        sourceSitemaps,
        viewMode
      );
    }
  };

  const handleFetchAndCategorize = async () => {
    const trimmedInput = url.trim();
    if (!trimmedInput) {
      setError("Please enter a website domain or sitemap URL");
      return;
    }

    // If user entered a bare domain (not an explicit .xml sitemap URL), run multi-stage discovery
    if (!isDirectSitemapUrl(trimmedInput)) {
      setDiscovering(true);
      setDiscoveryCompleted(false);
      setDiscoveredSitemaps([]);
      setSelectedSitemapUrls([]);
      setDiscoverySaw403(false);
      setError(null);

      try {
        setStep("Scanning domain for sitemaps...");
        const result = await discoverSitemaps(
          trimmedInput,
          (stageText) => setStep(stageText),
          (newSitemap) => {
            setDiscoveredSitemaps((prev) =>
              prev.some((s) => s.url === newSitemap.url) ? prev : [...prev, newSitemap]
            );
          }
        );

        setDiscoveredSitemaps(result.sitemaps);
        setDiscoverySaw403(result.saw403);
        setDiscoveryCompleted(true);
        setStep("");

        const readySitemaps = result.sitemaps.filter((s) => s.status === "ready");
        if (readySitemaps.length === 1) {
          setSelectedSitemapUrls([readySitemaps[0].url]);
        }
      } catch (err: any) {
        setError(err.message || "Failed to scan domain for sitemaps");
        setStep("");
      } finally {
        setDiscovering(false);
      }
      return;
    }

    // Explicit XML sitemap URL: generate mindmap directly
    setLoading(true);
    setError(null);
    setTreeData(null);
    setDiscoveredSitemaps([]);
    setDiscoveryCompleted(false);
    initEtaSession(1, 30, true);

    try {
      setStep("Fetching sitemap...");
      const normalizedUrl = /^https?:\/\//i.test(trimmedInput) ? trimmedInput : `https://${trimmedInput}`;
      const response = await fetch("/api/fetch-sitemap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: normalizedUrl }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch sitemap");
      }

      let urlsToProcess = data.urls;
      if (data.type === "sitemapindex") {
        urlsToProcess = data.urls;
      }

      await processUrls(urlsToProcess, data.urlMeta, [normalizedUrl], trimmedInput);
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred");
      setStep("");
    } finally {
      setLoading(false);
      resetEtaSession();
    }
  };

  const handleToggleSitemapSelection = (sitemapUrl: string) => {
    setSelectedSitemapUrls((prev) =>
      prev.includes(sitemapUrl)
        ? prev.filter((u) => u !== sitemapUrl)
        : [...prev, sitemapUrl]
    );
  };

  const readyDiscoveredSitemaps = useMemo(
    () => discoveredSitemaps.filter((s) => s.status === "ready"),
    [discoveredSitemaps]
  );

  const selectedTotalUrlCount = useMemo(() => {
    return discoveredSitemaps
      .filter((s) => selectedSitemapUrls.includes(s.url))
      .reduce((acc, s) => acc + (s.urlCount || 0), 0);
  }, [discoveredSitemaps, selectedSitemapUrls]);

  const handleSelectAllSitemaps = () => {
    setSelectedSitemapUrls(readyDiscoveredSitemaps.map((s) => s.url));
  };

  const handleClearSelectedSitemaps = () => {
    setSelectedSitemapUrls([]);
  };

  const handleGenerateFromSelected = async () => {
    if (selectedSitemapUrls.length === 0) {
      setError("Please select at least one sitemap to analyze");
      return;
    }

    setLoading(true);
    setError(null);
    setTreeData(null);
    const estUrls = selectedTotalUrlCount > 0 ? selectedTotalUrlCount : selectedSitemapUrls.length * 25;
    initEtaSession(selectedSitemapUrls.length, estUrls, true);

    try {
      setStep(
        selectedSitemapUrls.length === 1
          ? "Fetching selected sitemap..."
          : `Fetching ${selectedSitemapUrls.length} selected sitemaps...`
      );
      const batch = await fetchSitemapsBatch(selectedSitemapUrls);
      await processUrls(batch.urls, batch.urlMeta, [...selectedSitemapUrls], url);
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred");
      setStep("");
    } finally {
      setLoading(false);
      resetEtaSession();
    }
  };

  const handleDirectParseAndCategorize = async () => {
    if (!directContent.trim()) {
      setError("Please paste XML content or URLs, or upload a sitemap file");
      return;
    }

    setLoading(true);
    setError(null);
    setTreeData(null);
    const estDirectUrls = estimateDirectContentUrlCount(directContent);
    initEtaSession(0, estDirectUrls, false);

    try {
      setStep("Parsing XML / URL content...");
      const response = await fetch("/api/parse-sitemap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: directContent }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to parse sitemap content");
      }

      await processUrls(data.urls, data.urlMeta, [], url);
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred");
      setStep("");
    } finally {
      setLoading(false);
      resetEtaSession();
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        setDirectContent(content);
        setInputTab("direct");
      }
    };
    reader.readAsText(file);
  };

  const sitemapUrlKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!treeData) return keys;
    const walk = (node: any) => {
      if (node?.url) {
        const norm = normalizeUrlKey(node.url);
        if (norm) keys.add(norm);
      }
      if (Array.isArray(node?.children)) {
        node.children.forEach(walk);
      }
    };
    walk(treeData);
    return keys;
  }, [treeData]);

  // Enrich every URL node with Funnel Stage, Search Intent, Organic Traffic & Diff Status,
  // and roll up traffic + keyword totals onto parent topic clusters
  const enrichedTreeData = useMemo(() => {
    if (!treeData) return null;

    const enrichNode = (node: any, clusterName = ""): any => {
      const next: any = { ...node };
      if (next.url) {
        const norm = normalizeUrlKey(next.url);
        const t = trafficDataset?.byNormalizedUrl[norm];
        if (t) {
          next.traffic = t.traffic;
          if (t.keywords !== undefined) next.keywords = t.keywords;
          if (t.trafficValue !== undefined) next.trafficValue = t.trafficValue;
          if (t.topKeyword) next.topKeyword = t.topKeyword;
          if (t.position !== undefined) next.position = t.position;
          if (t.referringDomains !== undefined) next.referringDomains = t.referringDomains;
          if (t.impressions !== undefined) next.impressions = t.impressions;
          if (t.previousTraffic !== undefined) next.previousTraffic = t.previousTraffic;
          if (t.trafficDelta !== undefined) next.trafficDelta = t.trafficDelta;
          if (t.trafficDeltaPct !== undefined) next.trafficDeltaPct = t.trafficDeltaPct;
        } else if (trafficDataset) {
          next.traffic = 0;
        }

        const meta = urlMetaMap[next.url];
        const { funnelStage, searchIntent } = classifyUrlFunnelAndIntent({
          url: next.url,
          title: next.name || "",
          urlType: next.customUrlType || inferUrlType(next.url, meta),
          clusterName,
          topKeyword: next.topKeyword,
        });
        next.funnelStage = funnelStage;
        next.searchIntent = searchIntent;

        if (diffOverlayMap && diffOverlayMap[norm]) {
          next.diffStatus = diffOverlayMap[norm];
        }
      }

      if (Array.isArray(node.children) && node.children.length > 0) {
        const nextCluster = clusterName || (node === treeData ? "" : node.name || "");
        next.children = node.children.map((c: any) => enrichNode(c, nextCluster));

        if (trafficDataset) {
          let sumTraffic = typeof next.traffic === "number" ? next.traffic : 0;
          let sumKeywords = typeof next.keywords === "number" ? next.keywords : 0;
          let sumPrev = typeof next.previousTraffic === "number" ? next.previousTraffic : 0;
          let hasPrev = typeof next.previousTraffic === "number";

          for (const child of next.children) {
            sumTraffic += typeof child.traffic === "number" ? child.traffic : 0;
            sumKeywords += typeof child.keywords === "number" ? child.keywords : 0;
            if (typeof child.previousTraffic === "number") {
              sumPrev += child.previousTraffic;
              hasPrev = true;
            }
          }

          next.traffic = sumTraffic;
          next.keywords = sumKeywords;
          if (hasPrev) {
            next.previousTraffic = sumPrev;
            next.trafficDelta = sumTraffic - sumPrev;
            next.trafficDeltaPct =
              sumPrev > 0
                ? Math.round(((sumTraffic - sumPrev) / sumPrev) * 100)
                : sumTraffic > 0
                ? 100
                : 0;
          }
        }
      }

      return next;
    };

    return enrichNode(treeData);
  }, [treeData, urlMetaMap, trafficDataset, diffOverlayMap]);

  const topTrafficThreshold = useMemo(() => {
    if (!enrichedTreeData || !trafficDataset) return 0;
    const values: number[] = [];
    const walk = (n: any) => {
      if (n.url && typeof n.traffic === "number" && n.traffic > 0) {
        values.push(n.traffic);
      }
      if (Array.isArray(n.children)) n.children.forEach(walk);
    };
    walk(enrichedTreeData);
    if (values.length === 0) return 0;
    values.sort((a, b) => b - a);
    const cutoffIdx = Math.max(0, Math.ceil(values.length * 0.2) - 1);
    return values[cutoffIdx] || 0;
  }, [enrichedTreeData, trafficDataset]);

  // Compute dynamic URL types and <lastmod> statistics from analyzed tree
  const urlAnalysisStats = useMemo(() => {
    if (!treeData) {
      return {
        totalUrls: 0,
        datedUrls: 0,
        typeCounts: [] as Array<{ type: string; count: number }>,
        firstUrl: undefined as string | undefined,
      };
    }
    let totalUrls = 0;
    let datedUrls = 0;
    let firstUrl: string | undefined;
    const countsMap = new Map<string, number>();

    const walk = (node: any) => {
      if (node.url) {
        totalUrls++;
        if (!firstUrl) firstUrl = node.url;
        const meta = urlMetaMap[node.url];
        if (meta?.lastmod && !Number.isNaN(Date.parse(meta.lastmod))) {
          datedUrls++;
        }
        const t = node.customUrlType || inferUrlType(node.url, meta);
        countsMap.set(t, (countsMap.get(t) || 0) + 1);
      }
      if (Array.isArray(node.children)) {
        node.children.forEach(walk);
      }
    };
    walk(treeData);

    const typeCounts = Array.from(countsMap.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));

    return { totalUrls, datedUrls, typeCounts, firstUrl };
  }, [treeData, urlMetaMap]);

  const hasActiveFilters =
    timeRange !== "all" ||
    selectedUrlTypes.length > 0 ||
    trafficFilter !== "all" ||
    selectedFunnelStages.length > 0 ||
    selectedSearchIntents.length > 0 ||
    selectedPriorityTags.length > 0;

  const filteredTreeData = useMemo(() => {
    if (!enrichedTreeData) return null;
    if (!hasActiveFilters) return enrichedTreeData;

    const matchesNodeFilters = (node: any): boolean => {
      const meta = urlMetaMap[node.url];
      const urlType = node.customUrlType || inferUrlType(node.url, meta);
      const typeOk = selectedUrlTypes.length === 0 || selectedUrlTypes.includes(urlType);
      const dateOk = matchesTimeRange(meta?.lastmod, timeRange, customStartDate, customEndDate);
      const funnelOk =
        selectedFunnelStages.length === 0 ||
        (node.funnelStage && selectedFunnelStages.includes(node.funnelStage));
      const intentOk =
        selectedSearchIntents.length === 0 ||
        (node.searchIntent && selectedSearchIntents.includes(node.searchIntent));
      const tagOk =
        selectedPriorityTags.length === 0 ||
        (node.priorityTag && selectedPriorityTags.includes(node.priorityTag));

      let trafficOk = true;
      if (trafficDataset && trafficFilter !== "all") {
        const t = typeof node.traffic === "number" ? node.traffic : 0;
        const delta = typeof node.trafficDelta === "number" ? node.trafficDelta : 0;
        if (trafficFilter === "with-traffic") trafficOk = t > 0;
        else if (trafficFilter === "top-20") trafficOk = t > 0 && t >= topTrafficThreshold;
        else if (trafficFilter === "zero-traffic") trafficOk = t === 0;
        else if (trafficFilter === "growing") trafficOk = delta > 0;
        else if (trafficFilter === "declining") trafficOk = delta < 0;
      }

      return typeOk && dateOk && funnelOk && intentOk && tagOk && trafficOk;
    };

    const pruneNode = (node: any): any | null => {
      if (node.url && (!node.children || node.children.length === 0)) {
        return matchesNodeFilters(node) ? { ...node } : null;
      }

      if (Array.isArray(node.children) && node.children.length > 0) {
        const nextChildren = node.children
          .map(pruneNode)
          .filter((child: any) => child !== null);

        const rollup = (base: any, kids: any[]) => {
          const out = { ...base, children: kids };
          if (trafficDataset) {
            let sumTraffic = base.url && typeof base.traffic === "number" ? base.traffic : 0;
            let sumKw = base.url && typeof base.keywords === "number" ? base.keywords : 0;
            for (const c of kids) {
              sumTraffic += typeof c.traffic === "number" ? c.traffic : 0;
              sumKw += typeof c.keywords === "number" ? c.keywords : 0;
            }
            out.traffic = sumTraffic;
            out.keywords = sumKw;
          }
          return out;
        };

        if (node.url) {
          if (nextChildren.length > 0 || matchesNodeFilters(node)) {
            return rollup(node, nextChildren);
          }
          return null;
        }

        if (nextChildren.length > 0) {
          return rollup(node, nextChildren);
        }
        return null;
      }

      return null;
    };

    const pruned = pruneNode(enrichedTreeData);
    return pruned || { name: enrichedTreeData.name || "Sitemap", children: [] };
  }, [
    enrichedTreeData,
    urlMetaMap,
    hasActiveFilters,
    selectedUrlTypes,
    timeRange,
    customStartDate,
    customEndDate,
    selectedFunnelStages,
    selectedSearchIntents,
    selectedPriorityTags,
    trafficFilter,
    trafficDataset,
    topTrafficThreshold,
  ]);

  const filteredUrlCount = useMemo(() => {
    if (!filteredTreeData) return 0;
    let count = 0;
    const walk = (n: any) => {
      if (n.url) count++;
      if (Array.isArray(n.children)) n.children.forEach(walk);
    };
    walk(filteredTreeData);
    return count;
  }, [filteredTreeData]);

  const handleToggleUrlTypeFilter = (typeName: string) => {
    setSelectedUrlTypes((prev) =>
      prev.includes(typeName) ? prev.filter((t) => t !== typeName) : [...prev, typeName]
    );
  };

  const handleToggleFunnelFilter = (stage: FunnelStage) => {
    setSelectedFunnelStages((prev) =>
      prev.includes(stage) ? prev.filter((s) => s !== stage) : [...prev, stage]
    );
  };

  const handleToggleIntentFilter = (intent: SearchIntent) => {
    setSelectedSearchIntents((prev) =>
      prev.includes(intent) ? prev.filter((i) => i !== intent) : [...prev, intent]
    );
  };

  const handleToggleTagFilter = (tag: PriorityTag) => {
    setSelectedPriorityTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleResetFilters = () => {
    setTimeRange("all");
    setCustomStartDate("");
    setCustomEndDate("");
    setSelectedUrlTypes([]);
    setTrafficFilter("all");
    setSelectedFunnelStages([]);
    setSelectedSearchIntents([]);
    setSelectedPriorityTags([]);
  };

  const siteFilePrefix = useMemo(
    () => extractSitePrefix(url, treeData, urlAnalysisStats.firstUrl),
    [url, treeData, urlAnalysisStats.firstUrl]
  );

  const timeRangeDisplayLabel = useMemo(() => {
    switch (timeRange) {
      case "7d":
        return "Last 7 days";
      case "30d":
        return "Last 30 days";
      case "3m":
        return "Last 3 months";
      case "6m":
        return "Last 6 months";
      case "12m":
        return "Last 12 months";
      case "custom":
        return `${customStartDate || "Start"} to ${customEndDate || "Now"}`;
      default:
        return trafficDataset?.periodLabel || "All time";
    }
  }, [timeRange, customStartDate, customEndDate, trafficDataset]);

  // Quantitative analytics for Insights Dashboard & AI Synthesis
  const insightsAnalytics = useMemo(() => {
    const emptyFunnel: Record<FunnelStage, number> = { TOFU: 0, MOFU: 0, BOFU: 0 };
    const emptyIntent: Record<SearchIntent, number> = {
      Informational: 0,
      Commercial: 0,
      Transactional: 0,
      Navigational: 0,
    };
    if (!filteredTreeData) {
      return {
        clusterMetrics: [] as ClusterSummaryMetric[],
        funnelCounts: emptyFunnel,
        intentCounts: emptyIntent,
        pages: [] as InsightsPageRow[],
        enrichedTrafficByUrl: {} as Record<
          string,
          { traffic?: number; keywords?: number; funnelStage?: string }
        >,
      };
    }

    const funnelCounts: Record<FunnelStage, number> = { TOFU: 0, MOFU: 0, BOFU: 0 };
    const intentCounts: Record<SearchIntent, number> = {
      Informational: 0,
      Commercial: 0,
      Transactional: 0,
      Navigational: 0,
    };
    const pages: InsightsPageRow[] = [];
    const enrichedTrafficByUrl: Record<
      string,
      { traffic?: number; keywords?: number; funnelStage?: string }
    > = {};
    const clusterRaw: Array<{
      name: string;
      urlCount: number;
      traffic: number;
      keywords: number;
      deltas: number[];
      recentUrlCount: number;
      funnelCounts: Record<FunnelStage, number>;
    }> = [];

    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const topChildren = Array.isArray(filteredTreeData.children) ? filteredTreeData.children : [];

    for (const top of topChildren) {
      const cBucket = {
        name: top.name || "General",
        urlCount: 0,
        traffic: 0,
        keywords: 0,
        deltas: [] as number[],
        recentUrlCount: 0,
        funnelCounts: { TOFU: 0, MOFU: 0, BOFU: 0 } as Record<FunnelStage, number>,
      };

      const walk = (n: any) => {
        if (!n) return;
        if (n.url) {
          const meta = urlMetaMap[n.url];
          const funnel: FunnelStage = n.funnelStage || "TOFU";
          const intent: SearchIntent = n.searchIntent || "Informational";
          const traffic = typeof n.traffic === "number" ? n.traffic : 0;

          cBucket.urlCount += 1;
          cBucket.traffic += traffic;
          cBucket.keywords += typeof n.keywords === "number" ? n.keywords : 0;
          if (typeof n.trafficDeltaPct === "number") {
            cBucket.deltas.push(n.trafficDeltaPct);
          }
          if (meta?.lastmod && Date.parse(meta.lastmod) >= thirtyDaysAgo) {
            cBucket.recentUrlCount += 1;
          }
          cBucket.funnelCounts[funnel] += 1;
          funnelCounts[funnel] += 1;
          intentCounts[intent] += 1;

          enrichedTrafficByUrl[n.url] = {
            traffic,
            keywords: n.keywords,
            funnelStage: funnel,
          };

          pages.push({
            title: n.name || n.url,
            url: n.url,
            cluster: cBucket.name,
            traffic,
            keywords: n.keywords,
            topKeyword: n.topKeyword,
            trafficDeltaPct: n.trafficDeltaPct,
            funnelStage: funnel,
            searchIntent: intent,
            lastmod: meta?.lastmod ? meta.lastmod.split("T")[0] : undefined,
            priorityTag: n.priorityTag,
          });
        }
        if (Array.isArray(n.children)) {
          n.children.forEach(walk);
        }
      };

      walk(top);
      if (cBucket.urlCount > 0) {
        clusterRaw.push(cBucket);
      }
    }

    const totalTraffic = clusterRaw.reduce((sum, c) => sum + c.traffic, 0);
    const clusterMetrics: ClusterSummaryMetric[] = clusterRaw
      .map((c) => ({
        name: c.name,
        urlCount: c.urlCount,
        traffic: c.traffic,
        trafficSharePct:
          totalTraffic > 0 ? Math.round((c.traffic / totalTraffic) * 1000) / 10 : 0,
        keywords: c.keywords,
        avgDeltaPct:
          c.deltas.length > 0
            ? Math.round(c.deltas.reduce((a, b) => a + b, 0) / c.deltas.length)
            : null,
        recentUrlCount: c.recentUrlCount,
        funnelCounts: c.funnelCounts,
      }))
      .sort((a, b) =>
        trafficDataset ? b.traffic - a.traffic || b.urlCount - a.urlCount : b.urlCount - a.urlCount
      );

    return { clusterMetrics, funnelCounts, intentCounts, pages, enrichedTrafficByUrl };
  }, [filteredTreeData, urlMetaMap, trafficDataset]);

  const handleGenerateAiInsights = useCallback(
    async (language: "en" | "vi") => {
      if (!filteredTreeData) return;
      setInsightsLoading(true);
      setInsightsError(null);
      try {
        const hasTraffic = Boolean(trafficDataset);
        const totalTraffic = insightsAnalytics.clusterMetrics.reduce(
          (sum, c) => sum + c.traffic,
          0
        );
        const topPages = [...insightsAnalytics.pages]
          .sort((a, b) => (hasTraffic ? b.traffic - a.traffic : (b.lastmod || "").localeCompare(a.lastmod || "")))
          .slice(0, 35);
        const recentPages = [...insightsAnalytics.pages]
          .filter((p) => Boolean(p.lastmod))
          .sort((a, b) => (b.lastmod || "").localeCompare(a.lastmod || ""))
          .slice(0, 20);
        const zeroTrafficClusters = hasTraffic
          ? insightsAnalytics.clusterMetrics
              .filter((c) => c.urlCount >= 3 && c.trafficSharePct <= 1)
              .map((c) => ({ name: c.name, urlCount: c.urlCount, traffic: c.traffic }))
          : [];

        const report = await generateStrategicInsights({
          domain: siteFilePrefix,
          language,
          timeRangeLabel: timeRangeDisplayLabel,
          hasTraffic,
          totalUrls: insightsAnalytics.pages.length,
          totalTraffic,
          clusterSummaries: insightsAnalytics.clusterMetrics.slice(0, 25),
          funnelCounts: insightsAnalytics.funnelCounts,
          intentCounts: insightsAnalytics.intentCounts,
          topPages,
          recentPages,
          zeroTrafficClusters,
        });
        setInsightsReport(report);
      } catch (err: any) {
        setInsightsError(err?.message || "Failed to generate AI strategic insights.");
      } finally {
        setInsightsLoading(false);
      }
    },
    [filteredTreeData, trafficDataset, insightsAnalytics, siteFilePrefix, timeRangeDisplayLabel]
  );

  const tableData = useMemo<SitemapTableRow[]>(() => {
    if (!filteredTreeData) return [];
    const rows: SitemapTableRow[] = [];
    const flatten = (node: any, path: string[] = []) => {
      if (node.url) {
        const meta = urlMetaMap[node.url];
        const categorySegments = path.slice(1).filter(Boolean);
        rows.push({
          title: node.name,
          url: node.url,
          category: categorySegments.length > 0 ? `> ${categorySegments.join(" > ")}` : "> Root",
          urlType: node.customUrlType || inferUrlType(node.url, meta),
          lastmod: meta?.lastmod ? meta.lastmod.split("T")[0] : "",
          funnelStage: node.funnelStage || "TOFU",
          searchIntent: node.searchIntent || "Informational",
          priorityTag: node.priorityTag || "",
          traffic: typeof node.traffic === "number" ? node.traffic : undefined,
          trafficValue: typeof node.trafficValue === "number" ? node.trafficValue : undefined,
          trafficDeltaPct: node.trafficDeltaPct,
          keywords: node.keywords,
          topKeyword: node.topKeyword,
          position: typeof node.position === "number" ? node.position : undefined,
          referringDomains: typeof node.referringDomains === "number" ? node.referringDomains : undefined,
          impressions: typeof node.impressions === "number" ? node.impressions : undefined,
          userNote: node.userNote,
        });
      }
      if (node.children) {
        node.children.forEach((child: any) => flatten(child, [...path, node.name]));
      }
    };
    flatten(filteredTreeData);
    return rows;
  }, [filteredTreeData, urlMetaMap]);

  const handleChangeUrlType = useCallback((targetUrl: string, nextType: string) => {
    setTreeData((prev: any) => {
      if (!prev) return prev;
      const updateNode = (node: any): any => {
        let changed = false;
        let next = node;
        if (node.url === targetUrl) {
          next = { ...node, customUrlType: nextType };
          changed = true;
        }
        if (Array.isArray(node.children)) {
          const nextChildren = node.children.map(updateNode);
          if (nextChildren.some((c: any, i: number) => c !== node.children[i])) {
            next = { ...next, children: nextChildren };
            changed = true;
          }
        }
        return changed ? next : node;
      };
      return updateNode(prev);
    });
    setActiveAnalysisId(null);
  }, []);

  const buildTableExportColumns = useCallback(() => {
    const hasTraffic = Boolean(trafficDataset);
    const hasDelta = hasTraffic && tableData.some((r) => typeof r.trafficDeltaPct === "number");
    const hasTrafficValue = hasTraffic && tableData.some((r) => typeof r.trafficValue === "number");
    const hasTopKeyword = hasTraffic && tableData.some((r) => Boolean(r.topKeyword));
    const hasPosition = hasTraffic && tableData.some((r) => typeof r.position === "number");
    const hasRefDomains = hasTraffic && tableData.some((r) => typeof r.referringDomains === "number");
    const hasImpressions = hasTraffic && tableData.some((r) => typeof r.impressions === "number");
    const hasTag = tableData.some((r) => Boolean(r.priorityTag));
    const hasNote = tableData.some((r) => Boolean(r.userNote));

    const cols: Array<{ header: string; getValue: (row: SitemapTableRow) => string }> = [
      { header: "Type", getValue: (r) => r.urlType },
      { header: "Category Path", getValue: (r) => r.category },
      { header: "Title / Page Name", getValue: (r) => r.title },
      { header: "URL", getValue: (r) => r.url },
      { header: "Funnel", getValue: (r) => r.funnelStage },
      { header: "Search Intent", getValue: (r) => r.searchIntent },
      { header: "Last Modified", getValue: (r) => r.lastmod || "" },
    ];

    if (hasTraffic) {
      cols.push({
        header: "Organic Traffic",
        getValue: (r) => (r.traffic !== undefined ? String(r.traffic) : "0"),
      });
    }
    if (hasDelta) {
      cols.push({
        header: "Traffic Delta %",
        getValue: (r) => (typeof r.trafficDeltaPct === "number" ? `${r.trafficDeltaPct}%` : ""),
      });
    }
    if (hasTrafficValue) {
      cols.push({
        header: "Traffic Value",
        getValue: (r) => (typeof r.trafficValue === "number" ? String(r.trafficValue) : ""),
      });
    }
    if (hasTraffic) {
      cols.push({
        header: "Keywords",
        getValue: (r) => (r.keywords !== undefined ? String(r.keywords) : ""),
      });
    }
    if (hasTopKeyword) {
      cols.push({ header: "Top Keyword", getValue: (r) => r.topKeyword || "" });
    }
    if (hasPosition) {
      cols.push({
        header: "Position",
        getValue: (r) => (typeof r.position === "number" ? String(r.position) : ""),
      });
    }
    if (hasRefDomains) {
      cols.push({
        header: "Ref. Domains",
        getValue: (r) => (typeof r.referringDomains === "number" ? String(r.referringDomains) : ""),
      });
    }
    if (hasImpressions) {
      cols.push({
        header: "Impressions",
        getValue: (r) => (typeof r.impressions === "number" ? String(r.impressions) : ""),
      });
    }
    if (hasTag) {
      cols.push({ header: "Priority Tag", getValue: (r) => r.priorityTag || "" });
    }
    if (hasNote) {
      cols.push({ header: "Note", getValue: (r) => r.userNote || "" });
    }

    return cols;
  }, [tableData, trafficDataset]);

  const handleCopyTable = useCallback(() => {
    if (!tableData || tableData.length === 0) return;
    const cols = buildTableExportColumns();
    const headers = cols.map((c) => c.header);
    const rows = tableData.map((row) => cols.map((c) => c.getValue(row)).join("\t"));
    const tsv = [headers.join("\t"), ...rows].join("\n");

    navigator.clipboard.writeText(tsv).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch((err) => {
      console.error("Failed to copy text: ", err);
    });
  }, [tableData, buildTableExportColumns]);

  const handleDownloadCSV = useCallback(() => {
    if (!tableData || tableData.length === 0) return;
    const esc = (v: string | number | undefined | null) =>
      `"${String(v ?? "").replace(/"/g, '""')}"`;
    const cols = buildTableExportColumns();
    const headers = cols.map((c) => esc(c.header));
    const rows = tableData.map((row) => cols.map((c) => esc(c.getValue(row))).join(","));
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${siteFilePrefix}-sitemap-enriched-data.csv`;
    link.click();
  }, [tableData, buildTableExportColumns, siteFilePrefix]);

  const mindmapTreeData = useMemo(() => {
    if (!filteredTreeData) return null;
    if (!groupBySitemapType) return filteredTreeData;
    return groupTreeBySitemapType(
      filteredTreeData,
      urlMetaMap,
      inferUrlType,
      Boolean(trafficDataset)
    );
  }, [filteredTreeData, groupBySitemapType, urlMetaMap, trafficDataset]);

  const graphData = useMemo(() => {
    if (!mindmapTreeData) return { nodes: [], links: [] };
    const nodes: any[] = [];
    const links: any[] = [];
    let idCounter = 0;

    const traverse = (node: any, parentId: number | null = null, level: number = 0) => {
      const currentId = idCounter++;
      nodes.push({
        id: currentId,
        name: node.name,
        url: node.url,
        nodeKind: node.nodeKind,
        level: level,
        val: Math.max(2, 6 - level),
        responseCode: 200,
        h1: node.name,
        h2: "In the fast-moving world of technology, staying ahead means not only having great products but also communicating their benefits effectively.",
        crawlDepth: level + 1,
        uniqueInlinks: Math.floor(Math.random() * 800) + 10,
        uniqueOutlinks: Math.floor(Math.random() * 100) + 5,
        followedOutlinks: Math.floor(Math.random() * 10) + 1,
        percentOfTotal: 100,
        wordCount: Math.floor(Math.random() * 1500) + 200,
        isRed: node.nodeKind === "sitemap-type" ? false : Math.random() > 0.65
      });

      if (parentId !== null) {
        links.push({ source: parentId, target: currentId });
      }

      if (node.children) {
        node.children.forEach((child: any) => traverse(child, currentId, level + 1));
      }
    };

    traverse(mindmapTreeData);
    return { nodes, links };
  }, [mindmapTreeData]);

  const handleDownload = useCallback(async (format: "html" | "png" | "jpg" | "md" | "xmind") => {
    if (!mindmapTreeData) return;
    const baseFilename = `${siteFilePrefix}-sitemap-${viewMode}`;

    if (format === "xmind") {
      try {
        const xmindBlob = await generateXMindBlob(
          mindmapTreeData,
          viewMode,
          `${siteFilePrefix} Sitemap`
        );
        const link = document.createElement("a");
        link.href = URL.createObjectURL(xmindBlob);
        link.download = `${baseFilename}.xmind`;
        link.click();
      } catch (err) {
        console.error("Failed to generate XMind file:", err);
        alert("Failed to generate .xmind file.");
      }
      return;
    }

    if (format === "md") {
      let mdContent = `# ${siteFilePrefix} Sitemap Structure\n\n`;
      const traverseMd = (node: any, depth: number = 0) => {
        const indent = "  ".repeat(depth);
        const sub = node.nodeKind === "sitemap-type" && node.sitemapSubtitle ? ` [${node.sitemapSubtitle}]` : "";
        mdContent += `${indent}- ${node.name}${sub}${node.url ? ` (${node.url})` : ""}\n`;
        if (node.children) {
          node.children.forEach((child: any) => traverseMd(child, depth + 1));
        }
      };
      traverseMd(mindmapTreeData);

      const blob = new Blob([mdContent], { type: "text/markdown;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${baseFilename}.md`;
      link.click();
      return;
    }

    if (format === "png" || format === "jpg") {
      if (!containerRef.current) return;
      try {
        if (viewMode.includes("mindmap")) {
          const svgNode = containerRef.current.querySelector(".tree-wrapper svg");
          if (!svgNode) throw new Error("SVG not found");

          const clonedSvg = svgNode.cloneNode(true) as SVGSVGElement;
          clonedSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");

          const style = document.createElement("style");
          style.innerHTML = `
            .rd3t-link, .mindmap-links path { fill: none; stroke: #cbd5e1; stroke-width: 1.8px; }
            text { font-family: 'Google Sans', system-ui, -apple-system, sans-serif; }
          `;
          clonedSvg.insertBefore(style, clonedSvg.firstChild);

          const xml = new XMLSerializer().serializeToString(clonedSvg);
          const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
          const objectUrl = URL.createObjectURL(blob);

          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement("canvas");
            const scale = 2;
            canvas.width = dimensions.width * scale;
            canvas.height = dimensions.height * scale;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.scale(scale, scale);
              ctx.drawImage(img, 0, 0, dimensions.width, dimensions.height);
              const dataUrl = canvas.toDataURL(`image/${format === "jpg" ? "jpeg" : "png"}`);
              const link = document.createElement("a");
              link.href = dataUrl;
              link.download = `${baseFilename}.${format}`;
              link.click();
            }
            URL.revokeObjectURL(objectUrl);
          };
          img.onerror = () => {
            alert("Failed to render SVG to image.");
            URL.revokeObjectURL(objectUrl);
          };
          img.src = objectUrl;
          return;
        }

        // Direct canvas export for 2D and 3D tree
        const directCanvas = containerRef.current.querySelector("canvas");
        if (directCanvas) {
          const outCanvas = document.createElement("canvas");
          outCanvas.width = directCanvas.width;
          outCanvas.height = directCanvas.height;
          const ctx = outCanvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = viewMode === "3d-tree" ? "#2f2f2f" : "#ffffff";
            ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
            ctx.drawImage(directCanvas, 0, 0);
            const dataUrl = outCanvas.toDataURL(`image/${format === "jpg" ? "jpeg" : "png"}`);
            const link = document.createElement("a");
            link.href = dataUrl;
            link.download = `${baseFilename}.${format}`;
            link.click();
            return;
          }
        }

        const canvas = await html2canvas(containerRef.current, {
          backgroundColor: viewMode === "3d-tree" ? "#2f2f2f" : "#ffffff",
          useCORS: true,
          scale: 2,
        });
        const dataUrl = canvas.toDataURL(`image/${format === "jpg" ? "jpeg" : "png"}`);
        const link = document.createElement("a");
        link.href = dataUrl;
        link.download = `${baseFilename}.${format}`;
        link.click();
      } catch (err) {
        console.error("Failed to export image", err);
        alert("Failed to export image. Try HTML export instead.");
      }
      return;
    }

    if (format === "html") {
      const liveGraph = fg2dRef.current?.graphData ? fg2dRef.current.graphData() : graphData;
      const htmlContent = generateStandaloneHtml({
        treeData: mindmapTreeData,
        graphData: {
          nodes: liveGraph?.nodes || graphData.nodes,
          links: liveGraph?.links || graphData.links,
        },
        tableData,
        initialView: toSavedViewMode(viewMode),
        sitemapUrl: url || siteFilePrefix,
      });

      const blob = new Blob([htmlContent], { type: "text/html;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${baseFilename}.html`;
      link.click();
      return;
    }
  }, [viewMode, graphData, mindmapTreeData, tableData, dimensions, url, siteFilePrefix]);

  const renderCustomNodeElement = ({ nodeDatum, toggleNode }: any) => {
    const hasChildren = nodeDatum.children || nodeDatum._children;
    
    let textX = 20;
    let textDy = 5;
    let urlDy = 22;
    let textAnchor: "start" | "middle" | "end" = "start";

    if (viewMode === "horizontal-mindmap" && hasChildren) {
      // Horizontal mode, has children: put text above to avoid overlapping outgoing lines on the right
      textX = 0;
      textDy = nodeDatum.url ? -35 : -25;
      urlDy = -20;
      textAnchor = "middle";
    } else if (viewMode === "vertical-mindmap") {
      // Vertical mode: lines are top/bottom, so put text on the right for all nodes
      textX = 25;
      textDy = 5;
      urlDy = 22;
      textAnchor = "start";
    }

    return (
      <g>
        <circle 
          r="15" 
          fill={hasChildren ? "#3b82f6" : "#10b981"} 
          onClick={toggleNode} 
          className="cursor-pointer" 
        />
        <text
          fill="#1f2937"
          x={textX}
          dy={textDy}
          textAnchor={textAnchor}
          className="text-sm font-medium"
          style={{ fontFamily: "'Google Sans', 'Open Sans', sans-serif", fontSize: "14px", fontWeight: 500, letterSpacing: "0.05em", stroke: "none", strokeWidth: 0 }}
        >
          {nodeDatum.name}
        </text>
        {nodeDatum.url && (
          <a href={nodeDatum.url} target="_blank" rel="noopener noreferrer">
            <text
              fill="#4a86e8"
              x={textX}
              dy={urlDy}
              textAnchor={textAnchor}
              className="text-xs hover:underline cursor-pointer"
              style={{ fontFamily: "'Google Sans', 'Open Sans', sans-serif", fontSize: "12px", fontWeight: 300, stroke: "none", strokeWidth: 0 }}
            >
              {nodeDatum.url}
            </text>
          </a>
        )}
      </g>
    );
  };

  const renderInputCardContent = (inDrawer: boolean) => (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-gray-100 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { setInputTab("url"); setError(null); }}
            className={cn(
              "flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-all whitespace-nowrap shrink-0",
              inputTab === "url"
                ? "bg-blue-50 text-blue-700 shadow-xs"
                : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
            )}
          >
            <Globe className="h-4 w-4" />
            Domain or Sitemap URL
          </button>
          <button
            type="button"
            onClick={() => { setInputTab("direct"); setError(null); }}
            className={cn(
              "flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-all whitespace-nowrap shrink-0",
              inputTab === "direct"
                ? "bg-blue-50 text-blue-700 shadow-xs"
                : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
            )}
          >
            <FileText className="h-4 w-4" />
            Paste XML / URLs or Upload
          </button>
        </div>

        {inDrawer ? (
          <button
            type="button"
            onClick={() => setSelectorDrawerOpen(false)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-md transition-colors"
            title="Close panel"
          >
            <X className="h-4 w-4" />
            Close
          </button>
        ) : treeData ? (
          <button
            type="button"
            onClick={() => setIsInputMinimized(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-md transition-colors"
            title="Collapse input panel"
          >
            <ChevronUp className="h-4 w-4" />
            Minimize
          </button>
        ) : null}
      </div>

          {inputTab === "url" ? (
            <div>
              <label htmlFor="sitemap-url" className="block text-sm font-medium text-gray-700 mb-2">
                Website Domain or Sitemap URL
              </label>
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Search className="h-5 w-5 text-gray-400" />
                  </div>
                  <input
                    type="text"
                    inputMode="url"
                    autoCapitalize="none"
                    spellCheck={false}
                    id="sitemap-url"
                    className="block w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500 sm:text-sm"
                    placeholder="flearningstudio.com or https://example.com/sitemap.xml"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !loading && !discovering && handleFetchAndCategorize()}
                    disabled={loading || discovering}
                  />
                </div>
                <button
                  onClick={handleFetchAndCategorize}
                  disabled={loading || discovering || !url.trim()}
                  className={cn(
                    "px-4 py-2 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 flex items-center justify-center gap-2 transition-colors shrink-0 whitespace-nowrap",
                    (loading || discovering || !url.trim()) && "opacity-50 cursor-not-allowed"
                  )}
                >
                  {discovering ? (
                    <>
                      <Loader2 className="animate-spin h-4 w-4" />
                      Scanning...
                    </>
                  ) : loading ? (
                    <>
                      <Loader2 className="animate-spin h-4 w-4" />
                      Analyzing...
                    </>
                  ) : isDirectXmlInput || !url.trim() ? (
                    "Generate Mindmap"
                  ) : (
                    "Find Sitemaps"
                  )}
                </button>
              </div>

              {(discoveredSitemaps.length > 0 || (discoveryCompleted && !discovering)) && (
                <div className="mt-5 pt-5 border-t border-gray-200">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                    <div className="flex items-baseline gap-2.5">
                      <h2 className="text-sm font-semibold text-gray-900">Discovered Sitemaps</h2>
                      <span className="text-xs text-gray-500 tabular-nums">
                        {discoveredSitemaps.length} found
                      </span>
                    </div>

                    {readyDiscoveredSitemaps.length > 0 && (
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={handleSelectAllSitemaps}
                            disabled={loading || discovering}
                            className="text-blue-600 hover:text-blue-800 font-medium whitespace-nowrap"
                          >
                            Select All
                          </button>
                          <span className="text-gray-300" aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={handleClearSelectedSitemaps}
                            disabled={loading || discovering || selectedSitemapUrls.length === 0}
                            className="text-gray-500 hover:text-gray-800 font-medium disabled:opacity-40 whitespace-nowrap"
                          >
                            Clear
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={handleGenerateFromSelected}
                          disabled={loading || discovering || selectedSitemapUrls.length === 0}
                          className={cn(
                            "px-4 py-1.5 rounded-lg text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0",
                            (loading || discovering || selectedSitemapUrls.length === 0) && "opacity-50 cursor-not-allowed"
                          )}
                        >
                          {loading ? (
                            <>
                              <Loader2 className="animate-spin h-4 w-4" />
                              Analyzing...
                            </>
                          ) : (
                            <span className="tabular-nums">
                              Generate Mindmap{selectedSitemapUrls.length > 0 ? ` (${selectedSitemapUrls.length})` : ""}
                            </span>
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {discoveredSitemaps.length > 0 ? (
                    <>
                      <div className="max-h-64 overflow-y-auto divide-y divide-gray-100 border-t border-b border-gray-100">
                        {discoveredSitemaps.map((item) => {
                          const isReady = item.status === "ready";
                          const isChecked = selectedSitemapUrls.includes(item.url);

                          return (
                            <label
                              key={item.url}
                              className={cn(
                                "flex items-start gap-3 py-2.5 px-2 transition-colors",
                                isReady ? "hover:bg-gray-50 cursor-pointer" : "opacity-75 cursor-default"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={!isReady || loading || discovering}
                                onChange={() => handleToggleSitemapSelection(item.url)}
                                className="mt-1 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 disabled:opacity-40"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium text-gray-900 truncate" title={item.url}>
                                    {item.url}
                                  </span>
                                  <a
                                    href={item.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    title="Open sitemap in browser"
                                    className="text-gray-400 hover:text-blue-600 shrink-0 p-0.5"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500 mt-0.5">
                                  {isReady ? (
                                    <>
                                      <span className="font-medium text-emerald-700 tabular-nums">
                                        {item.urlCount ?? 0} URLs
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>{formatSitemapSource(item)}</span>
                                    </>
                                  ) : (
                                    <>
                                      <span className="font-medium text-amber-700">
                                        {item.note || "Unavailable"}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>{formatSitemapSource(item)}</span>
                                      {item.status === "blocked" && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.preventDefault();
                                              setInputTab("direct");
                                              setError(null);
                                            }}
                                            className="text-blue-600 hover:underline font-medium"
                                          >
                                            Open link &amp; paste XML
                                          </button>
                                        </>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>

                      {selectedSitemapUrls.length > 0 && (
                        <p className="mt-2.5 text-xs text-gray-500 tabular-nums">
                          {selectedSitemapUrls.length} sitemap{selectedSitemapUrls.length > 1 ? "s" : ""} selected ({selectedTotalUrlCount} total URLs before deduplication)
                        </p>
                      )}
                    </>
                  ) : (
                    <div className="py-4 text-sm text-gray-600">
                      <p>
                        {discoverySaw403
                          ? "No accessible sitemaps were retrieved because the target site blocked automated requests (HTTP 403)."
                          : "No XML sitemaps were found across standard paths, robots.txt, or Google Search."}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setInputTab("direct");
                          setError(null);
                        }}
                        className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-800"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Paste Sitemap XML or URLs Directly Instead &rarr;
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="direct-content" className="block text-sm font-medium text-gray-700">
                  Paste Sitemap XML or URL List
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xml,.txt"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 font-medium px-2.5 py-1 rounded-md transition-colors"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload .xml / .txt file
                  </button>
                  {directContent && (
                    <button
                      type="button"
                      onClick={() => setDirectContent("")}
                      className="text-xs text-gray-500 hover:text-gray-700 font-medium px-2 py-1"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <textarea
                id="direct-content"
                rows={5}
                className="block w-full p-3 border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500 font-mono text-xs text-gray-800"
                placeholder={`Paste XML content (e.g. <urlset><url><loc>https://...</loc></url>...</urlset>)\nOR paste URLs directly (one URL per line):\nhttps://example.com/\nhttps://example.com/about\nhttps://example.com/products`}
                value={directContent}
                onChange={(e) => setDirectContent(e.target.value)}
                disabled={loading}
              />
              <div className="mt-3 flex justify-end">
                <button
                  onClick={handleDirectParseAndCategorize}
                  disabled={loading || !directContent.trim()}
                  className={cn(
                    "px-4 py-2 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 flex items-center justify-center gap-2 transition-colors",
                    (loading || !directContent.trim()) && "opacity-50 cursor-not-allowed"
                  )}
                >
                  {loading ? (
                    <>
                      <Loader2 className="animate-spin h-4 w-4" />
                      Analyzing...
                    </>
                  ) : (
                    "Generate Mindmap"
                  )}
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="mt-4 p-4 bg-red-50 rounded-lg border border-red-200 text-red-800">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 flex-shrink-0 mt-0.5 text-red-600" />
                <div className="flex-1 text-sm">
                  <p className="font-medium text-red-900 mb-1">
                    {error.includes("403")
                      ? "Website Blocked Cloud Request (HTTP 403 Forbidden)"
                      : "Error Processing Sitemap"}
                  </p>
                  <p className="text-red-700 leading-relaxed">{error}</p>
                  {inputTab === "url" && (
                    <div className="mt-3">
                      <button
                        onClick={() => {
                          setInputTab("direct");
                          setError(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-100 hover:bg-red-200 text-red-800 rounded-md font-medium text-xs transition-colors"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Paste Sitemap XML or URLs Directly Instead &rarr;
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {discovering && step && (
            <div className="mt-4 text-sm text-blue-600 flex items-center gap-2">
              <Loader2 className="animate-spin h-4 w-4 shrink-0" />
              <span>{step}</span>
            </div>
          )}

          {loading && (
            <div className="mt-4 p-4 bg-blue-50/70 border border-blue-200/80 rounded-xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 text-sm font-medium text-blue-900">
                  <Loader2 className="animate-spin h-4 w-4 text-blue-600 shrink-0" />
                  <span>{step || "Analyzing sitemap..."}</span>
                </div>
                <div className="flex items-center gap-1.5 text-sm font-semibold text-blue-700 tabular-nums">
                  <Clock className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>
                    {analysisEta.almostDone
                      ? "Finalizing mindmap..."
                      : analysisEta.remainingSeconds !== null
                      ? `Est. ~${formatRemainingDuration(analysisEta.remainingSeconds)} remaining`
                      : "Estimating time..."}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 h-1.5 w-full bg-blue-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${analysisEta.progressPercent}%` }}
                />
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-800/80 tabular-nums">
                <span>
                  {[
                    analysisEta.sitemapCount ? `${analysisEta.sitemapCount} sitemap${analysisEta.sitemapCount > 1 ? "s" : ""}` : null,
                    analysisEta.totalUrls
                      ? analysisEta.processedUrls > 0
                        ? `${analysisEta.processedUrls}/${analysisEta.totalUrls} URLs mapped`
                        : `${analysisEta.totalUrls} URLs`
                      : null,
                    `Elapsed ${formatRemainingDuration(analysisEta.elapsedSeconds)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span>You can switch tabs or do other work while waiting</span>
              </div>
            </div>
          )}
    </>
  );

  const renderExportControl = () => (
    <div className="relative" data-export-dropdown>
      <button
        type="button"
        onClick={() => {
          setDownloadMenuOpen((prev) => !prev);
          setFilterMenuOpen(false);
        }}
        className="flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-amber-950 bg-[#fff2cc] border border-[#e5c158] rounded-lg hover:bg-[#ffe8a3] focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-amber-400 shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-4 w-4 text-amber-900" />
        <span>Export</span>
        <ChevronDown className={cn("h-4 w-4 text-amber-900 transition-transform", downloadMenuOpen && "rotate-180")} />
      </button>

      {downloadMenuOpen && (
        <div className="absolute right-0 mt-2 w-56 bg-white rounded-lg shadow-xl border border-gray-200 py-1.5 z-50">
          <div className="px-3.5 py-1.5 border-b border-gray-100 text-[11px] font-medium text-gray-400 truncate" title={`${siteFilePrefix}-sitemap-${viewMode}`}>
            {siteFilePrefix}-sitemap-{viewMode}
          </div>
          <button
            type="button"
            onClick={() => { handleDownload("html"); setDownloadMenuOpen(false); }}
            className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
          >
            Chrome HTML Document (.html)
          </button>
          <button
            type="button"
            onClick={() => { handleDownload("xmind"); setDownloadMenuOpen(false); }}
            className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
          >
            XMind Workbook (.xmind)
          </button>
          <button
            type="button"
            onClick={() => { handleDownload("png"); setDownloadMenuOpen(false); }}
            className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
          >
            PNG Image (.png)
          </button>
          <button
            type="button"
            onClick={() => { handleDownload("jpg"); setDownloadMenuOpen(false); }}
            className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
          >
            JPG Image (.jpg)
          </button>
          <button
            type="button"
            onClick={() => { handleDownload("md"); setDownloadMenuOpen(false); }}
            className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
          >
            Markdown (.md)
          </button>
        </div>
      )}
    </div>
  );

  const renderSaveControl = (compact = false) => {
    const isSaved = Boolean(activeAnalysisId);
    return (
      <button
        type="button"
        onClick={handleSaveCurrentToBacklog}
        disabled={savingToBacklog || authBusy}
        title={
          isSaved
            ? "Saved in Back Log — click to save a new dated snapshot"
            : "Save this sitemap analysis to your Back Log"
        }
        className={cn(
          "inline-flex items-center gap-1.5 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50",
          compact ? "px-3 py-2" : "px-3.5 py-2 shadow-sm",
          isSaved
            ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
            : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-blue-600"
        )}
      >
        {savingToBacklog ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-blue-600 shrink-0" />
            <span>Saving...</span>
          </>
        ) : isSaved ? (
          <>
            <BookmarkCheck className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{saveFeedback || "Saved"}</span>
          </>
        ) : (
          <>
            <BookmarkPlus className="h-4 w-4 text-blue-600 shrink-0" />
            <span>Save to Back Log</span>
          </>
        )}
      </button>
    );
  };

  const renderFullscreenToggle = (compact = false) => (
    <button
      type="button"
      onClick={() => setIsCanvasFullscreen((prev) => !prev)}
      title={isCanvasFullscreen ? "Exit Full Screen (Esc)" : "View Full Screen"}
      className={cn(
        "inline-flex items-center gap-1.5 font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
        compact ? "px-3 py-1.5 text-xs" : "px-3.5 py-2 text-sm shadow-sm",
        isCanvasFullscreen
          ? "bg-gray-900 text-white border-gray-900 hover:bg-gray-800"
          : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-blue-600"
      )}
    >
      {isCanvasFullscreen ? (
        <>
          <Minimize2 className={cn(compact ? "h-3.5 w-3.5" : "h-4 w-4", "shrink-0")} />
          <span>Exit Full Screen</span>
          <span className="hidden sm:inline text-[11px] opacity-70 ml-0.5">(Esc)</span>
        </>
      ) : (
        <>
          <Maximize2 className={cn(compact ? "h-3.5 w-3.5" : "h-4 w-4", "text-blue-600 shrink-0")} />
          <span>Full Screen</span>
        </>
      )}
    </button>
  );

  const showCompactHeaderButton = isInputScrolledOut || isInputMinimized;
  const activeFilterCount =
    (timeRange !== "all" ? 1 : 0) +
    (selectedUrlTypes.length > 0 ? 1 : 0) +
    (trafficFilter !== "all" ? 1 : 0) +
    (selectedFunnelStages.length > 0 ? 1 : 0) +
    (selectedSearchIntents.length > 0 ? 1 : 0) +
    (selectedPriorityTags.length > 0 ? 1 : 0);
  const isCanvasExportView =
    viewMode !== "table" && viewMode !== "insights" && viewMode !== "editor";

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans text-gray-900">
      <header
        ref={headerRef}
        className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-sm"
      >
        <div className="flex items-center gap-3">
          <div className="bg-blue-100 p-2 rounded-lg text-blue-600">
            <MapIcon size={24} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Sitemap Mindmap</h1>
            <p className="text-sm text-gray-500">AI-powered website structure analysis</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {loading && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg tabular-nums whitespace-nowrap">
              <Loader2 className="animate-spin h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span>
                {analysisEta.almostDone
                  ? "Finalizing..."
                  : analysisEta.remainingSeconds !== null
                  ? `Analyzing · ~${formatRemainingDuration(analysisEta.remainingSeconds)} left`
                  : "Analyzing..."}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setBacklogOpen(true)}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
              backlogOpen
                ? "bg-blue-50 text-blue-700 border-blue-300"
                : "text-gray-700 bg-white border-gray-300 hover:bg-gray-50 hover:text-blue-600"
            )}
            title="Open saved sitemap analyses Back Log"
          >
            <History className="h-4 w-4 text-blue-600 shrink-0" />
            <span className="tabular-nums">
              Back Log{user && backlogItems.length > 0 ? ` (${backlogItems.length})` : ""}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setBestPracticesOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 hover:text-blue-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="h-4 w-4 text-blue-600 shrink-0" />
            <span>Best Practices</span>
          </button>

          {showCompactHeaderButton && (
            <button
              type="button"
              onClick={() => {
                if (isInputMinimized && !isInputScrolledOut) {
                  setIsInputMinimized(false);
                  setSelectorDrawerOpen(false);
                } else {
                  setSelectorDrawerOpen((prev) => !prev);
                }
              }}
              className={cn(
                "inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                selectorDrawerOpen
                  ? "bg-blue-50 text-blue-700 border-blue-300"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-blue-600"
              )}
            >
              <Globe className="h-4 w-4 text-blue-600 shrink-0" />
              <span className="tabular-nums">
                {discoveredSitemaps.length > 0
                  ? `Domain & Sitemaps (${selectedSitemapUrls.length || discoveredSitemaps.length})`
                  : "Domain or Sitemap URL"}
              </span>
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 text-gray-400 transition-transform",
                  selectorDrawerOpen && "rotate-180"
                )}
              />
            </button>
          )}

          {treeData && (
            <>
              {/* Filter Dropdown Button */}
              <div className="relative" data-filter-dropdown>
                <button
                  type="button"
                  onClick={() => {
                    setFilterMenuOpen((prev) => !prev);
                    setDownloadMenuOpen(false);
                  }}
                  className={cn(
                    "inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                    hasActiveFilters || filterMenuOpen
                      ? "bg-blue-50 text-blue-700 border-blue-300"
                      : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-blue-600"
                  )}
                >
                  <Filter className="h-4 w-4 shrink-0" />
                  <span className="tabular-nums">
                    Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 opacity-70 transition-transform",
                      filterMenuOpen && "rotate-180"
                    )}
                  />
                </button>

                {filterMenuOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-xl shadow-xl border border-gray-200 z-50 overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
                      <span className="text-sm font-semibold text-gray-900">Filter Analyzed URLs</span>
                      <span className="text-xs text-gray-500 tabular-nums">
                        {filteredUrlCount} of {urlAnalysisStats.totalUrls} URLs
                      </span>
                    </div>

                    <div className="p-4 space-y-4 max-h-[70vh] overflow-y-auto">
                      {/* Time Range Filter */}
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <label className="text-xs font-semibold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5" />
                            Time Range (Publish / Modified)
                          </label>
                          <span className="text-[11px] text-gray-400 tabular-nums">
                            {urlAnalysisStats.datedUrls > 0
                              ? `${urlAnalysisStats.datedUrls}/${urlAnalysisStats.totalUrls} dated`
                              : "No <lastmod> dates"}
                          </span>
                        </div>
                        <select
                          value={timeRange}
                          onChange={(e) => setTimeRange(e.target.value as TimeRangePreset)}
                          disabled={urlAnalysisStats.datedUrls === 0}
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-400"
                        >
                          <option value="all">All time</option>
                          <option value="7d">Last 7 days</option>
                          <option value="30d">Last 30 days</option>
                          <option value="3m">Last 3 months</option>
                          <option value="6m">Last 6 months</option>
                          <option value="12m">Last 12 months</option>
                          <option value="custom">Custom time range</option>
                        </select>

                        {timeRange === "custom" && (
                          <div className="mt-2.5 grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] text-gray-500 mb-1">From</label>
                              <input
                                type="date"
                                value={customStartDate}
                                onChange={(e) => setCustomStartDate(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-gray-500 mb-1">To</label>
                              <input
                                type="date"
                                value={customEndDate}
                                onChange={(e) => setCustomEndDate(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Organic Traffic Tier Filter */}
                      {trafficDataset && (
                        <div className="pt-3 border-t border-gray-100">
                          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">
                            Organic Traffic Tier ({trafficDataset.sourceLabel})
                          </label>
                          <select
                            value={trafficFilter}
                            onChange={(e) => setTrafficFilter(e.target.value as TrafficFilterPreset)}
                            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="all">All URLs</option>
                            <option value="with-traffic">With Organic Traffic (&gt; 0)</option>
                            <option value="top-20">Top 20% High-Traffic Pages</option>
                            <option value="zero-traffic">Zero Traffic / Dead Weight</option>
                            <option value="growing">Growing Traffic (+Delta)</option>
                            <option value="declining">Declining Traffic (-Delta)</option>
                          </select>
                        </div>
                      )}

                      {/* Funnel Stage & Search Intent Filters */}
                      <div className="pt-3 border-t border-gray-100 space-y-3">
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                              Funnel Stage
                            </span>
                            {selectedFunnelStages.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setSelectedFunnelStages([])}
                                className="text-xs text-blue-600 hover:underline font-medium"
                              >
                                All
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {ALL_FUNNEL_STAGES.map((stage) => {
                              const active = selectedFunnelStages.includes(stage);
                              return (
                                <button
                                  key={stage}
                                  type="button"
                                  onClick={() => handleToggleFunnelFilter(stage)}
                                  className={cn(
                                    "py-1.5 px-2 text-xs font-semibold rounded-md border transition-colors cursor-pointer",
                                    active
                                      ? "bg-blue-50 text-blue-700 border-blue-300"
                                      : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                                  )}
                                >
                                  {stage}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                              Search Intent
                            </span>
                            {selectedSearchIntents.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setSelectedSearchIntents([])}
                                className="text-xs text-blue-600 hover:underline font-medium"
                              >
                                All
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {ALL_SEARCH_INTENTS.map((intent) => {
                              const active = selectedSearchIntents.includes(intent);
                              return (
                                <button
                                  key={intent}
                                  type="button"
                                  onClick={() => handleToggleIntentFilter(intent)}
                                  className={cn(
                                    "py-1.5 px-2 text-xs font-medium rounded-md border transition-colors cursor-pointer text-left",
                                    active
                                      ? "bg-blue-50 text-blue-700 border-blue-300"
                                      : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                                  )}
                                >
                                  {intent}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                              Priority Action Tag
                            </span>
                            {selectedPriorityTags.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setSelectedPriorityTags([])}
                                className="text-xs text-blue-600 hover:underline font-medium"
                              >
                                All
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {ALL_PRIORITY_TAGS.map((tag) => {
                              const active = selectedPriorityTags.includes(tag);
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => handleToggleTagFilter(tag)}
                                  className={cn(
                                    "py-1 px-2 text-xs font-medium rounded-md border transition-colors cursor-pointer",
                                    active
                                      ? "bg-blue-50 text-blue-700 border-blue-300"
                                      : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                                  )}
                                >
                                  {tag}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* URL Type Filter */}
                      <div className="pt-3 border-t border-gray-100">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                            URL Type
                          </span>
                          {selectedUrlTypes.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedUrlTypes([])}
                              className="text-xs text-blue-600 hover:underline font-medium"
                            >
                              All types
                            </button>
                          )}
                        </div>
                        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                          {urlAnalysisStats.typeCounts.map(({ type, count }) => {
                            const checked = selectedUrlTypes.includes(type);
                            return (
                              <label
                                key={type}
                                className="flex items-center justify-between py-1 px-2 rounded-md hover:bg-gray-50 cursor-pointer text-sm"
                              >
                                <span className="flex items-center gap-2 text-gray-800">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => handleToggleUrlTypeFilter(type)}
                                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                  />
                                  <span>{type}</span>
                                </span>
                                <span className="text-xs text-gray-500 tabular-nums">{count}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="px-4 py-2.5 border-t border-gray-100 bg-gray-50 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        disabled={!hasActiveFilters}
                        className="text-xs font-medium text-gray-600 hover:text-gray-900 disabled:opacity-40"
                      >
                        Reset Filters
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterMenuOpen(false)}
                        className="px-3 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* View Format Selector */}
              <div className="flex items-center gap-2">
                <LayoutTemplate className="h-5 w-5 text-gray-500 shrink-0" />
                <select
                  value={viewMode}
                  onChange={(e) => setViewMode(e.target.value as ViewMode)}
                  className="block w-64 sm:w-72 pl-3 pr-8 py-2 text-sm border border-gray-300 focus:outline-none focus:ring-blue-500 focus:border-blue-500 rounded-md bg-white font-medium text-gray-800"
                >
                  <option value="horizontal-mindmap">Mindmap (Bilateral - Both Sides)</option>
                  <option value="right-mindmap">Mindmap (Right-side only)</option>
                  <option value="vertical-mindmap">Mindmap (Vertical)</option>
                  <option value="insights">AI Insights &amp; Best Practices</option>
                  <option value="editor">Structure &amp; Tag Editor</option>
                  <option value="table">Data Table</option>
                  <option value="2d-tree">2D Interactive Tree</option>
                  <option value="3d-tree">3D Interactive Tree</option>
                </select>
              </div>

              {/* Pinned Save, Highlighted Export & Full Screen Buttons when scrolled down */}
              {isExportScrolledOut && renderSaveControl(true)}
              {isCanvasExportView && isExportScrolledOut && renderExportControl()}
              {isExportScrolledOut && renderFullscreenToggle(false)}
            </>
          )}
        </div>
      </header>

      {selectorDrawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-gray-900/20 backdrop-blur-[1px] flex items-start justify-center pt-20 px-4 sm:px-6"
          onClick={() => setSelectorDrawerOpen(false)}
        >
          <div
            className="w-full max-w-5xl bg-white p-6 rounded-xl shadow-xl border border-gray-200 max-h-[calc(100vh-100px)] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {renderInputCardContent(true)}
          </div>
        </div>
      )}

      <BestPracticesModal open={bestPracticesOpen} onClose={() => setBestPracticesOpen(false)} />

      <BacklogDrawer
        open={backlogOpen}
        onClose={() => setBacklogOpen(false)}
        user={user}
        authReady={authReady}
        authBusy={authBusy}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        items={backlogItems}
        loadingItems={backlogLoading}
        activeAnalysisId={activeAnalysisId}
        openingId={openingAnalysisId}
        autoSaveEnabled={autoSaveEnabled}
        onToggleAutoSave={handleToggleAutoSave}
        hasActiveUnsavedResult={Boolean(treeData && !activeAnalysisId)}
        savingCurrent={savingToBacklog}
        onSaveCurrent={handleSaveCurrentToBacklog}
        onOpenAnalysis={handleOpenSavedAnalysis}
        onUpdateAnalysisMeta={handleUpdateSavedMeta}
        onDeleteAnalysis={handleDeleteSavedAnalysis}
        onOpenCompare={() => setCompareModalOpen(true)}
        backlogError={backlogError}
      />

      <TrafficModal
        open={trafficModalOpen}
        onClose={() => setTrafficModalOpen(false)}
        sitemapUrlKeys={sitemapUrlKeys}
        currentDataset={trafficDataset}
        onApplyDataset={(ds) => {
          setTrafficDataset(ds);
          setInsightsReport(null);
          if (!ds) setTrafficFilter("all");
        }}
      />

      <CompareModal
        open={compareModalOpen}
        onClose={() => setCompareModalOpen(false)}
        backlogItems={backlogItems}
        activeSnapshot={
          treeData
            ? {
                domain: siteFilePrefix,
                title: siteFilePrefix,
                treeData,
                urlMetaMap,
              }
            : null
        }
        onApplyDiffOverlay={(diffMap, label) => {
          setDiffOverlayMap(diffMap);
          setDiffOverlayLabel(label);
          if (viewMode === "insights" || viewMode === "editor") {
            setViewMode("horizontal-mindmap");
          }
        }}
      />

      <main className="flex-1 flex flex-col px-4 sm:px-6 py-4 w-full gap-4">
        <div ref={inputSectionRef} className="shrink-0 w-full max-w-7xl mx-auto">
          {!isInputMinimized && (
            <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-200">
              {renderInputCardContent(false)}
            </div>
          )}
        </div>

        {/* SEO Intelligence Workspace Toolbar */}
        {treeData && (
          <div className="bg-white px-4 py-2.5 rounded-xl border border-gray-200 shadow-xs flex flex-wrap items-center justify-between gap-2.5 shrink-0 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTrafficModalOpen(true)}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                  trafficDataset
                    ? "bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100"
                    : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-emerald-700"
                )}
              >
                <TrendingUp className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span className="tabular-nums">
                  {trafficDataset
                    ? `Traffic: ${formatCompactNumber(trafficDataset.totalTraffic)}/mo (${trafficDataset.matchedUrlCount} matched)`
                    : "Traffic Overlay (Ahrefs / GSC)"}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setViewMode((curr) => (curr === "insights" ? "horizontal-mindmap" : "insights"))
                }
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                  viewMode === "insights"
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-blue-700"
                )}
              >
                <Sparkles className={cn("h-3.5 w-3.5 shrink-0", viewMode === "insights" ? "text-white" : "text-blue-600")} />
                <span>AI Insights &amp; Playbook</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setViewMode((curr) => (curr === "editor" ? "horizontal-mindmap" : "editor"))
                }
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                  viewMode === "editor"
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-blue-700"
                )}
              >
                <SlidersHorizontal className={cn("h-3.5 w-3.5 shrink-0", viewMode === "editor" ? "text-white" : "text-gray-600")} />
                <span>Edit Clusters &amp; Tags</span>
              </button>

              <button
                type="button"
                onClick={() => setCompareModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50/70 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <GitCompare className="h-3.5 w-3.5 shrink-0" />
                <span>Diff &amp; Competitor Gap</span>
              </button>

              {isCanvasExportView && (
                <button
                  type="button"
                  onClick={() => setGroupBySitemapType((prev) => !prev)}
                  title="Show Sitemap Type nodes before AI topic clusters so you can see which sitemap each URL comes from"
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                    groupBySitemapType
                      ? "bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700"
                      : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-indigo-700"
                  )}
                >
                  <Layers className={cn("h-3.5 w-3.5 shrink-0", groupBySitemapType ? "text-white" : "text-indigo-600")} />
                  <span>Sitemap Nodes: {groupBySitemapType ? "On" : "Off"}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs text-gray-500 tabular-nums">
              {diffOverlayMap && (
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 font-medium">
                  <span className="truncate max-w-[220px]" title={diffOverlayLabel}>
                    Diff Overlay Active
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDiffOverlayMap(null);
                      setDiffOverlayLabel("");
                    }}
                    className="text-indigo-600 hover:text-indigo-900 font-semibold cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}
              <span>
                {filteredUrlCount.toLocaleString()} URLs · TOFU {insightsAnalytics.funnelCounts.TOFU} · MOFU {insightsAnalytics.funnelCounts.MOFU} · BOFU {insightsAnalytics.funnelCounts.BOFU}
              </span>
              {renderFullscreenToggle(true)}
            </div>
          </div>
        )}

        <div
          ref={containerRef}
          className={cn(
            "bg-white overflow-hidden",
            isCanvasFullscreen && treeData
              ? "fixed inset-0 z-40 w-screen h-screen rounded-none border-0 shadow-none flex flex-col"
              : cn(
                  "flex-1 rounded-xl shadow-sm border border-gray-200 relative w-full",
                  treeData ? "min-h-[max(640px,calc(100vh-195px))]" : "min-h-[500px] max-w-7xl mx-auto"
                ),
            viewMode === "table" || viewMode === "insights" || viewMode === "editor"
              ? "overflow-y-auto"
              : ""
          )}
        >
          {isCanvasFullscreen && treeData && (
            <div
              data-html2canvas-ignore="true"
              className={cn(
                isCanvasExportView
                  ? "absolute top-3 left-3 right-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none"
                  : "sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
              )}
            >
              <div
                className={cn(
                  "flex flex-wrap items-center gap-2.5",
                  isCanvasExportView &&
                    "pointer-events-auto bg-white/95 backdrop-blur-md border border-gray-200/90 shadow-md rounded-xl px-3 py-1.5"
                )}
              >
                <div className="flex items-center gap-2 pr-1">
                  <MapIcon className="h-4 w-4 text-blue-600 shrink-0" />
                  <span className="text-sm font-semibold text-gray-900 max-w-[180px] truncate" title={siteFilePrefix}>
                    {siteFilePrefix}
                  </span>
                  <span className="text-xs text-gray-500 tabular-nums whitespace-nowrap">
                    {filteredUrlCount.toLocaleString()} URLs
                  </span>
                </div>

                <select
                  value={viewMode}
                  onChange={(e) => setViewMode(e.target.value as ViewMode)}
                  className="pl-2.5 pr-7 py-1.5 text-xs border border-gray-300 focus:outline-none focus:ring-blue-500 focus:border-blue-500 rounded-lg bg-white font-medium text-gray-800"
                >
                  <option value="horizontal-mindmap">Mindmap (Bilateral - Both Sides)</option>
                  <option value="right-mindmap">Mindmap (Right-side only)</option>
                  <option value="vertical-mindmap">Mindmap (Vertical)</option>
                  <option value="insights">AI Insights &amp; Best Practices</option>
                  <option value="editor">Structure &amp; Tag Editor</option>
                  <option value="table">Data Table</option>
                  <option value="2d-tree">2D Interactive Tree</option>
                  <option value="3d-tree">3D Interactive Tree</option>
                </select>

                <button
                  type="button"
                  onClick={() => setTrafficModalOpen(true)}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                    trafficDataset
                      ? "bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100"
                      : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-emerald-700"
                  )}
                >
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span className="tabular-nums">
                    {trafficDataset
                      ? `${formatCompactNumber(trafficDataset.totalTraffic)}/mo`
                      : "Traffic"}
                  </span>
                </button>

                {isCanvasExportView && (
                  <button
                    type="button"
                    onClick={() => setGroupBySitemapType((prev) => !prev)}
                    title="Toggle Sitemap Type parent nodes before topic clusters"
                    className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                      groupBySitemapType
                        ? "bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700"
                        : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50 hover:text-indigo-700"
                    )}
                  >
                    <Layers className={cn("h-3.5 w-3.5 shrink-0", groupBySitemapType ? "text-white" : "text-indigo-600")} />
                    <span>Sitemap Nodes</span>
                  </button>
                )}
              </div>

              <div
                className={cn(
                  "flex flex-wrap items-center gap-2",
                  isCanvasExportView &&
                    "pointer-events-auto bg-white/95 backdrop-blur-md border border-gray-200/90 shadow-md rounded-xl p-1.5"
                )}
              >
                {renderSaveControl(true)}
                {isCanvasExportView && renderExportControl()}
                {renderFullscreenToggle(false)}
              </div>
            </div>
          )}

          {treeData && isCanvasExportView && !isExportScrolledOut && !isCanvasFullscreen && (
            <div
              data-html2canvas-ignore="true"
              className="absolute top-4 right-4 z-20 flex items-center gap-2"
            >
              {renderSaveControl(false)}
              {renderExportControl()}
              {renderFullscreenToggle(false)}
            </div>
          )}

          {treeData && hasActiveFilters && filteredUrlCount === 0 && (
            <div className="absolute inset-0 z-10 bg-white/95 flex flex-col items-center justify-center p-6 text-center">
              <Filter className="h-12 w-12 text-gray-300 mb-3" />
              <p className="text-base font-semibold text-gray-800">No URLs match the current filters</p>
              <p className="text-sm text-gray-500 mt-1 max-w-md">
                Try expanding the Time Range or selecting additional URL types from the Filter dropdown.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-4 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
              >
                Reset Filters
              </button>
            </div>
          )}

          {!treeData && loading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-white">
              <div className="w-full max-w-md space-y-4">
                <div className="mx-auto w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-gray-900">
                    Generating Sitemap Mindmap
                  </h3>
                  <p className="text-sm text-gray-600 mt-1">
                    {step || "Analyzing selected sitemaps..."}
                  </p>
                </div>

                <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 text-left">
                  <div className="flex items-center justify-between text-xs font-medium text-gray-500 uppercase tracking-wider">
                    <span>Estimated Time Remaining</span>
                    <span className="tabular-nums text-gray-700">{analysisEta.progressPercent}%</span>
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-2">
                    <div className="text-2xl font-bold text-blue-700 tabular-nums">
                      {analysisEta.almostDone
                        ? "Finalizing..."
                        : analysisEta.remainingSeconds !== null
                        ? `~${formatRemainingDuration(analysisEta.remainingSeconds)}`
                        : "Calculating..."}
                    </div>
                    <div className="text-xs text-gray-500 tabular-nums">
                      Elapsed {formatRemainingDuration(analysisEta.elapsedSeconds)}
                    </div>
                  </div>
                  <div className="mt-3 h-2 w-full bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full transition-all duration-500 ease-out"
                      style={{ width: `${analysisEta.progressPercent}%` }}
                    />
                  </div>
                  <p className="mt-2.5 text-xs text-gray-500 tabular-nums">
                    {[
                      analysisEta.sitemapCount ? `${analysisEta.sitemapCount} sitemap${analysisEta.sitemapCount > 1 ? "s" : ""} selected` : null,
                      analysisEta.totalUrls
                        ? analysisEta.processedUrls > 0
                          ? `${analysisEta.processedUrls}/${analysisEta.totalUrls} URLs mapped`
                          : `${analysisEta.totalUrls} URLs`
                        : null,
                      analysisEta.totalEstimatedSeconds ? `Est. total ~${formatRemainingDuration(analysisEta.totalEstimatedSeconds)}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>

                <p className="text-xs text-gray-400">
                  Feel free to switch tabs or do other work — your mindmap will render automatically once ready.
                </p>
              </div>
            </div>
          )}

          {!treeData && !loading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-400 p-6 text-center">
              <MapIcon className="h-16 w-16 mb-4 opacity-20" />
              <p className="text-lg font-medium text-gray-500">No data to display</p>
              <p className="text-sm mt-1">Enter a website domain or sitemap URL above to generate a mindmap.</p>
              {user && backlogItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBacklogOpen(true)}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                >
                  <History className="h-4 w-4" />
                  <span>Open from Back Log ({backlogItems.length} saved)</span>
                </button>
              )}
            </div>
          )}
          
          {mindmapTreeData && !(hasActiveFilters && filteredUrlCount === 0) && viewMode === "horizontal-mindmap" && (
            <BilateralMindmap
              data={mindmapTreeData}
              width={dimensions.width}
              height={dimensions.height}
            />
          )}

          {mindmapTreeData && !(hasActiveFilters && filteredUrlCount === 0) && viewMode === "right-mindmap" && (
            <RightMindmap
              data={mindmapTreeData}
              width={dimensions.width}
              height={dimensions.height}
            />
          )}

          {mindmapTreeData && !(hasActiveFilters && filteredUrlCount === 0) && viewMode === "vertical-mindmap" && (
            <VerticalMindmap
              data={mindmapTreeData}
              width={dimensions.width}
              height={dimensions.height}
            />
          )}

          {filteredTreeData && !(hasActiveFilters && filteredUrlCount === 0) && viewMode === "insights" && (
            <InsightsPanel
              domain={siteFilePrefix}
              timeRangeLabel={timeRangeDisplayLabel}
              totalUrls={filteredUrlCount}
              hasTraffic={Boolean(trafficDataset)}
              trafficDataset={trafficDataset}
              clusterMetrics={insightsAnalytics.clusterMetrics}
              funnelCounts={insightsAnalytics.funnelCounts}
              intentCounts={insightsAnalytics.intentCounts}
              pages={insightsAnalytics.pages}
              aiReport={insightsReport}
              aiLoading={insightsLoading}
              aiError={insightsError}
              onGenerateAiReport={handleGenerateAiInsights}
              onOpenTrafficModal={() => setTrafficModalOpen(true)}
              onDownloadCsv={handleDownloadCSV}
              onDownloadXmind={() => void handleDownload("xmind")}
            />
          )}

          {treeData && viewMode === "editor" && (
            <ClusterEditorPanel
              treeData={treeData}
              enrichedTrafficByUrl={insightsAnalytics.enrichedTrafficByUrl}
              onUpdateTreeData={(nextTree) => {
                setTreeData(nextTree);
                setActiveAnalysisId(null);
              }}
              onSaveToBacklog={handleSaveCurrentToBacklog}
              savingToBacklog={savingToBacklog}
            />
          )}

          {filteredTreeData && !(hasActiveFilters && filteredUrlCount === 0) && viewMode === "table" && (
            <SitemapDataTable
              rows={tableData}
              hasTraffic={Boolean(trafficDataset)}
              trafficSourceLabel={trafficDataset?.sourceLabel}
              copied={copied}
              onCopyTable={handleCopyTable}
              onDownloadCSV={handleDownloadCSV}
              onOpenTrafficModal={() => setTrafficModalOpen(true)}
              onChangeUrlType={handleChangeUrlType}
              extraToolbarActions={
                <>
                  {!isExportScrolledOut && !isCanvasFullscreen && renderSaveControl(true)}
                  {!isCanvasFullscreen && renderFullscreenToggle(true)}
                </>
              }
            />
          )}

          {filteredTreeData && !(hasActiveFilters && filteredUrlCount === 0) && viewMode === "2d-tree" && (
            <div className="w-full h-full absolute inset-0 bg-white tree-wrapper">
              <ForceGraph2D
                ref={fg2dRef}
                width={dimensions.width}
                height={dimensions.height}
                graphData={graphData}
                nodeRelSize={6}
                linkColor={() => '#cccccc'}
                linkWidth={1}
                nodeLabel={(node: any) => {
                  if (!node.url) {
                    const isSm = node.nodeKind === "sitemap-type";
                    return `<div style="background: ${isSm ? "#4f46e5" : "#7cb342"}; color: white; padding: 10px; border-radius: 4px; font-family: sans-serif; font-size: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);"><b>${isSm ? "Sitemap Type" : "Category"}:</b> ${node.name}</div>`;
                  }
                  return `
                    <div style="background: #7cb342; color: white; padding: 12px; border-radius: 4px; font-family: sans-serif; font-size: 12px; max-width: 400px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); white-space: normal; line-height: 1.4;">
                      <div style="margin-bottom: 4px;"><b>URL:</b> ${node.url}</div>
                      <div style="margin-bottom: 4px;"><b>Page Title:</b> ${node.name}</div>
                      <div style="margin-bottom: 4px;"><b>Response Code:</b> ${node.responseCode}</div>
                      <div style="margin-bottom: 4px;"><b>H1:</b> ${node.h1}</div>
                      <div style="margin-bottom: 4px;"><b>H2:</b> ${node.h2}</div>
                      <div style="margin-bottom: 4px;"><b>Crawl Depth:</b> ${node.crawlDepth}</div>
                      <div style="margin-bottom: 4px;"><b>Unique Inlinks:</b> ${node.uniqueInlinks}</div>
                      <div style="margin-bottom: 4px;"><b>Unique Outlinks:</b> ${node.uniqueOutlinks}</div>
                      <div style="margin-bottom: 4px;"><b>Followed Outlinks:</b> ${node.followedOutlinks}</div>
                      <div style="margin-bottom: 4px;"><b>% of Total:</b> ${node.percentOfTotal}</div>
                      <div><b>Word Count:</b> ${node.wordCount}</div>
                    </div>
                  `;
                }}
                nodeCanvasObject={(node: any, ctx: any, globalScale: any) => {
                  const size = node.val * 1.5;
                  
                  // Draw circle
                  ctx.beginPath();
                  ctx.arc(node.x, node.y, size, 0, 2 * Math.PI, false);
                  ctx.fillStyle = node.nodeKind === "sitemap-type" ? '#4f46e5' : (node.isRed ? '#d32f2f' : '#689f38');
                  ctx.fill();

                  // Draw text
                  const label = node.name;
                  const fontSize = 12 / globalScale;
                  ctx.font = `${fontSize}px "Google Sans", "Open Sans", sans-serif`;
                  ctx.fillStyle = '#000000';
                  ctx.textAlign = 'left';
                  ctx.textBaseline = 'middle';
                  ctx.fillText(label, node.x + size + 2, node.y);
                }}
              />
            </div>
          )}

          {filteredTreeData && !(hasActiveFilters && filteredUrlCount === 0) && viewMode === "3d-tree" && (
            <div className="w-full h-full absolute inset-0 tree-wrapper" style={{ backgroundColor: '#2f2f2f' }}>
              <ForceGraph3D
                ref={fg3dRef}
                width={dimensions.width}
                height={dimensions.height}
                graphData={graphData}
                nodeRelSize={6}
                nodeVal={(node: any) => node.val}
                nodeColor={(node: any) => node.nodeKind === "sitemap-type" ? '#6366f1' : (node.isRed ? '#c92d2d' : '#457118')}
                linkColor={() => 'rgba(255,255,255,0.4)'}
                linkWidth={0.5}
                nodeLabel={(node: any) => {
                  if (!node.url) {
                    const isSm = node.nodeKind === "sitemap-type";
                    return `<div style="background: ${isSm ? "#4f46e5" : "#7cb342"}; color: white; padding: 10px; border-radius: 4px; font-family: sans-serif; font-size: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);"><b>${isSm ? "Sitemap Type" : "Category"}:</b> ${node.name}</div>`;
                  }
                  return `
                    <div style="background: #7cb342; color: white; padding: 12px; border-radius: 4px; font-family: sans-serif; font-size: 12px; max-width: 400px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); white-space: normal; line-height: 1.4;">
                      <div style="margin-bottom: 4px;"><b>URL:</b> ${node.url}</div>
                      <div style="margin-bottom: 4px;"><b>Page Title:</b> ${node.name}</div>
                      <div style="margin-bottom: 4px;"><b>Response Code:</b> ${node.responseCode}</div>
                      <div style="margin-bottom: 4px;"><b>H1:</b> ${node.h1}</div>
                      <div style="margin-bottom: 4px;"><b>H2:</b> ${node.h2}</div>
                      <div style="margin-bottom: 4px;"><b>Crawl Depth:</b> ${node.crawlDepth}</div>
                      <div style="margin-bottom: 4px;"><b>Unique Inlinks:</b> ${node.uniqueInlinks}</div>
                      <div style="margin-bottom: 4px;"><b>Unique Outlinks:</b> ${node.uniqueOutlinks}</div>
                      <div style="margin-bottom: 4px;"><b>Followed Outlinks:</b> ${node.followedOutlinks}</div>
                      <div style="margin-bottom: 4px;"><b>% of Total:</b> ${node.percentOfTotal}</div>
                      <div><b>Word Count:</b> ${node.wordCount}</div>
                    </div>
                  `;
                }}
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

