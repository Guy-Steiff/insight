// app/pvcjs/page.tsx
'use client';

import { useMemo, useRef, useState } from 'react';

import VariableSelectorPanel from '../components/pvcjs/VariableSelectorPanel';
import StructureFeedback from '../components/pvcjs/StructureFeedback';
import LiveVariabilityChart from '../components/pvcjs/LiveVariabilityChart';
import LiveScatterMatrix from '../components/pvcjs/LiveScatterMatrix';
import CorrelationHeatmap from '../components/pvcjs/CorrelationHeatmap';

import {
  DataPoint,
  computeStatistics,
  computeCorrelations,
} from '../components/pvcjs/dataEngine';

type UploadStatus = 'idle' | 'loading' | 'ready' | 'error';

function parseCSV(text: string): DataPoint[] {
  const lines = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error('The CSV file does not contain any data rows.');
  }

  const parseLine = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let quoted = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];

      if (char === '"') {
        if (quoted && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (char === ',' && !quoted) {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }

    result.push(current.trim());

    return result;
  };

  const headers = parseLine(lines[0]).map((header, index) =>
    header || `Column_${index + 1}`
  );

  return lines.slice(1).map((line, rowIndex) => {
    const values = parseLine(line);
    const point: DataPoint = { id: rowIndex };

    headers.forEach((header, index) => {
      const raw = values[index] ?? '';

      if (raw === '') {
        point[header] = '';
        return;
      }

      const numeric = Number(raw);

      point[header] =
        Number.isFinite(numeric) && raw.trim() !== ''
          ? numeric
          : raw;
    });

    return point;
  });
}

function getNumericVariables(data: DataPoint[]): string[] {
  if (data.length === 0) return [];

  return Object.keys(data[0]).filter(key => {
    if (key === 'id') return false;

    const values = data
      .map(row => row[key])
      .filter(value => value !== '' && value !== null && value !== undefined);

    if (values.length === 0) return false;

    return values.some(value => {
      return typeof value === 'number' || Number.isFinite(Number(value));
    });
  });
}

function getCategoricalVariables(data: DataPoint[]): string[] {
  if (data.length === 0) return [];

  return Object.keys(data[0]).filter(key => {
    if (key === 'id') return false;

    const values = data
      .map(row => row[key])
      .filter(value => value !== '' && value !== null && value !== undefined);

    if (values.length === 0) return false;

    return values.some(value => {
      return typeof value === 'string' && !Number.isFinite(Number(value));
    });
  });
}

export default function PVCJSPage() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [data, setData] = useState<DataPoint[]>([]);
  const [fileName, setFileName] = useState('');
  const [uploadStatus, setUploadStatus] =
    useState<UploadStatus>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const [selectedY, setSelectedY] = useState('');
  const [selectedXList, setSelectedXList] = useState<string[]>([]);
  const [groupingVariable, setGroupingVariable] =
    useState<string | null>(null);

  const allVariables = useMemo(
    () => Object.keys(data[0] ?? {}).filter(key => key !== 'id'),
    [data]
  );

  const numericVariables = useMemo(
    () => getNumericVariables(data),
    [data]
  );

  const statistics = useMemo(() => {
    if (!selectedY || selectedXList.length === 0 || data.length === 0) {
      return null;
    }

    return computeStatistics(
      data,
      selectedY,
      selectedXList,
      groupingVariable
    );
  }, [
    data,
    selectedY,
    selectedXList,
    groupingVariable,
  ]);

  const correlations = useMemo(() => {
    if (!selectedY || data.length === 0) return {};

    return computeCorrelations(
      data,
      [selectedY, ...selectedXList]
    );
  }, [data, selectedY, selectedXList]);

  const loadFile = async (file: File) => {
    setUploadStatus('loading');
    setErrorMessage('');

    try {
      const extension = file.name
        .split('.')
        .pop()
        ?.toLowerCase();

      let parsedData: DataPoint[];

      if (extension === 'csv') {
        parsedData = parseCSV(await file.text());
      } else {
        setData([]);
        setFileName('');
        setUploadStatus('error');
        setErrorMessage(
          'Unsupported file type. Please upload a CSV, XLSX, or XLS file.'
        );
        return;
      }

      if (parsedData.length === 0) {
        setData([]);
        setFileName('');
        setUploadStatus('error');
        setErrorMessage('No usable rows were found in the file.');
        return;
      }

      const numeric = getNumericVariables(parsedData);
      const categorical = getCategoricalVariables(parsedData);

     if (numeric.length === 0) {
       setData([]);
       setFileName('');
       setUploadStatus('error');
       setErrorMessage(
           'No numeric variables were found. PVCJS requires at least one numeric variable.'
       );
       return;
     }

      setData(parsedData);
      setFileName(file.name);
      setSelectedY(numeric[0]);
      setSelectedXList(
        numeric
          .filter(variable => variable !== numeric[0])
          .slice(0, 3)
      );
      setGroupingVariable(
        categorical.length > 0 ? categorical[0] : null
      );
      setUploadStatus('ready');
    } catch (error) {
      setData([]);
      setFileName('');
      setUploadStatus('error');

      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to read the uploaded file.'
      );
    }
  };

  const handleFileInput = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];

    if (file) {
      void loadFile(file);
    }

    event.target.value = '';
  };

