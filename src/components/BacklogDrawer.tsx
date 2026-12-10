import React, { useMemo, useState } from "react";
import { User } from "firebase/auth";
import {
  X,
  History,
  Search,
  Calendar,
  FolderOpen,
  Trash2,
  Pencil,
  Check,
  Loader2,
  BookmarkPlus,
  LogIn,
  LogOut,
  Globe,
  FileText,
  Layers,
  GitCompare,
} from "lucide-react";
import {
  BACKLOG_CONSTRAINTS,
  SavedAnalysisRecord,
  SavedViewMode,
} from "../services/backlogService";
import { cn } from "../lib/utils";

interface BacklogDrawerProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  items: SavedAnalysisRecord[];
  loadingItems: boolean;
  activeAnalysisId: string | null;
  openingId: string | null;
  autoSaveEnabled: boolean;
  onToggleAutoSave: (next: boolean) => void;
  hasActiveUnsavedResult: boolean;
  savingCurrent: boolean;
  onSaveCurrent: () => void;
  onOpenAnalysis: (item: SavedAnalysisRecord) => void;
  onUpdateAnalysisMeta: (id: string, title: string, note: string) => Promise<void>;
  onDeleteAnalysis: (id: string) => Promise<void>;
  onOpenCompare?: () => void;
  backlogError: string | null;
}

const VIEW_MODE_LABELS: Record<SavedViewMode, string> = {
  "horizontal-mindmap": "Bilateral Mindmap",
  "right-mindmap": "Right-side Mindmap",
  "vertical-mindmap": "Vertical Mindmap",
  table: "Data Table",
  "2d-tree": "2D Tree",
  "3d-tree": "3D Tree",
};

function formatDateBadge(ms: number): { dateStr: string; timeStr: string; relative: string } {
  const date = new Date(ms);
  const dateStr = date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
  const timeStr = date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  let relative = dateStr;
  if (diffSec < 60) {
    relative = "Just now";
  } else if (diffSec < 3600) {
    relative = `${Math.floor(diffSec / 60)}m ago`;
  } else if (diffSec < 86400) {
    relative = `${Math.floor(diffSec / 3600)}h ago`;
  } else if (diffSec < 86400 * 2) {
    relative = "Yesterday";
  } else if (diffSec < 86400 * 30) {
    relative = `${Math.floor(diffSec / 86400)}d ago`;
  }

  return { dateStr, timeStr, relative };
}

