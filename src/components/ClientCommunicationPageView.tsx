import React, { useState } from 'react';
import { ArrowRight, MessageSquareText, Sparkles } from 'lucide-react';
import { PROJECT_TYPE_LABELS, type AnalysisState } from '../engine/core';
import { OfficialReplyComposer, type ReplyFocusSeed } from './OfficialReplyComposer';
import { Button, Card, EmptyState, PageHeader, Toast } from './ui';

interface ClientCommunicationPageViewProps {
  analysis: AnalysisState | null;
  projectTitle: string;
  defaultPersonName?: string;
  focusSeed?: ReplyFocusSeed | null;
  onGoToAnalyse: () => void;
  onLoadSample?: () => void;
}

export const ClientCommunicationPageView: React.FC<ClientCommunicationPageViewProps> = ({
  analysis,
  projectTitle,
  defaultPersonName,
  focusSeed,
  onGoToAnalyse,
  onLoadSample,
}) => {
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatusNotice(`${label} copied to clipboard.`);
    } catch {
      setStatusNotice(`Unable to copy ${label}; use Download .txt instead.`);
    }
    setTimeout(() => setStatusNotice(null), 2600);
  };

  const handleDownloadText = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusNotice(`Downloaded ${filename}.`);
    setTimeout(() => setStatusNotice(null), 2600);
  };

  if (!analysis) {
    return (
      <div className="space-y-6">
        <PageHeader
          icon={MessageSquareText}
          title="Client Messages"
          subtitle="Draft evidence-grounded clarification emails, scope change notices, and WhatsApp or portal messages."
        />

        <EmptyState
          icon={MessageSquareText}
          title="No active project loaded for Client Messages"
          description="Create a project brief or open a saved project to generate evidence-grounded clarification emails, scope change notifications, and WhatsApp or message drafts."
          action={
            <Button variant="primary" size="md" trailingIcon={ArrowRight} onClick={onGoToAnalyse}>
              Create Project Brief
            </Button>
          }
          secondaryAction={
            onLoadSample ? (
              <Button variant="outline" size="md" leadingIcon={Sparkles} onClick={onLoadSample}>
                Try sample request
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={MessageSquareText}
        title="Client Messages"
        subtitle="Compose evidence-grounded emails, portal messages, and WhatsApp follow-ups directly from verified quotes and scope decisions."
        meta={[
          projectTitle || 'Untitled Project',
          PROJECT_TYPE_LABELS[analysis.projectType],
        ]}
        actions={
          statusNotice ? (
            <Toast
              tone="info"
              message={statusNotice}
              onDismiss={() => setStatusNotice(null)}
            />
          ) : undefined
        }
      />

      <Card>
        <OfficialReplyComposer
          analysis={analysis}
          projectTitle={projectTitle}
          defaultPersonName={defaultPersonName}
          focusSeed={focusSeed}
          onCopyText={handleCopyText}
          onDownloadText={handleDownloadText}
        />
      </Card>
    </div>
  );
};