const handleDrop = (
  event: React.DragEvent<HTMLDivElement>
) => {
  event.preventDefault();
  setIsDragging(false);

  if (
    event.dataTransfer.files &&
    event.dataTransfer.files[0]
  ) {
    const droppedFile = event.dataTransfer.files[0];
    void loadFile(droppedFile);
  }
};

  const handleYChange = (variable: string) => {
    setSelectedY(variable);

    setSelectedXList(current =>
      current.filter(v => v !== variable)
    );

    if (groupingVariable === variable) {
      setGroupingVariable(null);
    }
  };

  const handleXSelectAll = () => {
    setSelectedXList(
      allVariables.filter(
        variable =>
          variable !== selectedY &&
          variable !== groupingVariable
      )
    );
  };

  const handleXClearAll = () => {
    setSelectedXList([]);
  };

  const handleXToggle = (variable: string) => {
    setSelectedXList(current =>
      current.includes(variable)
        ? current.filter(v => v !== variable)
        : [...current, variable]
    );

    if (groupingVariable === variable) {
      setGroupingVariable(null);
    }
  };

  const handleGroupingChange = (
    variable: string | null
  ) => {
    if (
      variable === selectedY ||
      selectedXList.includes(variable ?? '')
    ) {
      return;
    }

    setGroupingVariable(variable);
  };

  return (
    <main className="min-h-screen bg-gray-950 text-white">
      <div className="mx-auto max-w-[1600px] px-6 py-8">

        {/* Header */}
        <header className="mb-8">
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-sm font-medium tracking-[0.25em] text-indigo-400 uppercase">
                PVCJS
              </p>

              <h1 className="mt-2 text-3xl md:text-4xl font-bold">
                Validation Structure Analysis
              </h1>

              <p className="mt-2 max-w-3xl text-gray-400">
                Reveal hidden multivariable structure in ADC and
                high-speed IO validation data.
              </p>
            </div>

            {uploadStatus === 'ready' && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="shrink-0 rounded-lg border border-gray-700 bg-gray-800 px-4 py-2 text-sm text-gray-200 transition hover:border-indigo-500 hover:bg-gray-700"
              >
                Load another dataset
              </button>
            )}
          </div>
        </header>

        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv"
          onChange={handleFileInput}
          style={{ display: 'none' }}
        />

        {/* Upload state */}
        {uploadStatus !== 'ready' && (
          <section className="mb-8">
            <div
              onDragEnter={event => {
                event.preventDefault();
                event.stopPropagation();
                setIsDragging(true);
              }}
             onDragOver={event => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={event => {
                event.preventDefault();
                setIsDragging(false);
              }}
              onDrop={handleDrop}
              onClick={() => {
                fileInputRef.current?.click();
              }}
              className={[
                'mx-auto max-w-4xl cursor-pointer rounded-2xl border-2 border-dashed p-12 text-center transition-all duration-300',
                isDragging
                  ? 'border-green-400 bg-green-900/20 shadow-lg shadow-green-500/20'
                  : 'border-gray-600 bg-gray-800/50 hover:border-indigo-400 hover:bg-gray-800',
              ].join(' ')}
            >
              <div className="flex flex-col items-center gap-4">

                <svg
                  className={`h-16 w-16 ${
                    isDragging
                      ? 'text-green-400'
                      : 'text-gray-400'
                  }`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M7 16a4 4 0 01-.88-7.903A5 5 0 0115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
                  />
                </svg>

                <p className="text-2xl md:text-3xl font-bold">
                  Drag & drop your CSV file
                </p>

                <p className="text-lg text-gray-400">
                  or click to browse
                </p>

                <p className="text-sm italic text-gray-500">
                  Instant structural analysis of validation data
                </p>
              </div>
            </div>

            {uploadStatus === 'loading' && (
              <p className="mt-4 text-center text-sm text-indigo-400">
                Reading dataset…
              </p>
            )}

            {uploadStatus === 'error' && (
              <div className="mx-auto mt-4 max-w-4xl rounded-lg border border-red-500/30 bg-red-900/20 p-4 text-sm text-red-300">
                {errorMessage}
              </div>
            )}
          </section>
        )}

        {/* Dataset status */}
        {uploadStatus === 'ready' && (
          <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-gray-800 bg-gray-900 px-4 py-3 text-sm">
            <div>
              <span className="text-gray-500">Dataset:</span>{' '}
              <span className="font-medium text-white">
                {fileName}
              </span>
            </div>

            <div>
              <span className="text-gray-500">Rows:</span>{' '}
              <span className="text-indigo-400 font-medium">
                {data.length.toLocaleString()}
              </span>
            </div>

            <div>
              <span className="text-gray-500">Variables:</span>{' '}
              <span className="text-indigo-400 font-medium">
                {allVariables.length}
              </span>
            </div>

            <div>
              <span className="text-gray-500">Numeric:</span>{' '}
              <span className="text-green-400 font-medium">
                {numericVariables.length}
              </span>
            </div>
          </div>
        )}

        {/* Analysis */}
        {uploadStatus === 'ready' && data.length > 0 && (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">

            <aside>
              <VariableSelectorPanel
                allVariables={allVariables}
                selectedY={selectedY}
                selectedXList={selectedXList}
                groupingVariable={groupingVariable}
                onYChange={handleYChange}
                onXToggle={handleXToggle}
                onGroupingChange={handleGroupingChange}
                onXSelectAll={handleXSelectAll}
                onXClearAll={handleXClearAll}
              />
            </aside>

            <section className="min-w-0 space-y-6">

              {statistics && (
                <StructureFeedback
                  statistics={statistics}
                />
              )}

              <section className="rounded-xl border border-gray-800 bg-gray-900 p-5">
                <h2 className="mb-1 text-lg font-semibold">
                  Distribution Analysis
                </h2>

                <p className="mb-4 text-sm text-gray-500">
                  {selectedY} across the selected predictors
                </p>

                {selectedXList.length > 0 ? (
                  statistics && (
                    <LiveVariabilityChart
                      data={data}
                      yVariable={selectedY}
                      xVariables={selectedXList}
                      statistics={statistics}
                      legendVariable={
                        groupingVariable ?? undefined
                      }
                    />
                  )
                ) : (
                  <div className="py-12 text-center text-sm text-gray-500">
                    Select at least one predictor variable.
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-gray-800 bg-gray-900 p-5">
                <h2 className="mb-1 text-lg font-semibold">
                  Predictor Relationships
                </h2>

                <p className="mb-4 text-sm text-gray-500">
                  Relationship between {selectedY} and each predictor
                </p>

                <LiveScatterMatrix
                  data={data}
                  yVariable={selectedY}
                  xVariables={selectedXList}
                />
              </section>

              <section className="rounded-xl border border-gray-800 bg-gray-900 p-5">
                <h2 className="mb-1 text-lg font-semibold">
                  Correlation Matrix
                </h2>

                <p className="mb-4 text-sm text-gray-500">
                  Pearson correlations between selected variables
                </p>

                <CorrelationHeatmap
                  correlations={correlations}
                  variables={[selectedY, ...selectedXList]}
                />
              </section>

            </section>
          </div>
        )}

        {/* Empty initial state */}
        {uploadStatus === 'idle' && (
          <div className="mt-10 text-center text-sm text-gray-600">
            Upload a validation dataset to begin analysis.
          </div>
        )}

      </div>
    </main>
  );
}