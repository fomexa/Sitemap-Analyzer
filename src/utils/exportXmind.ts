import JSZip from "jszip";

export interface XMindTreeNode {
  name: string;
  url?: string;
  traffic?: number;
  keywords?: number;
  trafficDeltaPct?: number | null;
  funnelStage?: string;
  priorityTag?: string;
  userNote?: string;
  children?: XMindTreeNode[];
}

function generateId(prefix: string, indexPath: string): string {
  return `${prefix}-${indexPath}`;
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatXMindTitle(node: XMindTreeNode): string {
  const base = node.name || "Untitled";
  const parts: string[] = [];
  if (typeof node.traffic === "number" && node.traffic > 0) {
    const t =
      node.traffic >= 1_000_000
        ? `${(node.traffic / 1_000_000).toFixed(1)}M`
        : node.traffic >= 1_000
        ? `${(node.traffic / 1_000).toFixed(1)}K`
        : String(Math.round(node.traffic));
    const kw = typeof node.keywords === "number" && node.keywords > 0 ? ` · ${node.keywords} kw` : "";
    parts.push(`${t}/mo${kw}`);
  }
  if (node.priorityTag) {
    parts.push(node.priorityTag);
  }
  return parts.length > 0 ? `${base} [${parts.join(" | ")}]` : base;
}

function buildXMindNoteText(node: XMindTreeNode): string | undefined {
  const lines: string[] = [];
  if (node.funnelStage) lines.push(`Funnel: ${node.funnelStage}`);
  if (typeof node.traffic === "number" && node.traffic > 0) {
    lines.push(`Organic Traffic: ${node.traffic.toLocaleString()}/mo`);
  }
  if (typeof node.keywords === "number" && node.keywords > 0) {
    lines.push(`Keywords: ${node.keywords.toLocaleString()}`);
  }
  if (typeof node.trafficDeltaPct === "number") {
    lines.push(`Traffic Delta: ${node.trafficDeltaPct > 0 ? "+" : ""}${node.trafficDeltaPct}%`);
  }
  if (node.userNote) lines.push(`Note: ${node.userNote}`);
  return lines.length > 0 ? lines.join("\n") : undefined;
}

function mapViewModeToStructureClass(viewMode: string): string {
  switch (viewMode) {
    case "right-mindmap":
    case "2d-tree":
      return "org.xmind.ui.logic.right";
    case "vertical-mindmap":
      return "org.xmind.ui.org-chart.down";
    case "horizontal-mindmap":
    default:
      return "org.xmind.ui.map.unbalanced";
  }
}

function buildJsonTopic(
  node: XMindTreeNode,
  path: string,
  isRoot = false,
  structureClass?: string
): Record<string, any> {
  const topic: Record<string, any> = {
    id: generateId("topic", path),
    class: "topic",
    title: isRoot ? node.name || "Untitled" : formatXMindTitle(node),
  };

  if (isRoot && structureClass) {
    topic.structureClass = structureClass;
  }

  if (node.url) {
    topic.href = node.url;
  }

  const labels: string[] = [];
  if (node.priorityTag) labels.push(node.priorityTag);
  if (node.funnelStage) labels.push(node.funnelStage);
  if (labels.length > 0) {
    topic.labels = labels;
  }

  const noteText = buildXMindNoteText(node);
  if (noteText) {
    topic.notes = {
      plain: {
        content: noteText,
      },
    };
  }

  if (Array.isArray(node.children) && node.children.length > 0) {
    topic.children = {
      attached: node.children.map((child, idx) =>
        buildJsonTopic(child, `${path}-${idx}`, false)
      ),
    };
  }

  return topic;
}

function buildXmlTopic(
  node: XMindTreeNode,
  path: string,
  isRoot = false,
  structureClass?: string
): string {
  const id = generateId("topic", path);
  const structAttr = isRoot && structureClass ? ` structure-class="${escapeXml(structureClass)}"` : "";
  const hrefAttr = node.url ? ` xlink:href="${escapeXml(node.url)}"` : "";
  const titleText = isRoot ? node.name || "Untitled" : formatXMindTitle(node);
  const titleTag = `<title>${escapeXml(titleText)}</title>`;
  const noteText = buildXMindNoteText(node);
  const notesTag = noteText
    ? `<notes><plain>${escapeXml(noteText)}</plain></notes>`
    : "";

  let childrenTag = "";
  if (Array.isArray(node.children) && node.children.length > 0) {
    const childXml = node.children
      .map((child, idx) => buildXmlTopic(child, `${path}-${idx}`, false))
      .join("");
    childrenTag = `<children><topics type="attached">${childXml}</topics></children>`;
  }

  return `<topic id="${escapeXml(id)}"${structAttr}${hrefAttr}>${titleTag}${notesTag}${childrenTag}</topic>`;
}

export async function generateXMindBlob(
  treeData: XMindTreeNode,
  viewMode: string,
  sheetTitle = "Sitemap Mindmap"
): Promise<Blob> {
  const zip = new JSZip();
  const structureClass = mapViewModeToStructureClass(viewMode);
  const now = Date.now();

  // Modern XMind (XMind Zen / 2020-2024+ / XMind Web) content.json
  const contentJson = [
    {
      id: "sheet-sitemap-1",
      class: "sheet",
      title: sheetTitle,
      rootTopic: buildJsonTopic(treeData, "0", true, structureClass),
      theme: {
        id: "theme-default",
      },
    },
  ];

  const metadataJson = {
    creator: {
      name: "Sitemap Mindmap",
      version: "1.0.0",
    },
    activeSheetId: "sheet-sitemap-1",
  };

  const manifestJson = {
    "file-entries": {
      "content.json": {},
      "metadata.json": {},
    },
  };

  // Legacy XMind 8 compatibility (content.xml + META-INF/manifest.xml)
  const contentXml = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<xmap-content xmlns="urn:xmind:xmap:xmlns:content:2.0" xmlns:fo="http://www.w3.org/1999/XSL/Format" xmlns:svg="http://www.w3.org/2000/svg" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink" modified-by="Sitemap Mindmap" timestamp="${now}" version="2.0">
  <sheet id="sheet-sitemap-1" modified-by="Sitemap Mindmap" timestamp="${now}">
    ${buildXmlTopic(treeData, "0", true, structureClass)}
    <title>${escapeXml(sheetTitle)}</title>
  </sheet>
</xmap-content>`;

  const manifestXml = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<manifest xmlns="urn:xmind:xmap:xmlns:manifest:1.0">
  <file-entry full-path="content.json" media-type="application/json"/>
  <file-entry full-path="metadata.json" media-type="application/json"/>
  <file-entry full-path="manifest.json" media-type="application/json"/>
  <file-entry full-path="content.xml" media-type="text/xml"/>
  <file-entry full-path="META-INF/" media-type=""/>
  <file-entry full-path="META-INF/manifest.xml" media-type="text/xml"/>
</manifest>`;

  zip.file("content.json", JSON.stringify(contentJson, null, 2));
  zip.file("metadata.json", JSON.stringify(metadataJson, null, 2));
  zip.file("manifest.json", JSON.stringify(manifestJson, null, 2));
  zip.file("content.xml", contentXml);
  zip.file("META-INF/manifest.xml", manifestXml);

  return await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.xmind.workbook",
    compression: "DEFLATE",
  });
}
