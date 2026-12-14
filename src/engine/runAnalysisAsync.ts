import { runLocalAnalysisPipeline } from './core';
import type { AnalysisWorkerRequest, AnalysisWorkerResponse } from './analysisWorker';
import type {
  AnalysisLanguage,
  AnalysisState,
  ProjectType,
  SupportedUiLanguage,
} from './types';

export const ANALYSIS_TIMEOUT_MS = 5000;
export const ANALYSIS_TIMEOUT_MESSAGE =
  'Analysis reached the 5-second time limit and was stopped so the page stays responsive. Please split very long requests into smaller parts and try again.';

export interface LocalAnalysisParams {
  originalText: string;
  projectType: ProjectType;
  sourceLanguage: AnalysisLanguage;
  outputLanguage: SupportedUiLanguage;
  manualLanguageOverride?: boolean;
  previousState?: Partial<AnalysisState>;
}

export interface RunLocalAnalysisAsyncOptions {
  timeoutMs?: number;
  forceYieldFallback?: boolean;
  pipelineRunner?: (params: LocalAnalysisParams) => AnalysisState;
}

let workerRequestSeq = 1;

function cloneablePreviousState(
  prev?: Partial<AnalysisState>
): Partial<AnalysisState> | undefined {
  if (!prev) return undefined;
  return {
    requirements: prev.requirements,
    questions: prev.questions,
    naDecisions: prev.naDecisions,
    clarityHistory: prev.clarityHistory,
    changeLog: prev.changeLog,
    scopeVersions: prev.scopeVersions,
    changeRequests: prev.changeRequests,
    activeApprovedVersion: prev.activeApprovedVersion,
    conversationThread: prev.conversationThread,
    manualBriefOverrides: prev.manualBriefOverrides,
    deliverableChecks: prev.deliverableChecks,
  };
}

function runYieldedFallback(
  params: LocalAnalysisParams,
  timeoutMs: number,
  runner: (p: LocalAnalysisParams) => AnalysisState
): Promise<AnalysisState> {
  return new Promise<AnalysisState>((resolve, reject) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(ANALYSIS_TIMEOUT_MESSAGE));
    }, timeoutMs);

    // Yield via setTimeout(0) so "Analysing..." paints before execution
    setTimeout(() => {
      if (settled) return;
      const startedAt = Date.now();
      try {
        const result = runner(params);
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        if (Date.now() - startedAt > timeoutMs) {
          reject(new Error(ANALYSIS_TIMEOUT_MESSAGE));
          return;
        }
        resolve(result);
      } catch (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        reject(err instanceof Error ? err : new Error('Local analysis failed.'));
      }
    }, 0);
  });
}

/**
 * Executes local deterministic analysis off the main thread in a Web Worker when available
 * (with setTimeout yielding fallback), enforcing a strict 5-second timeout so the UI never freezes.
 */
export function runLocalAnalysisAsync(
  params: LocalAnalysisParams,
  options: RunLocalAnalysisAsyncOptions = {}
): Promise<AnalysisState> {
  const timeoutMs = options.timeoutMs ?? ANALYSIS_TIMEOUT_MS;
  const runner = options.pipelineRunner ?? runLocalAnalysisPipeline;
  const safeParams: LocalAnalysisParams = {
    ...params,
    previousState: cloneablePreviousState(params.previousState),
  };

  if (options.forceYieldFallback || options.pipelineRunner || typeof Worker === 'undefined') {
    return runYieldedFallback(safeParams, timeoutMs, runner);
  }

  return new Promise<AnalysisState>((resolve, reject) => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./analysisWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      runYieldedFallback(safeParams, timeoutMs, runner).then(resolve, reject);
      return;
    }

    const requestId = workerRequestSeq++;
    let settled = false;

    const cleanup = () => {
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
        worker = null;
      }
    };

    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(ANALYSIS_TIMEOUT_MESSAGE));
    }, timeoutMs);

    worker.onmessage = (event: MessageEvent<AnalysisWorkerResponse>) => {
      if (settled || event.data?.requestId !== requestId) return;
      settled = true;
      clearTimeout(timeoutId);
      cleanup();
      if (event.data.ok && event.data.result) {
        resolve(event.data.result);
      } else {
        reject(new Error(event.data.error || 'Local analysis failed.'));
      }
    };

    worker.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      cleanup();
      // Fall back to yielded main-thread execution if Web Worker cannot load
      runYieldedFallback(safeParams, timeoutMs, runner).then(resolve, reject);
    };

    const payload: AnalysisWorkerRequest = {
      requestId,
      ...safeParams,
    };
    worker.postMessage(payload);
  });
}
