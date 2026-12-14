'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  DEFAULT_COLUMN_PRESETS,
  normalizeMetricColumns,
  resolveDatePreset,
  type AdsEntityLevel,
  type AdsPlatform,
  type ComparisonMode,
  type DatePresetKey,
  type FilterCondition,
} from '@/lib/cloud/ads-metric-catalog';
import type { BusinessContext } from '@/lib/cloud/business-report';

export interface SelectedEntitySummary {
  provider: string;
  entityLevel: string;
  entityId: string;
  name: string;
  spend?: number | null;
  c3?: number | null;
  collected_revenue?: number | null;
}

export interface GlobalAnalysisState {
  currentPage: string;
  activeReport: string;
  datePreset: DatePresetKey;
  dateRange: { from: string; to: string };
  compareMode: ComparisonMode;
  platforms: AdsPlatform[];
  accountIds: string[];
  entityLevel: AdsEntityLevel;
  product: string;
  market: string;
  marketer: string;
  sale: string;
  timePerspective: string;
  selectedColumns: string[];
  selectedEntities: SelectedEntitySummary[];
  activeFilters: FilterCondition[];
  dataReadinessLabel?: string | null;
  attributionMappingRate?: number | null;
  businessReport?: BusinessContext;
}

export interface UiPatchPayload {
  datePreset?: DatePresetKey;
  dateRange?: { from: string; to: string };
  platforms?: AdsPlatform[];
  entityLevel?: AdsEntityLevel;
  product?: string;
  market?: string;
  marketer?: string;
  sale?: string;
  timePerspective?: string;
  selectedColumns?: string[];
  activeFilters?: FilterCondition[];
  activeReport?: string;
  selectedEntities?: SelectedEntitySummary[];
}

interface GlobalAnalysisContextValue {
  state: GlobalAnalysisState;
  updateState: (patch: Partial<GlobalAnalysisState>) => void;
  applyUiPatch: (patch: UiPatchPayload, label?: string) => void;
  undoLastPatch: () => void;
  canUndo: boolean;
  lastPatchLabel: string | null;
  copilotOpen: boolean;
  setCopilotOpen: (open: boolean) => void;
  pendingPrompt: string | null;
  consumePendingPrompt: () => string | null;
  askCopilot: (prompt: string, contextPatch?: Partial<GlobalAnalysisState>) => void;
}

const DEFAULT_RANGE = resolveDatePreset('30d');

const INITIAL_STATE: GlobalAnalysisState = {
  currentPage: '/dashboard/marcom',
  activeReport: 'overview',
  datePreset: '30d',
  dateRange: DEFAULT_RANGE,
  compareMode: 'none',
  platforms: ['meta', 'tiktok'],
  accountIds: [],
  entityLevel: 'campaign',
  product: 'all',
  market: 'all',
  marketer: 'all',
  sale: 'all',
  timePerspective: 'contact_date',
  selectedColumns: DEFAULT_COLUMN_PRESETS.find((preset) => preset.id === 'business_funnel')!.columns,
  selectedEntities: [],
  activeFilters: [],
  dataReadinessLabel: null,
  attributionMappingRate: null,
};

const STORAGE_KEY = 'marcom_v7_analysis_context';

const GlobalAnalysisContext = createContext<GlobalAnalysisContextValue>({
  state: INITIAL_STATE,
  updateState: () => {},
  applyUiPatch: () => {},
  undoLastPatch: () => {},
  canUndo: false,
  lastPatchLabel: null,
  copilotOpen: false,
  setCopilotOpen: () => {},
  pendingPrompt: null,
  consumePendingPrompt: () => null,
  askCopilot: () => {},
});

