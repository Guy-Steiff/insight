'use client';

import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import LiveVariabilityChart from './pvcjs/LiveVariabilityChart';
import type { ColorScheme } from './pvcjs/LiveVariabilityChart';
import { DataPoint, computeStatistics } from './pvcjs/dataEngine';
import { parseFile } from '@/app/lib/fileParser';
import { uploadFile, type UploadMeta } from '@/app/lib/uploadFile';
import { runInsightEngine, type InsightResult } from '@/app/lib/insightEngine';
import { saveAnalysisSession, loadAnalysisSession, clearAnalysisSession } from '@/app/lib/useAnalysisSession';
import DonationLinks from './DonationLinks';

interface InstantDiagnosticUploadProps {
  initialFile?: File | null;
  onAnalysisDone?: () => void;
  showDonations?: boolean;
}

const MAX_FILE_SIZE_MB = 20;

export default function InstantDiagnosticUpload({ initialFile = null, onAnalysisDone, showDonations = false }: InstantDiagnosticUploadProps) {
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadMeta, setUploadMeta] = useState<Omit<UploadMeta, 'type'> | null>(null);
  const [data, setData] = useState<DataPoint[]>([]);
  const [variables, setVariables] = useState<string[]>([]);
  const [selectedY, setSelectedY] = useState<string>('');
  const [selectedXList, setSelectedXList] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [insightResult, setInsightResult] = useState<InsightResult | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(true);
  const [showNarrative, setShowNarrative] = useState(false);
  const [legendVariable, setLegendVariable] = useState<string>('');
  const [colorScheme, setColorScheme] = useState<ColorScheme>('blue-green-red');
  const [autoReorderOnYChange, setAutoReorderOnYChange] = useState(true);
  const [draggedXIndex, setDraggedXIndex] = useState<number | null>(null);
  const [dragOverXIndex, setDragOverXIndex] = useState<number | null>(null);
  const [showJitter, setShowJitter] = useState(true);
  const [showBoxPlots, setShowBoxPlots] = useState(true);
  const [quantizeLegend, setQuantizeLegend] = useState(true);
  const [reverseColor, setReverseColor] = useState(false);

  // Per-variable value filters: variable → Set of excluded values
  const [fileNameColumns, setFileNameColumns] = useState<Record<string, string | number>>({});
  // Per-variable value filters: variable → Set of excluded values
  const [valueFilters, setValueFilters] = useState<Record<string, Set<string>>>({});
  // Right-click filter popup state
  const [filterPopup, setFilterPopup] = useState<{
    variable: string;
    x: number;
    y: number;
  } | null>(null);
  const filterPopupRef = useRef<HTMLDivElement>(null);

  // ── Session persistence ───────────────────────────────────────────────────
  // Restore analysis from sessionStorage on first mount (survives tab switches
  // and modal close/reopen within the same browser session).
  // If initialFile is provided, skip restore — a new file is being uploaded.
  useEffect(() => {
    if (initialFile) return; // new file takes priority
    const session = loadAnalysisSession();
    if (!session || session.data.length === 0) return;
    setFile({ name: session.fileName } as File);
    setVariables(session.variables);
    setData(session.data);
    setSelectedY(session.selectedY);
    setSelectedXList(session.selectedXList);
    setLegendVariable(session.legendVariable);
    setUploadMeta(session.uploadMeta);
    setInsightResult(session.insightResult);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save session whenever the core analysis state changes
  useEffect(() => {
    if (!data.length || !variables.length) return;
    saveAnalysisSession({
      fileName: file?.name ?? '',
      variables,
      selectedY,
      selectedXList,
      legendVariable,
      uploadMeta,
      insightResult,
      data,
    });
  }, [data, variables, selectedY, selectedXList, legendVariable, uploadMeta, insightResult, file]);

  // Process initial file if provided
  useEffect(() => {
    if (initialFile && !file) {
      processFile(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const uploadedFile = e.target.files[0];
      await processFile(uploadedFile);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const uploadedFile = e.dataTransfer.files[0];
      await processFile(uploadedFile);
    }
  };

  const processFile = async (uploadedFile: File) => {
    setUploadError(null);
    setUploadMeta(null);
    setData([]);
    setVariables([]);
    setSelectedY('');
    setSelectedXList([]);
    setInsightResult(null);
    setShowNarrative(false);

    // File size check
    const sizeMB = uploadedFile.size / (1024 * 1024);
    if (sizeMB > MAX_FILE_SIZE_MB) {
      setUploadError(`File is too large (${sizeMB.toFixed(1)} MB). Maximum allowed size is ${MAX_FILE_SIZE_MB} MB.`);
      return;
    }

    setFile(uploadedFile);
    setUploading(true);

    // STEP 1: Upload to Vercel Blob FIRST (blocking)
    let meta: Omit<UploadMeta, 'type'>;
    try {
      meta = await uploadFile(uploadedFile);
      setUploadMeta(meta);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Upload failed. Please try again.';
      setUploadError(msg);
      setUploading(false);
      setFile(null);
      return;
    }

    setUploading(false);
    setParsing(true);

    // STEP 2: Parse file ONLY after upload succeeds
    try {
      const parsed = await parseFile(uploadedFile);
      // Filter out generic_N columns — these are unrecognised filename tokens with no
      // analytical meaning; they appear when a synthetic file like pipeline_results.csv
      // is loaded and pollute the variable selector.
      const usableHeaders = parsed.headers.filter(h => !/^generic_\d+$/.test(h));
      setVariables(usableHeaders);
      setData(parsed.rows as DataPoint[]);
      setFileNameColumns(parsed.fileNameColumns ?? {});

      // STEP 3: Run insight engine → auto-apply Y and X order
      const insight = runInsightEngine(parsed.rows, usableHeaders);
      setInsightResult(insight);
      setAnalysisOpen(true);
      onAnalysisDone?.();
      setSelectedY(insight.targetColumn);
      // pvcOrder has strongest last; for X vars we exclude the Y, keep everything else in PVC order
      const xOrder = insight.pvcOrder.filter(v => v !== insight.targetColumn);
      // Only apply variables the insight engine deemed informative (in pvcOrder).
      // If nothing passed the threshold, leave the list empty so the user chooses.
      setSelectedXList(xOrder);
      // Default legend = strongest driver (last in pvcOrder, excluding Y)
      const strongest = xOrder[xOrder.length - 1];
      if (strongest) setLegendVariable(strongest);
      setSelectedXList(xOrder);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error parsing file. Please check the format.';
      setUploadError(msg);
    } finally {
      setParsing(false);
    }
  };

  const reevaluateHierarchy = (targetVariable: string) => {
    if (!targetVariable || data.length === 0 || variables.length === 0) {
      return;
    }

    setInsightLoading(true);
    setShowNarrative(false);

    setTimeout(() => {
      try {
        const insight = runInsightEngine(
          data as Record<string, any>[],
          variables,
          targetVariable
        );

        setInsightResult(insight);

        const xOrder = insight.pvcOrder.filter(
          (variable) => variable !== targetVariable
        );

        setSelectedXList(xOrder);

        const strongest = xOrder[xOrder.length - 1];
        if (strongest) {
          setLegendVariable(strongest);
        }
      } catch (_) {
        // Preserve the previous insight result if re-evaluation fails.
      } finally {
        setInsightLoading(false);
      }
    }, 0);
  };

  const handleYChange = (variable: string) => {
    setSelectedY(variable);

    // Remove the new Y variable from the X hierarchy.
    setSelectedXList((previous) =>
      previous.filter((candidate) => candidate !== variable)
    );

    // Recompute the X hierarchy only when automatic reordering is enabled.
    if (autoReorderOnYChange) {
      reevaluateHierarchy(variable);
    }
  };

  const handleXToggle = (variable: string) => {
    setSelectedXList(prev =>
      prev.includes(variable)
        ? prev.filter(v => v !== variable)
        : [...prev, variable]
    );
  };

  const handleXReorder = (fromIndex: number, toIndex: number) => {
    setSelectedXList(previous => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= previous.length ||
        toIndex >= previous.length
      ) {
        return previous;
      }

      const next = [...previous];
      const [movedVariable] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, movedVariable);

      return next;
    });
  };

  const clearXDragState = () => {
    setDraggedXIndex(null);
    setDragOverXIndex(null);
  };

  const handleXRightClick = useCallback((e: React.MouseEvent, variable: string) => {
    e.preventDefault();
    setFilterPopup({ variable, x: e.clientX, y: e.clientY });
  }, []);

  const toggleValueFilter = useCallback((variable: string, value: string) => {
    setValueFilters(prev => {
      const next = { ...prev };
      const excluded = new Set(next[variable] ?? []);
      if (excluded.has(value)) excluded.delete(value);
      else excluded.add(value);
      next[variable] = excluded;
      return next;
    });
  }, []);

  // Close popup on outside click
  useEffect(() => {
    if (!filterPopup) return;
    const handler = (e: MouseEvent) => {
      if (filterPopupRef.current && !filterPopupRef.current.contains(e.target as Node)) {
        setFilterPopup(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [filterPopup]);

  // Apply value filters to data
  const filteredData = useMemo(() => {
    if (Object.keys(valueFilters).length === 0) return data;
    return data.filter(row =>
      Object.entries(valueFilters).every(([variable, excluded]) =>
        excluded.size === 0 || !excluded.has(String(row[variable]))
      )
    );
  }, [data, valueFilters]);

  // Exclude rows with missing or non-numeric Y values from the active
  // statistical analysis and hierarchical chart. These rows remain in the
  // source dataset but must not be plotted or included in Y-based aggregates.
  const plottableData = useMemo(() => {
    if (!selectedY) {
      return filteredData;
    }

    return filteredData.filter(row => {
      const value = row[selectedY];

      if (value === null || value === undefined) {
        return false;
      }

      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed === '') {
          return false;
        }

        return Number.isFinite(Number(trimmed));
      }

      return typeof value === 'number' && Number.isFinite(value);
    });
  }, [filteredData, selectedY]);

  // Unique values per variable (for filter popup)
  const uniqueValues = useMemo(() => {
    const result: Record<string, string[]> = {};
    for (const v of variables) {
      const vals = [...new Set(data.map(r => String(r[v])))];
      const allNum = vals.every(s => !isNaN(Number(s)));
      result[v] = vals.sort((a, b) =>
        allNum ? Number(a) - Number(b) : a.localeCompare(b)
      );
    }
    return result;
  }, [data, variables]);

  // Compute correlations between Y and each X variable
  // (kept for the LiveVariabilityChart statistics prop only)
  const statistics = useMemo(() => {
    if (!selectedY || selectedXList.length === 0 || plottableData.length === 0) return null;
    return computeStatistics(plottableData, selectedY, selectedXList, null);
  }, [plottableData, selectedY, selectedXList]);

  const availableXVariables = variables.filter(v => v !== selectedY);

  const handleXSelectAll = () => {
    setSelectedXList(current => {
      const eligible = variables.filter(
        variable => variable !== selectedY
      );

      const next = [...current];

      eligible.forEach(variable => {
        if (!next.includes(variable)) {
          next.push(variable);
        }
      });

      return next;
    });
  };

  const handleXClearAll = () => {
    setSelectedXList([]);
  };


  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => setAnalysisOpen(true)}
        disabled={data.length === 0 || analysisOpen}
        className="rounded border border-indigo-500/40 bg-indigo-600/40 px-4 py-2 text-sm text-indigo-100 hover:bg-indigo-600/60 disabled:cursor-not-allowed disabled:border-gray-700 disabled:bg-gray-800 disabled:text-gray-500"
      >
        Reopen analysis
      </button>
      {/*/!* Header *!/*/}
      {/*<div className="text-center">*/}
      {/*  /!*<h3 className="text-2xl font-bold text-white mb-3">*!/*/}
      {/*  /!*  Interactive Distribution Analysis*!/*/}
      {/*  /!*</h3>*!/*/}
      {/*  /!*<p className="text-gray-400 text-base">*!/*/}
      {/*  /!*  Upload your CSV data and explore variable relationships in real-time*!/*/}
      {/*  /!*</p>*!/*/}
      {/*</div>*/}

      {/* Upload Section */}
      {(!data.length || !analysisOpen) && (
        <>
          {/* Error state */}
          {uploadError && (
            <div className="mb-4 p-4 bg-red-900/40 border border-red-500 rounded-lg text-red-300 text-sm flex items-start gap-3">
              <span className="text-xl">⚠️</span>
              <div className="flex-1">
                <p className="font-semibold mb-1">Upload failed</p>
                <p>{uploadError}</p>
                <button
                  onClick={() => { setUploadError(null); setFile(null); }}
                  className="mt-2 px-3 py-1 bg-red-600 text-white text-xs rounded hover:bg-red-700 transition"
                >
                  Retry
                </button>
              </div>
            </div>
          )}

          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`bg-gray-700 rounded-lg p-6 border-2 border-dashed transition-colors ${
              isDragging
                ? 'border-green-400 bg-green-900/20'
                : uploadError
                ? 'border-red-500/50'
                : 'border-gray-600 hover:border-indigo-500/50'
            }`}
          >
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileChange}
              className="hidden"
              id="diagnostic-upload"
            />
            <label
              htmlFor="diagnostic-upload"
              className="cursor-pointer flex flex-col items-center justify-center py-8"
            >
              <svg
                className="w-12 h-12 text-gray-400 mb-3"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                suppressHydrationWarning
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
                />
              </svg>
              <p className="text-white text-lg mb-1">
                {uploading ? '⬆ Uploading to cloud storage...' : parsing ? '⚙ Parsing file...' : isDragging ? 'Drop file here' : 'Drag & drop or click to upload'}
              </p>
              <p className="text-gray-400 text-sm">
                CSV or XLSX — max {MAX_FILE_SIZE_MB} MB
              </p>
            </label>
          </div>
        </>
      )}

      <div hidden={!analysisOpen || data.length === 0} className="space-y-6">
      {data.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => { setAnalysisOpen(false); setFilterPopup(null); }}
            className="rounded border border-gray-600 px-3 py-1.5 text-sm text-gray-200 hover:bg-gray-700"
          >
            Exit analysis
          </button>
        </div>
      )}
      {/* Analysis Interface */}
      {data.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Variable Selection Panel */}
          <div className="lg:col-span-1">
            <div className="bg-gray-800 rounded-lg p-4 border border-gray-700 sticky top-6 max-h-[calc(100vh-6rem)] overflow-y-auto">
              <h3 className="text-xl font-semibold text-indigo-400 mb-4">
                Variable Selection
              </h3>


              {/* Y Variable + jitter checkbox on same row */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-gray-300">Target Variable (Y)</label>
                  <div className="flex items-center gap-3">
                    {/* Box plots toggle */}
                    <label htmlFor="boxplot-toggle" className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        id="boxplot-toggle"
                        type="checkbox"
                        checked={showBoxPlots}
                        onChange={e => setShowBoxPlots(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-gray-500 text-indigo-600 focus:ring-indigo-500 focus:ring-offset-gray-800 cursor-pointer"
                      />
                      <span className="text-xs text-gray-300">Boxplots</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer select-none" title="Add horizontal spread to overlapping points">
                      <input
                        type="checkbox"
                        checked={showJitter}
                        onChange={e => setShowJitter(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-gray-500 text-indigo-600 focus:ring-indigo-500 focus:ring-offset-gray-800 cursor-pointer"
                      />
                      <span className="text-xs text-gray-400">jitter</span>
                    </label>
                  </div>
                </div>
                <select
                  value={selectedY}
                  onChange={(e) => handleYChange(e.target.value)}
                  className="w-full px-2 py-1.5 bg-gray-700 text-white rounded border border-gray-600 focus:border-indigo-500 focus:outline-none text-sm"
                >
                  {variables.map((v, variableIndex) => (
                    <option
                      key={`${variableIndex}:${v}`}
                      value={v}
                    >
                      {v}
                    </option>
                  ))}
                </select>
              </div>

        {/* Hierarchy re-evaluation controls */}
        <div className="mt-3 space-y-3">
          <button
            type="button"
            onClick={() => reevaluateHierarchy(selectedY)}
            disabled={
              !selectedY ||
              insightLoading ||
              data.length === 0 ||
              variables.length === 0
            }
            className="w-full px-4 py-2 bg-indigo-600/40 text-indigo-100 text-sm font-medium rounded border border-indigo-500/40 transition hover:bg-indigo-600/60 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {insightLoading ? 'Re-evaluating…' : 'Re-evaluate hierarchy'}
          </button>

          <label className="flex items-start gap-2 text-xs text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoReorderOnYChange}
              onChange={(event) =>
                setAutoReorderOnYChange(event.target.checked)
              }
              className="mt-0.5 w-4 h-4 accent-indigo-500"
            />
            <span>
              Auto-reorder X hierarchy when Y changes
              <span className="block text-gray-500">
                Uses correlation strength to suggest the X ordering.
              </span>
            </span>
          </label>
        </div>

              {/* Legend Variable + quantize + reverse checkboxes */}
              <div className="mb-3">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-gray-300">Legend (colour by)</label>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 cursor-pointer select-none" title="Snap numeric legend to 7 anchor points">
                      <input
                        type="checkbox"
                        checked={quantizeLegend}
                        onChange={e => setQuantizeLegend(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-gray-500 text-indigo-600 focus:ring-indigo-500 focus:ring-offset-gray-800 cursor-pointer"
                      />
                      <span className="text-xs text-gray-400">quantize</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer select-none" title="Reverse the colour direction">
                      <input
                        type="checkbox"
                        checked={reverseColor}
                        onChange={e => setReverseColor(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-gray-500 text-indigo-600 focus:ring-indigo-500 focus:ring-offset-gray-800 cursor-pointer"
                      />
                      <span className="text-xs text-gray-400">reverse</span>
                    </label>
                  </div>
                </div>
                <select
                  value={legendVariable}
                  onChange={e => setLegendVariable(e.target.value)}
                  className="w-full px-2 py-1.5 bg-gray-700 text-white rounded border border-gray-600 focus:border-indigo-500 focus:outline-none text-sm"
                >
                  <option value="">— none —</option>
                  {variables.filter(v => v !== selectedY).map(v => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
              </div>

              {/* X Variables Toggle List */}
              <div className="mb-3">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-medium text-gray-300">
                    Breakdown Variables (X)
                    <span className="text-gray-500 text-xs ml-2">
                      ({selectedXList.length} selected)
                    </span>
                  </label>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleXSelectAll}
                      className="px-2 py-1 bg-indigo-600 text-white text-[11px] rounded hover:bg-indigo-500 transition"
                    >
                      Add all
                    </button>
                    <button
                      type="button"
                      onClick={handleXClearAll}
                      className="px-2 py-1 bg-gray-700 text-white text-[11px] rounded hover:bg-gray-600 transition"
                    >
                      Add none
                    </button>
                  </div>
                </div>
                <div className="max-h-52 overflow-y-auto space-y-1 bg-gray-700/50 rounded p-2">
                  {availableXVariables.length === 0 ? (
                    <p className="text-gray-500 text-xs italic">No variables available</p>
                  ) : (
                    availableXVariables.map(v => {
                      const excluded = valueFilters[v];
                      const hasFilter = excluded && excluded.size > 0;
                      const isDense = insightResult?.denseVars?.includes(v) ?? false;
                      return (
                        <label
                          key={v}
                          className={`flex items-center px-2 py-1 rounded cursor-pointer transition text-sm ${
                            selectedXList.includes(v)
                              ? 'bg-indigo-600/30 hover:bg-indigo-600/40'
                              : 'hover:bg-gray-600/50'
                          }`}
                          onContextMenu={e => handleXRightClick(e, v)}
                        >
                          <input
                            type="checkbox"
                            checked={selectedXList.includes(v)}
                            onChange={() => handleXToggle(v)}
                            className="w-3.5 h-3.5 rounded border-gray-500 text-indigo-600 focus:ring-indigo-500 focus:ring-offset-gray-800"
                          />
                          <span className="ml-2 text-sm text-white">{v}</span>
                          {isDense && (
                            <span className="ml-1 text-xs text-orange-400 opacity-70" title="High-cardinality — dense axis if used as X">~dense</span>
                          )}
                          {hasFilter && (
                            <span className="ml-1 text-xs text-yellow-400" title="Value filter active">⚠</span>
                          )}
                          {selectedXList.includes(v) && (
                            <span className="ml-auto text-xs text-indigo-400">#{selectedXList.indexOf(v) + 1}</span>
                          )}
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Selected Breakdown Variables (X) — draggable hierarchy */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-gray-300">
                    Selected Breakdown Variables (X)
                  </label>
                  <span className="text-xs text-gray-500">
                    {selectedXList.length} selected
                  </span>
                </div>

                {selectedXList.length === 0 ? (
                  <div className="rounded border border-gray-700 bg-gray-700/40 px-3 py-3 text-xs text-gray-500">
                    No breakdown variables selected.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {selectedXList.map((variable, index) => {
                      const isDragged = draggedXIndex === index;
                      const isDropTarget = dragOverXIndex === index;
                      const isFirst = index === 0;
                      const isLast = index === selectedXList.length - 1;

                      return (
                        <div
                          key={`${index}:${variable}`}
                          draggable={!insightLoading}
                          onDragStart={() => setDraggedXIndex(index)}
                          onDragOver={event => {
                            event.preventDefault();
                            setDragOverXIndex(index);
                          }}
                          onDragEnd={clearXDragState}
                          onDrop={event => {
                            event.preventDefault();

                            if (draggedXIndex !== null) {
                              handleXReorder(draggedXIndex, index);
                            }

                            clearXDragState();
                          }}
                          className={[
                            'flex items-center gap-2 rounded border px-2 py-1.5 text-sm transition',
                            isDragged
                              ? 'border-indigo-400 bg-indigo-900/40 text-white opacity-70'
                              : isDropTarget
                                ? 'border-indigo-500 bg-indigo-900/20 text-white'
                                : 'border-gray-700 bg-gray-700/50 text-gray-200 hover:border-indigo-500/60',
                            insightLoading ? 'cursor-not-allowed opacity-60' : 'cursor-grab active:cursor-grabbing',
                          ].join(' ')}
                        >
                          <span className="text-gray-500 select-none">≡</span>
                          <span className="min-w-0 flex-1 truncate">{variable}</span>
                          <span className="shrink-0 text-[10px] uppercase tracking-wide text-gray-500">
                            {isFirst ? 'Outer' : isLast ? 'Inner' : `Level ${index + 1}`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <p className="mt-1.5 text-[11px] text-gray-500">
                  Drag to change hierarchy order. The first variable is the
                  outermost grouping; the last is the innermost.
                </p>
              </div>

              {/* Legend colour scheme — dropdown, shown only when legend active */}
              {legendVariable && (
                <div className="mb-3">
                  <label className="block text-xs font-medium text-gray-300 mb-1.5">Legend colour scheme</label>
                  <select
                    value={colorScheme}
                    onChange={e => setColorScheme(e.target.value as ColorScheme)}
                    className="w-full px-2 py-1.5 bg-gray-700 text-white rounded border border-gray-600 focus:border-indigo-500 focus:outline-none text-sm"
                  >
                    {(['blue-green-red', 'cool-warm', 'viridis', 'plasma'] as ColorScheme[]).map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Quick Actions */}
              <div className="space-y-1.5">
                <button
                  onClick={() => {
                    availableXVariables.slice(0, 3).forEach(v => {
                      if (!selectedXList.includes(v)) handleXToggle(v);
                    });
                  }}
                  className="w-full px-3 py-1.5 bg-gray-700 text-white text-xs rounded hover:bg-gray-600 transition"
                >
                  Select Top 3 Variables
                </button>
                <button
                  onClick={() => setSelectedXList([])}
                  className="w-full px-3 py-1.5 bg-gray-700 text-white text-xs rounded hover:bg-gray-600 transition"
                >
                  Clear All Selections
                </button>
                <button
                  onClick={() => {
                    clearAnalysisSession();
                    setData([]);
                    setVariables([]);
                    setSelectedY('');
                    setSelectedXList([]);
                    setFile(null);
                    setUploadMeta(null);
                    setUploadError(null);
                    setInsightResult(null);
                    setShowNarrative(false);
                  }}
                  className="w-full px-3 py-1.5 bg-red-600/20 text-red-400 text-xs rounded hover:bg-red-600/30 transition border border-red-600/30"
                >
                  Upload Different File
                </button>
              </div>

              {/* File Info */}
              <div className="mt-4 pt-3 border-t border-gray-700">
                <div className="text-xs text-gray-400 space-y-0.5">
                  <div><strong className="text-white">File:</strong> {file?.name}</div>
                  <div><strong className="text-white">Rows:</strong> {data.length} · <strong className="text-white">Vars:</strong> {variables.length}</div>
                </div>
                {Object.keys(fileNameColumns).length > 0 && (
                  <div className="mt-2 p-2 bg-gray-900/60 rounded border border-indigo-500/30">
                    <p className="text-xs text-indigo-300 font-semibold mb-1">📎 Inferred from filename</p>
                    <div className="flex flex-wrap gap-1">
                      {Object.entries(fileNameColumns).map(([col, val]) => (
                        <span key={col} className="text-xs bg-indigo-900/50 text-indigo-200 px-1.5 py-0.5 rounded font-mono">
                          {col}={String(val)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {uploadMeta && (
                  <div className="mt-2 p-2 bg-gray-900/60 rounded border border-green-500/30 flex items-center justify-between">
                    <span className="text-xs text-gray-500">ID: <span className="font-mono text-white">{uploadMeta.uid.slice(0, 8).toUpperCase()}</span></span>
                    <span className="text-xs text-green-400">✓ ready</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Visualization Panel */}
          <div className="lg:col-span-2 space-y-6">
            {/* Variability Chart */}
            {selectedY && selectedXList.length > 0 && statistics && (
              <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <h3 className="text-xl font-semibold text-indigo-400">
                    Interactive Distribution Analysis
                  </h3>
                  {showDonations && <DonationLinks />}
                </div>
                <LiveVariabilityChart
                  data={plottableData}
                  yVariable={selectedY}
                  xVariables={selectedXList}
                  statistics={statistics}
                  legendVariable={legendVariable || undefined}
                  colorScheme={colorScheme}
                  reverseColor={reverseColor}
                  showJitter={showJitter}
                  showBoxPlots={showBoxPlots}
                  denseVars={insightResult?.denseVars ?? []}
                  quantizeLegend={quantizeLegend}
                  sourceFileName={file?.name}
                  showCliCommand
                />
              </div>
            )}

            {/* Insight Engine — Variable Rankings */}
            {insightLoading && (
              <div className="bg-gray-800 rounded-lg p-6 border border-indigo-500/30 flex items-center gap-3 text-indigo-300 text-sm">
                <span className="inline-block w-4 h-4 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
                Re-evaluating variable rankings for new Y target…
              </div>
            )}
            {!insightLoading && insightResult && insightResult.variableInsights.length > 0 && (
              <div className="bg-gray-800 rounded-lg p-6 border border-indigo-500/30">
                <div className="mb-4 pb-4 border-b border-gray-700">
                  <h4 className="text-lg font-semibold text-indigo-400 mb-1">
                    Variable Impact on {insightResult.targetColumn}
                  </h4>
                  <p className="text-xs text-gray-400">
                    Pearson correlation strength per variable — ranked by strongest effect
                  </p>
                </div>

                <div className="space-y-3">
                  {insightResult.variableInsights.map((vi, idx) => {
                    const abs = vi.maxAbsPearson;
                    const pct = (abs * 100).toFixed(1);
                    const r2pct = (abs * abs * 100).toFixed(1);
                    const strength = abs >= 0.7 ? 'Strong' : abs >= 0.4 ? 'Moderate' : abs >= 0.2 ? 'Weak' : 'Very Weak';
                    const strengthColor =
                      strength === 'Strong' ? 'bg-green-600/20 text-green-400' :
                      strength === 'Moderate' ? 'bg-yellow-600/20 text-yellow-400' :
                      'bg-gray-600/20 text-gray-400';
                    const barColor =
                      strength === 'Strong' ? 'bg-green-500' :
                      strength === 'Moderate' ? 'bg-yellow-500' : 'bg-gray-500';
                    const dir = vi.bestPearson < 0 ? '↓' : '↑';

                    return (
                      <div key={idx} className="bg-gray-700 rounded p-3">
                        <div className="flex items-center justify-between mb-1">
                          <div>
                            <span className="text-white font-medium">{vi.variable}</span>
                            {vi.isConditional && (
                              <span className="ml-2 text-xs text-indigo-300 bg-indigo-900/40 px-1.5 py-0.5 rounded">
                                conditional
                              </span>
                            )}
                          </div>
                          <span className={`px-3 py-1 rounded text-sm font-medium ${strengthColor}`}>
                            {strength}
                          </span>
                        </div>
                        {/* Bar */}
                        <div className="w-full bg-gray-600 rounded-full h-1.5 mb-1">
                          <div className={`${barColor} h-1.5 rounded-full`} style={{ width: `${Math.min(100, abs * 100)}%` }} />
                        </div>
                        <p className="text-xs text-gray-400">
                          {dir} |Pearson| {pct}% · R² {r2pct}%
                          {vi.isConditional && (
                            <span className="ml-1 text-indigo-300">
                              · strongest under {vi.bestCondition}
                            </span>
                          )}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Instructions */}
            {(!selectedY || selectedXList.length === 0) && (
              <div className="bg-gray-800/50 rounded-lg p-6 border border-gray-700">
                <h4 className="text-lg font-semibold text-yellow-400 mb-3">
                  Getting Started
                </h4>
                <ol className="list-decimal list-inside space-y-2 text-gray-300">
                  <li>Select your target variable (Y) - the measurement you want to analyze</li>
                  <li>Select one or more breakdown variables (X) - factors that may influence Y</li>
                  <li>Watch the distribution chart update in real-time</li>
                  <li>Review correlation analysis to identify strong relationships</li>
                </ol>
              </div>
            )}
          </div>
        </div>
      )}

      {(insightResult || insightLoading) && data.length > 0 && (
        <div className="bg-indigo-900/30 border border-indigo-500/40 rounded-lg p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-indigo-300 text-sm font-semibold mb-1 flex items-center gap-2">
                {insightLoading ? (
                  <>
                    <span className="inline-block w-3.5 h-3.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
                    Re-evaluating insight report…
                  </>
                ) : (
                  '✦ Insight Engine applied'
                )}
              </p>
              {!insightLoading && insightResult && (
                <p className="text-gray-400 text-xs">
                  Auto-detected target: <span className="text-white font-mono">{insightResult.targetColumn}</span>
                  {' · '}
                  PVC order: <span className="text-white font-mono">{insightResult.pvcOrder.join(' → ')}</span>
                </p>
              )}
            </div>
            {!insightLoading && insightResult && (
              <button
                onClick={() => setShowNarrative(v => !v)}
                className="shrink-0 px-3 py-1.5 bg-indigo-600/40 hover:bg-indigo-600/60 text-indigo-200 text-xs rounded border border-indigo-500/40 transition"
              >
                {showNarrative ? 'Hide' : 'Show'} Report
              </button>
            )}
          </div>

          {showNarrative && insightResult && !insightLoading && (
            <div className="mt-4 pt-4 border-t border-indigo-500/20">
              <pre className="text-xs text-gray-300 whitespace-pre-wrap font-mono leading-relaxed">
                {insightResult.narrativeReport}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Value filter popup (right-click on X variable) */}
      {filterPopup && (
        <div
          ref={filterPopupRef}
          className="fixed z-50 bg-gray-800 border border-gray-600 rounded-lg shadow-2xl w-52"
          style={{ left: filterPopup.x, top: filterPopup.y }}
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-gray-700">
            <span className="text-xs font-semibold text-indigo-300">{filterPopup.variable}</span>
            <div className="flex gap-2">
              <button
                className="text-xs text-gray-400 hover:text-white"
                onClick={() => setValueFilters(f => ({ ...f, [filterPopup.variable]: new Set() }))}
              >all</button>
              <button
                className="text-xs text-gray-400 hover:text-white"
                onClick={() => setValueFilters(f => ({ ...f, [filterPopup.variable]: new Set(uniqueValues[filterPopup.variable] ?? []) }))}
              >none</button>
              <button className="text-gray-500 hover:text-white text-xs" onClick={() => setFilterPopup(null)}>✕</button>
            </div>
          </div>
          <div className="max-h-52 overflow-y-auto py-1">
            {(uniqueValues[filterPopup.variable] ?? []).map(val => {
              const excluded = valueFilters[filterPopup.variable];
              const isChecked = !excluded || !excluded.has(val);
              return (
                <label key={val} className="flex items-center gap-2 px-3 py-1 hover:bg-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleValueFilter(filterPopup.variable, val)}
                    className="w-3.5 h-3.5 accent-indigo-500"
                  />
                  <span className="text-xs text-gray-200 truncate">{val}</span>
                </label>
              );
            })}
          </div>
          {filteredData.length < data.length && (
            <div className="px-3 py-1.5 border-t border-gray-700 text-xs text-yellow-400">
              {filteredData.length} / {data.length} rows shown
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
}






