export const BacklogDrawer: React.FC<BacklogDrawerProps> = ({
  open,
  onClose,
  user,
  authReady,
  authBusy,
  onSignIn,
  onSignOut,
  items,
  loadingItems,
  activeAnalysisId,
  openingId,
  autoSaveEnabled,
  onToggleAutoSave,
  hasActiveUnsavedResult,
  savingCurrent,
  onSaveCurrent,
  onOpenAnalysis,
  onUpdateAnalysisMeta,
  onDeleteAnalysis,
  onOpenCompare,
  backlogError,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNote, setEditNote] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.domain.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        item.sitemapUrls.some((u) => u.toLowerCase().includes(q))
    );
  }, [items, searchQuery]);

  if (!open) return null;

  const startEditing = (item: SavedAnalysisRecord) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditNote(item.note || "");
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editTitle.trim()) return;
    setSavingEdit(true);
    try {
      await onUpdateAnalysisMeta(id, editTitle.trim(), editNote.trim());
      setEditingId(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteAnalysis(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-gray-900/30 backdrop-blur-[1px] flex justify-end"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-gray-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between bg-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
              <History className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Analysis Back Log
                {user && items.length > 0 && (
                  <span className="ml-2 text-xs font-medium text-gray-500 tabular-nums">
                    ({items.length})
                  </span>
                )}
              </h2>
              <p className="text-xs text-gray-500">
                Sorted by newest date first · Click any entry to reopen instantly
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
            title="Close Back Log"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Account & Auto-Save Bar */}
        {authReady && user && (
          <div className="px-5 py-3 bg-gray-50/80 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || "Account"}
                  className="h-7 w-7 rounded-full border border-gray-200 shrink-0"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="h-7 w-7 rounded-full bg-blue-600 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                  {(user.displayName || user.email || "U").charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-gray-800 truncate">
                  {user.displayName || user.email}
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-gray-600 cursor-pointer mt-0.5 select-none">
                  <input
                    type="checkbox"
                    checked={autoSaveEnabled}
                    onChange={(e) => onToggleAutoSave(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Auto-save every new analysis</span>
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={onSignOut}
              disabled={authBusy}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900 bg-white border border-gray-200 rounded-md hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        )}

        {/* Quick Save Current Snapshot CTA */}
        {authReady && user && hasActiveUnsavedResult && (
          <div className="px-5 py-3 bg-[#fff2cc]/55 border-b border-[#e5c158]/60 flex items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-amber-950">
              <span className="font-semibold">Current mindmap ready to save</span>
              <span className="block text-[11px] text-amber-900/80">
                Store a dated snapshot in your Back Log to reopen anytime.
              </span>
            </div>
            <button
              type="button"
              onClick={onSaveCurrent}
              disabled={savingCurrent}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#fff2cc] hover:bg-[#ffe8a3] text-amber-950 border border-[#e5c158] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
            >
              {savingCurrent ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Save Now
                </>
              )}
            </button>
          </div>
        )}

        {/* Search Input & Compare Shortcut when signed in */}
        {authReady && user && items.length > 0 && (
          <div className="px-5 py-3 border-b border-gray-100 bg-white flex items-center gap-2 shrink-0">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search saved domain, title, or note..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
            {onOpenCompare && items.length >= 1 && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCompare();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition-colors shrink-0 cursor-pointer whitespace-nowrap"
                title="Compare snapshots (Sitemap Diff or Competitor Gap)"
              >
                <GitCompare className="h-3.5 w-3.5" />
                Diff / Gap
              </button>
            )}
          </div>
        )}

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {backlogError && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {backlogError}
            </div>
          )}

          {!authReady ? (
            <div className="py-16 flex flex-col items-center justify-center text-gray-400 gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <span className="text-sm">Connecting to Back Log...</span>
            </div>
          ) : !user ? (
            <div className="py-12 px-4 text-center space-y-4">
              <div className="mx-auto w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <History className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold text-gray-900">
                  Save &amp; Reopen Sitemap Analyses
                </h3>
                <p className="text-sm text-gray-600 leading-relaxed max-w-sm mx-auto">
                  Sign in with Google to save every sitemap analysis with its date &amp; time in your
                  private Back Log, sorted newest-first, and reopen past mindmaps instantaneously.
                </p>
              </div>
              <button
                type="button"
                onClick={onSignIn}
                disabled={authBusy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
              >
                {authBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    <LogIn className="h-4 w-4" />
                    Sign in with Google
                  </>
                )}
              </button>
            </div>
          ) : loadingItems ? (
            <div className="py-16 flex flex-col items-center justify-center text-gray-400 gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <span className="text-sm">Loading saved analyses...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-14 px-4 text-center space-y-2 text-gray-500">
              <History className="h-10 w-10 mx-auto text-gray-300" />
              <p className="text-sm font-medium text-gray-700">
                {items.length === 0 ? "No saved analyses yet" : "No matching analyses found"}
              </p>
              <p className="text-xs text-gray-500 max-w-xs mx-auto leading-relaxed">
                {items.length === 0
                  ? "Generate a sitemap mindmap and it will be saved here automatically with its date, or click Save to Back Log anytime."
                  : "Try clearing your search query to see all saved Back Log entries."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredItems.map((item) => {
                const { dateStr, timeStr, relative } = formatDateBadge(item.createdAtMs);
                const isActive = activeAnalysisId === item.id;
                const isOpening = openingId === item.id;
                const isEditing = editingId === item.id;
                const isConfirmingDelete = confirmDeleteId === item.id;
                const isDeleting = deletingId === item.id;

                return (
                  <div
                    key={item.id}
                    className={cn(
                      "rounded-xl border transition-all bg-white overflow-hidden",
                      isActive
                        ? "border-blue-400 ring-1 ring-blue-100"
                        : "border-gray-200 hover:border-gray-300"
                    )}
                  >
                    {/* Date Header Row */}
                    <div className="px-4 py-2 bg-gray-50/80 border-b border-gray-100 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 text-gray-700 font-medium tabular-nums">
                        <Calendar className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                        <span>{dateStr}</span>
                        <span className="text-gray-400">·</span>
                        <span className="text-gray-500">{timeStr}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-gray-500">{relative}</span>
                        {isActive && (
                          <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                            Open
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-4">
                      {isEditing ? (
                        <div className="space-y-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                              Title
                            </label>
                            <input
                              type="text"
                              maxLength={BACKLOG_CONSTRAINTS.TITLE_MAX}
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-sm border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                              Note (optional)
                            </label>
                            <textarea
                              rows={2}
                              maxLength={BACKLOG_CONSTRAINTS.NOTE_MAX}
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              placeholder="Add audit observations, campaign context, or next steps..."
                              className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                            />
                          </div>
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 text-xs font-medium text-gray-600 hover:text-gray-900 rounded-md hover:bg-gray-100 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingEdit || !editTitle.trim()}
                              onClick={() => handleSaveEdit(item.id)}
                              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50 cursor-pointer"
                            >
                              {savingEdit ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Check className="h-3 w-3" />
                              )}
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="text-sm font-semibold text-gray-900 break-words">
                                {item.title}
                              </h3>
                              <div className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
                                <Globe className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                                <span className="truncate" title={item.domain}>
                                  {item.domain}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Key Stats Row */}
                          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600 tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <FileText className="h-3.5 w-3.5 text-emerald-600" />
                              <strong>{item.urlCount}</strong> URLs
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Layers className="h-3.5 w-3.5 text-blue-600" />
                              <strong>{item.clusterCount}</strong> clusters
                            </span>
                            {item.sitemapUrls.length > 0 && (
                              <span className="text-gray-500">
                                {item.sitemapUrls.length} sitemap{item.sitemapUrls.length > 1 ? "s" : ""}
                              </span>
                            )}
                            <span className="text-gray-400">·</span>
                            <span className="text-gray-500">{VIEW_MODE_LABELS[item.viewMode]}</span>
                          </div>

                          {item.note && (
                            <p className="mt-2 text-xs text-gray-600 bg-gray-50 border border-gray-100 rounded-lg px-2.5 py-2 whitespace-pre-wrap break-words">
                              {item.note}
                            </p>
                          )}

                          {/* Action Buttons */}
                          <div className="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              disabled={isOpening || isDeleting}
                              onClick={() => onOpenAnalysis(item)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isOpening ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  Opening...
                                </>
                              ) : (
                                <>
                                  <FolderOpen className="h-3.5 w-3.5" />
                                  Open Mindmap
                                </>
                              )}
                            </button>

                            <div className="flex items-center gap-1">
                              {isConfirmingDelete ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] text-red-700 font-medium">
                                    Delete?
                                  </span>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => handleConfirmDelete(item.id)}
                                    className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer disabled:opacity-50"
                                  >
                                    {isDeleting ? "..." : "Yes"}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1 text-[11px] font-medium text-gray-600 hover:bg-gray-100 rounded cursor-pointer"
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEditing(item)}
                                    title="Rename or add note"
                                    className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(item.id)}
                                    title="Delete from Back Log"
                                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
