import React, { useState } from "react";
import {
  X,
  Compass,
  Calendar,
  Download,
  Layers,
  ShieldAlert,
  CheckCircle2,
  ArrowRight,
  Sparkles,
  Copy,
  Check,
  Paperclip,
} from "lucide-react";
import { cn } from "../lib/utils";

interface BestPracticesModalProps {
  open: boolean;
  onClose: () => void;
}

type PracticeTab = "all" | "prompts" | "competitor" | "freshness" | "exports";

interface PlaybookItem {
  id: string;
  category: "competitor" | "freshness" | "exports";
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  tag: string;
  summary: string;
  steps: string[];
}

interface PromptKitItem {
  id: string;
  title: string;
  tag: string;
  purpose: string;
  attachments: string[];
  instructions: string[];
  prompt: string;
}

const PLAYBOOKS: PlaybookItem[] = [
  {
    id: "competitor-structure",
    category: "competitor",
    icon: Compass,
    title: "Audit Any Website or Competitor Structure",
    tag: "Mindmap (Bilateral - Both Sides)",
    summary:
      "Map how competitors organize core product pillars, landing pages, and topic clusters in one balanced screen.",
    steps: [
      "Enter a bare domain (for example, competitor.com) and click Find Sitemaps to automatically discover standard sitemaps, robots.txt entries, and nested sitemap indexes.",
      "Select page-sitemap.xml, post-sitemap.xml, or combine multiple sitemaps with checkboxes, then generate the Bilateral Mindmap.",
      "Use Fit to Screen or export as Chrome HTML Document (e.g. competitor.com-sitemap-horizontal-mindmap.html) to inspect pillar hierarchies and URL depth side by side.",
    ],
  },
  {
    id: "fresh-content-30d",
    category: "freshness",
    icon: Calendar,
    title: "Spot Newly Published Content (Last 7 / 30 Days)",
    tag: "Filter → Time Range + URL Type",
    summary:
      "See exactly which posts, pages, or case studies a website published or updated recently without manual crawling.",
    steps: [
      "Open the Filter dropdown above the mindmap and set Time Range to Last 30 days (or Last 7 days / Custom Range).",
      "Narrow URL Type to Post, Blog, Case Studies, or Page based on the sitemaps you analyzed.",
      "Switch to Data Table to copy the exact list of recent URLs with publish/update dates, or view the filtered mindmap to spot new content themes.",
    ],
  },
  {
    id: "xmind-architecture",
    category: "exports",
    icon: Layers,
    title: "Reorganize & Workshop Site Architecture in XMind",
    tag: "Export → .xmind",
    summary:
      "Turn analyzed sitemaps into an editable XMind workbook for SEO topic clustering, IA redesigns, and team planning.",
    steps: [
      "Choose your preferred layout (Bilateral, Right-side, or Vertical) and apply any URL Type or Time Range filters first.",
      "Click Export → XMind (.xmind). Every page node keeps its clickable hyperlink inside XMind.",
      "Open the saved domain-prefixed .xmind file in XMind Desktop or Web to drag-and-drop branches, annotate tasks, or plan new content silos.",
    ],
  },
  {
    id: "interactive-html-share",
    category: "exports",
    icon: Download,
    title: "Share Interactive Audits With Clients & Stakeholders",
    tag: "Export → Chrome HTML Document",
    summary:
      "Send a self-contained interactive file that works offline in any browser with full pan, zoom, collapse, and view switching.",
    steps: [
      "Click Export → Chrome HTML Document to save a domain-named file (such as site.com-sitemap-horizontal-mindmap.html).",
      "Recipients can switch between Bilateral, Right-side, Vertical, 2D/3D Tree, and searchable Table views directly in Chrome without logging in.",
      "Use PNG or JPG export when you need a quick static snapshot for slides, or Markdown (.md) to paste structured outlines into docs.",
    ],
  },
  {
    id: "protected-sites",
    category: "competitor",
    icon: ShieldAlert,
    title: "Analyze Sites With Strict Bot / Cloudflare Protection",
    tag: "Paste XML / URLs or Upload",
    summary:
      "If a target site returns HTTP 403 during automated scanning, you can still visualize its full structure in seconds.",
    steps: [
      "Click the external-link icon next to any blocked sitemap in the Discovered Sitemaps list to open the XML directly in your browser.",
      "Copy the XML (or save it as .xml) and switch to the Paste XML / URLs or Upload tab.",
      "Paste or upload the file—all URLs and <lastmod> dates are extracted cleanly for filtering, visualization, and export.",
    ],
  },
];

