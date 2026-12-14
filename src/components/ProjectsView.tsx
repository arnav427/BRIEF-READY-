import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Download,
  Edit2,
  FileEdit,
  FileText,
  FolderKanban,
  FolderOpen,
  Megaphone,
  Monitor,
  Palette,
  Plus,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  PROJECT_TYPE_LABELS,
  type PortableProjectData,
  type ProjectStatus,
  type ProjectType,
  type SavedProject,
} from '../engine/core';
import type { Dictionary } from '../i18n';
import { BrandMark } from './BrandMark';
import {
  downloadPortableProjectFile,
  ProjectImportModal,
} from './ProjectPortabilityControls';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  ClarityRing,
  EmptyState,
  IconButton,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from './ui';

interface ProjectsViewProps {
  dict: Dictionary;
  isSignedIn: boolean;
  loading: boolean;
  projects: SavedProject[];
  onSignInClick: () => void;
  onStartNewAnalysis: () => void;
  onReopenProject: (project: SavedProject) => void;
  onRenameOrStatus: (projectId: string, title: string, status: ProjectStatus) => Promise<void>;
  onDuplicateProject: (project: SavedProject) => Promise<void>;
  onDeleteProject: (project: SavedProject) => Promise<void>;
  onImportProject?: (project: PortableProjectData) => Promise<void> | void;
}

const STATUS_LABELS: Record<ProjectStatus, string> = {
  draft: 'Draft',
  awaiting_clarification: 'Awaiting Clarification',
  ready_for_review: 'Ready for Review',
  scope_confirmed: 'Scope Confirmed',
  archived: 'Archived',
};

const STATUS_META: Record<
  ProjectStatus,
  { tone: BadgeTone; icon: React.ComponentType<{ className?: string }> }
> = {
  draft: { tone: 'neutral', icon: FileEdit },
  awaiting_clarification: { tone: 'warning', icon: Clock },
  ready_for_review: { tone: 'info', icon: Sparkles },
  scope_confirmed: { tone: 'success', icon: CheckCircle2 },
  archived: { tone: 'neutral', icon: Archive },
};

