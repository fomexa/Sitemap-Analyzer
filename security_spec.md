# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants & Master Source of Truth

1. **Master Source of Truth**: Every saved sitemap analysis lives at `/analyses/{analysisId}` with an immutable `ownerId` matching `request.auth.uid`.
2. **Master Gate (Subcollection Sync)**: `/analyses/{analysisId}/payload/data` derives its authorization synchronously from its parent `/analyses/{analysisId}` document via `get()` / `getAfter()`. Only the verified owner of the parent analysis may read, create, or delete the payload.
3. **Atomic Pairing**: Creating `/analyses/{analysisId}` MUST happen in the same atomic batch as creating `/analyses/{analysisId}/payload/data` (`existsAfter`), and deleting `/analyses/{analysisId}` MUST atomically remove `/analyses/{analysisId}/payload/data` (`!existsAfter`).
4. **Verified Identity & Zero PII**: All reads and writes require an authenticated, email-verified user (`request.auth != null && request.auth.token.email_verified == true`). No user PII (email, phone, address) is stored in Firestore collections.
5. **Immutable Audit Fields & Server Timestamps**: `ownerId`, `createdAt`, `domain`, `sourceInput`, `sitemapUrls`, `urlCount`, and `clusterCount` cannot be modified after creation. `createdAt` (on create) and `updatedAt` (on create/update) MUST strictly equal `request.time`.
6. **Strict Schema & Size Boundaries**: Every string and array is strictly bounded (`maxLength` / `.size()`). No shadow fields (`hasOnly`), no JSON.stringify blobs, and `list` queries strictly enforce `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Action | Expected Result |
|---|---------------|-------------|----------------------------|-----------------|
| 1 | **Unauthenticated Read/Write** | `/analyses/analysis_1` | Create or get with `auth == null` | `PERMISSION_DENIED` |
| 2 | **Unverified Email Spoof** | `/analyses/analysis_1` | Write with `auth.uid = "u1"`, `email_verified = false` | `PERMISSION_DENIED` |
| 3 | **Identity Spoofing on Create** | `/analyses/analysis_2` | `{ ownerId: "victim_uid", ... }` signed in as `"attacker_uid"` | `PERMISSION_DENIED` |
| 4 | **Shadow / Ghost Field Injection** | `/analyses/analysis_3` | Valid payload + `{ isAdmin: true }` | `PERMISSION_DENIED` |
| 5 | **Path ID Poisoning** | `/analyses/bad..id$with/spaces` | Document ID > 128 chars or invalid regex characters | `PERMISSION_DENIED` |
| 6 | **Client Timestamp Forgery** | `/analyses/analysis_4` | `createdAt: Timestamp(2020-01-01)` (`!= request.time`) | `PERMISSION_DENIED` |
| 7 | **Immutable Owner/CreatedAt Tampering** | `/analyses/analysis_1` | Update changing `ownerId` or `createdAt` | `PERMISSION_DENIED` |
| 8 | **Value Poisoning on Allowed Update Key** | `/analyses/analysis_1` | Update `title` to a 500-char string (exceeds 180 limit) or boolean | `PERMISSION_DENIED` |
| 9 | **Disallowed Field Update (Action Bypass)** | `/analyses/analysis_1` | Update `urlCount` or `domain` on existing analysis | `PERMISSION_DENIED` |
| 10 | **Cross-Tenant List Scraping** | `/analyses` | `list` query without `where("ownerId", "==", auth.uid)` or querying victim docs | `PERMISSION_DENIED` |
| 11 | **Orphaned Metadata / Orphaned Payload** | `/analyses/orphan_1` | Create `/analyses/orphan_1` without atomic `/payload/data` (or vice versa) | `PERMISSION_DENIED` |
| 12 | **Cross-Tenant Subcollection Read & Oversized Array** | `/analyses/victim_doc/payload/data` | Attacker calls `get` on victim payload, or creates `sitemapUrls` with > 50 elements | `PERMISSION_DENIED` |
