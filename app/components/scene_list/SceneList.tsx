"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Object3D } from "three";
import type { ModelStats, ModelTreeNode } from "../viewer-types";

function VisibilityIcon({ visible }: { visible: boolean }) {
  return (
    <svg aria-hidden="true" className="size-4" fill="none" viewBox="0 0 24 24">
      <path
        d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <circle cx="12" cy="12" r="2.5" stroke="currentColor" strokeWidth="1.6" />
      {!visible && (
        <path
          d="m4 4 16 16"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.6"
        />
      )}
    </svg>
  );
}

function ElementIcon({ isGroup }: { isGroup: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.7"
      />
      <path
        d="m4.3 7.7 7.7 4.4 7.7-4.4M12 12.1v8.6"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
      {isGroup && (
        <path
          d="m8 5.2 7.7 4.4"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.2"
        />
      )}
    </svg>
  );
}

function DisclosureIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={`size-3.5 shrink-0 transition-transform ${
        expanded ? "rotate-90" : ""
      }`}
      fill="none"
      viewBox="0 0 20 20"
    >
      <path
        d="m7 4 6 6-6 6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

function RenameIcon() {
  return (
    <svg aria-hidden="true" className="size-3.5" fill="none" viewBox="0 0 24 24">
      <path
        d="m14 6 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
      />
    </svg>
  );
}

export function getExpandableIds(node: ModelTreeNode): string[] {
  return node.children.length > 0
    ? [
        node.id,
        ...node.children.flatMap((child) => getExpandableIds(child)),
      ]
    : [];
}

const SceneTreeRows = memo(function SceneTreeRows({
  tree,
  query,
  selectedIds,
  expandedIds,
  onRename,
  onSelect,
  onToggle,
  onToggleExpanded,
}: {
  tree: ModelTreeNode;
  query: string;
  selectedIds: Set<string>;
  expandedIds: Set<string>;
  onRename: (stableId: string, name: string) => void;
  onSelect: (
    id: string,
    additive: boolean,
    assignToRegion?: boolean,
  ) => void;
  onToggle: (object: Object3D) => void;
  onToggleExpanded: (id: string) => void;
}) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const cancelRenameRef = useRef(false);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  function beginRename(node: ModelTreeNode, label: string) {
    onSelect(node.id, false, false);
    setRenamingId(node.id);
    setRenameValue(label);
  }

  function finishRename(node: ModelTreeNode, save: boolean) {
    const nextLabel = renameValue.trim();
    if (save && nextLabel) {
      node.object.name = nextLabel;
      onRename(node.stableId, nextLabel);
    }
    setRenamingId(null);
  }

  useEffect(() => {
    const selectedId = [...selectedIds].pop();
    if (selectedId) {
      rowRefs.current.get(selectedId)?.scrollIntoView({ block: "nearest" });
    }
  }, [expandedIds, selectedIds]);

  function renderNode(
    node: ModelTreeNode,
    depth = 0,
    parentVisible = true,
  ): ReactNode {
    const label = node.label;
    const matches =
      !query ||
      label.toLowerCase().includes(query) ||
      node.object.type.toLowerCase().includes(query);
    const children = node.children
      .map((child) =>
        renderNode(child, depth + 1, parentVisible && node.object.visible),
      )
      .filter(Boolean);

    if (!matches && children.length === 0) return null;

    const expanded = Boolean(query) || expandedIds.has(node.id);
    const isSelected = selectedIds.has(node.id);
    const isVisible = parentVisible && node.object.visible;
    const hasChildren = node.children.length > 0;
    const isEditing = renamingId === node.id;

    return (
      <div
        key={node.id}
        ref={(element) => {
          if (element) rowRefs.current.set(node.id, element);
          else rowRefs.current.delete(node.id);
        }}
        role="treeitem"
        aria-expanded={hasChildren ? expanded : undefined}
        aria-selected={isSelected}
      >
        <div
          className={`group flex h-10 min-w-0 items-center gap-1 rounded-r-md pr-2 text-[13px] transition-colors ${
            isSelected
              ? "bg-[#e7f4f1] text-[#148e82]"
              : isVisible
                ? "text-slate-700 hover:bg-slate-50"
                : "text-slate-400"
          }`}
          style={{ paddingLeft: `${8 + Math.min(depth, 7) * 24}px` }}
          onClick={(event) => onSelect(node.id, event.ctrlKey || event.metaKey)}
          onDoubleClick={() => beginRename(node, label)}
        >
          {hasChildren ? (
            <button
              aria-label={`${expanded ? "Collapse" : "Expand"} ${label}`}
              className="grid size-5 shrink-0 place-items-center rounded text-slate-500 hover:bg-black/5"
              onClick={(event) => {
                event.stopPropagation();
                onToggleExpanded(node.id);
              }}
              type="button"
            >
              <DisclosureIcon expanded={expanded} />
            </button>
          ) : (
            <span className="size-5 shrink-0" />
          )}
          <ElementIcon isGroup={hasChildren} />
          {isEditing ? (
            <input
              aria-label={`Rename ${label}`}
              autoFocus
              className="min-w-0 flex-1 rounded border border-teal-500 bg-white px-1.5 py-0.5 text-[13px] text-slate-800 outline-none"
              onBlur={() => {
                finishRename(node, !cancelRenameRef.current);
                cancelRenameRef.current = false;
              }}
              onChange={(event) => setRenameValue(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") finishRename(node, true);
                if (event.key === "Escape") {
                  cancelRenameRef.current = true;
                  finishRename(node, false);
                  event.currentTarget.blur();
                }
              }}
              onClick={(event) => event.stopPropagation()}
              value={renameValue}
            />
          ) : (
            <span className="min-w-0 flex-1 truncate" title={label}>
              {label}
            </span>
          )}
          {isSelected && !isEditing && (
            <button
              aria-label={`Rename ${label}`}
              className="grid size-6 shrink-0 place-items-center rounded text-teal-700 hover:bg-white/70"
              onClick={(event) => {
                event.stopPropagation();
                beginRename(node, label);
              }}
              title="Rename element"
              type="button"
            >
              <RenameIcon />
            </button>
          )}
          <button
            aria-label={`${node.object.visible ? "Hide" : "Show"} ${label}`}
            className={`grid size-6 shrink-0 place-items-center rounded transition ${
              isSelected
                ? "text-teal-700 hover:bg-white/70"
                : "text-slate-400 hover:bg-white hover:text-teal-700"
            } focus-visible:outline-2 focus-visible:outline-teal-600`}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(node.object);
            }}
            title={node.object.visible ? "Hide element" : "Show element"}
            type="button"
          >
            <VisibilityIcon visible={node.object.visible} />
          </button>
        </div>
        {expanded && children.length > 0 && (
          <div role="group">{children}</div>
        )}
      </div>
    );
  }

  return <div role="tree">{renderNode(tree)}</div>;
});

