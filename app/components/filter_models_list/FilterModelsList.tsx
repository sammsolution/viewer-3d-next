"use client";

import { useEffect, useRef, useState } from "react";
import type {
  FilterModel,
  FilterRegion,
  FilterRegionType,
} from "../../lib/model-storage";
import type { FilterModelActions } from "../viewer-types";

function getObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getStringList(value: unknown, field: string): string[] {
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === "string")
  ) {
    throw new Error(`"${field}" must be an array of strings.`);
  }
  return value;
}

function matchesRegionSearch(region: FilterRegion, query: string) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return (
    !normalizedQuery ||
    region.region_name.toLocaleLowerCase().includes(normalizedQuery) ||
    region.tags.some((tag) => tag.toLocaleLowerCase().includes(normalizedQuery))
  );
}

function parseImportedFilterModel(
  value: unknown,
  resolveStableElementId: (
    stableId: string,
  ) => { stableId: string; name: string } | null,
  resolveElementsByName: (name: string) => { stableId: string; name: string }[],
): Omit<FilterModel, "id"> {
  const parsed = getObject(value);
  if (!parsed) throw new Error("The JSON root must be an object.");

  if (parsed.schema_version !== undefined && parsed.schema_version !== 2) {
    throw new Error('"schema_version" must be 2.');
  }
  const usesStructuredElements = parsed.schema_version === 2;
  if (typeof parsed.model_name !== "string" || !parsed.model_name.trim()) {
    throw new Error('"model_name" must be a non-empty string.');
  }
  if (!Array.isArray(parsed.sensor_lists)) {
    throw new Error('"sensor_lists" must be an array.');
  }

  const sensorLists = parsed.sensor_lists.map((value, regionIndex) => {
    const region = getObject(value);
    if (!region) {
      throw new Error(`Region ${regionIndex + 1} must be an object.`);
    }
    if (typeof region.region_name !== "string" || !region.region_name.trim()) {
      throw new Error(
        `Region ${regionIndex + 1} must have a non-empty "region_name".`,
      );
    }
    if (typeof region.type !== "string") {
      throw new Error(`Region "${region.region_name}" must have a type.`);
    }

    const normalizedType = region.type.toLowerCase();
    if (normalizedType !== "sensor" && normalizedType !== "target") {
      throw new Error(
        `Region "${region.region_name}" type must be "sensor" or "target".`,
      );
    }

    let elements: { name: string; stableId: string | null }[];
    if (usesStructuredElements) {
      if (!Array.isArray(region.elements)) {
        throw new Error(
          `Region "${region.region_name}" must have an "elements" array.`,
        );
      }
      elements = region.elements.map((value, elementIndex) => {
        const element = getObject(value);
        if (
          !element ||
          typeof element.name !== "string" ||
          !element.name.trim() ||
          typeof element.element_id !== "string" ||
          !element.element_id.trim()
        ) {
          throw new Error(
            `Element ${elementIndex + 1} in region "${region.region_name}" must have a non-empty "name" and "element_id".`,
          );
        }
        return { name: element.name, stableId: element.element_id };
      });
    } else {
      const elementNames = getStringList(
        region.elements,
        `sensor_lists[${regionIndex}].elements`,
      );
      const importedIds =
        region.element_ids === undefined
          ? null
          : getStringList(
              region.element_ids,
              `sensor_lists[${regionIndex}].element_ids`,
            );
      if (importedIds && importedIds.length !== elementNames.length) {
        throw new Error(
          `Region "${region.region_name}" must have one element_id per element.`,
        );
      }
      elements = elementNames.map((name, index) => ({
        name,
        stableId: importedIds?.[index] ?? null,
      }));
    }
    const tags =
      region.tags === undefined
        ? []
        : getStringList(region.tags, `sensor_lists[${regionIndex}].tags`);
    const isDisplay = region.isDisplay === undefined ? true : region.isDisplay;
    if (typeof isDisplay !== "boolean") {
      throw new Error(
        `Region "${region.region_name}" must have a boolean "isDisplay" value.`,
      );
    }

    const uniqueElements = new Map<string, string>();
    for (const { name, stableId: importedStableId } of elements) {
      let resolvedElement = importedStableId
        ? resolveStableElementId(importedStableId)
        : null;
      if (!resolvedElement) {
        const matches = resolveElementsByName(name);
        if (matches.length > 1) {
          throw new Error(
            `Element "${name}" in region "${region.region_name}" matches multiple scene elements. Export the filter from the correct model or make the element names unique before importing this legacy JSON.`,
          );
        }
        resolvedElement = matches[0] ?? null;
      }
      if (!resolvedElement) {
        throw new Error(
          `Element "${name}" in region "${region.region_name}" was not found in the current model.`,
        );
      }
      if (!uniqueElements.has(resolvedElement.stableId)) {
        uniqueElements.set(resolvedElement.stableId, resolvedElement.name);
      }
    }

    const entries = [...uniqueElements.entries()];
    const importedRegion: FilterRegion = {
      id: crypto.randomUUID(),
      region_name: region.region_name.trim(),
      type: normalizedType as FilterRegionType,
      elements: entries.map(([, name]) => name),
      element_ids: entries.map(([stableId]) => stableId),
      tags: tags.map((tag) => tag.trim()).filter(Boolean),
      isDisplay,
    };
    return importedRegion;
  });

  return {
    model_name: parsed.model_name.trim(),
    sensor_lists: sensorLists,
  };
}

