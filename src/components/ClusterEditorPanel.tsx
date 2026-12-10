import React, { useMemo, useState } from "react";
import {
  Plus,
  Search,
  GitMerge,
  BookmarkPlus,
  ExternalLink,
  Check,
  Pencil,
  Loader2,
  Trash2,
} from "lucide-react";
import { PriorityTag } from "../types/seo";
import { formatCompactNumber } from "../utils/seoClassifier";
import { cn } from "../lib/utils";

const PRIORITY_TAGS: PriorityTag[] = [
  "Must Build",
  "Refresh",
  "Merge",
  "Keep",
  "Prune",
];

interface ClusterEditorPanelProps {
  treeData: any;
  enrichedTrafficByUrl: Record<string, { traffic?: number; keywords?: number; funnelStage?: string }>;
  onUpdateTreeData: (nextTree: any) => void;
  onSaveToBacklog: () => void;
  savingToBacklog: boolean;
}

function collectLeafNodes(node: any): any[] {
  const leaves: any[] = [];
  const walk = (n: any) => {
    if (!n) return;
    if (n.url) {
      leaves.push(n);
    }
    if (Array.isArray(n.children)) {
      n.children.forEach(walk);
    }
  };
  walk(node);
  return leaves;
}

export const ClusterEditorPanel: React.FC<ClusterEditorPanelProps> = ({
  treeData,
  enrichedTrafficByUrl,
  onUpdateTreeData,
  onSaveToBacklog,
  savingToBacklog,
}) => {
  const clusters: any[] = Array.isArray(treeData?.children) ? treeData.children : [];
  const [selectedClusterIdx, setSelectedClusterIdx] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [newClusterName, setNewClusterName] = useState("");
  const [renamingIdx, setRenamingIdx] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [mergeTargetIdx, setMergeTargetIdx] = useState<number | "">("");

  const safeSelectedIdx =
    selectedClusterIdx >= 0 && selectedClusterIdx < clusters.length ? selectedClusterIdx : 0;
  const activeCluster = clusters[safeSelectedIdx] || null;

  const activeLeaves = useMemo(() => {
    if (!activeCluster) return [];
    const list = collectLeafNodes(activeCluster);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        String(item.name || "").toLowerCase().includes(q) ||
        String(item.url || "").toLowerCase().includes(q) ||
        String(item.priorityTag || "").toLowerCase().includes(q) ||
        String(item.userNote || "").toLowerCase().includes(q)
    );
  }, [activeCluster, searchQuery]);

  const cloneTree = () => JSON.parse(JSON.stringify(treeData));

  const handleAddCluster = () => {
    const clean = newClusterName.trim();
    if (!clean) return;
    const next = cloneTree();
    if (!Array.isArray(next.children)) next.children = [];
    next.children.push({ name: clean, children: [] });
    onUpdateTreeData(next);
    setSelectedClusterIdx(next.children.length - 1);
    setNewClusterName("");
  };

  const handleCommitRename = (idx: number) => {
    const clean = renameValue.trim();
    if (!clean) {
      setRenamingIdx(null);
      return;
    }
    const next = cloneTree();
    if (next.children?.[idx]) {
      next.children[idx].name = clean;
      onUpdateTreeData(next);
    }
    setRenamingIdx(null);
  };

  const handleDeleteEmptyCluster = (idx: number) => {
    const target = clusters[idx];
    if (!target || collectLeafNodes(target).length > 0) return;
    const next = cloneTree();
    next.children.splice(idx, 1);
    onUpdateTreeData(next);
    setSelectedClusterIdx(Math.max(0, idx - 1));
  };

  const handleMergeCluster = () => {
    if (mergeTargetIdx === "" || mergeTargetIdx === safeSelectedIdx) return;
    const targetIndex = Number(mergeTargetIdx);
    const next = cloneTree();
    const sourceCluster = next.children?.[safeSelectedIdx];
    const targetCluster = next.children?.[targetIndex];
    if (!sourceCluster || !targetCluster) return;

    const movingLeaves = collectLeafNodes(sourceCluster);
    if (!Array.isArray(targetCluster.children)) targetCluster.children = [];
    targetCluster.children.push(...movingLeaves);
    next.children.splice(safeSelectedIdx, 1);

    const adjustedTarget = targetIndex > safeSelectedIdx ? targetIndex - 1 : targetIndex;
    onUpdateTreeData(next);
    setSelectedClusterIdx(adjustedTarget);
    setMergeTargetIdx("");
  };

  const mutateNodeInTree = (
    targetUrl: string,
    mutator: (node: any) => void
  ) => {
    const next = cloneTree();
    const walk = (n: any) => {
      if (!n) return;
      if (n.url === targetUrl) {
        mutator(n);
      }
      if (Array.isArray(n.children)) {
        n.children.forEach(walk);
      }
    };
    walk(next);
    onUpdateTreeData(next);
  };

  const handleSetPriorityTag = (targetUrl: string, tag: string) => {
    mutateNodeInTree(targetUrl, (n) => {
      if (!tag) {
        delete n.priorityTag;
      } else {
        n.priorityTag = tag;
      }
    });
  };

  const handleSetUserNote = (targetUrl: string, note: string) => {
    mutateNodeInTree(targetUrl, (n) => {
      if (!note.trim()) {
        delete n.userNote;
      } else {
        n.userNote = note;
      }
    });
  };

  const handleMoveUrlToCluster = (targetUrl: string, destClusterIdx: number) => {
    if (destClusterIdx === safeSelectedIdx) return;
    const next = cloneTree();
    let extracted: any = null;

    const removeRecursive = (node: any): boolean => {
      if (!Array.isArray(node.children)) return false;
      const idx = node.children.findIndex((c: any) => c.url === targetUrl);
      if (idx !== -1) {
        extracted = node.children.splice(idx, 1)[0];
        return true;
      }
      for (const child of node.children) {
        if (removeRecursive(child)) return true;
      }
      return false;
    };

    const sourceCluster = next.children?.[safeSelectedIdx];
    const destCluster = next.children?.[destClusterIdx];
    if (!sourceCluster || !destCluster) return;

    if (removeRecursive(sourceCluster) && extracted) {
      if (!Array.isArray(destCluster.children)) destCluster.children = [];
      destCluster.children.push(extracted);
      onUpdateTreeData(next);
    }
  };

  return (
    <div className="w-full h-full flex flex-col bg-white overflow-hidden">
      {/* Top Toolbar */}
      <div className="px-5 py-3.5 border-b border-gray-200 bg-gray-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h2 className="text-sm font-bold text-gray-900">
            Structure, Cluster &amp; Priority Tag Editor
          </h2>
          <p className="text-xs text-gray-500">
            Rename or merge clusters, reassign URLs, tag SEO actions (Must Build / Refresh / Prune), and save back to your Back Log
          </p>
        </div>

        <button
          type="button"
          onClick={onSaveToBacklog}
          disabled={savingToBacklog}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {savingToBacklog ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <BookmarkPlus className="h-3.5 w-3.5" />
              Save Changes to Back Log
            </>
          )}
        </button>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
        {/* Left Sidebar: Topic Clusters */}
        <div className="w-full md:w-72 lg:w-80 border-b md:border-b-0 md:border-r border-gray-200 flex flex-col bg-gray-50/40 shrink-0 max-h-64 md:max-h-none">
          <div className="p-3 border-b border-gray-200 bg-white">
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newClusterName}
                onChange={(e) => setNewClusterName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAddCluster()}
                placeholder="New cluster name..."
                className="flex-1 px-2.5 py-1.5 text-xs border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
              />
              <button
                type="button"
                onClick={handleAddCluster}
                disabled={!newClusterName.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-40 cursor-pointer"
                title="Add new topic cluster"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
            {clusters.map((cluster, idx) => {
              const count = collectLeafNodes(cluster).length;
              const isSelected = idx === safeSelectedIdx;
              const isRenaming = renamingIdx === idx;

              return (
                <div
                  key={`${cluster.name}-${idx}`}
                  onClick={() => !isRenaming && setSelectedClusterIdx(idx)}
                  className={cn(
                    "px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer",
                    isSelected ? "bg-blue-50 text-blue-900" : "hover:bg-white text-gray-700"
                  )}
                >
                  {isRenaming ? (
                    <div
                      className="flex items-center gap-1 flex-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleCommitRename(idx);
                          if (e.key === "Escape") setRenamingIdx(null);
                        }}
                        className="flex-1 px-2 py-1 text-xs border border-blue-400 rounded bg-white text-gray-900"
                      />
                      <button
                        type="button"
                        onClick={() => handleCommitRename(idx)}
                        className="p-1 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{cluster.name}</div>
                        <div className="text-[11px] text-gray-500 tabular-nums">
                          {count} URL{count === 1 ? "" : "s"}
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenamingIdx(idx);
                            setRenameValue(cluster.name);
                          }}
                          title="Rename cluster"
                          className="p-1 text-gray-400 hover:text-blue-600 rounded cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {count === 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteEmptyCluster(idx);
                            }}
                            title="Delete empty cluster"
                            className="p-1 text-gray-400 hover:text-red-600 rounded cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Pane: URLs in Selected Cluster */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {activeCluster ? (
            <>
              <div className="px-5 py-3 border-b border-gray-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="text-sm font-bold text-gray-900 truncate">
                    {activeCluster.name}
                  </h3>
                  <span className="text-xs text-gray-500 tabular-nums">
                    ({activeLeaves.length} URLs)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Search inside cluster */}
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter URLs or tags..."
                      className="pl-8 pr-2.5 py-1.5 text-xs border border-gray-300 rounded-md w-48 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>

                  {/* Merge cluster control */}
                  {clusters.length > 1 && (
                    <div className="flex items-center gap-1.5 pl-2 border-l border-gray-200">
                      <select
                        value={mergeTargetIdx}
                        onChange={(e) =>
                          setMergeTargetIdx(e.target.value === "" ? "" : Number(e.target.value))
                        }
                        className="px-2 py-1.5 text-xs border border-gray-300 rounded-md bg-white text-gray-700 max-w-[160px]"
                      >
                        <option value="">Merge into...</option>
                        {clusters.map((c, i) =>
                          i !== safeSelectedIdx ? (
                            <option key={`${c.name}-${i}`} value={i}>
                              {c.name}
                            </option>
                          ) : null
                        )}
                      </select>
                      <button
                        type="button"
                        disabled={mergeTargetIdx === ""}
                        onClick={handleMergeCluster}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                        Merge
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
                {activeLeaves.length === 0 ? (
                  <div className="p-10 text-center text-xs text-gray-500">
                    No URLs in this cluster yet. Move URLs from other clusters or clear your filter.
                  </div>
                ) : (
                  activeLeaves.map((item: any, idx: number) => {
                    const extra = enrichedTrafficByUrl[item.url] || {};
                    return (
                      <div
                        key={`${item.url}-${idx}`}
                        className="px-5 py-3.5 hover:bg-gray-50/70 space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="text-sm font-semibold text-gray-900">
                                {item.name}
                              </span>
                              {extra.funnelStage && (
                                <span className="text-[11px] font-medium text-gray-500">
                                  {extra.funnelStage}
                                </span>
                              )}
                              {typeof extra.traffic === "number" && extra.traffic > 0 && (
                                <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                                  {formatCompactNumber(extra.traffic)}/mo
                                </span>
                              )}
                            </div>
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-blue-600 hover:underline break-all inline-flex items-center gap-1 mt-0.5"
                            >
                              <span>{item.url}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <select
                              value={item.priorityTag || ""}
                              onChange={(e) => handleSetPriorityTag(item.url, e.target.value)}
                              aria-label="Priority Tag"
                              className={cn(
                                "px-2.5 py-1 text-xs font-medium border rounded-md bg-white",
                                item.priorityTag === "Must Build"
                                  ? "border-emerald-300 text-emerald-800 bg-emerald-50/60"
                                  : item.priorityTag === "Refresh"
                                  ? "border-amber-300 text-amber-800 bg-amber-50/60"
                                  : item.priorityTag === "Prune"
                                  ? "border-red-300 text-red-800 bg-red-50/60"
                                  : "border-gray-300 text-gray-700"
                              )}
                            >
                              <option value="">No Tag</option>
                              {PRIORITY_TAGS.map((tag) => (
                                <option key={tag} value={tag}>
                                  {tag}
                                </option>
                              ))}
                            </select>

                            <select
                              value={safeSelectedIdx}
                              onChange={(e) =>
                                handleMoveUrlToCluster(item.url, Number(e.target.value))
                              }
                              aria-label="Move to Cluster"
                              className="px-2.5 py-1 text-xs border border-gray-300 rounded-md bg-white text-gray-700 max-w-[180px]"
                            >
                              {clusters.map((c, i) => (
                                <option key={`${c.name}-${i}`} value={i}>
                                  Move: {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <input
                            type="text"
                            maxLength={400}
                            value={item.userNote || ""}
                            onChange={(e) => handleSetUserNote(item.url, e.target.value)}
                            placeholder="Add SEO note (e.g. 'Rewrite H1 + add pricing table', '301 redirect to pillar')..."
                            className="w-full px-2.5 py-1 text-xs text-gray-700 bg-gray-50/70 border border-gray-200 rounded-md focus:bg-white focus:border-blue-400 focus:outline-none"
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <div className="p-10 text-center text-sm text-gray-500">
              No topic clusters available to edit.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