function getProjectTypeIcon(type: ProjectType): {
  icon: React.ComponentType<{ className?: string }>;
  containerClass: string;
} {
  switch (type) {
    case 'website':
      return { icon: Monitor, containerClass: 'bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#60A5FA]' };
    case 'mobile_app':
      return { icon: Smartphone, containerClass: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300' };
    case 'digital_marketing':
      return { icon: Megaphone, containerClass: 'bg-fuchsia-50 dark:bg-fuchsia-950/60 text-fuchsia-600 dark:text-fuchsia-300' };
    case 'design_branding':
    case 'video_content':
      return { icon: Palette, containerClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-300' };
    case 'software':
      return { icon: Code2, containerClass: 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300' };
    default:
      return { icon: FileText, containerClass: 'bg-slate-100 dark:bg-[#13325C] text-[#475569] dark:text-slate-300' };
  }
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  dict,
  isSignedIn,
  loading,
  projects,
  onSignInClick,
  onStartNewAnalysis,
  onReopenProject,
  onRenameOrStatus,
  onDuplicateProject,
  onDeleteProject,
  onImportProject,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'clarity'>('updated');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<SavedProject | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects
      .filter((p) => {
        if (statusFilter !== 'all' && p.status !== statusFilter) return false;
        if (
          q &&
          !p.title.toLowerCase().includes(q) &&
          !p.originalText.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'clarity') {
          return (b.clarityScore ?? -1) - (a.clarityScore ?? -1);
        }
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [projects, searchQuery, statusFilter, sortBy]);

  const realStats = useMemo(() => {
    if (projects.length === 0) return null;
    const withScore = projects.filter((p) => typeof p.clarityScore === 'number');
    const avgClarity =
      withScore.length > 0
        ? Math.round(
            withScore.reduce((sum, p) => sum + (p.clarityScore ?? 0), 0) / withScore.length
          )
        : null;
    const openBlockers = projects.reduce(
      (sum, p) =>
        sum + p.questions.filter((q) => q.status === 'open' && q.priority === 'blocker').length,
      0
    );
    const confirmedCount = projects.filter((p) => p.status === 'scope_confirmed').length;
    return { total: projects.length, avgClarity, openBlockers, confirmedCount };
  }, [projects]);

  if (!isSignedIn) {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <Card className="text-center space-y-4 p-8 sm:p-10">
          <BrandMark className="w-11 h-11 mx-auto" />
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#10243A] dark:text-white">
              {dict.projects.heading}
            </h1>
            <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed max-w-md mx-auto">
              {dict.projects.signInPrompt}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button variant="primary" size="md" onClick={onSignInClick}>
              {dict.nav.signIn}
            </Button>
            <Button variant="outline" size="md" onClick={onStartNewAnalysis}>
              Continue temporary workspace
            </Button>
            {onImportProject && (
              <Button
                variant="outline"
                size="md"
                leadingIcon={Upload}
                onClick={() => setImportModalOpen(true)}
              >
                Import a project
              </Button>
            )}
          </div>
        </Card>
        {onImportProject && (
          <ProjectImportModal
            open={importModalOpen}
            onClose={() => setImportModalOpen(false)}
            onConfirmImport={onImportProject}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FolderKanban}
        title={dict.projects.heading}
        subtitle="Explicitly saved projects stored privately under your authenticated account."
        meta={
          projects.length > 0
            ? [`${projects.length} saved project${projects.length === 1 ? '' : 's'}`]
            : undefined
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onImportProject && (
              <Button
                variant="outline"
                leadingIcon={Upload}
                onClick={() => setImportModalOpen(true)}
              >
                Import a project
              </Button>
            )}
            <Button
              variant="primary"
              leadingIcon={Plus}
              onClick={onStartNewAnalysis}
            >
              Create Project Brief
            </Button>
          </div>
        }
      />

      {realStats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <StatCard
            label="Saved Projects"
            value={realStats.total}
            icon={FolderKanban}
            tone="default"
          />
          <StatCard
            label="Average Clarity"
            value={realStats.avgClarity !== null ? `${realStats.avgClarity}%` : '—'}
            icon={Sparkles}
            tone="brand"
          />
          <StatCard
            label="Open Blockers"
            value={realStats.openBlockers}
            icon={AlertTriangle}
            tone={realStats.openBlockers > 0 ? 'danger' : 'success'}
          />
          <StatCard
            label="Scope Confirmed"
            value={realStats.confirmedCount}
            icon={CheckCircle2}
            tone="success"
          />
        </div>
      )}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title={dict.projects.emptyTitle}
          description={dict.projects.emptyBody}
          action={
            <Button variant="primary" size="md" leadingIcon={Plus} onClick={onStartNewAnalysis}>
              {dict.projects.emptyCta}
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-[#475569] dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={dict.projects.searchPlaceholder}
                className="pl-9 bg-white dark:bg-[#0B2545]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | ProjectStatus)}
                className="w-auto bg-white dark:bg-[#0B2545]"
              >
                <option value="all">All statuses</option>
                {(Object.keys(STATUS_LABELS) as ProjectStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {STATUS_LABELS[st]}
                  </option>
                ))}
              </Select>

              <Select
                aria-label="Sort projects"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'updated' | 'clarity')}
                className="w-auto bg-white dark:bg-[#0B2545]"
              >
                <option value="updated">Sort: Last updated</option>
                <option value="clarity">Sort: Clarity score</option>
              </Select>
            </div>
          </div>

          <Card padded={false} className="overflow-hidden">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#475569] dark:text-slate-400">
                No saved projects match your search or filter.
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F]">
                {filtered.map((project) => {
                  const statusMeta = STATUS_META[project.status];
                  const StatusIcon = statusMeta.icon;
                  const typeVisual = getProjectTypeIcon(project.projectType);
                  const TypeIcon = typeVisual.icon;
                  const blockersCount = project.questions.filter(
                    (q) => q.status === 'open' && q.priority === 'blocker'
                  ).length;

                  return (
                    <div
                      key={project.id}
                      className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]/45 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${typeVisual.containerClass}`}
                        >
                          <TypeIcon className="w-4 h-4" aria-hidden="true" />
                        </span>

                        <div className="space-y-1.5 min-w-0 flex-1">
                          {renamingId === project.id ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <Input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                maxLength={160}
                                className="max-w-sm py-1.5"
                              />
                              <Button
                                variant="primary"
                                size="xs"
                                onClick={async () => {
                                  if (renameDraft.trim()) {
                                    setBusyId(project.id);
                                    try {
                                      await onRenameOrStatus(
                                        project.id,
                                        renameDraft.trim(),
                                        project.status
                                      );
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }
                                  setRenamingId(null);
                                }}
                              >
                                Save
                              </Button>
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => setRenamingId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onReopenProject(project)}
                                className="text-sm font-bold text-[#10213D] dark:text-white hover:text-[#2563EB] dark:hover:text-[#60A5FA] text-left truncate max-w-full cursor-pointer"
                              >
                                {project.title}
                              </button>
                              <Badge tone={statusMeta.tone} icon={StatusIcon}>
                                {STATUS_LABELS[project.status]}
                              </Badge>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#475569] dark:text-slate-300 tabular-nums">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F1F5F9] dark:bg-[#13325C] text-[11px] font-medium text-[#475569] dark:text-slate-200">
                              {PROJECT_TYPE_LABELS[project.projectType]}
                            </span>
                            <span>
                              {blockersCount} blocker{blockersCount === 1 ? '' : 's'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>Updated {new Date(project.updatedAt).toLocaleDateString()}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <ClarityRing score={project.clarityScore} size={40} strokeWidth={3.5} />

                        <Button
                          variant="outline"
                          size="xs"
                          leadingIcon={FolderOpen}
                          onClick={() => onReopenProject(project)}
                          className="text-[#2563EB] dark:text-[#60A5FA] border-[#CBD5E1] dark:border-[#1E3A5F] hover:bg-[#EFF6FF] dark:hover:bg-[#13325C]"
                        >
                          Open
                        </Button>

                        <IconButton
                          label="Rename project"
                          icon={Edit2}
                          disabled={busyId === project.id}
                          onClick={() => {
                            setRenamingId(project.id);
                            setRenameDraft(project.title);
                          }}
                        />

                        <IconButton
                          label="Download project JSON"
                          icon={Download}
                          disabled={busyId === project.id}
                          onClick={() => downloadPortableProjectFile(project)}
                        />

                        <IconButton
                          label="Duplicate project"
                          icon={Copy}
                          disabled={busyId === project.id}
                          onClick={async () => {
                            setBusyId(project.id);
                            try {
                              await onDuplicateProject(project);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        />

                        <IconButton
                          label={
                            project.status === 'archived'
                              ? 'Restore from archive'
                              : 'Archive project'
                          }
                          icon={Archive}
                          disabled={busyId === project.id}
                          onClick={async () => {
                            setBusyId(project.id);
                            try {
                              await onRenameOrStatus(
                                project.id,
                                project.title,
                                project.status === 'archived' ? 'draft' : 'archived'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        />

                        <IconButton
                          label="Delete project permanently"
                          icon={Trash2}
                          disabled={busyId === project.id}
                          onClick={() => setConfirmDelete(project)}
                          className="hover:text-rose-600 dark:hover:text-rose-400"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}

      <Modal
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        title={confirmDelete ? `Delete “${confirmDelete.title}”?` : 'Delete project'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (!confirmDelete) return;
                const target = confirmDelete;
                setConfirmDelete(null);
                setBusyId(target.id);
                try {
                  await onDeleteProject(target);
                } finally {
                  setBusyId(null);
                }
              }}
            >
              Delete permanently
            </Button>
          </>
        }
      >
        <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
          This permanently removes the saved project, original client text, requirements,
          questions, and audit history from Cloud Firestore. This action cannot be undone.
        </p>
      </Modal>

      {onImportProject && (
        <ProjectImportModal
          open={importModalOpen}
          onClose={() => setImportModalOpen(false)}
          onConfirmImport={onImportProject}
        />
      )}
    </div>
  );
};
