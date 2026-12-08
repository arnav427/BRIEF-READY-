import type {
  AnalysisLanguage,
  AnalysisState,
  ProjectType,
  SupportedUiLanguage,
} from './types';

export type CloudSyncStatus = 'idle' | 'saved' | 'unsaved' | 'saving' | 'error';

export interface CloudSyncInfo {
  status: CloudSyncStatus;
  label: string;
  detail: string;
}

/**
 * Produces a deterministic fingerprint of all persisted project fields and active
 * editor inputs so local edits immediately mark a saved project as having unsaved changes.
 */
export function buildProjectSyncFingerprint(params: {
  rawText: string;
  projectType: ProjectType;
  sourceLanguage: AnalysisLanguage;
  outputLanguage: SupportedUiLanguage;
  analysis: AnalysisState | null;
}): string {
  const { rawText, projectType, sourceLanguage, outputLanguage, analysis } = params;
  return JSON.stringify({
    rawText,
    projectType,
    sourceLanguage,
    outputLanguage,
    analysis: analysis
      ? {
          originalText: analysis.originalText,
          projectType: analysis.projectType,
          sourceLanguage: analysis.sourceLanguage,
          outputLanguage: analysis.outputLanguage,
          requirements: analysis.requirements,
          questions: analysis.questions,
          contradictions: analysis.contradictions,
          naDecisions: [...analysis.naDecisions].sort(),
          manualBriefOverrides: analysis.manualBriefOverrides,
          deliverableChecks: analysis.deliverableChecks,
          scopeChanges: analysis.scopeChanges ?? [],
          approvalSnapshots: analysis.approvalSnapshots ?? [],
          reviewRequests: analysis.reviewRequests ?? [],
          aiUsed: analysis.aiUsed,
        }
      : null,
  });
}

export function resolveCloudSyncInfo(params: {
  activeProjectId: string | null;
  activeProjectVersion: number;
  rawText: string;
  analysis: AnalysisState | null;
  currentFingerprint: string;
  lastSyncedFingerprint: string | null;
  savingProject: boolean;
  saveError: string | null;
}): CloudSyncInfo {
  const {
    activeProjectId,
    activeProjectVersion,
    rawText,
    analysis,
    currentFingerprint,
    lastSyncedFingerprint,
    savingProject,
    saveError,
  } = params;

  if (savingProject) {
    return {
      status: 'saving',
      label: 'Saving to cloud...',
      detail: 'Synchronizing your project changes with Cloud Firestore.',
    };
  }

  if (saveError) {
    return {
      status: 'error',
      label: 'Unsaved changes',
      detail: saveError,
    };
  }

  if (!analysis && !activeProjectId) {
    if (rawText.trim().length > 0) {
      return {
        status: 'unsaved',
        label: 'Unsaved changes',
        detail: 'Draft message in browser memory only — analyse and save to sync to Cloud Firestore.',
      };
    }
    return {
      status: 'idle',
      label: '',
      detail: '',
    };
  }

  if (analysis && !activeProjectId) {
    return {
      status: 'unsaved',
      label: 'Unsaved changes',
      detail: 'Temporary browser analysis — click to save to Cloud Firestore.',
    };
  }

  if (activeProjectId && lastSyncedFingerprint && currentFingerprint === lastSyncedFingerprint) {
    return {
      status: 'saved',
      label: 'Saved to cloud',
      detail: `All changes synced with Cloud Firestore (v${activeProjectVersion}).`,
    };
  }

  return {
    status: 'unsaved',
    label: 'Unsaved changes',
    detail: 'You have local changes not yet saved to Cloud Firestore — click to save update.',
  };
}