export function FilterModelsList({
  filterModels,
  activeFilterId,
  filterActions,
  addingToRegion,
  isCollapsed,
  onCollapsedChange,
  onSetAddingToRegion,
  onSelectStableElement,
  resolveElementId,
  resolveElementsByName,
  regionScrollRequest,
}: {
  filterModels: FilterModel[];
  activeFilterId: string | null;
  filterActions: FilterModelActions;
  addingToRegion: { filterId: string; regionId: string } | null;
  isCollapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onSetAddingToRegion: (
    target: { filterId: string; regionId: string } | null,
  ) => void;
  onSelectStableElement: (stableId: string) => void;
  resolveElementId: (
    stableId: string,
  ) => { stableId: string; name: string } | null;
  resolveElementsByName: (name: string) => { stableId: string; name: string }[];
  regionScrollRequest: {
    stableId: string;
    regionId: string;
    requestId: number;
  } | null;
}) {
  const [isCreatingFilter, setIsCreatingFilter] = useState(false);
  const [newFilterName, setNewFilterName] = useState("");
  const [isCreatingRegion, setIsCreatingRegion] = useState(false);
  const [newRegionName, setNewRegionName] = useState("");
  const [newRegionType, setNewRegionType] =
    useState<FilterRegionType>("sensor");
  const [newRegionTags, setNewRegionTags] = useState("");
  const [editingRegionId, setEditingRegionId] = useState<string | null>(null);
  const [regionSearchQuery, setRegionSearchQuery] = useState("");
  const [editRegionName, setEditRegionName] = useState("");
  const [editRegionType, setEditRegionType] =
    useState<FilterRegionType>("sensor");
  const [editRegionTags, setEditRegionTags] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const regionElementsRef = useRef(new Map<string, HTMLElement>());
  const handledRegionScrollRequest = useRef<number | null>(null);
  const activeFilter =
    filterModels.find((filter) => filter.id === activeFilterId) ?? null;
  const activeAddingRegionId =
    activeFilterId && addingToRegion?.filterId === activeFilterId
      ? addingToRegion.regionId
      : null;
  const visibleRegions =
    activeFilter?.sensor_lists.filter((region) =>
      matchesRegionSearch(region, regionSearchQuery),
    ) ?? [];

  useEffect(() => {
    if (
      !regionScrollRequest ||
      handledRegionScrollRequest.current === regionScrollRequest.requestId
    ) {
      return;
    }
    const targetRegion = activeFilter?.sensor_lists.find(
      (region) => region.id === regionScrollRequest.regionId,
    );
    if (!targetRegion) return;
    const targetElement = regionElementsRef.current.get(targetRegion.id);
    if (!targetElement) return;

    targetElement.scrollIntoView({ behavior: "smooth", block: "center" });
    handledRegionScrollRequest.current = regionScrollRequest.requestId;
  }, [activeFilter, isCollapsed, regionScrollRequest]);

  function createFilter(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFilterName.trim();
    if (!name) return;
    if (filterActions.createFilterModel(name)) {
      onSetAddingToRegion(null);
      setNewFilterName("");
      setIsCreatingFilter(false);
    }
  }

  function createRegion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newRegionName.trim();
    if (!activeFilter || !name) return;
    const tags = newRegionTags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    if (
      filterActions.createRegion(activeFilter.id, name, newRegionType, tags)
    ) {
      setNewRegionName("");
      setNewRegionTags("");
      setNewRegionType("sensor");
      setIsCreatingRegion(false);
    }
  }

  function beginEditRegion(region: FilterRegion) {
    onSetAddingToRegion(null);
    setIsCreatingRegion(false);
    setEditingRegionId(region.id);
    setEditRegionName(region.region_name);
    setEditRegionType(region.type);
    setEditRegionTags(region.tags.join(", "));
  }

  function updateRegion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = editRegionName.trim();
    if (!activeFilter || !editingRegionId || !name) return;
    const tags = editRegionTags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    filterActions.updateRegion(
      activeFilter.id,
      editingRegionId,
      name,
      editRegionType,
      tags,
    );
    setEditingRegionId(null);
  }

  async function importFilter(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    setImportError(null);
    setIsImporting(true);
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const importedFilter = parseImportedFilterModel(
        parsed,
        resolveElementId,
        resolveElementsByName,
      );
      if (!filterActions.importFilterModel(importedFilter)) {
        throw new Error("The filter model could not be imported.");
      }
      onSetAddingToRegion(null);
    } catch (error) {
      setImportError(
        error instanceof Error
          ? error.message
          : "The filter model JSON could not be read.",
      );
    } finally {
      setIsImporting(false);
    }
  }

  function exportActiveFilter() {
    if (!activeFilter) return;

    const json = JSON.stringify(
      {
        schema_version: 2,
        model_name: activeFilter.model_name,
        sensor_lists: activeFilter.sensor_lists.map((region) => ({
          region_name: region.region_name,
          type: region.type,
          elements: region.element_ids.map((element_id, index) => ({
            element_id,
            name: region.elements[index] ?? "",
          })),
          tags: region.tags,
          isDisplay: region.isDisplay,
        })),
      },
      null,
      2,
    );
    const blobUrl = URL.createObjectURL(
      new Blob([json], { type: "application/json" }),
    );
    const link = document.createElement("a");
    const fileName = activeFilter.model_name
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
      .replace(/[. ]+$/g, "");
    link.href = blobUrl;
    link.download = `${fileName || "filter-model"}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 0);
  }

  return (
    <aside
      aria-label="Filter models"
      className={`flex shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white transition-all duration-200 ${
        isCollapsed ? "w-10" : "w-[clamp(14rem,22vw,18rem)]"
      }`}
    >
      <header
        className={`flex h-12 shrink-0 items-center border-b border-slate-100 ${
          isCollapsed ? "justify-center px-1" : "justify-between px-3"
        }`}
      >
        {!isCollapsed && (
          <h2 className="truncate text-xs font-semibold text-slate-700">
            Filter models
          </h2>
        )}
        <button
          aria-expanded={!isCollapsed}
          aria-label={
            isCollapsed
              ? "Expand filter models panel"
              : "Collapse filter models panel"
          }
          className="grid size-7 shrink-0 place-items-center rounded text-slate-500 hover:bg-slate-100 hover:text-teal-700"
          onClick={() => onCollapsedChange(!isCollapsed)}
          title={
            isCollapsed
              ? "Expand filter models panel"
              : "Collapse filter models panel"
          }
          type="button"
        >
          <svg
            aria-hidden="true"
            className="size-4"
            fill="none"
            viewBox="0 0 20 20"
          >
            <path
              d={isCollapsed ? "m7 4 6 6-6 6" : "m13 4-6 6 6 6"}
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
            />
          </svg>
        </button>
      </header>
      {!isCollapsed && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div
            aria-label="Visible model"
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-100 px-2 py-2"
          >
            <button
              aria-pressed={activeFilterId === null}
              className={`shrink-0 rounded px-2 py-1 text-[10px] font-medium ${
                activeFilterId === null
                  ? "bg-teal-700 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
              onClick={() => {
                onSetAddingToRegion(null);
                setEditingRegionId(null);
                filterActions.setActiveFilterModel(null);
              }}
              type="button"
            >
              Base model
            </button>
            {filterModels.map((filter) => (
              <button
                aria-pressed={activeFilterId === filter.id}
                className={`max-w-28 shrink-0 truncate rounded px-2 py-1 text-[10px] font-medium ${
                  activeFilterId === filter.id
                    ? "bg-teal-700 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
                key={filter.id}
                onClick={() => {
                  onSetAddingToRegion(null);
                  setEditingRegionId(null);
                  filterActions.setActiveFilterModel(filter.id);
                }}
                title={filter.model_name}
                type="button"
              >
                {filter.model_name}
              </button>
            ))}
            <button
              aria-label="Create filter model"
              className="grid size-6 shrink-0 place-items-center rounded border border-dashed border-slate-300 text-slate-500 hover:border-teal-500 hover:text-teal-700"
              onClick={() => setIsCreatingFilter((creating) => !creating)}
              title="Create filter model"
              type="button"
            >
              +
            </button>
            <input
              accept=".json,application/json"
              className="hidden"
              onChange={importFilter}
              ref={importInputRef}
              type="file"
            />
            <button
              aria-label="Import filter model JSON"
              className="shrink-0 rounded border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-600 hover:border-teal-500 hover:text-teal-700 disabled:opacity-50"
              disabled={isImporting}
              onClick={() => importInputRef.current?.click()}
              title="Import filter model from JSON"
              type="button"
            >
              {isImporting ? "Importing…" : "Import JSON"}
            </button>
          </div>
          {isCreatingFilter && (
            <form
              className="flex shrink-0 gap-1 border-b border-slate-100 p-2"
              onSubmit={createFilter}
            >
              <input
                aria-label="Filter model name"
                autoFocus
                className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-teal-500"
                onChange={(event) =>
                  setNewFilterName(event.currentTarget.value)
                }
                placeholder="Filter model name"
                value={newFilterName}
              />
              <button
                className="rounded bg-teal-700 px-2 py-1 text-[10px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                disabled={!newFilterName.trim()}
                type="submit"
              >
                Create
              </button>
            </form>
          )}
          {importError && (
            <p
              className="mx-2 mt-2 rounded border border-rose-200 bg-rose-50 px-2 py-1.5 text-[10px] leading-4 text-rose-700"
              role="alert"
            >
              Could not import filter model: {importError}
            </p>
          )}
          {activeFilter && (
            <section className="min-h-0 flex-1 overflow-y-auto border-b border-slate-100 px-3 py-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-xs font-semibold text-slate-700">
                    {activeFilter.model_name}
                  </h3>
                  <p className="mt-0.5 text-[10px] leading-4 text-slate-400">
                    Base stays visible; filter elements are highlighted in teal.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    className="rounded px-1.5 py-1 text-[10px] font-medium text-teal-700 hover:bg-teal-50"
                    onClick={exportActiveFilter}
                    title="Export this filter model as JSON"
                    type="button"
                  >
                    Export JSON
                  </button>
                  <button
                    aria-label={`Delete filter model ${activeFilter.model_name}`}
                    className="rounded px-1.5 py-1 text-[10px] font-medium text-rose-600 hover:bg-rose-50"
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Delete filter model "${activeFilter.model_name}" and all of its regions?`,
                        )
                      ) {
                        return;
                      }
                      onSetAddingToRegion(null);
                      setEditingRegionId(null);
                      filterActions.deleteFilterModel(activeFilter.id);
                    }}
                    type="button"
                  >
                    Delete
                  </button>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Regions ({visibleRegions.length}
                  {regionSearchQuery.trim()
                    ? ` / ${activeFilter.sensor_lists.length}`
                    : ""}
                  )
                </h4>
                <button
                  className="rounded px-1.5 py-1 text-[10px] font-medium text-teal-700 hover:bg-teal-50"
                  onClick={() => setIsCreatingRegion((creating) => !creating)}
                  type="button"
                >
                  + Add region
                </button>
              </div>
              {isCreatingRegion && (
                <form
                  className="mt-2 grid gap-1.5 rounded-md border border-slate-200 bg-slate-50 p-2"
                  onSubmit={createRegion}
                >
                  <input
                    aria-label="Region name"
                    autoFocus
                    className="h-7 rounded border border-slate-200 bg-white px-2 text-xs outline-none focus:border-teal-500"
                    onChange={(event) =>
                      setNewRegionName(event.currentTarget.value)
                    }
                    placeholder="Region name"
                    value={newRegionName}
                  />
                  <select
                    aria-label="Region type"
                    className="h-7 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-teal-500"
                    onChange={(event) =>
                      setNewRegionType(
                        event.currentTarget.value as FilterRegionType,
                      )
                    }
                    value={newRegionType}
                  >
                    <option value="sensor">Sensor</option>
                    <option value="target">Target</option>
                  </select>
                  <input
                    aria-label="Region tags"
                    className="h-7 rounded border border-slate-200 bg-white px-2 text-xs outline-none focus:border-teal-500"
                    onChange={(event) =>
                      setNewRegionTags(event.currentTarget.value)
                    }
                    placeholder="Tags, comma separated"
                    value={newRegionTags}
                  />
                  <button
                    className="h-7 rounded bg-teal-700 text-[10px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                    disabled={!newRegionName.trim()}
                    type="submit"
                  >
                    Create region
                  </button>
                </form>
              )}
              {activeFilter.sensor_lists.length > 0 && (
                <input
                  aria-label="Search regions by name or tags"
                  className="mt-2 h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs outline-none placeholder:text-slate-400 focus:border-teal-500"
                  onChange={(event) =>
                    setRegionSearchQuery(event.currentTarget.value)
                  }
                  placeholder="Search regions by name or tags..."
                  type="search"
                  value={regionSearchQuery}
                />
              )}
              {activeFilter.sensor_lists.length === 0 ? (
                <p className="py-2 text-[10px] text-slate-400">
                  Create a region, then add elements from the scene list or
                  model.
                </p>
              ) : visibleRegions.length === 0 ? (
                <p className="py-2 text-[10px] text-slate-400">
                  No regions match “{regionSearchQuery}”.
                </p>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  {visibleRegions.map((region) => {
                    const isAdding = activeAddingRegionId === region.id;
                    return (
                      <article
                        className={`rounded-md border p-2 transition-colors ${
                          regionScrollRequest?.regionId === region.id
                            ? "border-teal-300 bg-teal-50"
                            : "border-slate-200 bg-white"
                        }`}
                        key={region.id}
                        ref={(element) => {
                          if (element) {
                            regionElementsRef.current.set(region.id, element);
                          } else {
                            regionElementsRef.current.delete(region.id);
                          }
                        }}
                      >
                        <div className="flex items-start gap-1">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[11px] font-medium text-slate-700">
                                {region.region_name}
                              </span>
                              <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[9px] uppercase text-slate-500">
                                {region.type}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[9px] text-slate-400">
                              {region.element_ids.length} element
                              {region.element_ids.length === 1 ? "" : "s"}
                              {region.tags.length > 0
                                ? ` · ${region.tags.join(", ")}`
                                : ""}
                            </p>
                          </div>
                          <button
                            aria-label={`Edit region ${region.region_name}`}
                            className="shrink-0 rounded px-1.5 py-1 text-[9px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            onClick={() =>
                              editingRegionId === region.id
                                ? setEditingRegionId(null)
                                : beginEditRegion(region)
                            }
                            type="button"
                          >
                            {editingRegionId === region.id ? "Cancel" : "Edit"}
                          </button>
                          <button
                            aria-pressed={isAdding}
                            className={`shrink-0 rounded px-1.5 py-1 text-[9px] font-semibold ${
                              isAdding
                                ? "bg-teal-700 text-white"
                                : "bg-teal-50 text-teal-700 hover:bg-teal-100"
                            }`}
                            onClick={() =>
                              onSetAddingToRegion(
                                isAdding
                                  ? null
                                  : {
                                      filterId: activeFilter.id,
                                      regionId: region.id,
                                    },
                              )
                            }
                            type="button"
                          >
                            {isAdding ? "Adding…" : "Add elements"}
                          </button>
                          <button
                            aria-label={`Delete region ${region.region_name}`}
                            className="shrink-0 rounded px-1 py-1 text-[9px] text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            onClick={() => {
                              if (
                                !window.confirm(
                                  `Delete region "${region.region_name}"?`,
                                )
                              ) {
                                return;
                              }
                              if (isAdding) onSetAddingToRegion(null);
                              if (editingRegionId === region.id) {
                                setEditingRegionId(null);
                              }
                              filterActions.deleteRegion(
                                activeFilter.id,
                                region.id,
                              );
                            }}
                            type="button"
                          >
                            ×
                          </button>
                        </div>
                        {editingRegionId === region.id && (
                          <form
                            className="mt-2 grid gap-1.5 rounded-md border border-slate-200 bg-slate-50 p-2"
                            onSubmit={updateRegion}
                          >
                            <input
                              aria-label="Edit region name"
                              autoFocus
                              className="h-7 rounded border border-slate-200 bg-white px-2 text-xs outline-none focus:border-teal-500"
                              onChange={(event) =>
                                setEditRegionName(event.currentTarget.value)
                              }
                              value={editRegionName}
                            />
                            <select
                              aria-label="Edit region type"
                              className="h-7 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-teal-500"
                              onChange={(event) => {
                                const type = event.currentTarget.value;
                                if (type === "sensor" || type === "target") {
                                  setEditRegionType(type);
                                }
                              }}
                              value={editRegionType}
                            >
                              <option value="sensor">Sensor</option>
                              <option value="target">Target</option>
                            </select>
                            <input
                              aria-label="Edit region tags"
                              className="h-7 rounded border border-slate-200 bg-white px-2 text-xs outline-none focus:border-teal-500"
                              onChange={(event) =>
                                setEditRegionTags(event.currentTarget.value)
                              }
                              placeholder="Tags, comma separated"
                              value={editRegionTags}
                            />
                            <button
                              className="h-7 rounded bg-teal-700 text-[10px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                              disabled={!editRegionName.trim()}
                              type="submit"
                            >
                              Save changes
                            </button>
                          </form>
                        )}
                        {region.tags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {region.tags.map((tag) => (
                              <span
                                className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] text-slate-500"
                                key={tag}
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                        {region.element_ids.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {region.element_ids.map((stableId, index) => {
                              const elementName =
                                region.elements[index] ?? stableId;
                              return (
                                <span
                                  className="inline-flex max-w-full items-center rounded-full bg-teal-50 text-[9px] text-teal-800"
                                  key={stableId}
                                >
                                  <button
                                    className="max-w-32 truncate px-2 py-1 text-left hover:underline"
                                    onClick={() =>
                                      onSelectStableElement(stableId)
                                    }
                                    title={elementName}
                                    type="button"
                                  >
                                    {elementName}
                                  </button>
                                  <button
                                    aria-label={`Remove ${elementName} from ${region.region_name}`}
                                    className="px-1 text-teal-600 hover:text-rose-600"
                                    onClick={() =>
                                      filterActions.removeRegionElement(
                                        activeFilter.id,
                                        region.id,
                                        stableId,
                                      )
                                    }
                                    type="button"
                                  >
                                    ×
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        )}
                        <div className="mt-2 flex justify-end">
                          <button
                            aria-label={`Mark ${region.region_name} as ${region.isDisplay ? "not isDisplay" : "isDisplay"}`}
                            aria-pressed={region.isDisplay}
                            className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                              region.isDisplay
                                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                            }`}
                            onClick={() =>
                              filterActions.setRegionAble(
                                activeFilter.id,
                                region.id,
                                !region.isDisplay,
                              )
                            }
                            title={
                              region.isDisplay
                                ? "Click to mark as not isDisplay"
                                : "Click to mark as isDisplay"
                            }
                            type="button"
                          >
                            {region.isDisplay ? "Display" : "Not Display"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </aside>
  );
}
