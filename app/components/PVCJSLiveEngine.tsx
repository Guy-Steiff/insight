'use client';

import { useState, useEffect, useMemo } from 'react';
import VariableSelectorPanel from './pvcjs/VariableSelectorPanel';
import LiveVariabilityChart from './pvcjs/LiveVariabilityChart';
import LiveScatterMatrix from './pvcjs/LiveScatterMatrix';
import CorrelationHeatmap from './pvcjs/CorrelationHeatmap';
import StructureFeedback from './pvcjs/StructureFeedback';
import { generateSampleDataset, computeStatistics, computeCorrelations } from './pvcjs/dataEngine';

interface PVCJSProps {
  onRequestConsultation?: (context: string) => void;
}

export default function PVCJSLiveEngine({ onRequestConsultation }: PVCJSProps) {
  // State
  const [dataset, setDataset] = useState<any[]>([]);
  const [allVariables, setAllVariables] = useState<string[]>([]);
  const [selectedY, setSelectedY] = useState<string>('');
  const [selectedXList, setSelectedXList] = useState<string[]>([]);
  const [groupingVariable, setGroupingVariable] = useState<string | null>(null);
  const [interactionCount, setInteractionCount] = useState(0);
  const [interactionStartTime, setInteractionStartTime] = useState<number | null>(null);
  const [showConversionCTA, setShowConversionCTA] = useState(false);

  // Initialize dataset on mount
  useEffect(() => {
    const data = generateSampleDataset();
    setDataset(data);

    if (data.length > 0) {
      const vars = Object.keys(data[0]).filter(key => key !== 'id');
      setAllVariables(vars);

      // Set defaults
      if (vars.length > 0) {
        setSelectedY(vars[0]);
        setSelectedXList([vars[1], vars[2]].filter(v => v));
      }
    }
  }, []);

  // Track interactions for conversion CTA
  useEffect(() => {
    if (interactionCount === 1) {
      setInteractionStartTime(Date.now());
    }

    if (interactionCount >= 5 && interactionStartTime) {
      const elapsed = Date.now() - interactionStartTime;
      // Show CTA after 20+ seconds of sustained interaction
      if (elapsed > 20000) {
        setShowConversionCTA(true);
      }
    }
  }, [interactionCount, interactionStartTime]);

  // Memoized computations - recompute only when dependencies change
  const statistics = useMemo(() => {
    if (!dataset.length || !selectedY || selectedXList.length === 0) return null;

    return computeStatistics(dataset, selectedY, selectedXList, groupingVariable);
  }, [dataset, selectedY, selectedXList, groupingVariable]);

  const correlations = useMemo(() => {
    if (!dataset.length || selectedXList.length === 0) return null;

    return computeCorrelations(dataset, [selectedY, ...selectedXList]);
  }, [dataset, selectedY, selectedXList]);

  // Handlers with debouncing built into component
  const handleYChange = (variable: string) => {
    setSelectedY(variable);
    setInteractionCount(prev => prev + 1);
  };

  const handleXToggle = (variable: string) => {
    setSelectedXList(prev => {
      const newList = prev.includes(variable)
        ? prev.filter(v => v !== variable)
        : [...prev, variable];

      setInteractionCount(prevCount => prevCount + 1);
      return newList;
    });
  };

  const handleGroupingChange = (variable: string | null) => {
    setGroupingVariable(variable);
    setInteractionCount(prev => prev + 1);
  };

  const handleRequestConsultation = () => {
    const context = `PVCJS Exploration Context:
- Target Variable (Y): ${selectedY}
- Selected X Variables: ${selectedXList.join(', ')}
- Grouping: ${groupingVariable || 'None'}
- Dataset Size: ${dataset.length} records
- Interaction Count: ${interactionCount}`;

    if (onRequestConsultation) {
      onRequestConsultation(context);
    }
  };

  if (!dataset.length) {
    return (
      <div className="p-12 text-center">
        <div className="animate-spin w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full mx-auto mb-4" />
        <p className="text-gray-400">Loading PVCJS Live Engine...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-900 text-white p-6">
      {/* Header */}
      <div className="max-w-7xl mx-auto mb-8">
        <h1 className="text-3xl font-bold text-indigo-400 mb-2">
          PVCJS Live Exploration Engine
        </h1>
        <p className="text-gray-400">
          Interactive real-time variable relationship explorer — Steer the data, discover patterns instantly
        </p>
        <div className="mt-2 text-sm text-gray-500">
          Dataset: {dataset.length} records | Interactions: {interactionCount}
        </div>
      </div>

      {/* Main Layout */}
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-4 gap-6">

        {/* Left Panel - Variable Selection */}
        <div className="lg:col-span-1">
          <VariableSelectorPanel
            allVariables={allVariables}
            selectedY={selectedY}
            selectedXList={selectedXList}
            groupingVariable={groupingVariable}
            onYChange={handleYChange}
            onXToggle={handleXToggle}
            onGroupingChange={handleGroupingChange}
          />
        </div>

        {/* Right Panel - Visualizations */}
        <div className="lg:col-span-3 space-y-6">

          {/* Structure Shift Feedback */}
          {statistics && (
            <StructureFeedback statistics={statistics} />
          )}

          {/* Live Variability Chart */}
          <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
            <h3 className="text-xl font-semibold text-indigo-400 mb-4">
              Live Distribution Chart
            </h3>
            {statistics && (
              <LiveVariabilityChart
                data={dataset}
                yVariable={selectedY}
                xVariables={selectedXList}
                statistics={statistics}
              />
            )}
          </div>

          {/* Scatter Matrix */}
          <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
            <h3 className="text-xl font-semibold text-indigo-400 mb-4">
              Live Scatter Matrix (Y vs Selected X Variables)
            </h3>
            {selectedXList.length > 0 && (
              <LiveScatterMatrix
                data={dataset}
                yVariable={selectedY}
                xVariables={selectedXList}
              />
            )}
          </div>

          {/* Correlation Heatmap */}
          <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
            <h3 className="text-xl font-semibold text-indigo-400 mb-4">
              Dynamic Correlation Matrix
            </h3>
            {correlations && (
              <CorrelationHeatmap
                correlations={correlations}
                variables={[selectedY, ...selectedXList]}
              />
            )}
          </div>

        </div>
      </div>

      {/* Conversion CTA Modal */}
      {showConversionCTA && (
        <div className="fixed bottom-6 right-6 bg-gradient-to-r from-indigo-600 to-purple-600 rounded-lg shadow-2xl p-6 max-w-md border border-indigo-400/30 animate-slide-up z-50">
          <button
            onClick={() => setShowConversionCTA(false)}
            className="absolute top-2 right-2 text-white/70 hover:text-white"
          >
            ✕
          </button>
          <h4 className="text-lg font-bold text-white mb-2">
            Discovered interesting patterns?
          </h4>
          <p className="text-white/90 text-sm mb-4">
            Would you like a full system-level interpretation of these relationships and their implications for your validation process?
          </p>
          <button
            onClick={handleRequestConsultation}
            className="w-full px-6 py-3 bg-white text-indigo-600 font-medium rounded-lg hover:bg-gray-100 transition"
          >
            Request Full Analysis
          </button>
        </div>
      )}
    </div>
  );
}


