import { auth, supabase } from "../auth";
import { SitemapUrlMeta } from "./geminiService";

export type SavedViewMode =
  | "horizontal-mindmap"
  | "right-mindmap"
  | "vertical-mindmap"
  | "table"
  | "2d-tree"
  | "3d-tree";

const ALLOWED_VIEW_MODES: ReadonlySet<SavedViewMode> = new Set([
  "horizontal-mindmap",
  "right-mindmap",
  "vertical-mindmap",
  "table",
  "2d-tree",
  "3d-tree",
]);

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

// Schema constants mirrored by CHECK constraints on public.analyses (Supabase)
export const BACKLOG_CONSTRAINTS = {
  OWNER_ID_MAX: 128,
  DOMAIN_MAX: 255,
  TITLE_MAX: 180,
  SOURCE_INPUT_MAX: 500,
  SITEMAP_URLS_MAX_ITEMS: 50,
  SITEMAP_URL_MAX_LEN: 500,
  URL_COUNT_MAX: 50000,
  CLUSTER_COUNT_MAX: 5000,
  NOTE_MAX: 1000,
  TREE_CHILDREN_MAX: 500,
  URL_META_MAX_ITEMS: 2500,
} as const;

export interface SavedAnalysisRecord {
  id: string;
  ownerId: string;
  domain: string;
  title: string;
  sourceInput: string;
  sitemapUrls: string[];
  urlCount: number;
  clusterCount: number;
  viewMode: SavedViewMode;
  note: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SaveAnalysisInput {
  domain: string;
  title?: string;
  sourceInput: string;
  sitemapUrls: string[];
  urlCount: number;
  clusterCount: number;
  viewMode: SavedViewMode;
  note?: string;
  treeData: any;
  urlMetaMap: Record<string, SitemapUrlMeta>;
}

export interface LoadedAnalysisPayload {
  treeData: any;
  urlMetaMap: Record<string, SitemapUrlMeta>;
}

function clampString(val: unknown, maxLen: number, fallback = ""): string {
  const str = typeof val === "string" ? val.trim() : fallback;
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen);
}

function generateAnalysisId(): string {
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  const id = `an_${Date.now()}_${randomPart}`;
  return id.slice(0, BACKLOG_CONSTRAINTS.OWNER_ID_MAX);
}

function sanitizeTreeNode(node: any, depth = 0): Record<string, any> {
  const safeName = clampString(node?.name, 255, "Untitled") || "Untitled";
  const result: Record<string, any> = { name: safeName };

  if (typeof node?.url === "string" && node.url.trim()) {
    result.url = clampString(node.url, 1000);
  }
  if (typeof node?.priorityTag === "string" && node.priorityTag.trim()) {
    result.priorityTag = clampString(node.priorityTag, 32);
  }
  if (typeof node?.userNote === "string" && node.userNote.trim()) {
    result.userNote = clampString(node.userNote, 400);
  }

  if (depth < 8 && Array.isArray(node?.children) && node.children.length > 0) {
    const limitCount = depth === 0 ? BACKLOG_CONSTRAINTS.TREE_CHILDREN_MAX : 1000;
    result.children = node.children
      .slice(0, limitCount)
      .filter((child: any) => child && typeof child === "object")
      .map((child: any) => sanitizeTreeNode(child, depth + 1));
  }

  return result;
}

function sanitizeRootTree(treeData: any): { name: string; children: any[] } {
  const safeName = clampString(treeData?.name, BACKLOG_CONSTRAINTS.DOMAIN_MAX, "Website Map") || "Website Map";
  const rawChildren = Array.isArray(treeData?.children) ? treeData.children : [];
  const safeChildren = rawChildren
    .slice(0, BACKLOG_CONSTRAINTS.TREE_CHILDREN_MAX)
    .filter((child: any) => child && typeof child === "object")
    .map((child: any) => sanitizeTreeNode(child, 1));

  return {
    name: safeName,
    children: safeChildren,
  };
}

function sanitizeUrlMetaList(urlMetaMap: Record<string, SitemapUrlMeta>): Array<Record<string, string>> {
  const entries: Array<Record<string, string>> = [];
  for (const [urlKey, meta] of Object.entries(urlMetaMap || {})) {
    if (entries.length >= BACKLOG_CONSTRAINTS.URL_META_MAX_ITEMS) break;
    const cleanUrl = clampString(urlKey, 1000);
    if (!cleanUrl) continue;
    const item: Record<string, string> = { url: cleanUrl };
    if (meta?.lastmod && typeof meta.lastmod === "string") {
      item.lastmod = clampString(meta.lastmod, 64);
    }
    if (meta?.sourceSitemap && typeof meta.sourceSitemap === "string") {
      item.sourceSitemap = clampString(meta.sourceSitemap, 200);
    }
    entries.push(item);
  }
  return entries;
}

