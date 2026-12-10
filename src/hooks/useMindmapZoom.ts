import { useEffect, useRef, useCallback, RefObject } from "react";
import * as d3 from "d3";

interface UseMindmapZoomOptions {
  svgRef: RefObject<SVGSVGElement | null>;
  gRef: RefObject<SVGGElement | null>;
  width: number;
  height: number;
  data: any;
  getInitialTransform: (width: number, height: number) => d3.ZoomTransform;
  scaleExtent: [number, number];
  fitPadding?: number;
}

function isValidTransform(t: d3.ZoomTransform | null | undefined): t is d3.ZoomTransform {
  return Boolean(
    t &&
      Number.isFinite(t.x) &&
      Number.isFinite(t.y) &&
      Number.isFinite(t.k) &&
      t.k > 0
  );
}

export function useMindmapZoom({
  svgRef,
  gRef,
  width,
  height,
  data,
  getInitialTransform,
  scaleExtent,
  fitPadding = 60,
}: UseMindmapZoomOptions) {
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const currentTransformRef = useRef<d3.ZoomTransform>(d3.zoomIdentity);
  const positionedForDataRef = useRef<any>(null);
  const prevSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

  const minScale = scaleExtent[0];
  const maxScale = scaleExtent[1];

  const recoverStuckZoomState = useCallback(() => {
    const svgEl = svgRef.current as any;
    if (!svgEl) return;

    try {
      d3.interrupt(svgEl);
    } catch {
      // ignore
    }

    if (svgEl.__zooming) {
      delete svgEl.__zooming;
    }

    // Clear any lingering window-level capture listeners left by lost mouseup outside iframe
    try {
      d3.select(window)
        .on("mousemove.zoom", null, true)
        .on("mouseup.zoom", null, true)
        .on("mousemove.zoom", null)
        .on("mouseup.zoom", null)
        .on("dragstart.drag", null, true)
        .on("selectstart.drag", null, true)
        .on("click.drag", null, true)
        .on("dragstart.drag", null)
        .on("selectstart.drag", null)
        .on("click.drag", null);

      const root = document.documentElement as any;
      if ("__noselect" in root) {
        root.style.MozUserSelect = root.__noselect || "";
        delete root.__noselect;
      }
    } catch {
      // ignore
    }

    if (!isValidTransform(svgEl.__zoom)) {
      const safeTransform = isValidTransform(currentTransformRef.current)
        ? currentTransformRef.current
        : d3.zoomIdentity;
      svgEl.__zoom = safeTransform;
      if (gRef.current) {
        d3.select(gRef.current).attr("transform", safeTransform.toString());
      }
    }
  }, [svgRef, gRef]);

  // Initialize D3 zoom behavior ONCE on mount with full iframe/tab-switch recovery
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([minScale, maxScale])
      .clickDistance(4)
      .filter((event) => {
        // Always ignore right-click context menu; allow left-drag, wheel, pinch, and touch
        return (!event.ctrlKey || event.type === "wheel") && !event.button;
      })
      .on("zoom", (event) => {
        const t = event.transform;
        if (!isValidTransform(t)) {
          const fallback = isValidTransform(currentTransformRef.current)
            ? currentTransformRef.current
            : d3.zoomIdentity;
          (svgEl as any).__zoom = fallback;
          if (gRef.current) {
            d3.select(gRef.current).attr("transform", fallback.toString());
          }
          return;
        }
        currentTransformRef.current = t;
        if (gRef.current) {
          d3.select(gRef.current).attr("transform", t.toString());
        }
      });

    zoomBehaviorRef.current = zoom;
    svg.call(zoom);

    // Recover automatically if user releases mouse outside iframe, switches tabs, or opens context menu
    const handleWindowMouseMove = (e: MouseEvent) => {
      if ((svgEl as any).__zooming && e.buttons === 0) {
        recoverStuckZoomState();
      }
    };

    const handleVisibilityChange = () => {
      recoverStuckZoomState();
    };

    window.addEventListener("blur", recoverStuckZoomState);
    window.addEventListener("pointercancel", recoverStuckZoomState);
    window.addEventListener("contextmenu", recoverStuckZoomState);
    window.addEventListener("mousemove", handleWindowMouseMove, true);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      recoverStuckZoomState();
      svg.on(".zoom", null);
      zoomBehaviorRef.current = null;
      window.removeEventListener("blur", recoverStuckZoomState);
      window.removeEventListener("pointercancel", recoverStuckZoomState);
      window.removeEventListener("contextmenu", recoverStuckZoomState);
      window.removeEventListener("mousemove", handleWindowMouseMove, true);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [svgRef, gRef, minScale, maxScale, recoverStuckZoomState]);

  // Apply initial centered transform ONLY when new data arrives; keep centered on major viewport resize (e.g. fullscreen toggle)
  useEffect(() => {
    if (!svgRef.current || !gRef.current || !zoomBehaviorRef.current) return;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;

    if (positionedForDataRef.current !== data) {
      const initialTransform = getInitialTransform(width, height);
      if (!isValidTransform(initialTransform)) return;

      positionedForDataRef.current = data;
      prevSizeRef.current = { width, height };
      currentTransformRef.current = initialTransform;

      recoverStuckZoomState();
      const svg = d3.select(svgRef.current);
      svg.call(zoomBehaviorRef.current.transform, initialTransform);
      d3.select(gRef.current).attr("transform", initialTransform.toString());
      return;
    }

    const prevW = prevSizeRef.current.width;
    const prevH = prevSizeRef.current.height;
    if (prevW > 0 && prevH > 0) {
      const dx = (width - prevW) / 2;
      const dy = (height - prevH) / 2;
      if ((Math.abs(dx) >= 2 || Math.abs(dy) >= 2) && !(svgRef.current as any).__zooming) {
        const current = isValidTransform((svgRef.current as any)?.__zoom)
          ? ((svgRef.current as any).__zoom as d3.ZoomTransform)
          : currentTransformRef.current;
        if (isValidTransform(current)) {
          const adjusted = d3.zoomIdentity.translate(current.x + dx, current.y + dy).scale(current.k);
          currentTransformRef.current = adjusted;
          const svg = d3.select(svgRef.current);
          svg.call(zoomBehaviorRef.current.transform, adjusted);
          d3.select(gRef.current).attr("transform", adjusted.toString());
        }
      }
    }
    prevSizeRef.current = { width, height };
  }, [data, width, height, getInitialTransform, svgRef, gRef, recoverStuckZoomState]);

  // Re-apply current transform to <g> after tree re-renders (e.g. expand/collapse)
  const syncTransformToGroup = useCallback(() => {
    if (!gRef.current) return;
    const t = isValidTransform((svgRef.current as any)?.__zoom)
      ? (svgRef.current as any).__zoom
      : currentTransformRef.current;
    if (isValidTransform(t)) {
      d3.select(gRef.current).attr("transform", t.toString());
    }
  }, [svgRef, gRef]);

  const applyTransform = useCallback(
    (targetTransform: d3.ZoomTransform, durationMs = 300) => {
      if (!svgRef.current || !zoomBehaviorRef.current) return;
      if (!isValidTransform(targetTransform)) return;

      recoverStuckZoomState();
      const svg = d3.select(svgRef.current);

      if (document.hidden || durationMs <= 0) {
        svg.call(zoomBehaviorRef.current.transform, targetTransform);
      } else {
        svg
          .transition()
          .duration(durationMs)
          .call(zoomBehaviorRef.current.transform, targetTransform);
      }
    },
    [svgRef, recoverStuckZoomState]
  );

  const handleZoomIn = useCallback(() => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    recoverStuckZoomState();
    const svg = d3.select(svgRef.current);
    if (document.hidden) {
      svg.call(zoomBehaviorRef.current.scaleBy, 1.3);
    } else {
      svg.transition().duration(250).call(zoomBehaviorRef.current.scaleBy, 1.3);
    }
  }, [svgRef, recoverStuckZoomState]);

  const handleZoomOut = useCallback(() => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    recoverStuckZoomState();
    const svg = d3.select(svgRef.current);
    if (document.hidden) {
      svg.call(zoomBehaviorRef.current.scaleBy, 0.7);
    } else {
      svg.transition().duration(250).call(zoomBehaviorRef.current.scaleBy, 0.7);
    }
  }, [svgRef, recoverStuckZoomState]);

  const handleResetZoom = useCallback(() => {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    const initialTransform = getInitialTransform(width, height);
    applyTransform(initialTransform, 350);
  }, [width, height, getInitialTransform, applyTransform]);

  const handleFitScreen = useCallback(() => {
    if (!svgRef.current || !gRef.current || !zoomBehaviorRef.current) return;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;

    const bbox = gRef.current.getBBox();
    if (!bbox || !Number.isFinite(bbox.width) || !Number.isFinite(bbox.height) || bbox.width <= 0 || bbox.height <= 0) {
      return;
    }

    const availW = Math.max(width - fitPadding * 2, 80);
    const availH = Math.max(height - fitPadding * 2, 80);
    const scaleX = availW / bbox.width;
    const scaleY = availH / bbox.height;
    const rawScale = Math.min(scaleX, scaleY);
    const scale = Math.min(Math.max(rawScale, Math.max(minScale, 0.15)), 1.2);

    const midX = bbox.x + bbox.width / 2;
    const midY = bbox.y + bbox.height / 2;
    const translateX = width / 2 - scale * midX;
    const translateY = height / 2 - scale * midY;

    const transform = d3.zoomIdentity.translate(translateX, translateY).scale(scale);
    applyTransform(transform, 350);
  }, [svgRef, gRef, width, height, fitPadding, minScale, applyTransform]);

  return {
    handleZoomIn,
    handleZoomOut,
    handleResetZoom,
    handleFitScreen,
    syncTransformToGroup,
  };
}
