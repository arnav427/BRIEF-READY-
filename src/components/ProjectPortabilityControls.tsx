import React, { useRef, useState } from 'react';
import { AlertCircle, Download, FileCheck2, Upload } from 'lucide-react';
import {
  exportProjectToPortableJson,
  inspectPortableProjectJson,
  MAX_PORTABLE_PROJECT_BYTES,
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type PortableImportPreview,
  type PortableProjectData,
  type ProjectStatus,
  type SavedProject,
} from '../engine/core';
import { Button, Modal } from './ui';

export function downloadPortableProjectFile(
  source:
    | SavedProject
    | {
        title: string;
        status?: ProjectStatus;
        analysis: AnalysisState;
      }
): void {
  const payload = exportProjectToPortableJson(source);
  const slug = payload.project.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `briefready-project-${slug || 'export'}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface ProjectImportModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmImport: (project: PortableProjectData) => Promise<void> | void;
}

export const ProjectImportModal: React.FC<ProjectImportModalProps> = ({
  open,
  onClose,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PortableImportPreview | null>(null);
  const [sanitized, setSanitized] = useState<PortableProjectData | null>(null);
  const [importing, setImporting] = useState(false);

  const resetState = () => {
    setError(null);
    setPreview(null);
    setSanitized(null);
    setImporting(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    if (importing) return;
    resetState();
    onClose();
  };

  const handleFileSelected = async (file: File | null) => {
    setError(null);
    setPreview(null);
    setSanitized(null);
    if (!file) return;

    if (file.size > MAX_PORTABLE_PROJECT_BYTES) {
      setError(
        `Project file exceeds the 2 MB import limit (${(file.size / (1024 * 1024)).toFixed(2)} MB).`
      );
      return;
    }

    try {
      const text = await file.text();
      const result = inspectPortableProjectJson(text);
      if (result.ok === false) {
        setError(result.error);
        return;
      }
      setPreview(result.preview);
      setSanitized(result.sanitized);
    } catch {
      setError('Could not read the selected file.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Import a BriefReady project"
      maxWidthClass="max-w-lg"
      footer={
        <>
          <Button variant="outline" onClick={handleClose} disabled={importing}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!sanitized || importing}
            onClick={async () => {
              if (!sanitized) return;
              setImporting(true);
              try {
                await onConfirmImport(sanitized);
                resetState();
                onClose();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Import failed.');
                setImporting(false);
              }
            }}
          >
            {importing ? 'Importing...' : 'Confirm import'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
          Select an exported BriefReady project JSON file (max 2 MB). Sensitive account IDs and
          client review tokens are automatically stripped before loading into your workspace.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            aria-label="Choose BriefReady project JSON file"
            onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
            className="hidden"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            leadingIcon={Upload}
            onClick={() => fileInputRef.current?.click()}
          >
            Choose JSON file
          </Button>
          {preview && (
            <span className="text-xs text-[#065F46] dark:text-emerald-300 font-medium inline-flex items-center gap-1">
              <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Validated {preview.title}</span>
            </span>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {preview && (
          <div
            data-testid="portable-import-preview"
            className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#071A33]/75 border border-[#E2E8F0] dark:border-[#1E3A5F] space-y-2.5 text-xs"
          >
            <div className="font-bold text-[#071A33] dark:text-white text-sm">
              {preview.title}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#475569] dark:text-slate-300 tabular-nums">
              <span>Type: {PROJECT_TYPE_LABELS[preview.projectType]}</span>
              <span>Requirements: {preview.requirementsCount}</span>
              <span>Questions: {preview.questionsCount}</span>
              <span>Scope Versions: {preview.scopeVersionsCount}</span>
              <span>Change Requests: {preview.changeRequestsCount}</span>
              <span>Conversation Messages: {preview.conversationMessagesCount}</span>
              <span>
                Clarity: {preview.clarityScore !== null ? `${preview.clarityScore}%` : 'N/A'}
              </span>
            </div>
            <p className="text-[11px] text-[#475569] dark:text-slate-300 italic line-clamp-3 border-l-2 border-[#2563EB]/40 pl-2.5">
              {preview.originalTextPreview}
              {preview.originalTextPreview.length >= 180 ? '...' : ''}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
};

interface PortabilityButtonsRowProps {
  canDownloadCurrent: boolean;
  onDownloadCurrent: () => void;
  onOpenImport: () => void;
}

export const PortabilityButtonsRow: React.FC<PortabilityButtonsRowProps> = ({
  canDownloadCurrent,
  onDownloadCurrent,
  onOpenImport,
}) => (
  <div className="flex flex-wrap items-center gap-2">
    {canDownloadCurrent && (
      <Button type="button" variant="outline" size="xs" leadingIcon={Download} onClick={onDownloadCurrent}>
        Download my project
      </Button>
    )}
    <Button type="button" variant="outline" size="xs" leadingIcon={Upload} onClick={onOpenImport}>
      Import a project
    </Button>
  </div>
);