function estimatePayloadBytes(obj: unknown): number {
  try {
    return new Blob([JSON.stringify(obj)]).size;
  } catch {
    return 0;
  }
}

export async function saveAnalysisToBacklog(input: SaveAnalysisInput): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.uid || !ID_PATTERN.test(user.uid)) {
    throw new Error("Please sign in as admin to save analyses to the Back Log.");
  }

  const analysisId = generateAnalysisId();
  const safeDomain = clampString(input.domain, BACKLOG_CONSTRAINTS.DOMAIN_MAX, "website") || "website";
  const defaultTitle =
    input.sitemapUrls.length > 0
      ? `${safeDomain} (${input.sitemapUrls.length} sitemap${input.sitemapUrls.length > 1 ? "s" : ""})`
      : safeDomain;
  const safeTitle = clampString(input.title || defaultTitle, BACKLOG_CONSTRAINTS.TITLE_MAX, safeDomain) || safeDomain;
  const safeSourceInput = clampString(input.sourceInput, BACKLOG_CONSTRAINTS.SOURCE_INPUT_MAX, safeDomain);
  const safeSitemapUrls = (input.sitemapUrls || [])
    .filter((s) => typeof s === "string" && s.trim().length > 0)
    .slice(0, BACKLOG_CONSTRAINTS.SITEMAP_URLS_MAX_ITEMS)
    .map((s) => clampString(s, BACKLOG_CONSTRAINTS.SITEMAP_URL_MAX_LEN));

  const safeUrlCount = Math.min(
    BACKLOG_CONSTRAINTS.URL_COUNT_MAX,
    Math.max(0, Math.floor(Number(input.urlCount) || 0))
  );
  const safeClusterCount = Math.min(
    BACKLOG_CONSTRAINTS.CLUSTER_COUNT_MAX,
    Math.max(0, Math.floor(Number(input.clusterCount) || 0))
  );
  const safeViewMode: SavedViewMode = ALLOWED_VIEW_MODES.has(input.viewMode)
    ? input.viewMode
    : "horizontal-mindmap";
  const safeNote = clampString(input.note || "", BACKLOG_CONSTRAINTS.NOTE_MAX, "");

  const sanitizedTree = sanitizeRootTree(input.treeData);
  let sanitizedMetaList = sanitizeUrlMetaList(input.urlMetaMap);

  // Keep each saved snapshot (one Postgres row, sent as one HTTPS request) at a sane size
  const MAX_DOC_BYTES = 4_000_000;
  let payloadPreview = {
    ownerId: user.uid,
    analysisId,
    treeData: sanitizedTree,
    urlMetaList: sanitizedMetaList,
  };
  if (estimatePayloadBytes(payloadPreview) > MAX_DOC_BYTES && sanitizedMetaList.length > 0) {
    // First trim urlMetaList if payload is very large
    const ratio = MAX_DOC_BYTES / Math.max(1, estimatePayloadBytes(payloadPreview));
    sanitizedMetaList = sanitizedMetaList.slice(0, Math.max(0, Math.floor(sanitizedMetaList.length * ratio * 0.6)));
    payloadPreview = {
      ...payloadPreview,
      urlMetaList: sanitizedMetaList,
    };
  }
  if (estimatePayloadBytes(payloadPreview) > MAX_DOC_BYTES) {
    throw new Error(
      "This sitemap mindmap is too large (>4MB) to save as a single snapshot. Try saving a smaller subset of sitemaps."
    );
  }


  try {
    const { error } = await supabase.from("analyses").insert({
      id: analysisId,
      owner_id: user.uid,
      domain: safeDomain,
      title: safeTitle,
      source_input: safeSourceInput,
      sitemap_urls: safeSitemapUrls,
      url_count: safeUrlCount,
      cluster_count: safeClusterCount,
      view_mode: safeViewMode,
      note: safeNote,
      payload: { treeData: sanitizedTree, urlMetaList: sanitizedMetaList },
    });
    if (error) throw error;
    notifyBacklogChanged();
    return analysisId;
  } catch (error) {
    throw toBacklogError(error, "save");
  }
}

// ---- Supabase helpers -------------------------------------------------------

const LIST_COLUMNS =
  "id, owner_id, domain, title, source_input, sitemap_urls, url_count, cluster_count, view_mode, note, created_at, updated_at";

