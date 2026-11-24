"use client";

import { useState } from "react";
import type { FilterModel, FilterRegionType } from "../../lib/model-storage";
import type { FilterModelActions } from "../viewer-types";

export function FilterModelsList({
  filterModels,
  activeFilterId,
  filterActions,
  addingToRegion,
  onSetAddingToRegion,
  onSelectStableElement,
}: {
  filterModels: FilterModel[];
  activeFilterId: string | null;
  filterActions: FilterModelActions;
  addingToRegion: { filterId: string; regionId: string } | null;
  onSetAddingToRegion: (
    target: { filterId: string; regionId: string } | null,
  ) => void;
  onSelectStableElement: (stableId: string) => void;
}) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isCreatingFilter, setIsCreatingFilter] = useState(false);
  const [newFilterName, setNewFilterName] = useState("");
  const [isCreatingRegion, setIsCreatingRegion] = useState(false);
  const [newRegionName, setNewRegionName] = useState("");
  const [newRegionType, setNewRegionType] =
    useState<FilterRegionType>("sensor");
  const [newRegionTags, setNewRegionTags] = useState("");
  const activeFilter =
    filterModels.find((filter) => filter.id === activeFilterId) ?? null;
  const activeAddingRegionId =
    activeFilterId && addingToRegion?.filterId === activeFilterId
      ? addingToRegion.regionId
      : null;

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
      filterActions.createRegion(
        activeFilter.id,
        name,
        newRegionType,
        tags,
      )
    ) {
      setNewRegionName("");
      setNewRegionTags("");
      setNewRegionType("sensor");
      setIsCreatingRegion(false);
    }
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
          onClick={() => setIsCollapsed((collapsed) => !collapsed)}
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
                onChange={(event) => setNewFilterName(event.currentTarget.value)}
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
                <button
                  aria-label={`Delete filter model ${activeFilter.model_name}`}
                  className="shrink-0 rounded px-1.5 py-1 text-[10px] font-medium text-rose-600 hover:bg-rose-50"
                  onClick={() => {
                    onSetAddingToRegion(null);
                    filterActions.deleteFilterModel(activeFilter.id);
                  }}
                  type="button"
                >
                  Delete
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Regions ({activeFilter.sensor_lists.length})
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
              {activeFilter.sensor_lists.length === 0 ? (
                <p className="py-2 text-[10px] text-slate-400">
                  Create a region, then add elements from the scene list or model.
                </p>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  {activeFilter.sensor_lists.map((region) => {
                    const isAdding = activeAddingRegionId === region.id;
                    return (
                      <article
                        className="rounded-md border border-slate-200 bg-white p-2"
                        key={region.id}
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
                              if (isAdding) onSetAddingToRegion(null);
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

