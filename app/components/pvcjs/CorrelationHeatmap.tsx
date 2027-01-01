// app/components/pvcjs/CorrelationHeatmap.tsx
'use client';

import { CorrelationMatrix } from './dataEngine';

interface CorrelationHeatmapProps {
  correlations: CorrelationMatrix;
  variables: string[];
}

export default function CorrelationHeatmap({ correlations, variables }: CorrelationHeatmapProps) {
  if (variables.length === 0) {
    return <div className="text-gray-500">No variables selected</div>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className="border border-gray-700 p-2"></th>
            {variables.map(v => (
              <th key={v} className="border border-gray-700 p-2 text-xs text-gray-300">{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {variables.map(v1 => (
            <tr key={v1}>
              <td className="border border-gray-700 p-2 text-xs font-medium text-gray-300">{v1}</td>
              {variables.map(v2 => {
                const corr = correlations[v1]?.[v2] || 0;
                const absCorr = Math.abs(corr);
                const color = absCorr > 0.7 ? 'bg-green-600' : absCorr > 0.4 ? 'bg-yellow-600' : 'bg-gray-700';
                return (
                  <td key={v2} className={`border border-gray-700 p-2 text-center text-xs ${color}`}>
                    {corr.toFixed(2)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

