// app/components/pvcjs/dataEngine.ts
// Sample data generation for demonstration
// In production, this would load real validation datasets

export interface DataPoint {
  id: number;
  [key: string]: number | string;
}

export function generateSampleDataset(): DataPoint[] {
  const size = 200;
  const data: DataPoint[] = [];

  for (let i = 0; i < size; i++) {
    const temp = 25 + Math.random() * 50; // Temperature 25-75°C
    const freq = 100 + Math.random() * 400; // Frequency 100-500 MHz
    const voltage = 0.8 + Math.random() * 0.4; // Voltage 0.8-1.2V

    // ENOB with realistic correlations
    const enob_base = 10.5;
    const enob_temp_effect = -0.02 * (temp - 50); // degrades with temp
    const enob_freq_effect = -0.003 * (freq - 300); // degrades with freq
    const enob_voltage_effect = 2 * (voltage - 1.0); // optimal at 1.0V
    const noise = (Math.random() - 0.5) * 0.8;

    const enob = enob_base + enob_temp_effect + enob_freq_effect + enob_voltage_effect + noise;

    // Jitter correlated with frequency
    const jitter = 5 + 0.01 * freq + (Math.random() - 0.5) * 2;

    // SNR correlated with ENOB
    const snr = 60 + (enob - 10) * 6 + (Math.random() - 0.5) * 3;

    // THD (total harmonic distortion)
    const thd = -80 + 0.05 * freq + (temp - 50) * 0.1 + (Math.random() - 0.5) * 5;

    // SFDR (spurious free dynamic range)
    const sfdr = 85 - 0.03 * freq - (temp - 50) * 0.05 + (Math.random() - 0.5) * 4;

    data.push({
      id: i,
      Temperature: parseFloat(temp.toFixed(2)),
      Frequency: parseFloat(freq.toFixed(2)),
      Voltage: parseFloat(voltage.toFixed(3)),
      ENOB: parseFloat(enob.toFixed(3)),
      Jitter_ps: parseFloat(jitter.toFixed(3)),
      SNR_dB: parseFloat(snr.toFixed(2)),
      THD_dB: parseFloat(thd.toFixed(2)),
      SFDR_dB: parseFloat(sfdr.toFixed(2)),
      Chip: `Chip_${Math.floor(i / 20) + 1}` // Grouping variable
    });
  }

  return data;
}

export interface Statistics {
  mean: { [key: string]: number };
  stdDev: { [key: string]: number };
  variance: { [key: string]: number };
  range: { [key: string]: { min: number; max: number } };
  regressions: {
    [xVar: string]: {
      slope: number;
      intercept: number;
      r2: number;
      predictions: number[];
    };
  };
  varianceExplained: { [key: string]: number };
  dominantVariable: string;
  structureChange: {
    varianceIncrease: boolean;
    correlationStrength: 'weak' | 'moderate' | 'strong';
    newDominant: boolean;
  };
}

export function computeStatistics(
  data: DataPoint[],
  yVar: string,
  xVars: string[],
  grouping: string | null
): Statistics {
  const stats: Statistics = {
    mean: {},
    stdDev: {},
    variance: {},
    range: {},
    regressions: {},
    varianceExplained: {},
    dominantVariable: '',
    structureChange: {
      varianceIncrease: false,
      correlationStrength: 'moderate',
      newDominant: false
    }
  };

  // Compute basic statistics for Y and all X variables
  const allVars = [yVar, ...xVars];

  allVars.forEach(varName => {
    const values = data.map(d => d[varName] as number).filter(v => !isNaN(v));

    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length;
    const stdDev = Math.sqrt(variance);
    const min = Math.min(...values);
    const max = Math.max(...values);

    stats.mean[varName] = mean;
    stats.stdDev[varName] = stdDev;
    stats.variance[varName] = variance;
    stats.range[varName] = { min, max };
  });

  // Compute regressions and R² for each X variable
  const yValues = data.map(d => d[yVar] as number);
  const yMean = stats.mean[yVar];
  const yVariance = stats.variance[yVar];

  let maxR2 = 0;
  let dominantVar = xVars[0] || '';

  xVars.forEach(xVar => {
    const xValues = data.map(d => d[xVar] as number);
    const xMean = stats.mean[xVar];

    // Linear regression
    let numerator = 0;
    let denominator = 0;

    for (let i = 0; i < data.length; i++) {
      numerator += (xValues[i] - xMean) * (yValues[i] - yMean);
      denominator += Math.pow(xValues[i] - xMean, 2);
    }

    const slope = denominator !== 0 ? numerator / denominator : 0;
    const intercept = yMean - slope * xMean;

    // R²
    const predictions = xValues.map(x => slope * x + intercept);
    const ssRes = yValues.reduce((sum, y, i) => sum + Math.pow(y - predictions[i], 2), 0);
    const ssTot = yValues.reduce((sum, y) => sum + Math.pow(y - yMean, 2), 0);
    const r2 = ssTot !== 0 ? 1 - (ssRes / ssTot) : 0;

    stats.regressions[xVar] = {
      slope,
      intercept,
      r2,
      predictions
    };

    stats.varianceExplained[xVar] = r2 * 100;

    if (r2 > maxR2) {
      maxR2 = r2;
      dominantVar = xVar;
    }
  });

  stats.dominantVariable = dominantVar;

  // Structure change detection (simplified heuristic)
  stats.structureChange = {
    varianceIncrease: stats.stdDev[yVar] > yMean * 0.15,
    correlationStrength: maxR2 > 0.7 ? 'strong' : maxR2 > 0.4 ? 'moderate' : 'weak',
    newDominant: true // In real impl, compare to previous state
  };

  return stats;
}

export interface CorrelationMatrix {
  [var1: string]: {
    [var2: string]: number;
  };
}

export function computeCorrelations(
  data: DataPoint[],
  variables: string[]
): CorrelationMatrix {
  const matrix: CorrelationMatrix = {};

  variables.forEach(var1 => {
    matrix[var1] = {};

    variables.forEach(var2 => {
      if (var1 === var2) {
        matrix[var1][var2] = 1;
        return;
      }

      const values1 = data.map(d => d[var1] as number);
      const values2 = data.map(d => d[var2] as number);

      const mean1 = values1.reduce((a, b) => a + b, 0) / values1.length;
      const mean2 = values2.reduce((a, b) => a + b, 0) / values2.length;

      let numerator = 0;
      let denom1 = 0;
      let denom2 = 0;

      for (let i = 0; i < data.length; i++) {
        const diff1 = values1[i] - mean1;
        const diff2 = values2[i] - mean2;
        numerator += diff1 * diff2;
        denom1 += diff1 * diff1;
        denom2 += diff2 * diff2;
      }

      const correlation = (denom1 * denom2) !== 0
        ? numerator / Math.sqrt(denom1 * denom2)
        : 0;

      matrix[var1][var2] = correlation;
    });
  });

  return matrix;
}

