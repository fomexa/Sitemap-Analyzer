import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import * as d3 from "d3";
import { ZoomIn, ZoomOut, Maximize2, RotateCcw } from "lucide-react";
import { useMindmapZoom } from "../hooks/useMindmapZoom";
import {
  countBranchUrls,
  formatSitemapSubtitle,
  getNodeVisualStyle,
  inspectTreeVisualContext,
} from "../utils/mindmapVisuals";

interface MindmapNodeData {
  name: string;
  url?: string;
  children?: MindmapNodeData[];
  _children?: MindmapNodeData[]; // for collapsed state
  [key: string]: any;
}

interface BilateralMindmapProps {
  data: MindmapNodeData;
  width: number;
  height: number;
  onNodeClick?: (node: MindmapNodeData) => void;
}

interface HierarchyPointNodeWithSide extends d3.HierarchyPointNode<MindmapNodeData> {
  side?: "left" | "right";
}

export const BilateralMindmap: React.FC<BilateralMindmapProps> = ({
  data,
  width,
  height,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);

  // Deep clone data to allow local collapse/expand state
  const [treeState, setTreeState] = useState<MindmapNodeData>(() =>
    JSON.parse(JSON.stringify(data))
  );

  // Sync state if incoming data changes
  useEffect(() => {
    setTreeState(JSON.parse(JSON.stringify(data)));
  }, [data]);

  const visualCtx = useMemo(() => inspectTreeVisualContext(treeState), [treeState]);

  const getInitialTransform = useCallback(
    (w: number, h: number) => d3.zoomIdentity.translate(w / 2, h / 2).scale(0.85),
    []
  );

  const {
    handleZoomIn,
    handleZoomOut,
    handleResetZoom,
    handleFitScreen,
    syncTransformToGroup,
  } = useMindmapZoom({
    svgRef,
    gRef,
    width,
    height,
    data,
    getInitialTransform,
    scaleExtent: [0.15, 3],
    fitPadding: 60,
  });

  // Toggle collapse/expand of a node
  const toggleNode = useCallback((targetNode: MindmapNodeData) => {
    const toggleRecursive = (node: MindmapNodeData): boolean => {
      const isMatch =
        targetNode.nodeId && node.nodeId
          ? node.nodeId === targetNode.nodeId
          : node.name === targetNode.name && node.url === targetNode.url;
      if (isMatch) {
        if (node.children && node.children.length > 0) {
          node._children = node.children;
          node.children = undefined;
        } else if (node._children && node._children.length > 0) {
          node.children = node._children;
          node._children = undefined;
        }
        return true;
      }
      if (node.children) {
        for (const child of node.children) {
          if (toggleRecursive(child)) return true;
        }
      }
      if (node._children) {
        for (const child of node._children) {
          if (toggleRecursive(child)) return true;
        }
      }
      return false;
    };

    setTreeState((prevState) => {
      const nextState = JSON.parse(JSON.stringify(prevState));
      toggleRecursive(nextState);
      return nextState;
    });
  }, []);

  // Render D3 Bilateral Mindmap
  useEffect(() => {
    if (!svgRef.current || !gRef.current) return;

    const g = d3.select(gRef.current);

    // Clear previous render and keep current pan/zoom transform intact
    g.selectAll("*").remove();
    syncTransformToGroup();

    const rootData = treeState;
    if (!rootData) return;

    const children = rootData.children || [];

    // Helper: count leaves for balanced partitioning
    const countLeaves = (node: MindmapNodeData): number => {
      const activeChildren = node.children || node._children;
      if (!activeChildren || activeChildren.length === 0) return 1;
      return activeChildren.reduce((sum, c) => sum + countLeaves(c), 0);
    };

    // Partition top-level children into balanced left and right sides by leaf weight
    const leftChildren: MindmapNodeData[] = [];
    const rightChildren: MindmapNodeData[] = [];

    if (children.length === 1) {
      rightChildren.push(children[0]);
    } else if (visualCtx.hasSitemapGroups) {
      // Greedy leaf-weight balancing so large sitemaps (e.g. Post) balance cleanly against smaller ones (Page, Category, etc.)
      const weighted = children.map((item, idx) => ({ item, idx, leaves: countLeaves(item) }));
      weighted.sort((a, b) => b.leaves - a.leaves || a.idx - b.idx);
      let leftLeaves = 0;
      let rightLeaves = 0;
      const leftPicked: Array<{ item: MindmapNodeData; idx: number }> = [];
      const rightPicked: Array<{ item: MindmapNodeData; idx: number }> = [];
      for (const entry of weighted) {
        if (rightLeaves <= leftLeaves) {
          rightPicked.push(entry);
          rightLeaves += entry.leaves;
        } else {
          leftPicked.push(entry);
          leftLeaves += entry.leaves;
        }
      }
      leftPicked.sort((a, b) => a.idx - b.idx).forEach((e) => leftChildren.push(e.item));
      rightPicked.sort((a, b) => a.idx - b.idx).forEach((e) => rightChildren.push(e.item));
    } else {
      // Split sequentially to preserve category groups
      const mid = Math.ceil(children.length / 2);
      for (let i = 0; i < children.length; i++) {
        if (i < mid) leftChildren.push(children[i]);
        else rightChildren.push(children[i]);
      }
    }

    const colWidth = visualCtx.hasSitemapGroups ? 340 : 300;
    const rowHeight = visualCtx.hasTraffic ? 58 : 48;

    const treeLayout = d3
      .tree<MindmapNodeData>()
      .nodeSize([rowHeight, colWidth])
      .separation((a, b) => (a.parent === b.parent ? 1.15 : 1.45));

    interface NodeDisplay {
      id: string;
      data: MindmapNodeData;
      x: number; // horizontal svg coordinate
      y: number; // vertical svg coordinate
      side: "root" | "left" | "right";
      hasChildren: boolean;
      isCollapsed: boolean;
      depth: number;
    }

    interface LinkDisplay {
      source: { x: number; y: number };
      target: { x: number; y: number };
      side: "left" | "right";
    }

    const allNodes: NodeDisplay[] = [];
    const allLinks: LinkDisplay[] = [];

    // 1. Root Node at (0, 0)
    allNodes.push({
      id: "root",
      data: rootData,
      x: 0,
      y: 0,
      side: "root",
      hasChildren: Boolean((rootData.children && rootData.children.length > 0) || (rootData._children && rootData._children.length > 0)),
      isCollapsed: Boolean(rootData._children && rootData._children.length > 0),
      depth: 0,
    });

    // 2. Process Right Subtree
    if (rightChildren.length > 0) {
      const rightRootData: MindmapNodeData = {
        name: rootData.name,
        children: rightChildren,
      };
      const rightHierarchy = d3.hierarchy<MindmapNodeData>(rightRootData);
      const rightTree = treeLayout(rightHierarchy);

      // Collect links
      rightTree.links().forEach((l) => {
        // Source coord: horizontal is +y, vertical is x
        const sx = l.source.depth === 0 ? 0 : l.source.y;
        const sy = l.source.depth === 0 ? 0 : l.source.x;
        const tx = l.target.y;
        const ty = l.target.x;
        allLinks.push({
          source: { x: sx, y: sy },
          target: { x: tx, y: ty },
          side: "right",
        });
      });

      // Collect nodes (excluding duplicate dummy root)
      rightTree.descendants().forEach((d, idx) => {
        if (d.depth === 0) return;
        allNodes.push({
          id: d.data.nodeId || `right-${idx}-${d.data.name}`,
          data: d.data,
          x: d.y, // positive X for right side
          y: d.x, // vertical Y
          side: "right",
          hasChildren: Boolean((d.data.children && d.data.children.length > 0) || (d.data._children && d.data._children.length > 0)),
          isCollapsed: Boolean(d.data._children && d.data._children.length > 0),
          depth: d.depth,
        });
      });
    }

    // 3. Process Left Subtree
    if (leftChildren.length > 0) {
      const leftRootData: MindmapNodeData = {
        name: rootData.name,
        children: leftChildren,
      };
      const leftHierarchy = d3.hierarchy<MindmapNodeData>(leftRootData);
      const leftTree = treeLayout(leftHierarchy);

      // Collect links
      leftTree.links().forEach((l) => {
        const sx = l.source.depth === 0 ? 0 : -l.source.y;
        const sy = l.source.depth === 0 ? 0 : l.source.x;
        const tx = -l.target.y;
        const ty = l.target.x;
        allLinks.push({
          source: { x: sx, y: sy },
          target: { x: tx, y: ty },
          side: "left",
        });
      });

      // Collect nodes (excluding duplicate dummy root)
      leftTree.descendants().forEach((d, idx) => {
        if (d.depth === 0) return;
        allNodes.push({
          id: d.data.nodeId || `left-${idx}-${d.data.name}`,
          data: d.data,
          x: -d.y, // negative X for left side
          y: d.x, // vertical Y
          side: "left",
          hasChildren: Boolean((d.data.children && d.data.children.length > 0) || (d.data._children && d.data._children.length > 0)),
          isCollapsed: Boolean(d.data._children && d.data._children.length > 0),
          depth: d.depth,
        });
      });
    }

    // Render Links (Cubic Bézier curves)
    const linkGenerator = (d: LinkDisplay) => {
      const sx = d.source.x;
      const sy = d.source.y;
      const tx = d.target.x;
      const ty = d.target.y;
      const mx = (sx + tx) / 2;
      return `M ${sx},${sy} C ${mx},${sy} ${mx},${ty} ${tx},${ty}`;
    };

    g.append("g")
      .attr("class", "mindmap-links")
      .selectAll("path")
      .data(allLinks)
      .join("path")
      .attr("d", linkGenerator)
      .attr("fill", "none")
      .attr("stroke", "#cbd5e1")
      .attr("stroke-width", 1.8)
      .attr("stroke-dasharray", (d) => (d.source.x === 0 && d.source.y === 0 ? "none" : "none"));

    // Render Node Groups
    const nodeGroup = g
      .append("g")
      .attr("class", "mindmap-nodes")
      .selectAll("g")
      .data(allNodes, (d: any) => d.id)
      .join("g")
      .attr("transform", (d) => `translate(${d.x},${d.y})`);

    // Render Root Node
    nodeGroup.each(function (d) {
      const el = d3.select(this);

      if (d.side === "root") {
        const rootTitle = d.data.name || "Root";
        const textWidth = Math.max(rootTitle.length * 9.5 + 40, 160);
        const rectHeight = 40;

        el.append("rect")
          .attr("x", -textWidth / 2)
          .attr("y", -rectHeight / 2)
          .attr("width", textWidth)
          .attr("height", rectHeight)
          .attr("rx", rectHeight / 2)
          .attr("fill", "#2563eb")
          .attr("stroke", "#1d4ed8")
          .attr("stroke-width", 2)
          .style("filter", "drop-shadow(0 4px 6px rgba(37, 99, 235, 0.25))");

        el.append("text")
          .attr("dy", 5)
          .attr("text-anchor", "middle")
          .text(rootTitle)
          .attr("fill", "#ffffff")
          .attr("font-size", "14px")
          .attr("font-weight", "600")
          .attr("letter-spacing", "0.02em")
          .style("pointer-events", "none");
        return;
      }

      // Branch & Leaf Nodes
      const isLeft = d.side === "left";
      const hasChildren = d.hasChildren;
      const isCollapsed = d.isCollapsed;
      const style = getNodeVisualStyle(d.data, hasChildren, isCollapsed, visualCtx);

      // Distinct Sitemap Type Node (Indigo Pill Card between Root and Topic Clusters)
      if (d.data.nodeKind === "sitemap-type") {
        const title = d.data.name || "Sitemap";
        const subtitle = formatSitemapSubtitle(d.data.sitemapSubtitle || "", 40);
        const metricLine = style.metricSummary || "";
        const maxLen = Math.max(title.length * 8.2, subtitle.length * 6.1, metricLine.length * 6.2);
        const cardWidth = Math.min(Math.max(maxLen + 46, 172), 280);
        const cardHeight = metricLine ? 56 : subtitle ? 44 : 34;

        el.append("rect")
          .attr("x", -cardWidth / 2)
          .attr("y", -cardHeight / 2)
          .attr("width", cardWidth)
          .attr("height", cardHeight)
          .attr("rx", 10)
          .attr("fill", isCollapsed ? "#fef3c7" : "#eef2ff")
          .attr("stroke", isCollapsed ? "#f59e0b" : "#4f46e5")
          .attr("stroke-width", 2)
          .style("cursor", "pointer")
          .style("filter", "drop-shadow(0 2px 5px rgba(79, 70, 229, 0.14))")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });

        const toggleX = isLeft ? -cardWidth / 2 + 15 : cardWidth / 2 - 15;
        el.append("circle")
          .attr("cx", toggleX)
          .attr("cy", 0)
          .attr("r", 8.5)
          .attr("fill", isCollapsed ? "#f59e0b" : "#4f46e5")
          .style("cursor", "pointer")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });

        el.append("text")
          .attr("x", toggleX)
          .attr("dy", isCollapsed ? 3.5 : 3)
          .attr("text-anchor", "middle")
          .text(isCollapsed ? "+" : "−")
          .attr("fill", "#ffffff")
          .attr("font-size", "11px")
          .attr("font-weight", "bold")
          .style("cursor", "pointer")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });

        const textCenterX = isLeft ? 8 : -8;
        const titleDy = metricLine ? -11 : subtitle ? -4 : 4;
        el.append("text")
          .attr("x", textCenterX)
          .attr("dy", titleDy)
          .attr("text-anchor", "middle")
          .text(title)
          .attr("fill", isCollapsed ? "#92400e" : "#312e81")
          .attr("font-size", "12.5px")
          .attr("font-weight", "700")
          .style("font-family", "'Google Sans', system-ui, sans-serif")
          .style("cursor", "pointer")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });

        if (subtitle) {
          el.append("text")
            .attr("x", textCenterX)
            .attr("dy", metricLine ? 4 : 11)
            .attr("text-anchor", "middle")
            .text(subtitle)
            .attr("fill", isCollapsed ? "#b45309" : "#4338ca")
            .attr("font-size", "10px")
            .attr("font-weight", "500")
            .style("pointer-events", "none");
        }

        if (metricLine) {
          el.append("text")
            .attr("x", textCenterX)
            .attr("dy", 18)
            .attr("text-anchor", "middle")
            .text(metricLine)
            .attr("fill", style.metricColor)
            .attr("font-size", "10px")
            .attr("font-weight", "600")
            .style("pointer-events", "none");
        }
        return;
      }

      // Clickable Circle
      const circle = el
        .append("circle")
        .attr("r", style.circleRadius)
        .attr("fill", style.circleColor)
        .attr("stroke", "#ffffff")
        .attr("stroke-width", 2)
        .style("cursor", hasChildren ? "pointer" : "default")
        .style("transition", "all 0.2s ease");

      if (hasChildren) {
        circle.on("click", (event) => {
          event.stopPropagation();
          toggleNode(d.data);
        });

        // Small +/- indicator on expandable node
        el.append("text")
          .attr("dy", isCollapsed ? 3.5 : 3)
          .attr("text-anchor", "middle")
          .text(isCollapsed ? "+" : "−")
          .attr("fill", "#ffffff")
          .attr("font-size", "11px")
          .attr("font-weight", "bold")
          .style("cursor", "pointer")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });
      }

      // Node Label (Title)
      const textOffset = isLeft ? -(style.circleRadius + 8) : style.circleRadius + 8;
      const textAnchor = isLeft ? "end" : "start";

      const branchUrlCount = hasChildren ? countBranchUrls(d.data) : 0;
      const countLabel =
        hasChildren && branchUrlCount > 0
          ? `${branchUrlCount} URL${branchUrlCount === 1 ? "" : "s"}`
          : "";
      const branchSubline = hasChildren
        ? [countLabel, style.metricSummary].filter(Boolean).join(" · ")
        : "";

      const hasSecondaryLine = hasChildren
        ? Boolean(branchSubline)
        : Boolean(d.data.url || style.metricSummary);
      const titleY = hasSecondaryLine
        ? !hasChildren && d.data.url && style.metricSummary
          ? -8
          : -4
        : 4;
      const labelText = el
        .append("text")
        .attr("x", textOffset)
        .attr("dy", titleY)
        .attr("text-anchor", textAnchor)
        .text(`${style.titlePrefix}${d.data.name}`)
        .attr("fill", hasChildren ? "#111827" : "#1f2937")
        .attr("font-size", hasChildren ? "13px" : "12.5px")
        .attr("font-weight", hasChildren ? "600" : "500")
        .style("font-family", "'Google Sans', system-ui, sans-serif");

      if (hasChildren) {
        labelText
          .style("paint-order", "stroke")
          .attr("stroke", "#ffffff")
          .attr("stroke-width", 3.5)
          .attr("stroke-linejoin", "round")
          .style("cursor", "pointer")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });

        if (branchSubline) {
          el.append("text")
            .attr("x", textOffset)
            .attr("dy", 12)
            .attr("text-anchor", textAnchor)
            .text(branchSubline)
            .attr("fill", style.metricSummary ? style.metricColor : isCollapsed ? "#b45309" : "#2563eb")
            .attr("font-size", "10.5px")
            .attr("font-weight", "600")
            .style("font-family", "'Google Sans', system-ui, sans-serif")
            .style("paint-order", "stroke")
            .attr("stroke", "#ffffff")
            .attr("stroke-width", 3.5)
            .attr("stroke-linejoin", "round")
            .style("cursor", "pointer")
            .on("click", (event) => {
              event.stopPropagation();
              toggleNode(d.data);
            });
        }
      }

      // URL Link (if page leaf node)
      if (!hasChildren && d.data.url) {
        const linkEl = el
          .append("a")
          .attr("href", d.data.url)
          .attr("target", "_blank")
          .attr("rel", "noopener noreferrer");

        linkEl
          .append("text")
          .attr("x", textOffset)
          .attr("dy", style.metricSummary ? 6 : 12)
          .attr("text-anchor", textAnchor)
          .text(d.data.url)
          .attr("fill", "#2563eb")
          .attr("font-size", "10.5px")
          .attr("font-weight", "400")
          .style("cursor", "pointer")
          .style("text-decoration", "underline")
          .style("opacity", "0.85")
          .on("mouseenter", function () {
            d3.select(this).style("opacity", "1");
          })
          .on("mouseleave", function () {
            d3.select(this).style("opacity", "0.85");
          });
      }

      if (!hasChildren && style.metricSummary) {
        el.append("text")
          .attr("x", textOffset)
          .attr("dy", d.data.url ? 20 : 12)
          .attr("text-anchor", textAnchor)
          .text(style.metricSummary)
          .attr("fill", style.metricColor)
          .attr("font-size", "10px")
          .attr("font-weight", "600")
          .style("font-family", "'Google Sans', system-ui, sans-serif");
      }
    });
  }, [treeState, toggleNode, syncTransformToGroup, visualCtx]);

  return (
    <div className="w-full h-full relative overflow-hidden bg-white select-none tree-wrapper">
      <svg
        ref={svgRef}
        width={width}
        height={height}
        style={{ touchAction: "none" }}
        className="w-full h-full cursor-grab active:cursor-grabbing"
      >
        <g ref={gRef} />
      </svg>

      {/* Floating Controls for Zoom and Fit */}
      <div className="absolute bottom-5 right-5 flex items-center gap-1.5 bg-white/95 backdrop-blur-sm border border-gray-200 rounded-lg shadow-md p-1.5 z-20">
        <button
          onClick={handleZoomIn}
          title="Zoom In (+)"
          className="p-1.5 text-gray-600 hover:text-blue-600 hover:bg-gray-100 rounded-md transition-colors"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          onClick={handleZoomOut}
          title="Zoom Out (−)"
          className="p-1.5 text-gray-600 hover:text-blue-600 hover:bg-gray-100 rounded-md transition-colors"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <div className="w-[1px] h-4 bg-gray-200 mx-0.5" />
        <button
          onClick={handleFitScreen}
          title="Fit Mindmap to Screen"
          className="p-1.5 text-gray-600 hover:text-blue-600 hover:bg-gray-100 rounded-md transition-colors"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
        <button
          onClick={handleResetZoom}
          title="Reset Zoom & Center"
          className="p-1.5 text-gray-600 hover:text-blue-600 hover:bg-gray-100 rounded-md transition-colors"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      {/* Dynamic Helper Legend */}
      <div className="absolute bottom-5 left-5 hidden sm:flex items-center gap-4 bg-white/90 backdrop-blur-sm border border-gray-200 rounded-lg px-3 py-1.5 text-xs text-gray-600 shadow-xs z-20">
        {visualCtx.hasDiff ? (
          <>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              <span>Added (NEW)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
              <span>Updated (UPD)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" />
              <span>Removed (REM)</span>
            </div>
          </>
        ) : visualCtx.hasTraffic ? (
          <>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-red-600 inline-block" />
              <span>Top Traffic (50%+)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-600 inline-block" />
              <span>Mid Traffic</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-green-600 inline-block" />
              <span>Active Traffic</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-400 inline-block" />
              <span>Zero Traffic</span>
            </div>
          </>
        ) : (
          <>
            {visualCtx.hasSitemapGroups && (
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-indigo-100 border-2 border-indigo-600 inline-block" />
                <span>Sitemap Type</span>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-blue-500 inline-block" />
              <span>Category Cluster</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              <span>Page URL</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-amber-500 inline-block" />
              <span>Collapsed Branch</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
