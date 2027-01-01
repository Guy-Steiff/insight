/**
 * useAnalysisSession
 *
 * Persists the diagnostic analysis state to sessionStorage so it survives:
 *   - Tab switching within the modal (diagnostic ↔ review)
 *   - Closing and reopening the modal within the same browser session
 *
 * It does NOT persist across full page refreshes (sessionStorage is tab-local)
 * and is explicitly cleared when the user clicks "Upload Different File".
 *
 * Large data arrays are stored as JSON. If the serialised size exceeds 4 MB
 * we silently drop the raw rows (headers + insight result still persist).
 */

import type { InsightResult } from './insightEngine';
import type { DataPoint } from '../components/pvcjs/dataEngine';
import type { UploadMeta } from './uploadFile';

const SESSION_KEY = 'pvc_analysis_session';

export interface AnalysisSession {
  fileName: string;
  variables: string[];
  selectedY: string;
  selectedXList: string[];
  legendVariable: string;
  uploadMeta: Omit<UploadMeta, 'type'> | null;
  insightResult: InsightResult | null;
  data: DataPoint[];
}

function tryWrite(value: string): boolean {
  try {
    sessionStorage.setItem(SESSION_KEY, value);
    return true;
  } catch {
    return false;
  }
}

export function saveAnalysisSession(session: AnalysisSession): void {
  try {
    const json = JSON.stringify(session);
    if (!tryWrite(json)) {
      // Storage genuinely full — retry without raw rows, keep insight + metadata
      const slim: AnalysisSession = { ...session, data: [] };
      tryWrite(JSON.stringify(slim));
    }
  } catch {
    // Serialisation error — fail silently
  }
}

export function loadAnalysisSession(): AnalysisSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AnalysisSession;
  } catch {
    return null;
  }
}

export function clearAnalysisSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}
