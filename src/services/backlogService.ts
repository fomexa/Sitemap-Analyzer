import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType } from "../firebase";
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

// Schema constants synchronized verbatim with firebase-blueprint.json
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

function extractTimestampMs(value: unknown, fallbackMs: number): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (value && typeof value === "object" && typeof (value as any).toMillis === "function") {
    return (value as any).toMillis();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  return fallbackMs;
}

export async function saveAnalysisToBacklog(input: SaveAnalysisInput): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.uid || !ID_PATTERN.test(user.uid)) {
    throw new Error("Please sign in with Google to save analyses to your Back Log.");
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

  // Stay safely below Firestore's 1MB per-document limit
  const MAX_DOC_BYTES = 900_000;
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
      "This sitemap mindmap is too large (>900KB) to save as a single snapshot. Try saving a smaller subset of sitemaps."
    );
  }

  const analysisPath = `analyses/${analysisId}`;
  const analysisRef = doc(db, "analyses", analysisId);
  const payloadRef = doc(db, "analyses", analysisId, "payload", "data");

  try {
    const batch = writeBatch(db);
    const nowTs = serverTimestamp();

    batch.set(analysisRef, {
      ownerId: user.uid,
      domain: safeDomain,
      title: safeTitle,
      sourceInput: safeSourceInput,
      sitemapUrls: safeSitemapUrls,
      urlCount: safeUrlCount,
      clusterCount: safeClusterCount,
      viewMode: safeViewMode,
      note: safeNote,
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    batch.set(payloadRef, {
      ownerId: user.uid,
      analysisId,
      treeData: sanitizedTree,
      urlMetaList: sanitizedMetaList,
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    await batch.commit();
    return analysisId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, analysisPath);
  }
}

export function subscribeToBacklog(
  userId: string,
  onUpdate: (items: SavedAnalysisRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = "analyses";
  const q = query(collection(db, path), where("ownerId", "==", userId), limit(200));

  return onSnapshot(
    q,
    (snapshot) => {
      const nowFallback = Date.now();
      const items: SavedAnalysisRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdAtMs = extractTimestampMs(d.createdAt, nowFallback);
        const updatedAtMs = extractTimestampMs(d.updatedAt, createdAtMs);
        const viewMode: SavedViewMode = ALLOWED_VIEW_MODES.has(d.viewMode)
          ? d.viewMode
          : "horizontal-mindmap";

        return {
          id: docSnap.id,
          ownerId: String(d.ownerId || userId),
          domain: String(d.domain || "website"),
          title: String(d.title || d.domain || "Untitled Analysis"),
          sourceInput: String(d.sourceInput || d.domain || ""),
          sitemapUrls: Array.isArray(d.sitemapUrls) ? d.sitemapUrls.map(String) : [],
          urlCount: Number(d.urlCount || 0),
          clusterCount: Number(d.clusterCount || 0),
          viewMode,
          note: String(d.note || ""),
          createdAtMs,
          updatedAtMs,
        };
      });

      // Sort newest first by Date/Time
      items.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

export async function loadAnalysisPayload(analysisId: string): Promise<LoadedAnalysisPayload> {
  const path = `analyses/${analysisId}/payload/data`;
  try {
    const snap = await getDoc(doc(db, "analyses", analysisId, "payload", "data"));
    if (!snap.exists()) {
      throw new Error("Saved mindmap payload could not be found.");
    }
    const data = snap.data();
    const urlMetaMap: Record<string, SitemapUrlMeta> = {};
    if (Array.isArray(data.urlMetaList)) {
      for (const entry of data.urlMetaList) {
        if (entry && typeof entry.url === "string" && entry.url) {
          urlMetaMap[entry.url] = {
            ...(entry.lastmod ? { lastmod: String(entry.lastmod) } : {}),
            ...(entry.sourceSitemap ? { sourceSitemap: String(entry.sourceSitemap) } : {}),
          };
        }
      }
    }
    return {
      treeData: data.treeData,
      urlMetaMap,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateAnalysisMeta(
  analysisId: string,
  updates: { title: string; note: string }
): Promise<void> {
  const path = `analyses/${analysisId}`;
  const safeTitle = clampString(updates.title, BACKLOG_CONSTRAINTS.TITLE_MAX);
  if (!safeTitle) {
    throw new Error("Title cannot be empty.");
  }
  const safeNote = clampString(updates.note, BACKLOG_CONSTRAINTS.NOTE_MAX, "");

  try {
    await updateDoc(doc(db, "analyses", analysisId), {
      title: safeTitle,
      note: safeNote,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateAnalysisViewMode(
  analysisId: string,
  viewMode: SavedViewMode
): Promise<void> {
  const path = `analyses/${analysisId}`;
  const safeViewMode: SavedViewMode = ALLOWED_VIEW_MODES.has(viewMode)
    ? viewMode
    : "horizontal-mindmap";
  try {
    await updateDoc(doc(db, "analyses", analysisId), {
      viewMode: safeViewMode,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAnalysisFromBacklog(analysisId: string): Promise<void> {
  const path = `analyses/${analysisId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, "analyses", analysisId, "payload", "data"));
    batch.delete(doc(db, "analyses", analysisId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
