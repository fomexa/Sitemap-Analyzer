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
  _children?: MindmapNodeData[];
  [key: string]: any;
}

interface VerticalMindmapProps {
  data: MindmapNodeData;
  width: number;
  height: number;
  onNodeClick?: (node: MindmapNodeData) => void;
}

export const VerticalMindmap: React.FC<VerticalMindmapProps> = ({
  data,
  width,
  height,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);

  const [treeState, setTreeState] = useState<MindmapNodeData>(() =>
    JSON.parse(JSON.stringify(data))
  );

  useEffect(() => {
    setTreeState(JSON.parse(JSON.stringify(data)));
  }, [data]);

  const visualCtx = useMemo(() => inspectTreeVisualContext(treeState), [treeState]);

  const getInitialTransform = useCallback(
    (w: number, _h: number) => d3.zoomIdentity.translate(w / 2, 70).scale(0.85),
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
    scaleExtent: [0.1, 4],
    fitPadding: 60,
  });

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

  useEffect(() => {
    if (!svgRef.current || !gRef.current) return;

    const g = d3.select(gRef.current);

    g.selectAll("*").remove();
    syncTransformToGroup();

    if (!treeState) return;

    const rootHierarchy = d3.hierarchy<MindmapNodeData>(treeState);

    const treeLayout = d3
      .tree<MindmapNodeData>()
      .nodeSize([175, 175])
      .separation((a, b) => (a.parent === b.parent ? 1.25 : 1.75));

    const treeData = treeLayout(rootHierarchy);
    const nodes = treeData.descendants();
    const links = treeData.links();

    const linkPath = (d: d3.HierarchyPointLink<MindmapNodeData>) => {
      const sx = d.source.x;
      const sy = d.source.y;
      const tx = d.target.x;
      const ty = d.target.y;
      const my = (sy + ty) / 2;
      return `M ${sx},${sy} C ${sx},${my} ${tx},${my} ${tx},${ty}`;
    };

    g.append("g")
      .attr("class", "mindmap-links")
      .selectAll("path")
      .data(links)
      .join("path")
      .attr("d", linkPath)
      .attr("fill", "none")
      .attr("stroke", "#cbd5e1")
      .attr("stroke-width", 1.8);

    const nodeGroups = g
      .append("g")
      .attr("class", "mindmap-nodes")
      .selectAll("g")
      .data(nodes, (d: any) => d.data.nodeId || (d.data.name + "-" + (d.data.url || "") + "-" + d.depth))
      .join("g")
      .attr("transform", (d) => `translate(${d.x},${d.y})`);

    nodeGroups.each(function (d) {
      const el = d3.select(this);
      const isRoot = d.depth === 0;
      const hasChildren = Boolean(
        (d.data.children && d.data.children.length > 0) ||
        (d.data._children && d.data._children.length > 0)
      );
      const isCollapsed = Boolean(d.data._children && d.data._children.length > 0);

      if (isRoot) {
        const rootTitle = d.data.name || "Root";
        const textWidth = Math.max(rootTitle.length * 9.5 + 44, 160);
        const rectHeight = 42;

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
          .style("pointer-events", "none");
        return;
      }

      const style = getNodeVisualStyle(d.data, hasChildren, isCollapsed, visualCtx);

      if (hasChildren) {
        const isSitemapType = d.data.nodeKind === "sitemap-type";
        const catName = d.data.name || "";
        const displayName = catName.length > 24 ? catName.substring(0, 22) + "..." : catName;
        const branchUrlCount = !isSitemapType ? countBranchUrls(d.data) : 0;
        const countLabel =
          !isSitemapType && branchUrlCount > 0
            ? `${branchUrlCount} URL${branchUrlCount === 1 ? "" : "s"}`
            : "";
        const displaySub = isSitemapType
          ? formatSitemapSubtitle(d.data.sitemapSubtitle || "", 36)
          : [countLabel, style.metricSummary].filter(Boolean).join(" · ");
        const sitemapMetricLine = isSitemapType ? style.metricSummary || "" : "";
        const badgeWidth = Math.min(
          Math.max(
            Math.max(
              displayName.length * 8.2,
              displaySub.length * 6,
              sitemapMetricLine.length * 6
            ) + 46,
            isSitemapType ? 172 : 142
          ),
          275
        );
        const badgeHeight = sitemapMetricLine ? 56 : displaySub ? 46 : 34;

        el.append("rect")
          .attr("x", -badgeWidth / 2)
          .attr("y", -badgeHeight / 2)
          .attr("width", badgeWidth)
          .attr("height", badgeHeight)
          .attr("rx", isSitemapType ? 10 : 8)
          .attr(
            "fill",
            isCollapsed ? "#fef3c7" : isSitemapType ? "#eef2ff" : "#eff6ff"
          )
          .attr(
            "stroke",
            isCollapsed ? "#f59e0b" : isSitemapType ? "#4f46e5" : style.circleColor
          )
          .attr("stroke-width", isSitemapType ? 2 : 1.8)
          .attr("cursor", "pointer")
          .style("filter", "drop-shadow(0 2px 4px rgba(0, 0, 0, 0.05))")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });

        el.append("circle")
          .attr("cx", -badgeWidth / 2 + 14)
          .attr("cy", 0)
          .attr("r", 7.5)
          .attr(
            "fill",
            isCollapsed ? "#f59e0b" : isSitemapType ? "#4f46e5" : style.circleColor
          )
          .attr("cursor", "pointer")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });

        el.append("text")
          .attr("x", -badgeWidth / 2 + 14)
          .attr("dy", isCollapsed ? 3.5 : 3)
          .attr("text-anchor", "middle")
          .text(isCollapsed ? "+" : "−")
          .attr("fill", "#ffffff")
          .attr("font-size", "11px")
          .attr("font-weight", "bold")
          .attr("cursor", "pointer")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });

        el.append("text")
          .attr("x", 6)
          .attr("dy", sitemapMetricLine ? -10 : displaySub ? -3 : 4)
          .attr("text-anchor", "middle")
          .text(displayName)
          .attr(
            "fill",
            isCollapsed ? "#92400e" : isSitemapType ? "#312e81" : "#1e40af"
          )
          .attr("font-size", isSitemapType ? "12.5px" : "12px")
          .attr("font-weight", isSitemapType ? "700" : "600")
          .attr("cursor", "pointer")
          .on("click", (event) => {
            event.stopPropagation();
            toggleNode(d.data);
          });

        if (displaySub) {
          el.append("text")
            .attr("x", 6)
            .attr("dy", sitemapMetricLine ? 5 : 13)
            .attr("text-anchor", "middle")
            .text(displaySub)
            .attr(
              "fill",
              isSitemapType
                ? isCollapsed
                  ? "#b45309"
                  : "#4338ca"
                : style.metricSummary
                ? style.metricColor
                : isCollapsed
                ? "#b45309"
                : "#2563eb"
            )
            .attr("font-size", "9.5px")
            .attr("font-weight", isSitemapType ? "500" : "600")
            .style("pointer-events", "none");
        }

        if (sitemapMetricLine) {
          el.append("text")
            .attr("x", 6)
            .attr("dy", 18)
            .attr("text-anchor", "middle")
            .text(sitemapMetricLine)
            .attr("fill", style.metricColor)
            .attr("font-size", "9.5px")
            .attr("font-weight", "600")
            .style("pointer-events", "none");
        }

        return;
      }

      // Leaf Node (Page URL)
      el.append("circle")
        .attr("r", style.circleRadius)
        .attr("fill", style.circleColor)
        .attr("stroke", "#ffffff")
        .attr("stroke-width", 2);

      const labelGroup = el
        .append("g")
        .attr("transform", "rotate(45, 0, 0)")
        .style("pointer-events", "auto");

      labelGroup
        .append("text")
        .attr("x", style.circleRadius + 7)
        .attr("dy", d.data.url ? 0 : 4)
        .attr("text-anchor", "start")
        .text(`${style.titlePrefix}${d.data.name}`)
        .attr("fill", "#1f2937")
        .attr("font-size", "12.5px")
        .attr("font-weight", "500")
        .style("font-family", "'Google Sans', system-ui, sans-serif");

      if (d.data.url) {
        const linkA = labelGroup
          .append("a")
          .attr("href", d.data.url)
          .attr("target", "_blank")
          .attr("rel", "noopener noreferrer");

        linkA
          .append("text")
          .attr("x", style.circleRadius + 7)
          .attr("dy", 15)
          .attr("text-anchor", "start")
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

      if (style.metricSummary) {
        labelGroup
          .append("text")
          .attr("x", style.circleRadius + 7)
          .attr("dy", d.data.url ? 28 : 16)
          .attr("text-anchor", "start")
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

      {/* Floating Controls */}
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
          title="Reset Zoom & Top View"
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
              <span className="w-3 h-3 rounded-md bg-blue-100 border border-blue-400 inline-block" />
              <span>Category Cluster</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              <span>Page URL (Angled 45°)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-md bg-amber-100 border border-amber-400 inline-block" />
              <span>Collapsed Branch</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
