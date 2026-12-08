import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  CloudOff,
  CloudUpload,
  FileCheck2,
  FilePlus2,
  FileSearch,
  FolderKanban,
  GitCompare,
  Globe,
  HelpCircle,
  History,
  Home,
  Keyboard,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type CloudSyncInfo,
  type SavedProject,
  type SupportedUiLanguage,
  type UserProfile,
} from '../engine';
import { isMacPlatform } from '../hooks/useGlobalHotkeys';
import { UI_LANGUAGE_OPTIONS, type Dictionary } from '../i18n';
import { BRAND_TAGLINE, BrandLockup, BrandMark, UserAvatar } from './BrandMark';

export type WorkspacePageId =
  | 'overview'
  | 'analyse'
  | 'projects'
  | 'briefs'
  | 'radar'
  | 'scope_drift'
  | 'communication'
  | 'timeline'
  | 'traceability'
  | 'approvals'
  | 'privacy';

export type PrivacyAnchorSection = 'profile' | 'account' | 'security' | 'language';

export interface RealNotificationItem {
  id: string;
  title: string;
  detail: string;
  severity: 'warning' | 'danger' | 'info';
  targetPage: WorkspacePageId;
  targetRequirementId?: string;
}

interface AppShellProps {
  dict: Dictionary;
  activePage: WorkspacePageId;
  onNavigate: (page: WorkspacePageId, privacyAnchor?: PrivacyAnchorSection) => void;
  user: User | null;
  authReady: boolean;
  profile: UserProfile | null;
  avatarUrl: string | null;
  uiLanguage: SupportedUiLanguage;
  onUiLanguageChange: (lang: SupportedUiLanguage) => void;
  isDarkActive: boolean;
  onToggleTheme: () => void;
  projects: SavedProject[];
  activeAnalysis: AnalysisState | null;
  activeProjectTitle: string;
  onReopenProject: (project: SavedProject) => void;
  onJumpToRequirement: (reqId: string) => void;
  onOpenAuth: () => void;
  onSignOut: () => Promise<void>;
  onOpenHelpDocs: () => void;
  onOpenShortcuts?: () => void;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  searchFocusNonce?: number;
  escapeNonce?: number;
  goChordActive?: boolean;
  syncInfo?: CloudSyncInfo;
  onSyncStatusClick?: () => void;
  notifications: RealNotificationItem[];
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  dict,
  activePage,
  onNavigate,
  user,
  authReady,
  profile,
  avatarUrl,
  uiLanguage,
  onUiLanguageChange,
  isDarkActive,
  onToggleTheme,
  projects,
  activeAnalysis,
  activeProjectTitle,
  onReopenProject,
  onJumpToRequirement,
  onOpenAuth,
  onSignOut,
  onOpenHelpDocs,
  onOpenShortcuts,
  sidebarCollapsed,
  onToggleSidebar,
  searchFocusNonce,
  escapeNonce,
  goChordActive = false,
  syncInfo,
  onSyncStatusClick,
  notifications,
  children,
}) => {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = sidebarCollapsed ?? internalCollapsed;
  const setCollapsedState = (next: boolean) => {
    if (onToggleSidebar) {
      if (next !== collapsed) onToggleSidebar();
    } else {
      setInternalCollapsed(next);
    }
  };
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const isMac = isMacPlatform();

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const accountRef = useRef<HTMLDivElement | null>(null);

  const navSections: Array<{
    id: string;
    heading: string;
    items: Array<{
      id: WorkspacePageId;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      badge?: number;
    }>;
  }> = useMemo(() => {
    const blockerCount =
      activeAnalysis?.questions.filter((q) => q.status === 'open' && q.priority === 'blocker')
        .length ?? 0;
    const pendingDriftCount =
      activeAnalysis?.scopeChanges?.filter((c) => c.decision === 'pending_review').length ?? 0;
    const awaitingApprovalCount =
      activeAnalysis?.reviewRequests?.filter((r) => r.status === 'awaiting_client_review').length ??
      0;

    return [
      {
        id: 'general',
        heading: 'GENERAL',
        items: [
          { id: 'overview', label: 'Home', icon: Home },
          { id: 'analyse', label: 'Create Project Brief', icon: FilePlus2 },
          {
            id: 'projects',
            label: dict.nav.projects,
            icon: FolderKanban,
            badge: projects.length > 0 ? projects.length : undefined,
          },
          { id: 'briefs', label: 'My Briefs', icon: FileCheck2 },
        ],
      },
      {
        id: 'clarity',
        heading: 'PROJECT CLARITY',
        items: [
          {
            id: 'radar',
            label: 'Readiness Check',
            icon: ClipboardCheck,
            badge: blockerCount > 0 ? blockerCount : undefined,
          },
          {
            id: 'scope_drift',
            label: 'Scope Changes',
            icon: GitCompare,
            badge: pendingDriftCount > 0 ? pendingDriftCount : undefined,
          },
          { id: 'traceability', label: 'Evidence & Sources', icon: FileSearch },
        ],
      },
      {
        id: 'collaboration',
        heading: 'COLLABORATION',
        items: [
          { id: 'communication', label: 'Client Messages', icon: MessageSquareText },
          {
            id: 'approvals',
            label: 'Client Sign-off',
            icon: ShieldCheck,
            badge: awaitingApprovalCount > 0 ? awaitingApprovalCount : undefined,
          },
          { id: 'timeline', label: 'Project History', icon: History },
        ],
      },
      {
        id: 'preferences',
        heading: 'PREFERENCES',
        items: [{ id: 'privacy', label: dict.nav.privacy, icon: Settings }],
      },
    ];
  }, [dict.nav.projects, dict.nav.privacy, projects.length, activeAnalysis]);

  const navItems = useMemo(() => navSections.flatMap((section) => section.items), [navSections]);

  const currentNavMeta = navItems.find((n) => n.id === activePage) ?? navItems[0];

  // Respond to centralized global hotkey triggers (Cmd/Ctrl+K, /, Esc)
  useEffect(() => {
    if (!searchFocusNonce) return;
    setNotifOpen(false);
    setAccountOpen(false);
    setSearchFocused(true);
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, [searchFocusNonce]);

  useEffect(() => {
    if (!escapeNonce) return;
    setSearchFocused(false);
    setNotifOpen(false);
    setAccountOpen(false);
    setMobileDrawerOpen(false);
    if (document.activeElement === searchInputRef.current) {
      searchInputRef.current?.blur();
    }
  }, [escapeNonce]);

  // Outside click handler for dropdowns
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchBoxRef.current && !searchBoxRef.current.contains(target)) {
        setSearchFocused(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (accountRef.current && !accountRef.current.contains(target)) {
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  // Real search results across saved projects and active analysis items
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { projects: [] as SavedProject[], requirements: [] as NonNullable<AnalysisState['requirements']>, questions: [] as NonNullable<AnalysisState['questions']> };

    const matchingProjects = projects
      .filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.originalText.toLowerCase().includes(q) ||
          PROJECT_TYPE_LABELS[p.projectType].toLowerCase().includes(q)
      )
      .slice(0, 4);

    const matchingReqs = (activeAnalysis?.requirements ?? [])
      .filter(
        (r) =>
          !r.dismissed &&
          (r.description.toLowerCase().includes(q) || (r.quote ?? '').toLowerCase().includes(q))
      )
      .slice(0, 4);

    const matchingQs = (activeAnalysis?.questions ?? [])
      .filter((item) => item.status !== 'dismissed' && item.text.toLowerCase().includes(q))
      .slice(0, 3);

    return { projects: matchingProjects, requirements: matchingReqs, questions: matchingQs };
  }, [searchQuery, projects, activeAnalysis]);

  const hasSearchResults =
    searchResults.projects.length > 0 ||
    searchResults.requirements.length > 0 ||
    searchResults.questions.length > 0;

  const displayName = profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Guest Session';
  const displayEmail = user?.email || 'Temporary browser workspace';

  const handleSelectNav = (page: WorkspacePageId) => {
    onNavigate(page);
    setMobileDrawerOpen(false);
  };

  const renderSidebarNavList = (isCollapsed: boolean) => (
    <nav aria-label="Workspace navigation" className="flex-1 px-2.5 py-3 overflow-y-auto">
      {navSections.map((section, sectionIdx) => (
        <div key={section.id} className={sectionIdx > 0 ? (isCollapsed ? 'mt-2.5 pt-2.5 border-t border-[#16345C]/80' : 'mt-4') : ''}>
          {!isCollapsed && (
            <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-slate-400/75 select-none">
              {section.heading}
            </div>
          )}
          <div className="space-y-1">
            {section.items.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              return (
                <div key={item.id} className="relative group">
                  <button
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    title={isCollapsed ? item.label : undefined}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-all duration-150 ${
                      isCollapsed ? 'justify-center px-0 py-2.5' : 'justify-between'
                    } ${
                      isActive
                        ? 'bg-gradient-to-r from-[#2563EB]/30 to-[#06B6D4]/20 text-white border border-[#3B82F6]/45 shadow-[0_0_24px_-6px_rgba(59,130,246,0.55)]'
                        : 'text-slate-300/85 border border-transparent hover:text-white hover:bg-[#2563EB]/[0.14] hover:border-[#3B82F6]/25'
                    }`}
                  >
                    <span className={`flex items-center gap-3 min-w-0 ${isCollapsed ? 'justify-center' : ''}`}>
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                          isActive ? 'text-[#38BDF8]' : 'text-slate-400 group-hover:text-[#93C5FD]'
                        }`}
                      />
                      {!isCollapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                    </span>

                    {!isCollapsed && item.badge !== undefined && (
                      <span
                        className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md ${
                          item.id === 'radar'
                            ? 'bg-rose-500/20 text-rose-200'
                            : 'bg-white/10 text-slate-200'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>

                  {/* Hover Tooltip when collapsed on desktop */}
                  {isCollapsed && (
                    <div
                      role="tooltip"
                      className="pointer-events-none hidden lg:group-hover:flex items-center gap-2 absolute left-full top-1/2 -translate-y-1/2 ml-3 z-50 px-2.5 py-1.5 rounded-lg bg-[#071A33] text-white text-xs font-medium border border-[#3B82F6]/30 shadow-xl whitespace-nowrap"
                    >
                      <span>{item.label}</span>
                      {item.badge !== undefined && (
                        <span className="font-mono text-[11px] text-[#22D3EE] tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F8FD] dark:bg-[#071A33] text-[#10243A] dark:text-[#F1F5F9]">
      {/* Fixed Collapsible Left Sidebar (Desktop) */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 72 : 256 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="hidden lg:flex flex-col shrink-0 sticky top-0 h-screen bg-[#071A33] text-slate-100 border-r border-[#16345C] z-30 select-none"
      >
        {/* Brand Row */}
        <div
          className={`h-16 px-3.5 border-b border-[#16345C] flex items-center ${
            collapsed ? 'justify-center' : 'justify-between gap-2'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelectNav('overview')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            {collapsed ? (
              <BrandMark className="w-8 h-8 shrink-0" />
            ) : (
              <BrandLockup
                showTagline
                tone="dark"
                iconSizeClass="w-8 h-8"
                titleClassName="text-[15px] font-bold tracking-tight"
                taglineClassName="text-[10px] font-medium"
              />
            )}
          </button>

          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsedState(true)}
              aria-label="Collapse sidebar"
              title={`Collapse sidebar (${isMac ? '⌘B' : 'Ctrl+B'})`}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="px-2.5 pt-2.5 flex justify-center">
            <button
              type="button"
              onClick={() => setCollapsedState(false)}
              aria-label="Expand sidebar"
              title={`Expand sidebar (${isMac ? '⌘B' : 'Ctrl+B'})`}
              className="w-full py-2 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {renderSidebarNavList(collapsed)}

        {/* Sidebar Footer: Mode status (real, honest state) */}
        <div className="p-3 border-t border-[#16345C]">
          {collapsed ? (
            <div
              title={activeProjectTitle ? `Saved Project: ${activeProjectTitle}` : 'Temporary Browser Analysis'}
              className="flex justify-center py-1 text-[#22D3EE]"
            >
              <Lock className="w-4 h-4" />
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-[#0B2545]/90 border border-[#1E3A5F] space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#38BDF8]">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {activeProjectTitle ? 'Saved Project Mode' : 'Temporary Analysis'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {activeProjectTitle
                  ? `Active: ${activeProjectTitle}`
                  : 'Deterministic rules run locally in browser memory.'}
              </p>
            </div>
          )}
        </div>
      </motion.aside>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0 bg-[#071A33]/70 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-72 max-w-[85vw] h-full bg-[#071A33] text-white border-r border-[#16345C] flex flex-col z-10 shadow-2xl"
            >
              <div className="h-16 px-4 border-b border-[#16345C] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => handleSelectNav('overview')}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <BrandLockup
                    showTagline
                    tone="dark"
                    iconSizeClass="w-8 h-8"
                    titleClassName="text-base font-bold tracking-tight"
                    taglineClassName="text-[10.5px] font-medium"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close menu"
                  className="p-2 rounded-lg text-slate-300 hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderSidebarNavList(false)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Premium Top Header */}
        <header className="sticky top-0 z-20 h-16 bg-white/95 dark:bg-[#0B2545]/95 backdrop-blur-md border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
          <div className="h-full max-w-[1440px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-6">
            {/* Left: Mobile Menu + Brand (mobile) + Page Breadcrumb */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 rounded-lg text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]"
              >
                <Menu className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => handleSelectNav('overview')}
                className="lg:hidden flex items-center gap-2 shrink-0"
              >
                <BrandMark className="w-7 h-7" />
                <span className="text-sm font-bold text-[#071A33] dark:text-white whitespace-nowrap">
                  {dict.brand}
                </span>
              </button>

              <div className="hidden sm:flex items-center gap-2 text-xs min-w-0">
                <BrandMark className="w-5 h-5 hidden lg:inline-block" />
                <span className="font-bold text-[13px] text-[#9190b9] whitespace-nowrap">
                  {dict.brand}
                </span>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                  /
                </span>
                <span className="font-semibold text-[#10243A] dark:text-white truncate">
                  {currentNavMeta.label}
                </span>
                {activeProjectTitle &&
                  (activePage === 'analyse' ||
                    activePage === 'radar' ||
                    activePage === 'scope_drift' ||
                    activePage === 'communication' ||
                    activePage === 'timeline' ||
                    activePage === 'traceability' ||
                    activePage === 'approvals') && (
                    <>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        /
                      </span>
                      <span className="text-[#2563EB] dark:text-[#22D3EE] font-medium truncate max-w-[200px]">
                        {activeProjectTitle}
                      </span>
                    </>
                  )}
              </div>
            </div>

            {/* Center: Functional Global Search */}
            <div ref={searchBoxRef} className="relative flex-1 max-w-md hidden md:block">
              <Search
                className="w-4 h-4 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search projects, requirements, or questions... (/)"
                aria-label="Global workspace search"
                className="w-full pl-9 pr-14 py-2 text-xs rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/80 text-[#10243A] dark:text-slate-100 placeholder:text-[#64748B] dark:placeholder:text-slate-400 focus:bg-white dark:focus:bg-[#071A33] transition-colors"
              />
              <kbd className="hidden xl:inline-block absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono text-[#64748B] dark:text-slate-400 bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded">
                {isMac ? '⌘K' : 'Ctrl+K'}
              </kbd>

              {searchFocused && searchQuery.trim() && (
                <div className="absolute left-0 right-0 mt-2 rounded-xl bg-white dark:bg-[#0B2545] border border-slate-200 dark:border-[#1E3A5F] shadow-xl overflow-hidden z-40 max-h-96 overflow-y-auto">
                  {!hasSearchResults ? (
                    <div className="p-4 text-xs text-[#64748B] dark:text-slate-400 text-center">
                      No matching saved projects or analysed requirements for “{searchQuery}”.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1E3A5F]">
                      {searchResults.projects.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                            Saved Projects
                          </div>
                          {searchResults.projects.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                onReopenProject(p);
                                setSearchFocused(false);
                                setSearchQuery('');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#F4F7FC] dark:hover:bg-[#13325C] transition-colors flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-[#14243A] dark:text-white truncate">
                                  {p.title}
                                </div>
                                <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                                  {PROJECT_TYPE_LABELS[p.projectType]} ·{' '}
                                  {p.clarityScore !== null ? `${p.clarityScore}% clarity` : 'Unscored'}
                                </div>
                              </div>
                              <span className="text-[11px] font-medium text-[#2563EB] dark:text-[#22D3EE] shrink-0">
                                Open
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {searchResults.requirements.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                            Active Analysis Requirements
                          </div>
                          {searchResults.requirements.map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => {
                                onJumpToRequirement(r.id);
                                setSearchFocused(false);
                                setSearchQuery('');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#F4F7FC] dark:hover:bg-[#13325C] transition-colors"
                            >
                              <div className="text-xs font-medium text-[#14243A] dark:text-white truncate">
                                {r.description}
                              </div>
                              {r.quote && (
                                <div className="text-[11px] italic text-[#64748B] dark:text-slate-400 truncate">
                                  “{r.quote}”
                                </div>
                              )}
                            </button>
                          ))}
                        </div>
                      )}

                      {searchResults.questions.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                            Clarification Questions
                          </div>
                          {searchResults.questions.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                onNavigate('radar');
                                setSearchFocused(false);
                                setSearchQuery('');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#F4F7FC] dark:hover:bg-[#13325C] transition-colors"
                            >
                              <div className="text-xs font-medium text-[#14243A] dark:text-white truncate">
                                {item.text}
                              </div>
                              <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                                {item.priority} · {item.status}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right: Cloud Sync Status, Language, Shortcuts, Theme, Real Notifications (conditional), Profile Dropdown */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Cloud Synchronization Status Indicator */}
              {syncInfo && syncInfo.status !== 'idle' && (
                <button
                  type="button"
                  onClick={onSyncStatusClick}
                  disabled={syncInfo.status === 'saving'}
                  title={syncInfo.detail}
                  aria-live="polite"
                  aria-label={`${syncInfo.label}. ${syncInfo.detail}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                    syncInfo.status === 'saved'
                      ? 'border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300'
                      : syncInfo.status === 'saving'
                        ? 'border-[#2563EB]/30 bg-[#2563EB]/10 text-[#2563EB] dark:text-[#38BDF8] cursor-wait'
                        : syncInfo.status === 'error'
                          ? 'border-rose-200 dark:border-rose-800 bg-rose-50/85 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300 hover:bg-rose-100/80 dark:hover:bg-rose-900/40'
                          : 'border-amber-200/90 dark:border-amber-800/70 bg-amber-50/85 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-900/40'
                  }`}
                >
                  {syncInfo.status === 'saved' ? (
                    <Cloud className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : syncInfo.status === 'saving' ? (
                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                  ) : syncInfo.status === 'error' ? (
                    <CloudOff className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="hidden sm:inline">{syncInfo.label}</span>
                  <span className="sm:hidden">{syncInfo.status === 'saved' ? 'Saved' : 'Unsaved'}</span>
                </button>
              )}

              {/* Language Selector */}
              <div className="hidden sm:flex items-center px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33]/60">
                <Globe className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 mr-1.5" aria-hidden="true" />
                <label htmlFor="topbar-lang-select" className="sr-only">
                  Interface language
                </label>
                <select
                  id="topbar-lang-select"
                  value={uiLanguage}
                  onChange={(e) => onUiLanguageChange(e.target.value as SupportedUiLanguage)}
                  className="text-xs font-medium bg-transparent text-[#10243A] dark:text-slate-200 cursor-pointer focus:outline-none"
                >
                  {UI_LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code} className="bg-white dark:bg-[#0B2545]">
                      {opt.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDarkActive ? dict.header.lightMode : dict.header.darkMode}
                title={isDarkActive ? dict.header.lightMode : dict.header.darkMode}
                className="p-2 rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors shrink-0"
              >
                {isDarkActive ? <Sun className="w-4 h-4 text-[#22D3EE]" /> : <Moon className="w-4 h-4 text-[#2563EB]" />}
              </button>

              {/* Real Notifications Icon (ONLY rendered when real notifications exist) */}
              {notifications.length > 0 && (
                <div ref={notifRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen((v) => !v);
                      setAccountOpen(false);
                    }}
                    aria-label={`${notifications.length} active workspace alerts`}
                    className="relative p-2 rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors shrink-0"
                  >
                    <Bell className="w-4 h-4" />
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#2563EB] text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
                      {notifications.length}
                    </span>
                  </button>

                  {notifOpen && (
                    <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] shadow-xl overflow-hidden z-40">
                      <div className="px-4 py-2.5 border-b border-[#E2E8F0] dark:border-[#1E3A5F] flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#10243A] dark:text-white tabular-nums">
                          Active Alerts ({notifications.length})
                        </span>
                      </div>
                      <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] max-h-72 overflow-y-auto">
                        {notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              if (n.targetRequirementId) {
                                onJumpToRequirement(n.targetRequirementId);
                              } else {
                                onNavigate(n.targetPage);
                              }
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors space-y-0.5"
                          >
                            <div
                              className={`text-xs font-semibold ${
                                n.severity === 'danger'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : n.severity === 'warning'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-[#2563EB] dark:text-[#22D3EE]'
                              }`}
                            >
                              {n.title}
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-slate-300 leading-snug">
                              {n.detail}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Account Avatar & Dropdown */}
              {authReady && (
                <div ref={accountRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen((v) => !v);
                      setNotifOpen(false);
                    }}
                    aria-expanded={accountOpen}
                    aria-label="Account menu"
                    className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33]/70 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                  >
                    <UserAvatar
                      photoUrl={avatarUrl}
                      name={user ? displayName : 'Guest'}
                      email={user?.email}
                      size="xs"
                    />
                    <span className="hidden sm:inline text-xs font-medium text-[#10243A] dark:text-slate-100 max-w-[120px] truncate whitespace-nowrap">
                      {user ? displayName : dict.nav.signIn}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0" />
                  </button>

                  {accountOpen && (
                    <div className="absolute right-0 mt-2 w-64 rounded-xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] shadow-xl overflow-hidden z-40">
                      <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#1E3A5F] flex items-center gap-3">
                        <UserAvatar
                          photoUrl={avatarUrl}
                          name={user ? displayName : 'Guest'}
                          email={user?.email}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#10243A] dark:text-white truncate">
                            {user ? displayName : 'Temporary Workspace'}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
                            {displayEmail}
                          </div>
                        </div>
                      </div>

                      <div className="p-1.5 space-y-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setAccountOpen(false);
                            onNavigate('privacy', 'profile');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                        >
                          <UserIcon className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
                          <span>My Profile</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAccountOpen(false);
                            onNavigate('privacy', 'account');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                        >
                          <Settings className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
                          <span>Account Settings</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAccountOpen(false);
                            onNavigate('privacy', 'security');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                        >
                          <Shield className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
                          <span>Privacy &amp; Security</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAccountOpen(false);
                            onNavigate('privacy', 'language');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
                          <span>Language Preferences</span>
                        </button>
                        {onOpenShortcuts && (
                          <button
                            type="button"
                            onClick={() => {
                              setAccountOpen(false);
                              onOpenShortcuts();
                            }}
                            className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                          >
                            <span className="flex items-center gap-2.5">
                              <Keyboard className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
                              <span>Keyboard Shortcuts</span>
                            </span>
                            <kbd className="text-[10px] font-mono text-[#64748B] dark:text-slate-400">
                              ?
                            </kbd>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setAccountOpen(false);
                            onOpenHelpDocs();
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                        >
                          <HelpCircle className="w-3.5 h-3.5 text-[#06B6D4]" />
                          <span>Help &amp; Documentation</span>
                        </button>
                      </div>

                      <div className="p-1.5 border-t border-[#E2E8F0] dark:border-[#1E3A5F] text-xs">
                        {user ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAccountOpen(false);
                              void onSignOut();
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors font-medium"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>{dict.nav.signOut}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setAccountOpen(false);
                              onOpenAuth();
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#2563EB] dark:text-[#38BDF8] hover:bg-[#2563EB]/10 transition-colors font-semibold"
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            <span>{dict.nav.signIn}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Content Canvas */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-7">
          {children}
        </main>

        {/* Quiet Footer */}
        <footer className="border-t border-[#E2E8F0] dark:border-[#1E3A5F] py-4 px-4 sm:px-6 text-xs text-[#64748B] dark:text-slate-400">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-medium text-[#10243A] dark:text-slate-200">
              <BrandMark className="w-4 h-4" />
              <span>BriefReady | {BRAND_TAGLINE}</span>
            </span>
            <span>Browser-first deterministic verification · Optional server-side Gemini assist</span>
          </div>
        </footer>
      </div>

      {/* Transient G-chord indicator (only shown briefly while awaiting second key) */}
      <AnimatePresence>
        {goChordActive && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.14 }}
            role="status"
            aria-live="polite"
            className="fixed bottom-4 right-4 z-50 px-3.5 py-2.5 rounded-xl bg-[#071A33] text-white border border-[#3B82F6]/50 shadow-2xl text-[11px] flex flex-wrap items-center gap-x-3 gap-y-1 max-w-md"
          >
            <span className="font-semibold text-[#22D3EE]">Go to:</span>
            <span><kbd className="font-mono text-[#38BDF8]">O</kbd> Home</span>
            <span><kbd className="font-mono text-[#38BDF8]">A</kbd> Create Brief</span>
            <span><kbd className="font-mono text-[#38BDF8]">P</kbd> Projects</span>
            <span><kbd className="font-mono text-[#38BDF8]">B</kbd> My Briefs</span>
            <span><kbd className="font-mono text-[#38BDF8]">R</kbd> Readiness</span>
            <span><kbd className="font-mono text-[#38BDF8]">D</kbd> Scope Changes</span>
            <span><kbd className="font-mono text-[#38BDF8]">M</kbd> Evidence</span>
            <span><kbd className="font-mono text-[#38BDF8]">C</kbd> Messages</span>
            <span><kbd className="font-mono text-[#38BDF8]">V</kbd> Sign-off</span>
            <span><kbd className="font-mono text-[#38BDF8]">T</kbd> History</span>
            <span><kbd className="font-mono text-[#38BDF8]">S</kbd> Settings</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
