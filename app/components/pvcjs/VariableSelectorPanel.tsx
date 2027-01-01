// app/components/pvcjs/VariableSelectorPanel.tsx
'use client';

import { useState } from 'react';

interface VariableSelectorPanelProps {
  allVariables: string[];
  selectedY: string;
  selectedXList: string[];
  groupingVariable: string | null;
  onYChange: (variable: string) => void;
  onXToggle: (variable: string) => void;
  onGroupingChange: (variable: string | null) => void;
  onXSelectAll?: () => void;
  onXClearAll?: () => void;
}

export default function VariableSelectorPanel({
  allVariables,
  selectedY,
  selectedXList,
  groupingVariable,
  onYChange,
  onXToggle,
  onGroupingChange,
  onXSelectAll,
  onXClearAll
}: VariableSelectorPanelProps) {
  const [searchTerm, setSearchTerm] = useState('');

  const filteredVariables = allVariables.filter(v =>
    v.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const availableXVariables = allVariables.filter(v => v !== selectedY);

  return (
    <div className="bg-gray-800 rounded-lg p-6 border border-gray-700 sticky top-6">
      <h3 className="text-xl font-semibold text-indigo-400 mb-4">
        Variable Selection
      </h3>

      {/* Search */}
      <div className="mb-6">
        <input
          type="text"
          placeholder="Search variables..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full px-3 py-2 bg-gray-700 text-white rounded border border-gray-600 focus:border-indigo-500 focus:outline-none text-sm"
        />
      </div>

      {/* Y Variable Selection */}
      <div className="mb-6">
        <label className="block text-sm font-medium text-gray-300 mb-2">
          Target Variable (Y)
        </label>
        <select
          value={selectedY}
          onChange={(e) => onYChange(e.target.value)}
          className="w-full px-3 py-2 bg-gray-700 text-white rounded border border-gray-600 focus:border-indigo-500 focus:outline-none"
        >
          {filteredVariables.map(v => (
            <option key={v} value={v}>{v}</option>
          ))}
        </select>
      </div>

      {/* X Variables Toggle List */}
      <div className="mb-6">
        <label className="block text-sm font-medium text-gray-300 mb-2">
          Predictor Variables (X)
          <span className="text-gray-500 text-xs ml-2">
            ({selectedXList.length} selected)
          </span>
        </label>

        <div className="max-h-64 overflow-y-auto space-y-2 bg-gray-700/50 rounded p-3">
          {availableXVariables.length === 0 ? (
            <p className="text-gray-500 text-sm italic">No variables available</p>
          ) : (
            availableXVariables
              .filter(v => v.toLowerCase().includes(searchTerm.toLowerCase()))
              .map(v => (
                <label
                  key={v}
                  className={`flex items-center p-2 rounded cursor-pointer transition ${
                    selectedXList.includes(v)
                      ? 'bg-indigo-600/30 hover:bg-indigo-600/40'
                      : 'hover:bg-gray-600/50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedXList.includes(v)}
                    onChange={() => onXToggle(v)}
                    className="w-4 h-4 rounded border-gray-500 text-indigo-600 focus:ring-indigo-500 focus:ring-offset-gray-800"
                  />
                  <span className="ml-3 text-sm text-white">{v}</span>
                  {selectedXList.includes(v) && (
                    <span className="ml-auto text-xs text-indigo-400">
                      #{selectedXList.indexOf(v) + 1}
                    </span>
                  )}
                </label>
              ))
          )}
        </div>
      </div>

      {/* Grouping Variable (Optional) */}
      <div className="mb-6">
        <label className="block text-sm font-medium text-gray-300 mb-2">
          Group By (Optional)
        </label>
        <select
          value={groupingVariable || ''}
          onChange={(e) => onGroupingChange(e.target.value || null)}
          className="w-full px-3 py-2 bg-gray-700 text-white rounded border border-gray-600 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">None</option>
          {allVariables
            .filter(v => v !== selectedY && !selectedXList.includes(v))
            .map(v => (
              <option key={v} value={v}>{v}</option>
            ))}
        </select>
      </div>

      {/* Quick Actions */}
      <div className="space-y-2">
        {onXSelectAll && (
          <button
            type="button"
            onClick={onXSelectAll}
            className="w-full px-4 py-2 bg-indigo-600 text-white text-sm rounded hover:bg-indigo-500 transition"
          >
            Add all
          </button>
        )}

        {onXClearAll && (
          <button
            type="button"
            onClick={onXClearAll}
            className="w-full px-4 py-2 bg-gray-700 text-white text-sm rounded hover:bg-gray-600 transition"
          >
            Add none
          </button>
        )}

        <button
          onClick={() => {
            availableXVariables.slice(0, 3).forEach(v => {
              if (!selectedXList.includes(v)) onXToggle(v);
            });
          }}
          className="w-full px-4 py-2 bg-gray-700 text-white text-sm rounded hover:bg-gray-600 transition"
        >
          Select Top 3 Variables
        </button>

        <button
          onClick={() => {
            selectedXList.forEach(v => onXToggle(v));
          }}
          className="w-full px-4 py-2 bg-gray-700 text-white text-sm rounded hover:bg-gray-600 transition"
        >
          Clear All X Variables
        </button>
      </div>

      {/* Info Panel */}
      <div className="mt-6 p-4 bg-gray-700/50 rounded border border-gray-600">
        <h4 className="text-xs font-semibold text-gray-400 uppercase mb-2">
          Selection Summary
        </h4>
        <div className="space-y-1 text-sm text-gray-300">
          <div>Target: <span className="text-indigo-400 font-medium">{selectedY}</span></div>
          <div>Predictors: <span className="text-green-400 font-medium">{selectedXList.length}</span></div>
          <div>Grouping: <span className="text-yellow-400 font-medium">{groupingVariable || 'None'}</span></div>
        </div>
      </div>
    </div>
  );
}

