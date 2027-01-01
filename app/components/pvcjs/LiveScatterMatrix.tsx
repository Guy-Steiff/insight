// app/components/pvcjs/LiveScatterMatrix.tsx
'use client';

import { useEffect, useRef } from 'react';
import { DataPoint } from './dataEngine';

interface LiveScatterMatrixProps {
  data: DataPoint[];
  yVariable: string;
  xVariables: string[];
}

export default function LiveScatterMatrix({ data, yVariable, xVariables }: LiveScatterMatrixProps) {
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);

  useEffect(() => {
    xVariables.forEach((xVar, idx) => {
      const canvas = canvasRefs.current[idx];
      if (!canvas) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const xValues = data.map(d => Number(d[xVar]) || 0);
      const yValues = data.map(d => Number(d[yVariable]) || 0);

      const xMin = Math.min(...xValues);
      const xMax = Math.max(...xValues);
      const yMin = Math.min(...yValues);
      const yMax = Math.max(...yValues);
      const xRange = xMax - xMin || 1;
      const yRange = yMax - yMin || 1;

      // Axes
      ctx.strokeStyle = '#4B5563';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(40, 10);
      ctx.lineTo(40, height - 30);
      ctx.lineTo(width - 10, height - 30);
      ctx.stroke();

      // Plot points
      data.forEach((_, i) => {
        const x = 40 + ((xValues[i] - xMin) / xRange) * (width - 50);
        const y = height - 30 - ((yValues[i] - yMin) / yRange) * (height - 40);
        ctx.fillStyle = '#6366F1';
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, 2 * Math.PI);
        ctx.fill();
      });

      // Simple linear regression
      const n = data.length;
      const xMean = xValues.reduce((a, b) => a + b, 0) / n;
      const yMean = yValues.reduce((a, b) => a + b, 0) / n;
      let num = 0, den = 0;
      for (let i = 0; i < n; i++) {
        num += (xValues[i] - xMean) * (yValues[i] - yMean);
        den += (xValues[i] - xMean) ** 2;
      }
      const slope = den !== 0 ? num / den : 0;
      const intercept = yMean - slope * xMean;

      const x1 = 40;
      const y1 = height - 30 - ((slope * xMin + intercept - yMin) / yRange) * (height - 40);
      const x2 = width - 10;
      const y2 = height - 30 - ((slope * xMax + intercept - yMin) / yRange) * (height - 40);

      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Labels
      ctx.fillStyle = '#9CA3AF';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(xVar, width / 2, height - 10);

      // R² value
      const ssRes = yValues.reduce((sum, y, i) => sum + (y - (slope * xValues[i] + intercept)) ** 2, 0);
      const ssTot = yValues.reduce((sum, y) => sum + (y - yMean) ** 2, 0);
      const r2 = ssTot !== 0 ? 1 - (ssRes / ssTot) : 0;
      ctx.fillStyle = r2 > 0.7 ? '#10B981' : r2 > 0.4 ? '#F59E0B' : '#EF4444';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`R² = ${r2.toFixed(3)}`, width - 15, 25);
    });
  }, [data, yVariable, xVariables]);

  if (xVariables.length === 0) {
    return (
      <div className="text-gray-500 text-center py-12">
        Select at least one X variable to display scatter plots
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {xVariables.map((xVar, idx) => (
        <div key={xVar} className="bg-gray-900 rounded p-3 border border-gray-700">
          <canvas
            ref={el => { canvasRefs.current[idx] = el; }}
            width={250}
            height={200}
            className="w-full"
          />
        </div>
      ))}
    </div>
  );
}
