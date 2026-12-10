/**
 * Utility to generate a 100% faithful, interactive standalone HTML document
 * that matches what the user sees and interacts with in Google AI Studio.
 */

export interface ExportHtmlOptions {
  treeData: any;
  graphData: { nodes: any[]; links: any[] };
  tableData: Array<{ title: string; category: string; url: string }>;
  initialView: "2d-tree" | "3d-tree" | "horizontal-mindmap" | "right-mindmap" | "vertical-mindmap" | "table";
  sitemapUrl: string;
}

export function generateStandaloneHtml(options: ExportHtmlOptions): string {
  const { treeData, graphData, tableData, initialView, sitemapUrl } = options;

  // Sanitize graph data so source & target are clean IDs, not circular or disconnected objects
  const cleanNodes = (graphData?.nodes || []).map((n) => ({
    id: n.id,
    name: n.name || "Untitled",
    url: n.url || null,
    level: n.level ?? 0,
    val: n.val ?? 3,
    responseCode: n.responseCode ?? 200,
    h1: n.h1 || n.name || "",
    h2: n.h2 || "",
    crawlDepth: n.crawlDepth ?? (n.level ? n.level + 1 : 1),
    uniqueInlinks: n.uniqueInlinks ?? 50,
    uniqueOutlinks: n.uniqueOutlinks ?? 10,
    followedOutlinks: n.followedOutlinks ?? 2,
    percentOfTotal: n.percentOfTotal ?? 100,
    wordCount: n.wordCount ?? 500,
    isRed: Boolean(n.isRed),
    x: typeof n.x === "number" ? n.x : undefined,
    y: typeof n.y === "number" ? n.y : undefined,
    z: typeof n.z === "number" ? n.z : undefined,
  }));

  const cleanLinks = (graphData?.links || []).map((l) => ({
    source: typeof l.source === "object" && l.source !== null ? l.source.id : l.source,
    target: typeof l.target === "object" && l.target !== null ? l.target.id : l.target,
  }));

  const siteTitle = treeData?.name || "Sitemap Mindmap";
  const jsonTreeData = JSON.stringify(treeData);
  const jsonGraphData = JSON.stringify({ nodes: cleanNodes, links: cleanLinks });
  const jsonTableData = JSON.stringify(tableData);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${siteTitle} - Sitemap Mindmap</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://d3js.org/d3.v7.min.js"></script>
  <script src="https://unpkg.com/force-graph"></script>
  <script src="https://unpkg.com/3d-force-graph"></script>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Open+Sans:ital,wght@0,300..800;1,300..800&family=Google+Sans:wght@400;500;700&display=swap');
    
    body {
      font-family: 'Google Sans', 'Open Sans', system-ui, -apple-system, sans-serif;
      margin: 0;
      padding: 0;
      overflow: hidden;
      background-color: #f9fafb;
      color: #111827;
      height: 100vh;
      display: flex;
      flex-col: column;
    }

    .rd3t-link {
      fill: none;
      stroke: #cbd5e1;
      stroke-width: 1.5px;
    }

    .scene-tooltip {
      z-index: 100 !important;
    }

    /* Custom scrollbars */
    ::-webkit-scrollbar {
      width: 6px;
      height: 6px;
    }
    ::-webkit-scrollbar-track {
      background: #f1f1f1;
    }
    ::-webkit-scrollbar-thumb {
      background: #cbd5e1;
      border-radius: 3px;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: #94a3b8;
    }
  </style>
</head>
<body class="flex flex-col h-screen select-none">
  <!-- Top Application Header -->
  <header class="bg-white border-b border-gray-200 px-6 py-3 flex items-center justify-between shadow-sm z-30 shrink-0">
    <div class="flex items-center gap-3">
      <div class="bg-blue-100 p-2 rounded-lg text-blue-600">
        <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"></polygon>
          <line x1="9" y1="3" x2="9" y2="18"></line>
          <line x1="15" y1="6" x2="15" y2="21"></line>
        </svg>
      </div>
      <div>
        <h1 class="text-lg font-bold text-gray-900 leading-tight">Sitemap Mindmap</h1>
        <p class="text-xs text-gray-500">${sitemapUrl ? sitemapUrl : "AI-powered website structure analysis"}</p>
      </div>
    </div>

    <!-- View Mode Switcher -->
    <div class="flex items-center gap-3">
      <div class="relative">
        <select 
          id="view-select" 
          class="bg-white border border-gray-300 text-gray-700 text-sm font-medium rounded-lg focus:ring-blue-500 focus:border-blue-500 block px-3 py-1.5 shadow-sm cursor-pointer hover:bg-gray-50"
        >
          <option value="horizontal-mindmap" ${initialView === "horizontal-mindmap" ? "selected" : ""}>Mindmap (Bilateral - Both Sides)</option>
          <option value="right-mindmap" ${initialView === "right-mindmap" ? "selected" : ""}>Mindmap (Right-side only)</option>
          <option value="vertical-mindmap" ${initialView === "vertical-mindmap" ? "selected" : ""}>Mindmap (Vertical)</option>
          <option value="2d-tree" ${initialView === "2d-tree" ? "selected" : ""}>2D Interactive Tree</option>
          <option value="3d-tree" ${initialView === "3d-tree" ? "selected" : ""}>3D Interactive Tree</option>
          <option value="table" ${initialView === "table" ? "selected" : ""}>Table View</option>
        </select>
      </div>
    </div>
  </header>

  <!-- Main Canvas Container -->
  <main class="flex-1 relative overflow-hidden bg-white flex flex-col">
    <!-- View Viewports -->
    <div id="viewport-2d" class="w-full h-full absolute inset-0 hidden"></div>
    <div id="viewport-3d" class="w-full h-full absolute inset-0 hidden bg-[#2f2f2f]"></div>
    <div id="viewport-mindmap" class="w-full h-full absolute inset-0 hidden">
      <svg id="mindmap-svg" class="w-full h-full cursor-grab active:cursor-grabbing" style="touch-action: none;"></svg>
    </div>
    <div id="viewport-table" class="w-full h-full absolute inset-0 hidden flex flex-col bg-white">
      <div class="flex items-center justify-between p-3 bg-gray-50 border-b border-gray-200">
        <input 
          type="text" 
          id="table-search" 
          placeholder="Filter pages or categories..." 
          class="px-3 py-1.5 text-sm border border-gray-300 rounded-md w-72 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
        <div class="flex items-center gap-2">
          <button id="btn-copy-table" class="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 shadow-sm">
            Copy TSV
          </button>
          <button id="btn-csv-table" class="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 shadow-sm">
            Download CSV
          </button>
        </div>
      </div>
      <div class="flex-1 overflow-auto">
        <table class="min-w-full divide-y divide-gray-200">
          <thead class="bg-gray-50 sticky top-0 z-10">
            <tr>
              <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Title / Page Name</th>
              <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Category Path</th>
              <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">URL</th>
            </tr>
          </thead>
          <tbody id="table-body" class="bg-white divide-y divide-gray-200"></tbody>
        </table>
      </div>
    </div>

    <!-- Floating Zoom Controls for Interactive Views -->
    <div id="floating-controls" class="absolute bottom-5 right-5 z-20 flex flex-col gap-1.5 bg-white/95 backdrop-blur border border-gray-200 shadow-lg rounded-xl p-1.5">
      <button id="ctrl-zoom-in" title="Zoom In" class="w-9 h-9 flex items-center justify-center text-gray-700 hover:bg-gray-100 rounded-lg transition-colors font-bold text-lg">
        +
      </button>
      <button id="ctrl-zoom-out" title="Zoom Out" class="w-9 h-9 flex items-center justify-center text-gray-700 hover:bg-gray-100 rounded-lg transition-colors font-bold text-lg">
        −
      </button>
      <div class="w-full h-px bg-gray-200 my-0.5"></div>
      <button id="ctrl-fit" title="Fit to Screen" class="w-9 h-9 flex items-center justify-center text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path>
        </svg>
      </button>
      <button id="ctrl-reset" title="Reset View" class="w-9 h-9 flex items-center justify-center text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm">
        ↺
      </button>
    </div>
  </main>

  <script>
    // Embedded Data
    const rawTreeData = ${jsonTreeData};
    const rawGraphData = ${jsonGraphData};
    const rawTableData = ${jsonTableData};

    let currentView = "${initialView}";
    let graph2dInstance = null;
    let graph3dInstance = null;
    let d3ZoomBehavior = null;
    let d3SvgSelection = null;
    let mindmapRoot = null;

    const viewSelect = document.getElementById('view-select');
    const floatingControls = document.getElementById('floating-controls');

    function createTooltipHtml(node) {
      if (!node.url) {
        return '<div style="background: #7cb342; color: white; padding: 10px; border-radius: 4px; font-family: sans-serif; font-size: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);"><b>Category:</b> ' + (node.name || 'Category') + '</div>';
      }
      return '<div style="background: #7cb342; color: white; padding: 12px; border-radius: 4px; font-family: sans-serif; font-size: 12px; max-width: 400px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); white-space: normal; line-height: 1.4;">' +
        '<div style="margin-bottom: 4px;"><b>URL:</b> ' + node.url + '</div>' +
        '<div style="margin-bottom: 4px;"><b>Page Title:</b> ' + (node.name || '') + '</div>' +
        '<div style="margin-bottom: 4px;"><b>Response Code:</b> ' + (node.responseCode || 200) + '</div>' +
        '<div style="margin-bottom: 4px;"><b>H1:</b> ' + (node.h1 || node.name || '') + '</div>' +
        '<div style="margin-bottom: 4px;"><b>H2:</b> ' + (node.h2 || '') + '</div>' +
        '<div style="margin-bottom: 4px;"><b>Crawl Depth:</b> ' + (node.crawlDepth || 1) + '</div>' +
        '<div style="margin-bottom: 4px;"><b>Unique Inlinks:</b> ' + (node.uniqueInlinks || 10) + '</div>' +
        '<div style="margin-bottom: 4px;"><b>Unique Outlinks:</b> ' + (node.uniqueOutlinks || 5) + '</div>' +
        '<div style="margin-bottom: 4px;"><b>Followed Outlinks:</b> ' + (node.followedOutlinks || 1) + '</div>' +
        '<div style="margin-bottom: 4px;"><b>% of Total:</b> ' + (node.percentOfTotal || 100) + '</div>' +
        '<div><b>Word Count:</b> ' + (node.wordCount || 500) + '</div>' +
      '</div>';
    }

    // 1. Render 2D Force Graph (Identical to Google AI Studio)
    function render2DTree() {
      const container = document.getElementById('viewport-2d');
      container.innerHTML = '';

      // Deep clone graphData to avoid mutation collisions
      const data = JSON.parse(JSON.stringify(rawGraphData));

      graph2dInstance = ForceGraph()(container)
        .graphData(data)
        .nodeRelSize(6)
        .linkColor(() => '#cccccc')
        .linkWidth(1)
        .d3AlphaDecay(0.04)
        .d3VelocityDecay(0.4)
        .cooldownTicks(30)
        .nodeLabel(createTooltipHtml)
        .nodeCanvasObject((node, ctx, globalScale) => {
          const size = (node.val || 2) * 1.5;
          ctx.beginPath();
          ctx.arc(node.x, node.y, size, 0, 2 * Math.PI, false);
          ctx.fillStyle = node.isRed ? '#d32f2f' : '#689f38';
          ctx.fill();

          const label = node.name || '';
          const fontSize = 12 / globalScale;
          ctx.font = fontSize + 'px "Google Sans", "Open Sans", sans-serif';
          ctx.fillStyle = '#000000';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, node.x + size + 2, node.y);
        })
        .nodePointerAreaPaint((node, color, ctx) => {
          const size = (node.val || 2) * 1.5;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(node.x, node.y, size + 3, 0, 2 * Math.PI, false);
          ctx.fill();
        })
        .onNodeClick(node => {
          if (node.url) {
            window.open(node.url, '_blank');
          }
        })
        .onNodeHover(node => {
          container.style.cursor = node ? 'pointer' : 'default';
        });

      // Smooth initial fit
      setTimeout(() => {
        if (graph2dInstance) {
          graph2dInstance.zoomToFit(400, 40);
        }
      }, 350);
    }

    // 2. Render 3D Force Graph
    function render3DTree() {
      const container = document.getElementById('viewport-3d');
      container.innerHTML = '';

      const data = JSON.parse(JSON.stringify(rawGraphData));

      graph3dInstance = ForceGraph3D()(container)
        .graphData(data)
        .nodeRelSize(6)
        .nodeVal(node => node.val)
        .nodeColor(node => node.isRed ? '#c92d2d' : '#457118')
        .linkColor(() => 'rgba(255,255,255,0.4)')
        .linkWidth(0.5)
        .nodeLabel(createTooltipHtml)
        .onNodeClick(node => {
          if (node.url) {
            window.open(node.url, '_blank');
          }
        });
    }

    // 3. Render D3 Mindmap (Horizontal or Vertical with Expand/Collapse & Drag)
    function renderMindmap(orientation) {
      const svg = d3.select('#mindmap-svg');
      svg.selectAll('*').remove();

      d3SvgSelection = svg;
      const width = window.innerWidth;
      const height = window.innerHeight - 60;

      const g = svg.append('g').attr('class', 'mindmap-root-g');

      function recoverSvgZoom() {
        const svgEl = svg.node();
        if (!svgEl) return;
        try { d3.interrupt(svgEl); } catch {}
        if (svgEl.__zooming) delete svgEl.__zooming;
        try {
          d3.select(window)
            .on('mousemove.zoom', null, true)
            .on('mouseup.zoom', null, true)
            .on('dragstart.drag', null, true)
            .on('selectstart.drag', null, true)
            .on('click.drag', null, true);
        } catch {}
      }

      d3ZoomBehavior = d3.zoom()
        .scaleExtent([0.1, 8])
        .clickDistance(4)
        .on('zoom', (event) => {
          const t = event.transform;
          if (t && Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.k) && t.k > 0) {
            g.attr('transform', t);
          }
        });

      svg.on('.zoom', null);
      svg.call(d3ZoomBehavior);
      window.addEventListener('blur', recoverSvgZoom);
      window.addEventListener('pointercancel', recoverSvgZoom);
      window.addEventListener('mousemove', (e) => {
        const svgEl = svg.node();
        if (svgEl && svgEl.__zooming && e.buttons === 0) recoverSvgZoom();
      }, true);

      if (!rawTreeData) return;

      if (orientation === 'vertical-mindmap') {
        // Vertical Mindmap Layout (Non-overlapping 45° angled leaf design)
        function updateVertical() {
          g.selectAll('*').remove();

          const vRoot = d3.hierarchy(rawTreeData);
          const treeLayout = d3.tree()
            .nodeSize([150, 160])
            .separation((a, b) => (a.parent === b.parent ? 1.25 : 1.75));

          const treeData = treeLayout(vRoot);
          const nodes = treeData.descendants();
          const links = treeData.links();

          // Links
          const linkPath = d => {
            const sx = d.source.x, sy = d.source.y;
            const tx = d.target.x, ty = d.target.y;
            const my = (sy + ty) / 2;
            return 'M ' + sx + ',' + sy + ' C ' + sx + ',' + my + ' ' + tx + ',' + my + ' ' + tx + ',' + ty;
          };

          g.append('g').attr('class', 'mindmap-links')
            .selectAll('path')
            .data(links)
            .join('path')
            .attr('d', linkPath)
            .attr('fill', 'none')
            .attr('stroke', '#cbd5e1')
            .attr('stroke-width', 1.8);

          // Nodes
          const nodeG = g.append('g').attr('class', 'mindmap-nodes')
            .selectAll('g')
            .data(nodes)
            .join('g')
            .attr('transform', d => 'translate(' + d.x + ',' + d.y + ')');

          nodeG.each(function(d) {
            const el = d3.select(this);
            const isRoot = d.depth === 0;
            const hasChildren = Boolean((d.data.children && d.data.children.length > 0) || (d.data._children && d.data._children.length > 0));
            const isCollapsed = Boolean(d.data._children && d.data._children.length > 0);

            if (isRoot) {
              const rootTitle = d.data.name || 'Root';
              const textWidth = Math.max(rootTitle.length * 9.5 + 44, 160);
              const rectHeight = 42;

              el.append('rect')
                .attr('x', -textWidth / 2)
                .attr('y', -rectHeight / 2)
                .attr('width', textWidth)
                .attr('height', rectHeight)
                .attr('rx', rectHeight / 2)
                .attr('fill', '#2563eb')
                .attr('stroke', '#1d4ed8')
                .attr('stroke-width', 2);

              el.append('text')
                .attr('dy', 5)
                .attr('text-anchor', 'middle')
                .text(rootTitle)
                .attr('fill', '#ffffff')
                .attr('font-size', '14px')
                .attr('font-weight', '600');
              return;
            }

            if (hasChildren) {
              const catName = d.data.name || '';
              const badgeWidth = Math.max(catName.length * 8 + 36, 120);
              const badgeHeight = 34;

              const toggle = (ev) => {
                ev.stopPropagation();
                if (d.data.children) {
                  d.data._children = d.data.children;
                  d.data.children = null;
                } else if (d.data._children) {
                  d.data.children = d.data._children;
                  d.data._children = null;
                }
                updateVertical();
              };

              el.append('rect')
                .attr('x', -badgeWidth / 2)
                .attr('y', -badgeHeight / 2)
                .attr('width', badgeWidth)
                .attr('height', badgeHeight)
                .attr('rx', 8)
                .attr('fill', isCollapsed ? '#fef3c7' : '#eff6ff')
                .attr('stroke', isCollapsed ? '#f59e0b' : '#3b82f6')
                .attr('stroke-width', 1.8)
                .attr('cursor', 'pointer')
                .on('click', toggle);

              el.append('circle')
                .attr('cx', -badgeWidth / 2 + 14)
                .attr('cy', 0)
                .attr('r', 7.5)
                .attr('fill', isCollapsed ? '#f59e0b' : '#3b82f6')
                .attr('cursor', 'pointer')
                .on('click', toggle);

              el.append('text')
                .attr('x', -badgeWidth / 2 + 14)
                .attr('dy', isCollapsed ? 3.5 : 3)
                .attr('text-anchor', 'middle')
                .text(isCollapsed ? '+' : '−')
                .attr('fill', '#ffffff')
                .attr('font-size', '11px')
                .attr('font-weight', 'bold')
                .attr('cursor', 'pointer')
                .on('click', toggle);

              el.append('text')
                .attr('x', 4)
                .attr('dy', 4)
                .attr('text-anchor', 'middle')
                .text(catName.length > 20 ? catName.substring(0, 18) + '...' : catName)
                .attr('fill', isCollapsed ? '#92400e' : '#1e40af')
                .attr('font-size', '12px')
                .attr('font-weight', '600')
                .attr('cursor', 'pointer')
                .on('click', toggle);
              return;
            }

            // Non-overlapping 45° angled leaf label
            el.append('circle')
              .attr('r', 7)
              .attr('fill', '#10b981')
              .attr('stroke', '#ffffff')
              .attr('stroke-width', 2);

            const labelGroup = el.append('g')
              .attr('transform', 'rotate(45, 0, 0)');

            labelGroup.append('text')
              .attr('x', 14)
              .attr('dy', d.data.url ? 0 : 4)
              .attr('text-anchor', 'start')
              .text(d.data.name)
              .attr('fill', '#1f2937')
              .attr('font-size', '12.5px')
              .attr('font-weight', '500');

            if (d.data.url) {
              const linkA = labelGroup.append('a')
                .attr('href', d.data.url)
                .attr('target', '_blank');

              linkA.append('text')
                .attr('x', 14)
                .attr('dy', 15)
                .attr('text-anchor', 'start')
                .text(d.data.url)
                .attr('fill', '#2563eb')
                .attr('font-size', '10.5px')
                .style('text-decoration', 'underline')
                .attr('cursor', 'pointer');
            }
          });
        }

        updateVertical();
        svg.call(d3ZoomBehavior.transform, d3.zoomIdentity.translate(width / 2, 70).scale(0.85));
        return;
      }

      if (orientation === 'right-mindmap') {
        // Right-side only Horizontal Mindmap Layout
        function updateRight() {
          g.selectAll('*').remove();

          const rRoot = d3.hierarchy(rawTreeData);
          const treeLayout = d3.tree()
            .nodeSize([48, 280])
            .separation((a, b) => (a.parent === b.parent ? 1.15 : 1.4));

          const treeData = treeLayout(rRoot);
          const nodes = treeData.descendants();
          const links = treeData.links();

          const linkPath = d => {
            const sx = d.source.y, sy = d.source.x;
            const tx = d.target.y, ty = d.target.x;
            const mx = (sx + tx) / 2;
            return 'M ' + sx + ',' + sy + ' C ' + mx + ',' + sy + ' ' + mx + ',' + ty + ' ' + tx + ',' + ty;
          };

          g.append('g').attr('class', 'mindmap-links')
            .selectAll('path')
            .data(links)
            .join('path')
            .attr('d', linkPath)
            .attr('fill', 'none')
            .attr('stroke', '#cbd5e1')
            .attr('stroke-width', 1.8);

          const nodeG = g.append('g').attr('class', 'mindmap-nodes')
            .selectAll('g')
            .data(nodes)
            .join('g')
            .attr('transform', d => 'translate(' + d.y + ',' + d.x + ')');

          nodeG.each(function(d) {
            const el = d3.select(this);
            const isRoot = d.depth === 0;
            const hasChildren = Boolean((d.data.children && d.data.children.length > 0) || (d.data._children && d.data._children.length > 0));
            const isCollapsed = Boolean(d.data._children && d.data._children.length > 0);

            if (isRoot) {
              const rootTitle = d.data.name || 'Root';
              const textWidth = Math.max(rootTitle.length * 9.5 + 44, 160);
              const rectHeight = 42;

              el.append('rect')
                .attr('x', -textWidth / 2)
                .attr('y', -rectHeight / 2)
                .attr('width', textWidth)
                .attr('height', rectHeight)
                .attr('rx', rectHeight / 2)
                .attr('fill', '#2563eb')
                .attr('stroke', '#1d4ed8')
                .attr('stroke-width', 2);

              el.append('text')
                .attr('dy', 5)
                .attr('text-anchor', 'middle')
                .text(rootTitle)
                .attr('fill', '#ffffff')
                .attr('font-size', '14px')
                .attr('font-weight', '600');
              return;
            }

            const circleColor = hasChildren
              ? (isCollapsed ? '#f59e0b' : '#3b82f6')
              : '#10b981';

            const circle = el.append('circle')
              .attr('r', hasChildren ? 11 : 7)
              .attr('fill', circleColor)
              .attr('stroke', '#ffffff')
              .attr('stroke-width', 2)
              .attr('cursor', hasChildren ? 'pointer' : 'default');

            if (hasChildren) {
              const toggle = (ev) => {
                ev.stopPropagation();
                if (d.data.children) {
                  d.data._children = d.data.children;
                  d.data.children = null;
                } else if (d.data._children) {
                  d.data.children = d.data._children;
                  d.data._children = null;
                }
                updateRight();
              };

              circle.on('click', toggle);

              el.append('text')
                .attr('dy', isCollapsed ? 3.5 : 3)
                .attr('text-anchor', 'middle')
                .text(isCollapsed ? '+' : '−')
                .attr('fill', '#ffffff')
                .attr('font-size', '11px')
                .attr('font-weight', 'bold')
                .attr('cursor', 'pointer')
                .on('click', toggle);
            }

            const textOffset = 16;
            el.append('text')
              .attr('x', textOffset)
              .attr('dy', d.data.url ? -4 : 4)
              .attr('text-anchor', 'start')
              .text(d.data.name)
              .attr('fill', hasChildren ? '#111827' : '#1f2937')
              .attr('font-size', hasChildren ? '13px' : '12.5px')
              .attr('font-weight', hasChildren ? '600' : '500')
              .attr('cursor', hasChildren ? 'pointer' : 'default')
              .on('click', (ev) => {
                if (hasChildren) {
                  ev.stopPropagation();
                  if (d.data.children) {
                    d.data._children = d.data.children;
                    d.data.children = null;
                  } else if (d.data._children) {
                    d.data.children = d.data._children;
                    d.data._children = null;
                  }
                  updateRight();
                }
              });

            if (d.data.url) {
              const linkA = el.append('a')
                .attr('href', d.data.url)
                .attr('target', '_blank');

              linkA.append('text')
                .attr('x', textOffset)
                .attr('dy', 12)
                .attr('text-anchor', 'start')
                .text(d.data.url)
                .attr('fill', '#2563eb')
                .attr('font-size', '10.5px')
                .style('text-decoration', 'underline')
                .attr('cursor', 'pointer');
            }
          });
        }

        updateRight();
        svg.call(d3ZoomBehavior.transform, d3.zoomIdentity.translate(140, height / 2).scale(0.85));
        return;
      }

      // Bilateral (Both Sides) Mindmap Layout
      function updateBilateral() {
        g.selectAll('*').remove();

        const children = rawTreeData.children || [];
        const leftChildren = [];
        const rightChildren = [];

        const mid = Math.ceil(children.length / 2);
        for (let idx = 0; idx < children.length; idx++) {
          if (idx < mid) {
            leftChildren.push(children[idx]);
          } else {
            rightChildren.push(children[idx]);
          }
        }

        const colWidth = 280;
        const rowHeight = 48;
        const treeLayout = d3.tree().nodeSize([rowHeight, colWidth]).separation((a, b) => a.parent === b.parent ? 1.15 : 1.4);

        const allNodes = [];
        const allLinks = [];

        // Center root node
        allNodes.push({
          id: 'root',
          data: rawTreeData,
          x: 0,
          y: 0,
          side: 'root',
          hasChildren: children.length > 0,
        });

        // Right subtree
        if (rightChildren.length > 0) {
          const rightHierarchy = d3.hierarchy({ name: rawTreeData.name, children: rightChildren });
          const rightTree = treeLayout(rightHierarchy);

          rightTree.links().forEach(l => {
            allLinks.push({
              source: { x: l.source.depth === 0 ? 0 : l.source.y, y: l.source.depth === 0 ? 0 : l.source.x },
              target: { x: l.target.y, y: l.target.x },
              side: 'right'
            });
          });

          rightTree.descendants().forEach((d, idx) => {
            if (d.depth === 0) return;
            allNodes.push({
              id: 'right-' + idx + '-' + d.data.name,
              data: d.data,
              x: d.y,
              y: d.x,
              side: 'right',
              hasChildren: Boolean((d.data.children && d.data.children.length > 0) || (d.data._children && d.data._children.length > 0)),
              isCollapsed: Boolean(d.data._children && d.data._children.length > 0),
            });
          });
        }

        // Left subtree
        if (leftChildren.length > 0) {
          const leftHierarchy = d3.hierarchy({ name: rawTreeData.name, children: leftChildren });
          const leftTree = treeLayout(leftHierarchy);

          leftTree.links().forEach(l => {
            allLinks.push({
              source: { x: l.source.depth === 0 ? 0 : -l.source.y, y: l.source.depth === 0 ? 0 : l.source.x },
              target: { x: -l.target.y, y: l.target.x },
              side: 'left'
            });
          });

          leftTree.descendants().forEach((d, idx) => {
            if (d.depth === 0) return;
            allNodes.push({
              id: 'left-' + idx + '-' + d.data.name,
              data: d.data,
              x: -d.y,
              y: d.x,
              side: 'left',
              hasChildren: Boolean((d.data.children && d.data.children.length > 0) || (d.data._children && d.data._children.length > 0)),
              isCollapsed: Boolean(d.data._children && d.data._children.length > 0),
            });
          });
        }

        // Links
        const linkPath = d => {
          const sx = d.source.x, sy = d.source.y;
          const tx = d.target.x, ty = d.target.y;
          const mx = (sx + tx) / 2;
          return 'M ' + sx + ',' + sy + ' C ' + mx + ',' + sy + ' ' + mx + ',' + ty + ' ' + tx + ',' + ty;
        };

        g.append('g').attr('class', 'mindmap-links')
          .selectAll('path')
          .data(allLinks)
          .join('path')
          .attr('d', linkPath)
          .attr('fill', 'none')
          .attr('stroke', '#cbd5e1')
          .attr('stroke-width', 1.8);

        // Nodes
        const nodeG = g.append('g').attr('class', 'mindmap-nodes')
          .selectAll('g')
          .data(allNodes)
          .join('g')
          .attr('transform', d => 'translate(' + d.x + ',' + d.y + ')');

        nodeG.each(function(d) {
          const el = d3.select(this);

          if (d.side === 'root') {
            const rootTitle = d.data.name || 'Root';
            const textWidth = Math.max(rootTitle.length * 9.5 + 40, 160);
            const rectHeight = 40;

            el.append('rect')
              .attr('x', -textWidth / 2)
              .attr('y', -rectHeight / 2)
              .attr('width', textWidth)
              .attr('height', rectHeight)
              .attr('rx', rectHeight / 2)
              .attr('fill', '#2563eb')
              .attr('stroke', '#1d4ed8')
              .attr('stroke-width', 2);

            el.append('text')
              .attr('dy', 5)
              .attr('text-anchor', 'middle')
              .text(rootTitle)
              .attr('fill', '#ffffff')
              .attr('font-size', '14px')
              .attr('font-weight', '600');
            return;
          }

          const isLeft = d.side === 'left';
          const hasChildren = d.hasChildren;
          const isCollapsed = d.isCollapsed;
          const circleColor = hasChildren
            ? (isCollapsed ? '#f59e0b' : '#3b82f6')
            : '#10b981';

          const circle = el.append('circle')
            .attr('r', hasChildren ? 11 : 7)
            .attr('fill', circleColor)
            .attr('stroke', '#ffffff')
            .attr('stroke-width', 2)
            .attr('cursor', hasChildren ? 'pointer' : 'default');

          if (hasChildren) {
            const toggle = (ev) => {
              ev.stopPropagation();
              if (d.data.children) {
                d.data._children = d.data.children;
                d.data.children = null;
              } else if (d.data._children) {
                d.data.children = d.data._children;
                d.data._children = null;
              }
              updateBilateral();
            };

            circle.on('click', toggle);

            el.append('text')
              .attr('dy', isCollapsed ? 3.5 : 3)
              .attr('text-anchor', 'middle')
              .text(isCollapsed ? '+' : '−')
              .attr('fill', '#ffffff')
              .attr('font-size', '11px')
              .attr('font-weight', 'bold')
              .attr('cursor', 'pointer')
              .on('click', toggle);
          }

          const textOffset = isLeft ? -16 : 16;
          const textAnchor = isLeft ? 'end' : 'start';

          el.append('text')
            .attr('x', textOffset)
            .attr('dy', d.data.url ? -4 : 4)
            .attr('text-anchor', textAnchor)
            .text(d.data.name)
            .attr('fill', hasChildren ? '#111827' : '#1f2937')
            .attr('font-size', hasChildren ? '13px' : '12.5px')
            .attr('font-weight', hasChildren ? '600' : '500')
            .attr('cursor', hasChildren ? 'pointer' : 'default')
            .on('click', (ev) => {
              if (hasChildren) {
                ev.stopPropagation();
                if (d.data.children) {
                  d.data._children = d.data.children;
                  d.data.children = null;
                } else if (d.data._children) {
                  d.data.children = d.data._children;
                  d.data._children = null;
                }
                updateBilateral();
              }
            });

          if (d.data.url) {
            const linkA = el.append('a')
              .attr('href', d.data.url)
              .attr('target', '_blank');

            linkA.append('text')
              .attr('x', textOffset)
              .attr('dy', 12)
              .attr('text-anchor', textAnchor)
              .text(d.data.url)
              .attr('fill', '#2563eb')
              .attr('font-size', '10.5px')
              .attr('cursor', 'pointer')
              .style('text-decoration', 'underline');
          }
        });
      }

      updateBilateral();
      svg.call(d3ZoomBehavior.transform, d3.zoomIdentity.translate(width / 2, height / 2).scale(0.85));
    }

    // 4. Render Table View
    function renderTableView(searchTerm = '') {
      const tbody = document.getElementById('table-body');
      tbody.innerHTML = '';

      const term = searchTerm.toLowerCase();
      const filtered = rawTableData.filter(row => 
        row.title.toLowerCase().includes(term) ||
        row.category.toLowerCase().includes(term) ||
        row.url.toLowerCase().includes(term)
      );

      if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="px-6 py-8 text-center text-gray-500">No matching URLs found.</td></tr>';
        return;
      }

      filtered.forEach(row => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-gray-50';
        tr.innerHTML = \`
          <td class="px-6 py-4 text-sm font-medium text-gray-900">\${row.title}</td>
          <td class="px-6 py-4 text-sm text-gray-500">\${row.category}</td>
          <td class="px-6 py-4 text-sm text-blue-600 hover:underline">
            <a href="\${row.url}" target="_blank" rel="noopener noreferrer" class="break-all">\${row.url}</a>
          </td>
        \`;
        tbody.appendChild(tr);
      });
    }

    // Switch View Handler
    function switchView(newView) {
      currentView = newView;
      document.getElementById('viewport-2d').classList.add('hidden');
      document.getElementById('viewport-3d').classList.add('hidden');
      document.getElementById('viewport-mindmap').classList.add('hidden');
      document.getElementById('viewport-table').classList.add('hidden');

      if (newView === '2d-tree') {
        document.getElementById('viewport-2d').classList.remove('hidden');
        floatingControls.classList.remove('hidden');
        render2DTree();
      } else if (newView === '3d-tree') {
        document.getElementById('viewport-3d').classList.remove('hidden');
        floatingControls.classList.remove('hidden');
        render3DTree();
      } else if (newView === 'horizontal-mindmap' || newView === 'right-mindmap' || newView === 'vertical-mindmap') {
        document.getElementById('viewport-mindmap').classList.remove('hidden');
        floatingControls.classList.remove('hidden');
        renderMindmap(newView);
      } else if (newView === 'table') {
        document.getElementById('viewport-table').classList.remove('hidden');
        floatingControls.classList.add('hidden');
        renderTableView();
      }
    }

    // Floating Zoom Controls
    document.getElementById('ctrl-zoom-in').addEventListener('click', () => {
      if (currentView === '2d-tree' && graph2dInstance) {
        graph2dInstance.zoom(graph2dInstance.zoom() * 1.3, 300);
      } else if (d3SvgSelection && d3ZoomBehavior) {
        d3SvgSelection.interrupt().transition().duration(250).call(d3ZoomBehavior.scaleBy, 1.3);
      }
    });

    document.getElementById('ctrl-zoom-out').addEventListener('click', () => {
      if (currentView === '2d-tree' && graph2dInstance) {
        graph2dInstance.zoom(graph2dInstance.zoom() / 1.3, 300);
      } else if (d3SvgSelection && d3ZoomBehavior) {
        d3SvgSelection.interrupt().transition().duration(250).call(d3ZoomBehavior.scaleBy, 1 / 1.3);
      }
    });

    document.getElementById('ctrl-fit').addEventListener('click', () => {
      if (currentView === '2d-tree' && graph2dInstance) {
        graph2dInstance.zoomToFit(400, 40);
      } else if (d3SvgSelection && d3ZoomBehavior) {
        const g = d3SvgSelection.select('g');
        const bbox = g.node() ? g.node().getBBox() : null;
        if (bbox && bbox.width > 0 && bbox.height > 0) {
          const width = window.innerWidth;
          const height = window.innerHeight - 60;
          const padding = 60;
          const scaleX = (width - padding * 2) / bbox.width;
          const scaleY = (height - padding * 2) / bbox.height;
          const scale = Math.min(Math.max(Math.min(scaleX, scaleY), 0.15), 1.2);
          const midX = bbox.x + bbox.width / 2;
          const midY = bbox.y + bbox.height / 2;
          const translateX = width / 2 - scale * midX;
          const translateY = height / 2 - scale * midY;
          d3SvgSelection.interrupt().transition().duration(350).call(d3ZoomBehavior.transform, d3.zoomIdentity.translate(translateX, translateY).scale(scale));
        } else {
          const width = window.innerWidth;
          const height = window.innerHeight - 60;
          let initialTransform = d3.zoomIdentity;
          if (currentView === 'horizontal-mindmap') {
            initialTransform = d3.zoomIdentity.translate(width / 2, height / 2).scale(0.85);
          } else if (currentView === 'vertical-mindmap') {
            initialTransform = d3.zoomIdentity.translate(width / 2, 70).scale(0.85);
          } else if (currentView === 'right-mindmap') {
            initialTransform = d3.zoomIdentity.translate(140, height / 2).scale(0.85);
          }
          d3SvgSelection.interrupt().transition().duration(300).call(d3ZoomBehavior.transform, initialTransform);
        }
      }
    });

    document.getElementById('ctrl-reset').addEventListener('click', () => {
      if (currentView === '2d-tree' && graph2dInstance) {
        graph2dInstance.centerAt(0, 0, 300);
        graph2dInstance.zoom(1, 300);
      } else if (d3SvgSelection && d3ZoomBehavior) {
        const width = window.innerWidth;
        const height = window.innerHeight - 60;
        let initialTransform = d3.zoomIdentity;
        if (currentView === 'horizontal-mindmap') {
          initialTransform = d3.zoomIdentity.translate(width / 2, height / 2).scale(0.85);
        } else if (currentView === 'vertical-mindmap') {
          initialTransform = d3.zoomIdentity.translate(width / 2, 70).scale(0.85);
        } else if (currentView === 'right-mindmap') {
          initialTransform = d3.zoomIdentity.translate(140, height / 2).scale(0.85);
        }
        d3SvgSelection.interrupt().transition().duration(300).call(d3ZoomBehavior.transform, initialTransform);
      }
    });

    // View selector change
    viewSelect.addEventListener('change', (e) => {
      switchView(e.target.value);
    });

    // Table search
    document.getElementById('table-search').addEventListener('input', (e) => {
      renderTableView(e.target.value);
    });

    // Table TSV copy
    document.getElementById('btn-copy-table').addEventListener('click', () => {
      const headers = ["Title / Page Name", "Category Path", "URL"];
      const rows = rawTableData.map(r => [r.title, r.category, r.url].join("\\t"));
      const tsv = [headers.join("\\t"), ...rows].join("\\n");
      navigator.clipboard.writeText(tsv).then(() => {
        const btn = document.getElementById('btn-copy-table');
        const orig = btn.innerText;
        btn.innerText = 'Copied!';
        setTimeout(() => { btn.innerText = orig; }, 2000);
      });
    });

    // Table CSV download
    document.getElementById('btn-csv-table').addEventListener('click', () => {
      const headers = ["Title", "Category", "URL"];
      const escape = (str) => '"' + (str || '').replace(/"/g, '""') + '"';
      const rows = rawTableData.map(r => [escape(r.title), escape(r.category), escape(r.url)].join(','));
      const csv = [headers.join(','), ...rows].join('\\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'sitemap-table.csv';
      a.click();
    });

    // Window Resize
    window.addEventListener('resize', () => {
      if (currentView === '2d-tree' && graph2dInstance) {
        graph2dInstance.width(window.innerWidth).height(window.innerHeight - 60);
      } else if (currentView === '3d-tree' && graph3dInstance) {
        graph3dInstance.width(window.innerWidth).height(window.innerHeight - 60);
      }
    });

    // Initialize initial view
    switchView(currentView);
  </script>
</body>
</html>`;
}