export function SceneList({
  tree,
  stats,
  selectedIds,
  expandedIds,
  onRename,
  onSelect,
  onToggle,
  onSetAllVisible,
  onToggleExpanded,
  onSetAllExpanded,
}: {
  tree: ModelTreeNode;
  stats: ModelStats;
  selectedIds: Set<string>;
  expandedIds: Set<string>;
  onRename: (stableId: string, name: string) => void;
  onSelect: (
    id: string,
    additive: boolean,
    assignToRegion?: boolean,
  ) => void;
  onToggle: (object: Object3D) => void;
  onSetAllVisible: (visible: boolean) => void;
  onToggleExpanded: (id: string) => void;
  onSetAllExpanded: (expanded: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim().toLowerCase());
  const allVisible = stats.visibleElements === stats.elements;
  const expandableIds = useMemo(() => getExpandableIds(tree), [tree]);
  const allExpanded =
    expandableIds.length > 0 &&
    expandableIds.every((id) => expandedIds.has(id));

  return (
    <aside
      aria-label="Scene elements"
      className="flex w-[clamp(13rem,20vw,17rem)] shrink-0 flex-col border-r border-slate-200 bg-white"
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-100 px-4">
        <h2 className="text-xs font-semibold text-slate-700">Scene</h2>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
          {stats.elements}
        </span>
      </header>
      <div className="shrink-0 border-b border-slate-100 px-3 py-3">
        <label className="flex h-8 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-slate-400 focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/10">
          <svg
            aria-hidden="true"
            className="size-3.5 shrink-0"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              cx="10.8"
              cy="10.8"
              r="6.8"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <path
              d="m16 16 4.5 4.5"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="1.8"
            />
          </svg>
          <input
            aria-label="Search elements"
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-700 outline-none placeholder:text-slate-400"
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search elements..."
            value={search}
          />
        </label>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-[10px]">
          <span className="text-slate-400">
            {stats.visibleElements} of {stats.elements} visible
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <button
              className="whitespace-nowrap font-medium text-slate-500 hover:text-teal-700"
              disabled={!expandableIds.length}
              onClick={() => onSetAllExpanded(!allExpanded)}
              type="button"
            >
              {allExpanded ? "Collapse all" : "Expand all"}
            </button>
            <button
              className="whitespace-nowrap font-medium text-teal-700 hover:text-teal-900"
              onClick={() => onSetAllVisible(!allVisible)}
              type="button"
            >
              {allVisible ? "Hide all" : "Show all"}
            </button>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        <SceneTreeRows
          expandedIds={expandedIds}
          onRename={onRename}
          onSelect={onSelect}
          onToggle={onToggle}
          onToggleExpanded={onToggleExpanded}
          query={query}
          selectedIds={selectedIds}
          tree={tree}
        />
      </div>
      <div className="shrink-0 border-t border-slate-100 px-3 py-2 text-[10px] text-slate-400">
        {selectedIds.size > 0 ? (
          <div className="flex items-center justify-between gap-2">
            <span>{selectedIds.size} selected · Ctrl/Cmd-click to add</span>
            <button
              className="shrink-0 font-medium text-teal-700 hover:text-teal-900"
              onClick={() => onSelect("", false)}
              type="button"
            >
              Clear
            </button>
          </div>
        ) : (
          <span>Ctrl/Cmd-click to multi-select · double-click to rename</span>
        )}
      </div>
    </aside>
  );
}

