/**
 * Security Rules Verification Suite — "Dirty Dozen" Adversarial Payloads
 *
 * This suite documents and verifies all 12 adversarial payloads against the
 * ruleset defined in `firestore.rules` (for execution with @firebase/rules-unit-testing
 * against the local Firestore Emulator when available).
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: "get" | "list" | "create" | "update" | "delete";
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  atomicPair?: boolean;
  expected: "PERMISSION_DENIED";
}

const VALID_SERVER_TIME_SENTINEL = "__SERVER_TIMESTAMP__";

export const VALID_ANALYSIS_BASE = {
  ownerId: "user_alice",
  domain: "example.com",
  title: "example.com — 2 sitemaps",
  sourceInput: "example.com",
  sitemapUrls: ["https://example.com/page-sitemap.xml"],
  urlCount: 42,
  clusterCount: 6,
  viewMode: "horizontal-mindmap",
  note: "",
  createdAt: VALID_SERVER_TIME_SENTINEL,
  updatedAt: VALID_SERVER_TIME_SENTINEL,
};

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: "Unauthenticated create blocked",
    operation: "create",
    path: "/analyses/analysis_1",
    auth: null,
    payload: VALID_ANALYSIS_BASE,
    atomicPair: true,
    expected: "PERMISSION_DENIED",
  },
  {
    id: 2,
    name: "Unverified email blocked",
    operation: "create",
    path: "/analyses/analysis_2",
    auth: { uid: "user_alice", email_verified: false },
    payload: VALID_ANALYSIS_BASE,
    atomicPair: true,
    expected: "PERMISSION_DENIED",
  },
  {
    id: 3,
    name: "Identity spoofing (ownerId mismatch) blocked",
    operation: "create",
    path: "/analyses/analysis_3",
    auth: { uid: "user_mallory", email_verified: true },
    payload: { ...VALID_ANALYSIS_BASE, ownerId: "user_alice" },
    atomicPair: true,
    expected: "PERMISSION_DENIED",
  },
  {
    id: 4,
    name: "Shadow / ghost field injection blocked",
    operation: "create",
    path: "/analyses/analysis_4",
    auth: { uid: "user_alice", email_verified: true },
    payload: { ...VALID_ANALYSIS_BASE, isAdmin: true },
    atomicPair: true,
    expected: "PERMISSION_DENIED",
  },
  {
    id: 5,
    name: "Path variable ID poisoning blocked",
    operation: "create",
    path: `/analyses/${"a".repeat(160)}`,
    auth: { uid: "user_alice", email_verified: true },
    payload: VALID_ANALYSIS_BASE,
    atomicPair: true,
    expected: "PERMISSION_DENIED",
  },
  {
    id: 6,
    name: "Client-forged timestamp blocked",
    operation: "create",
    path: "/analyses/analysis_6",
    auth: { uid: "user_alice", email_verified: true },
    payload: { ...VALID_ANALYSIS_BASE, createdAt: "2020-01-01T00:00:00.000Z" },
    atomicPair: true,
    expected: "PERMISSION_DENIED",
  },
  {
    id: 7,
    name: "Immutable ownerId tampering on update blocked",
    operation: "update",
    path: "/analyses/analysis_existing",
    auth: { uid: "user_alice", email_verified: true },
    payload: { ...VALID_ANALYSIS_BASE, ownerId: "user_bob" },
    expected: "PERMISSION_DENIED",
  },
  {
    id: 8,
    name: "Value poisoning on whitelisted title field blocked",
    operation: "update",
    path: "/analyses/analysis_existing",
    auth: { uid: "user_alice", email_verified: true },
    payload: { ...VALID_ANALYSIS_BASE, title: "x".repeat(300) },
    expected: "PERMISSION_DENIED",
  },
  {
    id: 9,
    name: "Action bypass updating immutable urlCount blocked",
    operation: "update",
    path: "/analyses/analysis_existing",
    auth: { uid: "user_alice", email_verified: true },
    payload: { ...VALID_ANALYSIS_BASE, urlCount: 999999 },
    expected: "PERMISSION_DENIED",
  },
  {
    id: 10,
    name: "Cross-tenant list scraping without ownerId filter blocked",
    operation: "list",
    path: "/analyses",
    auth: { uid: "user_mallory", email_verified: true },
    expected: "PERMISSION_DENIED",
  },
  {
    id: 11,
    name: "Orphaned analysis creation without atomic payload blocked",
    operation: "create",
    path: "/analyses/analysis_orphan",
    auth: { uid: "user_alice", email_verified: true },
    payload: VALID_ANALYSIS_BASE,
    atomicPair: false,
    expected: "PERMISSION_DENIED",
  },
  {
    id: 12,
    name: "Oversized sitemapUrls array (>50) or cross-tenant payload read blocked",
    operation: "create",
    path: "/analyses/analysis_oversized",
    auth: { uid: "user_alice", email_verified: true },
    payload: {
      ...VALID_ANALYSIS_BASE,
      sitemapUrls: Array.from({ length: 55 }, (_, i) => `https://example.com/s-${i}.xml`),
    },
    atomicPair: true,
    expected: "PERMISSION_DENIED",
  },
];