const PROMPT_KITS: PromptKitItem[] = [
  {
    id: "prompt-competitor-teardown",
    title: "Competitor Content Strategy & Positioning Audit",
    tag: "Competitor Analysis",
    purpose:
      "Reverse-engineer a competitor's core product pillars, buyer funnel balance (TOFU/MOFU/BOFU), and primary conversion landing pages from their full sitemap.",
    attachments: [
      "competitor.com-sitemap-data.csv (from Data Table → Download CSV)",
      "Optional: competitor.com-sitemap-horizontal-mindmap.md (Export → Markdown for hierarchy context)",
    ],
    instructions: [
      "Analyze the competitor's domain and select their core sitemaps (e.g., page-sitemap.xml, post-sitemap.xml, service-sitemap.xml).",
      "Switch to Data Table → Download CSV (keeps Title, Type, Last Modified, Category Path, and URL).",
      "Attach the CSV (and optional .md outline) to your AI assistant, fill in the bracketed fields, and run the prompt below.",
    ],
    prompt: `Act as a Senior SEO & Product Marketing Strategist. I have attached the analyzed sitemap data (CSV / Markdown) for [Competitor Domain]. Our business offers [Your Product / Service] targeting [Target Audience].

Please analyze the attached file and deliver:
1. Core Topic Pillars & Architecture: Group their pages into 5–8 major strategic pillars and show how deep each pillar is (number of URLs & URL types).
2. Funnel Distribution (TOFU / MOFU / BOFU): Estimate the share of educational blog posts vs. comparison/use-case pages vs. high-intent conversion pages.
3. Monetization & Conversion Focus: Identify their highest-priority service, product, demo, and lead-magnet URLs.
4. Strategic Strengths & Blind Spots: Highlight 3 areas where their site structure is strong and 5 concrete opportunities where [Your Domain] can out-position them.`,
  },
  {
    id: "prompt-content-gap",
    title: "Multi-Competitor Content Gap & Topic Cluster Roadmap",
    tag: "Content Gap & SEO",
    purpose:
      "Compare your site's URL coverage directly against 1–3 competitors to uncover missing topic clusters, landing pages, and high-intent content opportunities.",
    attachments: [
      "yourdomain.com-sitemap-data.csv (your website baseline)",
      "competitor1.com-sitemap-data.csv (+ competitor2.com-sitemap-data.csv if comparing multiple)",
    ],
    instructions: [
      "Run Sitemap Mindmap on your domain and each competitor separately, downloading the CSV from Data Table for each site.",
      "Attach all CSV files in one prompt so the AI can cross-reference Category Paths, Page Titles, and URL Types.",
      "Specify your business priorities inside the brackets before running.",
    ],
    prompt: `Act as an SEO Content Director. I attached sitemap CSV exports for our website ([Your Domain]) and our competitors ([Competitor 1], [Competitor 2]). Each file contains Title, Type, Last Modified, Category Path, and URL.

Cross-reference our URLs against the competitors and produce:
1. Missing Content Pillars: Topic clusters or solution verticals that competitors cover extensively but we lack completely.
2. High-Intent Landing Page Gaps: Specific BOFU pages (Use Cases, Industries, Comparisons, Pricing/Calculators, Case Studies) we should build.
3. Prioritized 90-Day Content Roadmap: A markdown table of 15 recommended new pages/articles with: Suggested Title, Target Funnel Stage, Recommended URL Slug, Parent Category Cluster, and Priority (High/Medium).`,
  },
  {
    id: "prompt-30d-velocity",
    title: "Recent Publishing Radar & Campaign Detector (Last 7 / 30 / 90 Days)",
    tag: "Content Freshness",
    purpose:
      "Track what content a competitor or industry leader actively published or updated recently to spot new campaigns, product pushes, and seasonal SEO bets.",
    attachments: [
      "Filtered CSV: Filter → Time Range (Last 30 days or Last 90 days) → Data Table → Download CSV",
      "Or Copy Table directly into the prompt if fewer than 100 rows",
    ],
    instructions: [
      "Open the Filter dropdown above the mindmap and set Time Range to Last 30 days (or Custom Date Range).",
      "Optionally filter URL Type (e.g., Post, Case Studies, Ebook) to isolate editorial or product updates.",
      "Download CSV (or click Copy Table) and attach/paste alongside this prompt.",
    ],
    prompt: `Act as a Competitive Intelligence Analyst. The attached/pasted dataset contains only URLs published or modified within the last [30 days / 90 days] on [Target Domain], including their Last Modified dates and Category Paths.

Analyze this recent publishing activity and summarize:
1. Publishing Velocity & Focus: How many pages were created/updated per week and which URL types (Posts, Pages, Case Studies, etc.) received the most attention?
2. Emerging Strategic Themes: What new topics, industries, or product features are they pushing right now?
3. Counter-Move Recommendations: Suggest 5 fast-response content pieces or landing page updates we can publish in the next 2–4 weeks to intercept this demand.`,
  },
  {
    id: "prompt-ia-silo",
    title: "SEO Silo & Information Architecture (IA) Cleanup",
    tag: "Site Architecture",
    purpose:
      "Diagnose messy URL hierarchies, overlapping categories, orphan/deep pages, and keyword cannibalization, then generate a clean Pillar-Cluster redesign.",
    attachments: [
      "yourdomain.com-sitemap-horizontal-mindmap.md (Export → Markdown for full nested tree)",
      "yourdomain.com-sitemap-data.csv (for Type & Last Modified metadata)",
      "Optional: .xmind file or PNG screenshot for team architecture review",
    ],
    instructions: [
      "Select all key sitemaps for your website so the mindmap reflects your complete public IA.",
      "Export both Markdown (.md) and Data Table CSV (.csv) so the AI sees both hierarchy and URL metadata.",
      "Attach both files and run the prompt to get an actionable IA blueprint.",
    ],
    prompt: `Act as a Technical SEO & Information Architecture Specialist. I have attached our site's mindmap hierarchy (.md) and full URL inventory (.csv).

Audit our website structure and provide:
1. Structural & Cannibalization Issues: Identify overlapping category clusters, inconsistent URL patterns, overly deep paths, or topics split across too many weak buckets.
2. Recommended Pillar-Cluster Silo Map: Propose a cleaner top-level navigation and topic hierarchy (Pillar → Sub-cluster → Supporting Pages) without losing important URLs.
3. Internal Linking Rules: Define hub-and-spoke internal linking guidelines between our commercial Pages/Services and informational Blog/Resource clusters.`,
  },
  {
    id: "prompt-content-refresh",
    title: "Content Refresh, Consolidation & Pruning Matrix",
    tag: "SEO Maintenance",
    purpose:
      "Use <lastmod> dates and topic clusters to identify outdated posts, thin/redundant pages, and merge candidates (301 redirects) to boost crawl efficiency and rankings.",
    attachments: [
      "yourdomain.com-sitemap-data.csv (All time filter, full URLs + Last Modified column)",
      "Optional: Google Search Console Pages CSV (Clicks, Impressions, Position) for traffic-weighted decisions",
    ],
    instructions: [
      "Keep Filter set to All time so older URLs remain included.",
      "Switch to Data Table → Download CSV.",
      "Attach the sitemap CSV (plus an optional Search Console performance export) and run this prompt.",
    ],
    prompt: `Act as an SEO Content Audit Specialist. Attached is our sitemap inventory CSV containing Page Title, URL Type, Last Modified date, Category Path, and URL [plus our Google Search Console performance CSV].

Evaluate our content inventory and classify URLs into four action buckets:
1. Refresh & Expand: High-potential topics with Last Modified dates older than [6 / 12 months] that need updated stats, depth, or CTAs.
2. Merge / Consolidate (301 Redirect): Groups of 2+ URLs covering nearly identical intent that risk keyword cannibalization—specify which URL should be kept as canonical.
3. Keep As-Is: Evergreen, recently updated, or core structural pages.
4. Prune / Noindex Review: Dated announcements, redundant tags, or low-value pages to verify before removing.`,
  },
  {
    id: "prompt-funnel-enablement",
    title: "Conversion Pages, Use Cases & Sales Enablement Audit",
    tag: "Conversion & GTM",
    purpose:
      "Audit commercial pages (Services, Products, Use Cases, Case Studies, Ebooks) to spot missing buyer personas, industry verticals, and mid-funnel proof assets.",
    attachments: [
      "Filtered CSV: Filter → URL Type (select Page, Service, Use Case, Case Studies, Product, Ebook; uncheck Blog/Post/Tag)",
      "Optional: domain.com-sitemap-right-mindmap.html (or PNG) for stakeholder walkthroughs",
    ],
    instructions: [
      "Open Filter → URL Type and check only your commercial/solution page types (Page, Service, Use Case, Case Studies, Ebook).",
      "Switch to Data Table → Download CSV to isolate conversion-focused URLs.",
      "Attach the filtered CSV and customize your ICP details in the prompt.",
    ],
    prompt: `Act as a B2B Growth & Conversion Strategist. The attached CSV contains our filtered commercial and sales-enablement URLs (Pages, Services, Use Cases, Case Studies, Ebooks) for [Company / Domain]. Our Ideal Customer Profiles (ICPs) are [List 2–4 ICPs or Industries].

Evaluate our conversion footprint and deliver:
1. ICP & Industry Coverage Matrix: Map which ICPs/verticals have dedicated solution pages and proof (case studies) vs. which are underserved.
2. Objection & Proof Gaps: Identify missing comparison pages, ROI calculators, integration/workflow pages, or mid-funnel lead magnets (ebooks/templates).
3. Top 8 High-ROI Commercial Pages to Build Next: Include target persona, page angle, recommended proof points, and primary CTA.`,
  },
];

