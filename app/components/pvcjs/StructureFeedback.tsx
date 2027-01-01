//app/components/pvcjs/StructureFeedback.tsx
'use client';

import { Statistics } from './dataEngine';

interface StructureFeedbackProps {
  statistics: Statistics;
}

export default function StructureFeedback({ statistics }: StructureFeedbackProps) {
  const { structureChange, dominantVariable, varianceExplained } = statistics;

  return (
    <div className="bg-gradient-to-r from-indigo-900/40 to-purple-900/40 rounded-lg p-6 border border-indigo-500/30">
      <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
        <span className="text-2xl">📊</span>
        Distribution Analysis Feedback
      </h3>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

        {/* Variance Feedback */}
        <div className="bg-gray-800/50 rounded p-4 border border-gray-700">
          <div className="text-sm font-medium text-gray-400 mb-2">Variance Status</div>
          <div className={`text-lg font-bold ${
            structureChange.varianceIncrease ? 'text-red-400' : 'text-green-400'
          }`}>
            {structureChange.varianceIncrease ? '↑ Increased' : '↓ Stable'}
          </div>
          <p className="text-xs text-gray-500 mt-1">
            {structureChange.varianceIncrease
              ? 'High variability detected - investigate further'
              : 'Low spread - consistent behavior'}
          </p>
        </div>

        {/* Relationship Strength */}
        <div className="bg-gray-800/50 rounded p-4 border border-gray-700">
          <div className="text-sm font-medium text-gray-400 mb-2">Correlation Strength</div>
          <div className={`text-lg font-bold ${
            structureChange.correlationStrength === 'strong' ? 'text-green-400' :
            structureChange.correlationStrength === 'moderate' ? 'text-yellow-400' :
            'text-gray-400'
          }`}>
            {structureChange.correlationStrength.toUpperCase()}
          </div>
          <p className="text-xs text-gray-500 mt-1">
            {structureChange.correlationStrength === 'strong' && 'Clear relationships identified'}
            {structureChange.correlationStrength === 'moderate' && 'Some patterns visible'}
            {structureChange.correlationStrength === 'weak' && 'Weak signal - try different variables'}
          </p>
        </div>

        {/* Dominant Variable */}
        <div className="bg-gray-800/50 rounded p-4 border border-gray-700">
          <div className="text-sm font-medium text-gray-400 mb-2">Dominant Predictor</div>
          <div className="text-lg font-bold text-indigo-400 truncate" title={dominantVariable}>
            {dominantVariable}
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Explains {varianceExplained[dominantVariable]?.toFixed(1)}% of variance
          </p>
        </div>

      </div>

      {/* Actionable Insight */}
      <div className="mt-4 p-3 bg-indigo-900/30 rounded border border-indigo-500/20">
        <p className="text-sm text-indigo-300">
          💡 <strong>Insight:</strong> {getInsightText(statistics)}
        </p>
      </div>
    </div>
  );
}

function getInsightText(stats: Statistics): string {
  const { dominantVariable, varianceExplained, structureChange } = stats;
  const topVarExplained = varianceExplained[dominantVariable] || 0;

  if (topVarExplained > 70) {
    return `Strong dependency on ${dominantVariable}. Consider this as primary control parameter.`;
  } else if (topVarExplained > 40) {
    return `${dominantVariable} is influential but not dominant. Multi-variable interaction likely.`;
  } else if (structureChange.correlationStrength === 'weak') {
    return `Weak relationships detected. Try different variable combinations or check for non-linear effects.`;
  } else {
    return `Complex multi-variable system. No single dominant predictor - system-level analysis recommended.`;
  }
}