export function GlobalAnalysisProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = useState<GlobalAnalysisState>(INITIAL_STATE);
  const [history, setHistory] = useState<GlobalAnalysisState[]>([]);
  const [lastPatchLabel, setLastPatchLabel] = useState<string | null>(null);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  // Hydrate compatible filter context from sessionStorage on mount
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GlobalAnalysisState>;
        setState((prev) => ({
          ...prev,
          datePreset: parsed.datePreset ?? prev.datePreset,
          dateRange: parsed.dateRange?.from && parsed.dateRange?.to ? parsed.dateRange : prev.dateRange,
          platforms: Array.isArray(parsed.platforms) && parsed.platforms.length ? parsed.platforms : prev.platforms,
          product: parsed.product ?? prev.product,
          market: parsed.market ?? prev.market,
          marketer: parsed.marketer ?? prev.marketer,
          sale: parsed.sale ?? prev.sale,
          timePerspective: parsed.timePerspective ?? prev.timePerspective,
          entityLevel: parsed.entityLevel ?? prev.entityLevel,
          businessReport: parsed.businessReport ?? prev.businessReport,
        }));
      }
    } catch {
      // ignore
    }
  }, []);

  // Track current route automatically
  useEffect(() => {
    if (!pathname) return;
    const reportMap: Record<string, string> = {
      '/dashboard/marcom': 'overview',
      '/dashboard/marcom/reports/marketing': 'marketing',
      '/dashboard/marcom/reports/sale': 'sale',
      '/dashboard/marcom/reports/cohort': 'cohort',
      '/dashboard/marcom/reports/revenue': 'revenue',
      '/dashboard/marcom/reports/saved': 'saved_reports',
      '/dashboard/marcom/reports': 'saved_reports',
      '/dashboard/marcom/bi': 'marketing',
      '/dashboard/marcom/explorer': 'ads_explorer',
      '/dashboard/marcom/creatives': 'creatives',
      '/dashboard/marcom/optimization': 'optimization_center',
      '/dashboard/marcom/sources': 'data_sources',
      '/dashboard/marcom/sync': 'data_sync',
      '/dashboard/connections': 'connections',
      '/dashboard/marcom/settings': 'settings',
    };
    setState((prev) => ({
      ...prev,
      currentPage: pathname,
      activeReport: reportMap[pathname] ?? prev.activeReport,
    }));
  }, [pathname]);

  // Persist compatible context across navigation
  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          datePreset: state.datePreset,
          dateRange: state.dateRange,
          platforms: state.platforms,
          product: state.product,
          market: state.market,
          marketer: state.marketer,
          sale: state.sale,
          timePerspective: state.timePerspective,
          entityLevel: state.entityLevel,
          businessReport: state.businessReport,
        }),
      );
    } catch {
      // ignore
    }
  }, [
    state.datePreset,
    state.dateRange,
    state.platforms,
    state.product,
    state.market,
    state.marketer,
    state.sale,
    state.timePerspective,
    state.entityLevel,
    state.businessReport,
  ]);

  // Global keyboard shortcut Ctrl+K / Cmd+K to toggle Copilot
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCopilotOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const updateState = useCallback((patch: Partial<GlobalAnalysisState>) => {
    setState((prev) => ({
      ...prev,
      ...patch,
      selectedColumns: patch.selectedColumns ? normalizeMetricColumns(patch.selectedColumns) : prev.selectedColumns,
    }));
  }, []);

  const applyUiPatch = useCallback((patch: UiPatchPayload, label?: string) => {
    setState((prev) => {
      setHistory((h) => [...h.slice(-9), prev]);
      const nextRange =
        patch.dateRange?.from && patch.dateRange?.to
          ? patch.dateRange
          : patch.datePreset && patch.datePreset !== 'custom'
            ? resolveDatePreset(patch.datePreset)
            : prev.dateRange;
      return {
        ...prev,
        ...patch,
        dateRange: nextRange,
        selectedColumns: patch.selectedColumns ? normalizeMetricColumns(patch.selectedColumns) : prev.selectedColumns,
      };
    });
    setLastPatchLabel(label ?? 'Thay đổi bộ lọc từ Copilot');
  }, []);

  const undoLastPatch = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1]!;
      setState(previous);
      setLastPatchLabel(null);
      return h.slice(0, -1);
    });
  }, []);

  const askCopilot = useCallback((prompt: string, contextPatch?: Partial<GlobalAnalysisState>) => {
    if (contextPatch) {
      setState((prev) => ({
        ...prev,
        ...contextPatch,
        selectedColumns: contextPatch.selectedColumns ? normalizeMetricColumns(contextPatch.selectedColumns) : prev.selectedColumns,
      }));
    }
    setPendingPrompt(prompt);
    setCopilotOpen(true);
  }, []);

  const consumePendingPrompt = useCallback(() => {
    const current = pendingPrompt;
    setPendingPrompt(null);
    return current;
  }, [pendingPrompt]);

  return (
    <GlobalAnalysisContext.Provider
      value={{
        state,
        updateState,
        applyUiPatch,
        undoLastPatch,
        canUndo: history.length > 0,
        lastPatchLabel,
        copilotOpen,
        setCopilotOpen,
        pendingPrompt,
        consumePendingPrompt,
        askCopilot,
      }}
    >
      {children}
    </GlobalAnalysisContext.Provider>
  );
}

export function useGlobalAnalysis(): GlobalAnalysisContextValue {
  return useContext(GlobalAnalysisContext);
}
