import { FunnelStage, SearchIntent } from "../types/seo";

export function normalizeUrlKey(rawUrl: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    let pathname = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    if (!pathname) pathname = "/";
    return `${host}${pathname}`;
  } catch {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("?")[0]
      .split("#")[0]
      .replace(/\/+$/, "");
  }
}

export function formatCompactNumber(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(0)}K`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${Math.round(abs).toLocaleString()}`;
}

export function classifyUrlFunnelAndIntent(params: {
  url: string;
  title?: string;
  urlType?: string;
  clusterName?: string;
  topKeyword?: string;
}): { funnelStage: FunnelStage; searchIntent: SearchIntent } {
  const haystack = [
    params.url || "",
    params.title || "",
    params.urlType || "",
    params.clusterName || "",
    params.topKeyword || "",
  ]
    .join(" ")
    .toLowerCase();

  let pathname = "";
  try {
    pathname = new URL(params.url).pathname.toLowerCase();
  } catch {
    pathname = (params.url || "").toLowerCase();
  }

  // Navigational check (home, legal, login, account, about, careers, author)
  if (
    pathname === "/" ||
    pathname === "" ||
    /\b(privacy|terms|cookie|legal|disclaimer|login|sign-in|signin|register|account|careers|jobs|about-us|\/about\/?$|team|press|sitemap)\b/.test(
      haystack
    )
  ) {
    if (/\b(contact|demo|book|quote|consultation|pricing)\b/.test(haystack)) {
      return { funnelStage: "BOFU", searchIntent: "Transactional" };
    }
    return { funnelStage: "TOFU", searchIntent: "Navigational" };
  }

  // BOFU + Transactional signals
  if (
    /\b(pricing|price|cost|quote|demo|book-a|book-call|consultation|free-trial|trial|buy|order|shop|checkout|signup|sign-up|get-started|contact|hire|request|agency|service|services|product|products|calculator|packages|plans|subscription|enroll)\b/.test(
      haystack
    )
  ) {
    return { funnelStage: "BOFU", searchIntent: "Transactional" };
  }

  // MOFU + Commercial signals
  if (
    /\b(vs|versus|compare|comparison|alternative|alternatives|best-|top-\d|review|reviews|case-stud|case_stud|use-case|use_case|solution|solutions|industry|industries|enterprise|for-teams|workflow|template|templates|checklist|toolkit|roi|benchmark|integration|integrations|features|platform|software|tool|tools|ebook|whitepaper|webinar|portfolio|examples)\b/.test(
      haystack
    )
  ) {
    return { funnelStage: "MOFU", searchIntent: "Commercial" };
  }

  // Explicit blog/article/category/tag/guide -> TOFU + Informational
  if (
    /\b(blog|post|posts|article|articles|guide|guides|how-to|what-is|why-|tips|tutorial|glossary|definition|learn|academy|resources|insights|news|trends|statistics|category|tag|faq|faqs)\b/.test(
      haystack
    )
  ) {
    return { funnelStage: "TOFU", searchIntent: "Informational" };
  }

  // Fallback based on URL type
  const typeLower = (params.urlType || "").toLowerCase();
  if (["service", "product"].includes(typeLower)) {
    return { funnelStage: "BOFU", searchIntent: "Transactional" };
  }
  if (["use case", "case studies", "ebook", "page"].includes(typeLower)) {
    return { funnelStage: "MOFU", searchIntent: "Commercial" };
  }

  return { funnelStage: "TOFU", searchIntent: "Informational" };
}