const changeListeners = new Set<() => void>();
function notifyBacklogChanged() {
  changeListeners.forEach((fn) => fn());
}

function toBacklogError(error: unknown, action: string): Error {
  const msg = (error as any)?.message || String(error);
  console.error(`Back Log ${action} failed:`, error);
  if (/row-level security|permission denied|JWT/i.test(msg)) {
    return new Error("This account is not allowed to use the Back Log (admin only). Please sign in again.");
  }
  return new Error(msg || `Could not ${action} Back Log item.`);
}

function toRecord(row: any): SavedAnalysisRecord {
  const createdAtMs = Date.parse(row.created_at) || Date.now();
  const updatedAtMs = Date.parse(row.updated_at) || createdAtMs;
  const viewMode: SavedViewMode = ALLOWED_VIEW_MODES.has(row.view_mode) ? row.view_mode : "horizontal-mindmap";
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    domain: String(row.domain || "website"),
    title: String(row.title || row.domain || "Untitled Analysis"),
    sourceInput: String(row.source_input || row.domain || ""),
    sitemapUrls: Array.isArray(row.sitemap_urls) ? row.sitemap_urls.map(String) : [],
    urlCount: Number(row.url_count || 0),
    clusterCount: Number(row.cluster_count || 0),
    viewMode,
    note: String(row.note || ""),
    createdAtMs,
    updatedAtMs,
  };
}

/**
 * Loads the user's Back Log (newest first) and reloads it after every save/update/delete
 * made from this tab. Returns an unsubscribe function (same contract as before).
 */
export function subscribeToBacklog(
  userId: string,
  onUpdate: (items: SavedAnalysisRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let active = true;
  const load = async () => {
    const { data, error } = await supabase
      .from("analyses")
      .select(LIST_COLUMNS)
      .eq("owner_id", userId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (!active) return;
    if (error) {
      onError?.(toBacklogError(error, "load"));
      return;
    }
    onUpdate((data || []).map(toRecord));
  };
  changeListeners.add(load);
  void load();
  return () => {
    active = false;
    changeListeners.delete(load);
  };
}

export async function loadAnalysisPayload(analysisId: string): Promise<LoadedAnalysisPayload> {
  const { data, error } = await supabase.from("analyses").select("payload").eq("id", analysisId).maybeSingle();
  if (error) throw toBacklogError(error, "open");
  if (!data?.payload) {
    throw new Error("Saved mindmap payload could not be found.");
  }
  const payload = data.payload as { treeData: any; urlMetaList?: Array<Record<string, string>> };
  const urlMetaMap: Record<string, SitemapUrlMeta> = {};
  if (Array.isArray(payload.urlMetaList)) {
    for (const entry of payload.urlMetaList) {
      if (entry && typeof entry.url === "string" && entry.url) {
        urlMetaMap[entry.url] = {
          ...(entry.lastmod ? { lastmod: String(entry.lastmod) } : {}),
          ...(entry.sourceSitemap ? { sourceSitemap: String(entry.sourceSitemap) } : {}),
        };
      }
    }
  }
  return { treeData: payload.treeData, urlMetaMap };
}

export async function updateAnalysisMeta(
  analysisId: string,
  updates: { title: string; note: string }
): Promise<void> {
  const safeTitle = clampString(updates.title, BACKLOG_CONSTRAINTS.TITLE_MAX);
  if (!safeTitle) {
    throw new Error("Title cannot be empty.");
  }
  const safeNote = clampString(updates.note, BACKLOG_CONSTRAINTS.NOTE_MAX, "");
  const { error } = await supabase.from("analyses").update({ title: safeTitle, note: safeNote }).eq("id", analysisId);
  if (error) throw toBacklogError(error, "update");
  notifyBacklogChanged();
}

export async function updateAnalysisViewMode(analysisId: string, viewMode: SavedViewMode): Promise<void> {
  const safeViewMode: SavedViewMode = ALLOWED_VIEW_MODES.has(viewMode) ? viewMode : "horizontal-mindmap";
  const { error } = await supabase.from("analyses").update({ view_mode: safeViewMode }).eq("id", analysisId);
  if (error) throw toBacklogError(error, "update");
  notifyBacklogChanged();
}

export async function deleteAnalysisFromBacklog(analysisId: string): Promise<void> {
  const { error } = await supabase.from("analyses").delete().eq("id", analysisId);
  if (error) throw toBacklogError(error, "delete");
  notifyBacklogChanged();
}
