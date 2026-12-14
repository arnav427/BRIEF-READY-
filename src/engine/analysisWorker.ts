import { runLocalAnalysisPipeline } from './core';
import type {
  AnalysisLanguage,
  AnalysisState,
  ProjectType,
  SupportedUiLanguage,
} from './types';

export interface AnalysisWorkerRequest {
  requestId: number;
  originalText: string;
  projectType: ProjectType;
  sourceLanguage: AnalysisLanguage;
  outputLanguage: SupportedUiLanguage;
  manualLanguageOverride?: boolean;
  previousState?: Partial<AnalysisState>;
}

export interface AnalysisWorkerResponse {
  requestId: number;
  ok: boolean;
  result?: AnalysisState;
  error?: string;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<AnalysisWorkerRequest>) => void) | null;
  postMessage: (message: AnalysisWorkerResponse) => void;
};

workerScope.onmessage = (event: MessageEvent<AnalysisWorkerRequest>) => {
  const { requestId, ...params } = event.data;
  try {
    const result = runLocalAnalysisPipeline(params);
    workerScope.postMessage({ requestId, ok: true, result });
  } catch (err) {
    workerScope.postMessage({
      requestId,
      ok: false,
      error: err instanceof Error ? err.message : 'Local analysis failed.',
    });
  }
};
