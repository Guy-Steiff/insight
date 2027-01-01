# Insight Engine

**Insight**, or **Insight Engine**, is a browser-based application for
exploring measurement distributions across hierarchical groups and finding
correlations in multivariate datasets. Its variability chart is inspired by
[PyVarChart](https://github.com/Guy-Steiff/pyvarchart), but it is a separate
Next.js application, not the Python package or a complete port of its API.

## Contents

- [Features](#features)
- [Installation](#installation)
- [Deploying on Render](#deploying-on-render)
- [Quick start](#quick-start)
- [Command-line plotting](#command-line-plotting)
- [Pages](#pages)
- [Chart guide](#chart-guide)
- [Example workflows](#example-workflows)
- [Insight analysis](#insight-analysis)
- [Data formats and limitations](#data-formats-and-limitations)
- [Troubleshooting](#troubleshooting)
- [Data handling](#data-handling)
- [Code reference](#code-reference)
- [Project structure](#project-structure)
- [License](#license)

## Features

- Hierarchical distribution chart with selectable and draggable X variables.
- Individual measurements, optional horizontal jitter, boxplots, and hover
  details.
- Legend coloring with four palettes, optional reversal, and numeric
  quantization.
- Value filters, numeric dense-variable bucketing, and adjustable axis-label
  font sizes.
- Automatic target selection, Pearson correlation rankings, conditional-effect
  detection, and a suggested X hierarchy.
- A plotting CLI with SVG and PNG output, plus chart SVG, PNG, and CSV downloads.
- Separate CSV exploration and generated-data demo pages with scatter plots,
  a correlation heatmap, and structure feedback.
- Local CSV and XLSX parsing in the browser.

Possible uses include comparing measurements across chips and test conditions,
examining results across experiment groups, and exploring production batches.
The results are exploratory and do not establish causation.

## Installation

Requires Node.js 20.9 or later and npm. From this project's directory:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The development server is
the debug version and does not show donation controls. To run a production
build, which includes the donation controls:

```bash
npm run build
npm start
```

## Deploying on Render

The included `render.yaml` configures a Render static site. After pushing the
repository, create a **Blueprint** in Render and connect it to the repository.
Render installs dependencies, builds the static site with Node.js 24, and
publishes `out/`; no application server or environment secrets are required.

Alternatively, create a **Static Site** with build command
`npm ci --include=dev && npm run build` and publish directory `out`. Set
`INSIGHT_STATIC_EXPORT=1`, `SKIP_INSTALL_DEPS=true`, and
`NODE_VERSION=24.24.0` in its environment. To serve the `/license`, `/demo`,
and `/pvcjs` pages from their extensionless URLs, add the rewrites in `render.yaml`.

To generate the static site locally on macOS or Linux:

```bash
INSIGHT_STATIC_EXPORT=1 npm run build
```

Serve `out/` with a static HTTP server to preview it; `npm start` is for the
normal non-export build. File parsing, analysis, and charting run in each
visitor's browser. The Node.js CLI stays in the repository and is not included
in the published site.

The `.gitignore` excludes local CSV and Excel datasets, default chart exports,
credentials, dependencies, and generated files. Use `git add -f` only for
datasets you have deliberately reviewed and intend to publish; ignored files
that are already tracked are not automatically removed from Git.

## Quick start

Save this example as `measurements.csv`:

```csv
chip,channel,temperature,measurement
A,I,25,10.2
A,I,85,11.4
A,Q,25,9.8
A,Q,85,11.0
B,I,25,10.7
B,I,85,12.1
B,Q,25,10.1
B,Q,85,11.7
```

1. Open `/`, then drag in the file or click the upload area.
2. Set **Target Variable (Y)** to `measurement`.
3. Under **Breakdown Variables (X)**, select `chip` and `channel`. If the
   suggested hierarchy is empty, choose these manually.
4. Drag `chip` above `channel` to group by chip first, then channel. Select
   `temperature` as the legend to color the measurements.
5. Toggle **Boxplots** or **jitter**, hover over a point for details, and
   right-click an X variable to filter its values.

Use **Exit analysis** to hide the analysis while keeping it in memory, and
**Reopen analysis** to return to it. Uploading a different file replaces it.

The sample is deliberately small: categorical subgroups with fewer than eight
rows are not evaluated for conditional effects.

## Command-line plotting

The CLI uses the same grouping and drawing logic as the interactive chart. It
plots a supplied CSV or XLSX file without running insight analysis or filtering
by group. Prepare any desired subset before invoking it.

```bash
node insight_cli.mjs -i measurements.csv \
  -p y=measurement \
  -p 'x=["chip","channel"]' \
  -p legend=temperature \
  -p color=viridis measurements.svg
```

The optional last argument is the output filename. Its `.svg` or `.png`
extension selects the format; a filename without an extension gets `.svg`.
If omitted, the output is `output.svg`. Existing files are not overwritten
unless `-y` is supplied. Parent output directories must already exist. The
older `-o` and `-figure chart=...` options remain supported. Run
`node insight_cli.mjs --help` for the complete argument list.

For the reference RF dataset, using its actual column names:

```bash
node insight_cli.mjs \
  -i /Users/gsm/Databases/pyvarchart_test_data/rf_3_units_typical_reduced.csv \
  -p 'y=NF (dB)' \
  -p 'x=["Pin (dBm)","TX0_PGA_GAIN","Freq","TRX & SX","Standard & Band","Offset (MHz)"]' \
  -p legend=Temp -p color=blue-green-red \
  -p 'title=RF noise figure distribution' rf-distribution.png
```

| Parameter passed with `-p` | Meaning | Default |
| --- | --- | --- |
| `y` | Measurement column | Required |
| `x` | Ordered X columns, outermost first; JSON array or comma-separated names | Required |
| `legend` | Column used to color points | None |
| `color` | `blue-green-red`, `cool-warm`, `viridis`, or `plasma` | `blue-green-red` |
| `jitter`, `boxplots`, `quantize`, `reverse` | `true`/`false` or `1`/`0` | On, on, on, off, respectively |
| `dense` | X columns to bucket; JSON array or comma-separated names | Detected from cardinality |
| `fontSizes` | JSON array of label sizes, one per X level, from 7 to 28 | Chart default |
| `width`, `height` | Image dimensions in pixels, each from 300 to 10000 | 968 × 580 |
| `title` | Optional chart title | None |

Use JSON arrays when a column name contains a comma. The CLI accepts these
Python-style aliases for corresponding chart settings: `str_yaxis_var_name`,
`lst_xaxis_var_names`, `str_legend`, `str_color_theme`, `int_jitter_points`,
`int_boxplots`, `int_reverse_color_scheme`, `int_continuous_scale`, and
`str_title`. `blue_to_green_to_red` is accepted as a color alias. Other Python
parameters, including group-mean overlays, custom marker themes, and
per-category ordering, are not implemented; unknown parameters produce an
error rather than being ignored.

**Download CSV** above the main chart writes the currently plotted rows,
ordered by chart grouping, with the selected X, Y, and legend columns
deduplicated. It retains raw values, including for bucketed numeric axes; it
does not aggregate observations. Active GUI filters and the chart's valid-Y
filter are reflected in the file. **Download SVG** exports vector graphics;
**Download PNG** exports the visible chart as a raster image. Both retain its
palette, boxes, jitter, and label sizing.

Expand **CLI command for this chart** to plot the original uploaded file with
the current chart settings. Browsers expose only the uploaded filename, not
its full path. Update the `-i` path in the command if the file is not in the
project directory. The CLI does not apply GUI value filters, so it may plot
more rows than the chart. Font rendering and random jitter may also vary
between browser and CLI.

## Pages

| Route | Data | Views |
| --- | --- | --- |
| `/` | CSV or XLSX upload, up to 20 MiB | Chart, insights, report, and optional donation links in production |
| `/pvcjs` | CSV upload | Distribution chart, scatter plots, Pearson heatmap, and structure feedback |
| `/demo` | Generated sample data | Distribution chart, scatter plots, Pearson heatmap, and structure feedback |
| `/license` | — | MIT license |

On `/`, **Re-evaluate hierarchy** reruns Insight Engine for the selected Y.
Automatic reordering on Y changes is enabled initially and can be turned off.
Re-evaluation replaces the current X selection with the suggested order.

## Chart guide

### Hierarchical X-axis

The target Y is the measurement plotted vertically. Each selected X variable
adds a grouping level: the first is outermost and the last is innermost. For
example, `[chip, channel]` groups the measurements by chip, then by channel
within each chip. Reordering the variables changes the nesting, not the data.

For a larger measurement dataset, a hierarchy could be arranged as:

```text
Y: nf_db
X: pin_dbm → tx0_pga_gain → freq → trx_and_sx → standard_and_band → offset_mhz
   outermost                                                        innermost
```

The chart reads from the data points down through the innermost labels to the
outermost labels. For example, the following is a **schematic**, not an exact
rendering of a particular dataset:

```text
nf_db
  │
12├  ●  ●     ●  ●     ●  ●
  │  ●  ●  ●  ●  ●  ●  ●  ●
10├  ●  ●  ●  ●  ●  ●  ●  ●
  └──┬──┬──┬──┬──┬──┬──┬──┬───
     1  9 19 29  1  9 19 29     ← offset_mhz (innermost)
     4G_FDD_Band01 4G_FDD_Band05  ← standard_and_band
          TX0_STX0                ← trx_and_sx
           1950.0                 ← freq
             4                    ← tx0_pga_gain
            -12                   ← pin_dbm (outermost)
```

Each column collects the measurements for one complete combination of X
values. Multiple dots in a column are individual observations in that group.
The innermost labels sit closest to the chart; broader groups span the columns
above them. Long labels may rotate automatically when there is insufficient
space.

Use the X list to add or remove variables, and drag the selected variables to
change their order. Right-click a variable in the X list to choose which values
to include. Value filters affect the plotted data, but the insight rankings and
re-evaluated hierarchy use the original dataset, not the filtered rows.

High-cardinality variables are marked `~dense` and omitted from the automatic
hierarchy suggestion. The threshold is more than
`max(30, floor(0.05 * row count))` distinct values. They can still be selected
manually; when possible, the chart groups dense numeric values into ranges to
limit the number of columns.
Category values are sorted automatically; there is no UI for setting a custom
per-value sort order. The bucket count is a heuristic, not a strict limit on
the total number of chart columns.

**Select Top 3 Variables** adds the first three available variables in dataset
order; it does not select the three highest-ranked insights. **Add all** and
**Add none** select or clear all X variables.

### Legend and colors

Choose a **Legend (colour by)** variable to assign colors independently of the
X hierarchy. The main page offers `blue-green-red`, `cool-warm`, `viridis`, and
`plasma`, each implemented as a three-stop gradient. **reverse** swaps its
direction.

With **quantize** enabled, an all-numeric legend uses up to seven
quantile-derived anchor values, and points receive the color of the nearest
anchor. Duplicate anchors are removed. Turning it off uses distinct values;
non-numeric legends use distinct values as well.

### Points, boxes, and labels

Points represent individual measurements; jitter spreads overlapping points
horizontally. Boxplots display Q1, median, and Q3, with whiskers extending to
the minimum and maximum. Both options are enabled initially on `/` and can be
toggled. Hover over a point for its Y value and grouping path. Use the scroll
wheel over an X-axis label row to adjust that level's font size.

Unlike the Python library, this UI does not provide Matplotlib's full colormap
catalog, custom marker themes, custom category ordering, or controls for cell,
group, and grand-mean overlays.

### Main-page controls

| Control | Effect | Initial setting |
| --- | --- | --- |
| Target Variable (Y) | Measurement shown on the vertical axis | Automatically detected |
| Breakdown Variables (X) | Hierarchical grouping; drag selected items to reorder | Suggested hierarchy, or empty |
| Boxplots | Show or hide the boxes and whiskers | On |
| jitter | Spread overlapping points horizontally | On |
| Legend (colour by) | Color points using the selected variable | Last suggested X, if any |
| quantize | Group numeric legend values around representative anchors | On |
| reverse | Reverse the selected color gradient | Off |
| Re-evaluate hierarchy | Recompute insights and replace the X order for the selected Y | Manual action |
| Auto-reorder X hierarchy when Y changes | Re-evaluate when a new target is selected | On |

These are main-page controls; the CSV exploration and demo pages have their
own, simpler selection panels.

## Example workflows

### Compare production groups

For columns `line`, `shift`, `operator`, and `yield_percent`, choose
`yield_percent` as Y, select `line` followed by `shift` as X, and use
`operator` as the legend. The chart then shows yield distributions by shift
within each line, colored by operator. Turn on boxplots to compare medians and
spread; right-click `shift` to isolate the shifts of interest.

### Explore test conditions

For a dataset with `chip`, `channel`, `temperature`, `frequency`, and
`measurement`, choose `measurement` as Y and select `chip`, `channel`, and
`frequency` as X. Color by `temperature`. If `frequency` has many distinct
numeric values and is marked dense, its values may be grouped into ranges
when selected. Try moving it earlier or later in the hierarchy to compare how
the data is grouped.

### Investigate a conditional relationship

Open the insight rankings and look for the **conditional** badge, then use
**Show Report** to read the narrative. Compare the indicated condition with
the overall relationship and the plotted distribution. A conditional flag
means the subgroup's absolute Pearson correlation is stronger by the configured
amount; it is not itself a test that two correlations differ significantly.
The chart's value filters help inspect a condition visually but do not rerun
the rankings on the filtered data.

### Examine individual predictors

Use `/pvcjs` for a CSV dataset or `/demo` for generated data. Select Y and
predictors to view the distribution chart alongside a scatter plot for each
predictor and a correlation heatmap. The scatter plots and statistics are
intended for numeric inputs; the feedback is heuristic and should not be
interpreted as a validated multivariable model.

## Insight analysis

The main workflow detects numerical columns from the nonempty values in the
first 20 rows. Other columns with at most 30 distinct values are treated as
categorical. The target is selected using a combination of unique-value rank
and column position; it can be changed in the UI.

For each numerical predictor, the engine computes Pearson's r, R² (`r × r`),
and a two-tailed p-value over all data and eligible categorical subgroups.
Subgroups must contain at least eight rows; the engine considers individual
categorical values and combinations of the first two categorical columns.
It retains results with |r| at least 0.10, a conditional flag, or p < 0.05.
A subgroup is flagged conditional when its |r| exceeds the global |r| by at
least 0.20.

The displayed ranking uses the largest retained |r| for each predictor,
regardless of subgroup size. The suggested hierarchy is a heuristic based on that
ranking and the categorical conditions of the strongest qualifying predictor;
numerical predictors need |r| of at least 0.30 to be considered, and dense
variables are excluded from the suggested axes. Consequently, a strong
correlation in a small subgroup can dominate a more consistent relationship.

The engine does not calculate Spearman or partial correlations, bootstrap
stability, multiple-testing corrections, or an optimized hierarchy based on
incremental R² and variance compression. Its p-values are individual
correlation tests, not validation of a discovered hierarchy. Missing or
non-numeric values can also affect the computed correlations; clean and
inspect input data before interpreting results.

| Displayed result | Interpretation |
| --- | --- |
| Pearson r | Linear association from -1 to +1; the sign indicates direction. |
| R² | The square of r for the reported predictor and group, not a multivariable score. |
| Conditional | The absolute subgroup correlation exceeds the global absolute correlation by at least 0.20. |
| Strongest condition | The retained group with the highest absolute correlation for that predictor. |
| Suggested hierarchy | A starting point for the X-axis, not proof of factor importance or causation. |

Strength labels use |r|: **strong** at 0.7 or above, **moderate** at 0.4,
**weak** at 0.2, and **very weak** below 0.2. The bar is based on |r|, not R².
The report's "strongest condition" is the highest-correlation group; it is not
necessarily the group that caused the conditional badge.

The `/pvcjs` and `/demo` structure feedback is a separate, simplified
regression-based heuristic. Its feedback is not a formal interaction or
variance-compression analysis.

## Data formats and limitations

- The main page accepts CSV and XLSX; the file input also accepts `.xls`, but
  the ExcelJS XLSX reader is used for both, so legacy XLS files are not
  guaranteed to work. Only the first worksheet is read.
- CSV files need a header and at least one data row. Quoted commas and escaped
  quotes are supported; multiline fields are not. Extra values are retained
  in `Extra_N` columns, but parser warnings are not currently displayed.
- Use unique, nonempty column names. CSV blank headers receive `Unnamed_N`
  names, but duplicate names can overwrite earlier values in a row.
- Numeric CSV and XLSX cells are converted only when the entire value is
  numeric; labels such as `4G_FDD_Band01` remain text. The chart excludes rows
  with missing or non-numeric Y values; insight calculations operate on the
  original rows and do not use that same filter.
- Filename tokens can generate extra columns. For example,
  `freq_123p5mhz_temp_85c.csv` yields `freq_mhz = 123.5` and `temp_c = 85`.
  These values are assigned to every row and can overwrite data columns with
  the same names. Generic filename tokens are excluded from the main
  variable selector.
- `/pvcjs` has its own CSV parser and does not support XLSX or filename
  inference. Its scatter plots convert non-numeric values to zero, so use
  numerical variables when interpreting those plots.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| No chart appears after upload | Select a numerical Y and at least one X. The suggested X list can be empty when no predictor qualifies. |
| No conditional result appears | Subgroups need at least eight rows, and their |r| must exceed the global |r| by at least 0.20. A small or weak dataset may not meet these criteria. |
| Changing Y resets my X selection | Disable **Auto-reorder X hierarchy when Y changes** before choosing Y, or reorder the X variables again afterward. |
| The chart is crowded | Reduce the number of X variables, filter values, or manually select a dense numeric variable so it can be grouped into ranges. |
| Rankings do not change after filtering | Value filters apply to the chart; insight analysis uses the original dataset. |
| An Excel file fails to load | Check that it is an XLSX workbook with a header and data in the first sheet. Legacy `.xls` is not guaranteed to work. |
| A column has unexpected values | Check for duplicate headers and filename-derived columns with matching names. |

## Data handling

Parsing, analysis, and chart rendering run in the browser; this application
does not upload datasets to a server. The main workflow stores analysis state,
including data rows when storage permits, in tab-local `sessionStorage`.
If storage is full it attempts to retain metadata and results without rows,
which cannot restore the chart by itself. **Upload Different File** clears the
saved session. Node.js is needed to build the app and run the CLI, but not to
serve the exported static site.

## Code reference

These are internal TypeScript modules, not a published Python-style API:

| Module | Key exports | Purpose |
| --- | --- | --- |
| `app/lib/fileParser.ts` | `parseFile`, `parseCSV`, `parseXLSX`, `inferColumnsFromFileName` | Parse browser files and infer filename columns |
| `app/lib/insightEngine.ts` | `runInsightEngine`, `autoDetectYVariable` | Compute insights and suggest an axis order |
| `app/lib/variabilityChart.ts` | `buildChartColumns`, `drawVariabilityChart` | Shared chart grouping and canvas rendering for the GUI and CLI |
| `app/components/pvcjs/dataEngine.ts` | `computeStatistics`, `computeCorrelations`, `generateSampleDataset` | Calculate chart statistics and create demo data |
| `app/components/pvcjs/LiveVariabilityChart.tsx` | `LiveVariabilityChart` (default), `ColorScheme` | Render the hierarchical canvas chart |

`runInsightEngine(rows, headers, yVar?)` returns the chosen target, retained
correlation rows, per-variable summaries, suggested `pvcOrder`, dense
variables, and a narrative report. If the optional target is not detected as
numeric, the engine falls back to automatic target selection.

`LiveVariabilityChart` takes `data`, `yVariable`, `xVariables`, and `statistics`,
with optional legend, palette, jitter, boxplot, dense-variable, and
quantization props. See its props interface for the current defaults.

## Project structure

```text
.
├── app/
│   ├── page.tsx                    # Main upload workflow
│   ├── layout.tsx                  # Root layout and metadata
│   ├── globals.css                 # Global styles
│   ├── demo/page.tsx               # Generated-data demo
│   ├── license/page.tsx            # MIT license page
│   ├── pvcjs/page.tsx              # Legacy CSV-only exploration page
│   ├── components/
│   │   ├── InstantDiagnosticUpload.tsx
│   │   ├── DonationLinks.tsx       # Release-only donation controls
│   │   ├── PVCJSLiveEngine.tsx
│   │   └── pvcjs/
│   │       ├── CorrelationHeatmap.tsx
│   │       ├── LiveScatterMatrix.tsx
│   │       ├── LiveVariabilityChart.tsx
│   │       ├── StructureFeedback.tsx
│   │       ├── VariableSelectorPanel.tsx
│   │       └── dataEngine.ts       # Chart statistics and sample data
│   └── lib/
│       ├── fileParser.ts           # CSV/XLSX parsing and filename inference
│       ├── insightEngine.ts        # Correlations and hierarchy suggestion
│       ├── variabilityChart.ts     # Shared chart layout and drawing
│       ├── svgcanvas.d.ts          # Browser SVG canvas types
│       ├── uploadFile.ts           # Local file metadata and object URL
│       └── useAnalysisSession.ts   # Session storage helpers
├── tests/
│   ├── build-modes.test.mjs        # Development and production mode checks
│   ├── chart-cli-command.test.mjs  # Chart controls and command tests
│   └── insight-cli.test.mjs        # CLI plotting regression tests
├── .gitignore
├── LICENSE                         # MIT license
├── insight_cli.mjs                 # Plotting command-line entry point
├── public/                         # Donation icons
├── next.config.ts
├── package.json
├── package-lock.json
├── postcss.config.mjs
├── render.yaml                     # Render static site configuration
├── tailwind.config.js
└── tsconfig.json
```

The tree omits generated files, dependencies, IDE settings, and local backup
copies. `next.config.ts` currently allows production builds to proceed despite
TypeScript errors.

## License

Copyright (c) 2027 Guy Steiff. Distributed under the [MIT License](LICENSE).