export const BestPracticesModal: React.FC<BestPracticesModalProps> = ({ open, onClose }) => {
  const [activeTab, setActiveTab] = useState<PracticeTab>("all");
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null);

  if (!open) return null;

  const visiblePlaybooks =
    activeTab === "all"
      ? PLAYBOOKS
      : activeTab === "prompts"
      ? []
      : PLAYBOOKS.filter((item) => item.category === activeTab);

  const showPromptKits = activeTab === "all" || activeTab === "prompts";

  const handleCopyPrompt = (id: string, promptText: string) => {
    navigator.clipboard
      .writeText(promptText)
      .then(() => {
        setCopiedPromptId(id);
        window.setTimeout(() => {
          setCopiedPromptId((curr) => (curr === id ? null : curr));
        }, 2000);
      })
      .catch((err) => {
        console.error("Failed to copy prompt:", err);
      });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-gray-900/35 backdrop-blur-[1px] flex items-start justify-center pt-10 pb-8 px-4 sm:px-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-white">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Best Practices &amp; AI Prompt Kits</h2>
            <p className="text-sm text-gray-500">
              Workflows, ready-to-use AI prompts, and recommended export files for SEO &amp; competitor audits
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
            title="Close Best Practices"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-6 py-3 border-b border-gray-100 bg-gray-50/70 flex flex-wrap items-center gap-2">
          {[
            { id: "all" as const, label: "All Workflows & Prompts" },
            { id: "prompts" as const, label: "AI Prompt Kits (6)" },
            { id: "competitor" as const, label: "Site & Competitor Audits" },
            { id: "freshness" as const, label: "Content Freshness (7d / 30d)" },
            { id: "exports" as const, label: "XMind & File Exports" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer",
                activeTab === tab.id
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-gray-600 hover:text-gray-900 hover:bg-white border border-transparent hover:border-gray-200"
              )}
            >
              {tab.id === "prompts" && <Sparkles className="h-3.5 w-3.5" />}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="p-6 max-h-[68vh] overflow-y-auto space-y-8">
          {visiblePlaybooks.length > 0 && (
            <section>
              {activeTab === "all" && (
                <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3">
                  Core Tool Workflows
                </h3>
              )}
              <div className="divide-y divide-gray-100">
                {visiblePlaybooks.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.id} className="py-5 first:pt-0 last:pb-0">
                      <div className="flex items-start gap-3.5">
                        <div className="p-2 rounded-lg bg-blue-50 text-blue-600 shrink-0 mt-0.5">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h4 className="text-base font-semibold text-gray-900">{item.title}</h4>
                            <span className="text-xs font-medium text-amber-900 bg-[#fff2cc] border border-[#e6c665] px-2.5 py-0.5 rounded-md">
                              {item.tag}
                            </span>
                          </div>
                          <p className="text-sm text-gray-600 mt-1 leading-relaxed">{item.summary}</p>
                          <ul className="mt-3 space-y-1.5">
                            {item.steps.map((stepText, idx) => (
                              <li key={idx} className="flex items-start gap-2 text-sm text-gray-700">
                                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                                <span>{stepText}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {showPromptKits && (
            <section className={cn(visiblePlaybooks.length > 0 && "pt-6 border-t border-gray-200")}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-blue-600" />
                    Recommended AI Prompt Kits &amp; Data Bundles
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Pair these copy-ready prompts with CSV or Markdown exports from this tool for deeper SEO, content, and competitor insights.
                  </p>
                </div>
              </div>

              <div className="space-y-5">
                {PROMPT_KITS.map((kit) => {
                  const isCopied = copiedPromptId === kit.id;
                  return (
                    <div
                      key={kit.id}
                      className="rounded-xl border border-gray-200 bg-white overflow-hidden"
                    >
                      <div className="px-4 py-3 bg-gray-50/80 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <h4 className="text-sm font-semibold text-gray-900">{kit.title}</h4>
                          <span className="text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                            {kit.tag}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyPrompt(kit.id, kit.prompt)}
                          className={cn(
                            "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap",
                            isCopied
                              ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                              : "bg-[#fff2cc] text-amber-950 border-[#e5c158] hover:bg-[#ffe8a3]"
                          )}
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Copied Prompt
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copy Prompt
                            </>
                          )}
                        </button>
                      </div>

                      <div className="p-4 space-y-3.5">
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                            Purpose
                          </div>
                          <p className="text-sm text-gray-700 mt-0.5 leading-relaxed">{kit.purpose}</p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="bg-amber-50/50 border border-amber-200/70 rounded-lg p-3">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-900 flex items-center gap-1.5 mb-1.5">
                              <Paperclip className="h-3.5 w-3.5" />
                              Recommended Files / Data to Attach
                            </div>
                            <ul className="space-y-1">
                              {kit.attachments.map((fileItem, idx) => (
                                <li key={idx} className="text-xs text-gray-700 flex items-start gap-1.5">
                                  <span className="text-amber-700 font-bold leading-4">•</span>
                                  <span>{fileItem}</span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div className="bg-gray-50 border border-gray-200/80 rounded-lg p-3">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5">
                              How to Prepare &amp; Run
                            </div>
                            <ol className="space-y-1 list-decimal list-inside">
                              {kit.instructions.map((inst, idx) => (
                                <li key={idx} className="text-xs text-gray-700 leading-relaxed">
                                  {inst}
                                </li>
                              ))}
                            </ol>
                          </div>
                        </div>

                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                            Prompt Template
                          </div>
                          <pre className="p-3.5 rounded-lg bg-gray-900 text-gray-100 text-xs font-mono whitespace-pre-wrap leading-relaxed overflow-x-auto">
                            {kit.prompt}
                          </pre>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
          <span className="text-xs text-gray-500">
            Tip: Combine Time Range + URL Type filters before downloading CSV or Markdown to keep AI prompts focused.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors cursor-pointer"
          >
            Back to Workspace
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
