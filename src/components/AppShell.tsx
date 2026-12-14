import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  CloudUpload,
  Compass,
  FilePlus2,
  FolderKanban,
  GitCompare,
  Globe,
  HelpCircle,
  Home,
  Keyboard,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  MoreHorizontal,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  getSearchableNavigationEntries,
  PRIMARY_NAV_ITEMS,
  resolveNavigationTarget,
  type PrimaryNavId,
  type SidebarThemeMode,
  type WorkspacePageId,
} from '../config/navigation';
import {
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type CloudSyncInfo,
  type SavedProject,
  type SupportedUiLanguage,
  type UserProfile,
} from '../engine/core';
import { isMacPlatform } from '../hooks/useGlobalHotkeys';
import { UI_LANGUAGE_OPTIONS, type Dictionary } from '../i18n';
import { BRAND_TAGLINE, BrandLockup, BrandMark, UserAvatar } from './BrandMark';

export type { WorkspacePageId } from '../config/navigation';

export type PrivacyAnchorSection = 'profile' | 'account' | 'security' | 'language';

export interface RealNotificationItem {
  id: string;
  title: string;
  detail: string;
  severity: 'warning' | 'danger' | 'info';
  targetPage: WorkspacePageId;
  targetRequirementId?: string;
}

const PRIMARY_NAV_ICONS: Record<PrimaryNavId, React.ComponentType<{ className?: string }>> = {
  overview: Home,
  analyse: FilePlus2,
  projects: FolderKanban,
  scope: GitCompare,
  client: MessageSquareText,
  privacy: Settings,
};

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
  sidebarTheme?: SidebarThemeMode;
  projects: SavedProject[];
  activeAnalysis: AnalysisState | null;
  activeProjectTitle: string;
  onReopenProject: (project: SavedProject) => void;
  onJumpToRequirement: (reqId: string) => void;
  onOpenAuth: () => void;
  onSignOut: () => Promise<void>;
  onOpenHelpDocs: () => void;
  onExploreBriefReady?: () => void;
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
  sidebarTheme = 'dark',
  projects,
  activeAnalysis,
  activeProjectTitle,
  onReopenProject,
  onJumpToRequirement,
  onOpenAuth,
  onSignOut,
  onOpenHelpDocs,
  onExploreBriefReady,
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

  const isLightSidebar = sidebarTheme === 'light';
  const resolvedRoute = useMemo(() => resolveNavigationTarget(activePage), [activePage]);

  const primaryNavItems = useMemo(() => {
    const pendingDriftCount =
      activeAnalysis?.scopeChanges?.filter((c) => c.decision === 'pending_review').length ?? 0;
    const openCrCount =
      activeAnalysis?.changeRequests?.filter(
        (cr) => cr.status === 'draft' || cr.status === 'pending_client_approval'
      ).length ?? 0;
    const awaitingApprovalCount =
      activeAnalysis?.reviewRequests?.filter((r) => r.status === 'awaiting_client_review').length ??
      0;

    return PRIMARY_NAV_ITEMS.map((item) => {
      const label =
        (dict.nav as Record<string, string>)[item.titleKey] ?? item.defaultLabel;
      let badge: number | undefined;
      if (item.id === 'projects' && projects.length > 0) {
        badge = projects.length;
      } else if (item.id === 'scope' && pendingDriftCount + openCrCount > 0) {
        badge = pendingDriftCount + openCrCount;
      } else if (item.id === 'client' && awaitingApprovalCount > 0) {
        badge = awaitingApprovalCount;
      }
      return {
        ...item,
        label,
        icon: PRIMARY_NAV_ICONS[item.id],
        badge,
      };
    });
  }, [dict.nav, projects.length, activeAnalysis]);

  const searchableNavDestinations = useMemo(() => getSearchableNavigationEntries(), []);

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

  // Real search results across navigation (new + legacy names), saved projects, and active analysis items
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return {
        pages: [] as typeof searchableNavDestinations,
        projects: [] as SavedProject[],
        requirements: [] as NonNullable<AnalysisState['requirements']>,
        questions: [] as NonNullable<AnalysisState['questions']>,
      };
    }

    const matchingPages = searchableNavDestinations
      .filter(
        (entry) =>
          entry.title.toLowerCase().includes(q) ||
          entry.sectionLabel.toLowerCase().includes(q) ||
          entry.keywords.some((kw) => kw.toLowerCase().includes(q))
      )
      .slice(0, 4);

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

    return {
      pages: matchingPages,
      projects: matchingProjects,
      requirements: matchingReqs,
      questions: matchingQs,
    };
  }, [searchQuery, searchableNavDestinations, projects, activeAnalysis]);

  const hasSearchResults =
    searchResults.pages.length > 0 ||
    searchResults.projects.length > 0 ||
    searchResults.requirements.length > 0 ||
    searchResults.questions.length > 0;

  const hasExplicitDisplayName = Boolean((profile?.displayName || user?.displayName || '').trim());
  const displayName =
    (profile?.displayName || user?.displayName || '').trim() ||
    user?.email?.split('@')[0] ||
    'Local Session';
  const displayEmail = user?.email || 'Not signed in · Browser only';
  const visibleAccountLabel = user ? displayName : dict.nav.signIn;

  const handleSelectNav = (page: WorkspacePageId) => {
    onNavigate(page);
    setMobileDrawerOpen(false);
  };

  const renderSidebarNavList = (isCollapsed: boolean) => (
    <nav aria-label="Workspace navigation" className="flex-1 px-3 py-3 overflow-y-auto">
      <div className="space-y-1">
        {primaryNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = resolvedRoute.primaryNav === item.id;
          return (
            <div key={item.id} className="relative group">
              <button
                type="button"
                data-nav-item={item.id}
                onClick={() => handleSelectNav(item.targetPage)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={isCollapsed ? item.label : undefined}
                title={isCollapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13.5px] font-medium transition-all duration-150 cursor-pointer ${
                  isCollapsed ? 'justify-center px-0 py-2.5' : 'justify-between'
                } ${
                  isLightSidebar
                    ? isActive
                      ? 'bg-[#2563EB] text-white font-semibold shadow-[0_4px_14px_-2px_rgba(37,99,235,0.45)]'
                      : 'text-[#334155] hover:text-[#071A33] hover:bg-[#F1F5F9]'
                    : isActive
                      ? 'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white font-semibold shadow-[0_4px_16px_-2px_rgba(37,99,235,0.55)]'
                      : 'text-slate-300 hover:text-white hover:bg-white/[0.07]'
                }`}
              >
                <span className={`flex items-center gap-3 min-w-0 ${isCollapsed ? 'justify-center' : ''}`}>
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                      isActive
                        ? 'text-white'
                        : isLightSidebar
                          ? 'text-[#64748B] group-hover:text-[#071A33]'
                          : 'text-slate-400 group-hover:text-white'
                    }`}
                  />
                  {!isCollapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                </span>

                {!isCollapsed && item.badge !== undefined && (
                  <span
                    className={`text-[11px] font-mono font-semibold tabular-nums px-1.5 py-0.5 rounded-md ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : isLightSidebar
                          ? 'bg-[#E2E8F0] text-[#10213D]'
                          : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>

              {/* Hover & focus tooltip when collapsed on desktop */}
              {isCollapsed && (
                <div
                  role="tooltip"
                  className="pointer-events-none hidden lg:group-hover:flex lg:group-focus-within:flex items-center gap-2 absolute left-full top-1/2 -translate-y-1/2 ml-3 z-50 px-2.5 py-1.5 rounded-lg bg-[#071A33] text-white text-xs font-medium border border-[#3B82F6]/35 shadow-xl whitespace-nowrap"
                >
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span className="font-mono text-[11px] text-[#38BDF8] tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </nav>
  );

  const mobileBottomItems = primaryNavItems.slice(0, 5);

  return (
    <div className="min-h-screen flex bg-[#F5F8FD] dark:bg-[#071A33] text-[#10213D] dark:text-[#F1F5F9]">
      {/* Fixed Collapsible Left Sidebar (Desktop) */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 72 : 260 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        data-sidebar-theme={sidebarTheme}
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen border-r z-30 select-none transition-colors ${
          isLightSidebar
            ? 'bg-white text-[#1E293B] border-[#E2E8F0]'
            : 'bg-[#071A33] text-slate-100 border-[#122B4E]'
        }`}
      >
        {/* Brand Row */}
        <div
          className={`px-4 pt-5 pb-4 flex items-start ${
            collapsed ? 'justify-center px-2' : 'justify-between gap-2'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelectNav('overview')}
            aria-label={collapsed ? 'BriefReady Home' : undefined}
            className="flex items-start gap-3 min-w-0 text-left cursor-pointer group"
          >
            <BrandMark className="w-9 h-9 shrink-0 mt-0.5" />
            {!collapsed && (
              <div className="min-w-0">
                <div
                  className={`text-[17px] font-bold tracking-tight leading-tight ${
                    isLightSidebar ? 'text-[#071A33]' : 'text-white'
                  }`}
                >
                  {dict.brand}
                </div>
                <p
                  className={`mt-1 text-[11px] leading-[1.35] font-medium ${
                    isLightSidebar ? 'text-[#64748B]' : 'text-slate-300/85'
                  }`}
                >
                  {BRAND_TAGLINE}
                </p>
                <span className="sr-only"> — Home</span>
              </div>
            )}
          </button>
        </div>

        {renderSidebarNavList(collapsed)}

        {/* Sidebar Bottom Stack: Local Privacy Card + Honest Account Card + Collapse Control */}
        <div className={`px-3 pb-3.5 pt-2 space-y-2.5 ${collapsed ? 'px-2' : ''}`}>
          {collapsed ? (
            <>
              <button
                type="button"
                onClick={() => handleSelectNav('privacy')}
                title="Local Analysis Engine — Active in browser"
                aria-label="Local Analysis Engine privacy details"
                className={`w-full py-2 flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                  isLightSidebar
                    ? 'bg-[#F5F8FD] border-[#E2E8F0] text-[#2563EB] hover:bg-[#EFF6FF]'
                    : 'bg-[#0C2242] border-[#1A3863] text-[#38BDF8] hover:bg-[#112D55]'
                }`}
              >
                <Lock className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCollapsedState(false)}
                aria-label="Expand sidebar"
                title={`Expand sidebar (${isMac ? '⌘B' : 'Ctrl+B'})`}
                className={`w-full py-2 flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                  isLightSidebar
                    ? 'border-[#E2E8F0] text-[#475569] hover:text-[#071A33] hover:bg-[#F1F5F9]'
                    : 'border-[#1A3863] text-slate-300 hover:text-white hover:bg-white/[0.07]'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              {/* Local Analysis Engine Privacy Status Card */}
              <div
                className={`p-3.5 rounded-xl border space-y-2 ${
                  isLightSidebar
                    ? 'bg-[#F5F8FD] border-[#E2E8F0]'
                    : 'bg-[#0C2242] border-[#1A3863]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold truncate ${
                      isLightSidebar ? 'text-[#10213D]' : 'text-white'
                    }`}
                  >
                    Local Analysis Engine
                  </span>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                      isLightSidebar
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                    }`}
                  >
                    Active
                  </span>
                </div>
                <p
                  className={`text-[11px] leading-[1.45] ${
                    isLightSidebar ? 'text-[#475569]' : 'text-slate-300/90'
                  }`}
                >
                  Your data is analysed locally in your browser. Nothing leaves your device unless
                  you choose AI assistance.
                </p>
                <button
                  type="button"
                  onClick={() => handleSelectNav('privacy')}
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    isLightSidebar
                      ? 'text-[#2563EB] hover:text-[#1D4ED8]'
                      : 'text-[#38BDF8] hover:text-[#7DD3FC]'
                  }`}
                >
                  <span>Learn more about privacy</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>

              {/* Honest Account / Sync Card (never shows fake Guest User) */}
              {authReady && (
                <div
                  className={`p-3 rounded-xl border space-y-2.5 ${
                    isLightSidebar
                      ? 'bg-[#F8FAFC] border-[#E2E8F0]'
                      : 'bg-[#0C2242] border-[#1A3863]'
                  }`}
                >
                  {user ? (
                    <>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar
                          photoUrl={avatarUrl}
                          name={displayName}
                          email={user.email}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-xs font-semibold truncate ${
                              isLightSidebar ? 'text-[#10213D]' : 'text-white'
                            }`}
                          >
                            {displayName}
                          </div>
                          <div
                            className={`text-[11px] truncate ${
                              isLightSidebar ? 'text-[#64748B]' : 'text-slate-400'
                            }`}
                          >
                            {user.email || 'Signed in'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectNav('privacy')}
                        className={`w-full py-1.5 px-3 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          isLightSidebar
                            ? 'bg-white border-[#E2E8F0] text-[#10213D] hover:bg-[#F1F5F9]'
                            : 'bg-white/[0.06] border-white/10 text-slate-100 hover:bg-white/[0.12]'
                        }`}
                      >
                        Manage account
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                            isLightSidebar
                              ? 'bg-[#EFF6FF] text-[#2563EB] border border-[#DBEAFE]'
                              : 'bg-[#13325C] text-[#38BDF8] border border-[#1E4478]'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-xs font-semibold truncate ${
                              isLightSidebar ? 'text-[#10213D]' : 'text-white'
                            }`}
                          >
                            Local Session
                          </div>
                          <div
                            className={`text-[11px] truncate ${
                              isLightSidebar ? 'text-[#64748B]' : 'text-slate-400'
                            }`}
                          >
                            Not signed in
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="w-full py-2 px-3 rounded-lg text-xs font-semibold bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white shadow-xs hover:brightness-105 active:brightness-95 transition-all cursor-pointer"
                      >
                        Sign in / Sync
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Bottom Collapse Control */}
              <button
                type="button"
                onClick={() => setCollapsedState(true)}
                aria-label="Collapse sidebar"
                title={`Collapse sidebar (${isMac ? '⌘B' : 'Ctrl+B'})`}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                  isLightSidebar
                    ? 'border-[#E2E8F0] text-[#475569] hover:text-[#071A33] hover:bg-[#F5F8FD]'
                    : 'border-[#1A3863] text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Collapse</span>
              </button>
            </>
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
              data-sidebar-theme={sidebarTheme}
              className={`relative w-72 max-w-[85vw] h-full border-r flex flex-col z-10 shadow-2xl ${
                isLightSidebar
                  ? 'bg-white text-[#1E293B] border-[#E2E8F0]'
                  : 'bg-[#071A33] text-white border-[#16345C]'
              }`}
            >
              <div
                className={`min-h-16 px-4 py-3 border-b flex items-center justify-between gap-2 ${
                  isLightSidebar ? 'border-[#E2E8F0]' : 'border-[#16345C]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectNav('overview')}
                  className="flex items-start gap-2.5 min-w-0 text-left"
                >
                  <BrandLockup
                    showTagline
                    wrapTagline
                    tone={isLightSidebar ? 'light' : 'dark'}
                    iconSizeClass="w-8 h-8"
                    titleClassName="text-base font-bold tracking-tight"
                    taglineClassName={`text-[11px] font-medium ${
                      isLightSidebar ? '!text-[#64748B]' : '!text-slate-300/85'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close menu"
                  className={`min-w-[44px] min-h-[44px] shrink-0 inline-flex items-center justify-center rounded-lg ${
                    isLightSidebar
                      ? 'text-[#334155] hover:bg-[#F1F5F9]'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderSidebarNavList(false)}
              <div
                className={`p-3 border-t space-y-1.5 ${
                  isLightSidebar ? 'border-[#E2E8F0]' : 'border-[#16345C]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    onOpenHelpDocs();
                  }}
                  className={`w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium ${
                    isLightSidebar
                      ? 'text-[#1E293B] hover:bg-[#F1F5F9]'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <HelpCircle className="w-4 h-4 shrink-0" />
                  <span>Help &amp; Documentation</span>
                </button>
                {onExploreBriefReady && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onExploreBriefReady();
                    }}
                    className={`w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium ${
                      isLightSidebar
                        ? 'text-[#1D4ED8] hover:bg-[#EFF6FF]'
                        : 'text-[#38BDF8] hover:bg-white/10'
                    }`}
                  >
                    <Compass className="w-4 h-4 shrink-0" />
                    <span>Explore BriefReady</span>
                  </button>
                )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-16 bg-white/95 dark:bg-[#0B2545]/95 backdrop-blur-md border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
          <div className="h-full max-w-[1440px] mx-auto px-3 sm:px-6 flex items-center justify-between gap-3 sm:gap-5">
            {/* Left: Mobile Menu + Mobile Brand + Prominent Global Search Field */}
            <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#10213D] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]"
              >
                <Menu className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => handleSelectNav('overview')}
                className="lg:hidden min-h-[44px] flex items-center gap-2 shrink-0 px-1"
              >
                <BrandMark className="w-7 h-7" />
                <span className="text-sm font-bold text-[#071A33] dark:text-white whitespace-nowrap">
                  {dict.brand}
                </span>
              </button>

              {/* Prominent Global Search Bar (matching reference top-left placement) */}
              <div ref={searchBoxRef} className="relative flex-1 max-w-md hidden md:block">
                <Search
                  className="w-4 h-4 text-[#64748B] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
                  placeholder="Search projects, pages, requirements..."
                  aria-label="Global workspace search"
                  className="w-full pl-10 pr-4 lg:pr-20 py-2 text-xs sm:text-[13px] rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/80 text-[#10213D] dark:text-slate-100 placeholder:text-[#64748B] dark:placeholder:text-slate-400 focus:bg-white dark:focus:bg-[#071A33] focus:border-[#3B82F6] transition-colors"
                />
                <kbd className="hidden lg:inline-block pointer-events-none select-none absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-0.5 text-[11px] font-mono text-[#64748B] dark:text-slate-300 bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-md shadow-2xs">
                  {isMac ? '⌘K' : 'Ctrl + K'}
                </kbd>

              {searchFocused && searchQuery.trim() && (
                <div className="absolute left-0 right-0 mt-2 rounded-xl bg-white dark:bg-[#0B2545] border border-slate-200 dark:border-[#1E3A5F] shadow-xl overflow-hidden z-40 max-h-96 overflow-y-auto">
                  {!hasSearchResults ? (
                    <div className="p-4 text-xs text-[#475569] dark:text-slate-300 text-center">
                      No matching workspace pages, saved projects, or requirements for “{searchQuery}”.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1E3A5F]">
                      {searchResults.pages.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[11px] font-semibold text-[#475569] dark:text-slate-300">
                            Workspace Pages
                          </div>
                          {searchResults.pages.map((dest) => (
                            <button
                              key={dest.page}
                              type="button"
                              onClick={() => {
                                onNavigate(dest.page);
                                setSearchFocused(false);
                                setSearchQuery('');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#F4F7FC] dark:hover:bg-[#13325C] transition-colors flex items-center justify-between gap-2"
                            >
                              <span className="text-xs font-medium text-[#14243A] dark:text-white truncate">
                                {dest.title}
                              </span>
                              <span className="text-[11px] font-medium text-[#2563EB] dark:text-[#38BDF8] shrink-0">
                                {dest.sectionLabel}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {searchResults.projects.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[11px] font-semibold text-[#475569] dark:text-slate-300">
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
                                <div className="text-[11px] text-[#475569] dark:text-slate-300">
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
                          <div className="px-2 py-1 text-[11px] font-semibold text-[#475569] dark:text-slate-300">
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
                                <div className="text-[11px] italic text-[#475569] dark:text-slate-300 truncate">
                                  “{r.quote}”
                                </div>
                              )}
                            </button>
                          ))}
                        </div>
                      )}

                      {searchResults.questions.length > 0 && (
                        <div className="p-2">
                          <div className="px-2 py-1 text-[11px] font-semibold text-[#475569] dark:text-slate-300">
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
                              <div className="text-[11px] text-[#475569] dark:text-slate-300">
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
            </div>

            {/* Right: Cloud Sync Status, Theme, Language, Real Notifications, Profile / Sign in */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Cloud Synchronization Status Indicator */}
              {syncInfo && syncInfo.status !== 'idle' && (
                <button
                  type="button"
                  onClick={onSyncStatusClick}
                  disabled={syncInfo.status === 'saving'}
                  title={syncInfo.detail}
                  aria-live="polite"
                  aria-label={`${syncInfo.label}. ${syncInfo.detail}`}
                  className={`min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                    syncInfo.status === 'saved'
                      ? 'border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300'
                      : syncInfo.status === 'saving'
                        ? 'border-[#2563EB]/30 bg-[#2563EB]/10 text-[#1D4ED8] dark:text-[#38BDF8] cursor-wait'
                        : syncInfo.status === 'error'
                          ? 'border-rose-200 dark:border-rose-800 bg-rose-50/85 dark:bg-rose-950/35 text-rose-800 dark:text-rose-300 hover:bg-rose-100/80 dark:hover:bg-rose-900/40'
                          : 'border-amber-200/90 dark:border-amber-800/70 bg-amber-50/85 dark:bg-amber-950/35 text-amber-900 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-900/40'
                  }`}
                >
                  {syncInfo.status === 'saved' ? (
                    <Cloud className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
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

              {/* Theme Toggle (Reference order: Theme -> Language -> Sign in/Profile) */}
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDarkActive ? dict.header.lightMode : dict.header.darkMode}
                title={isDarkActive ? dict.header.lightMode : dict.header.darkMode}
                className="min-w-[40px] min-h-[40px] sm:w-9 sm:h-9 inline-flex items-center justify-center rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33]/70 text-[#475569] dark:text-slate-200 hover:text-[#10213D] dark:hover:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors shrink-0 cursor-pointer"
              >
                {isDarkActive ? <Sun className="w-4 h-4 text-[#38BDF8]" /> : <Moon className="w-4 h-4 text-[#475569]" />}
              </button>

              {/* Language Selector */}
              <div className="hidden sm:flex items-center h-9 px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33]/70 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors">
                <Globe className="w-3.5 h-3.5 text-[#475569] dark:text-slate-300 mr-1.5 shrink-0" aria-hidden="true" />
                <label htmlFor="topbar-lang-select" className="sr-only">
                  Interface language
                </label>
                <select
                  id="topbar-lang-select"
                  value={uiLanguage}
                  onChange={(e) => onUiLanguageChange(e.target.value as SupportedUiLanguage)}
                  className="text-xs font-medium bg-transparent text-[#10213D] dark:text-slate-100 cursor-pointer focus:outline-none pr-1"
                >
                  {UI_LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code} className="bg-white dark:bg-[#0B2545]">
                      {opt.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>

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
                    className="relative min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-2 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors shrink-0"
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
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : n.severity === 'warning'
                                    ? 'text-amber-800 dark:text-amber-300'
                                    : 'text-[#1D4ED8] dark:text-[#38BDF8]'
                              }`}
                            >
                              {n.title}
                            </div>
                            <div className="text-[11px] text-[#475569] dark:text-slate-300 leading-snug">
                              {n.detail}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Account Profile Dropdown OR Prominent Royal Blue Sign in Button */}
              {authReady && (
                <div ref={accountRef} className="relative">
                  {user ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen((v) => !v);
                        setNotifOpen(false);
                      }}
                      aria-expanded={accountOpen}
                      aria-label={`${visibleAccountLabel} account menu`}
                      className="min-h-[40px] sm:h-9 flex items-center justify-center gap-2 px-2 sm:pl-1.5 sm:pr-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33]/70 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors cursor-pointer"
                    >
                      <UserAvatar
                        photoUrl={avatarUrl}
                        name={displayName}
                        email={user.email}
                        size="xs"
                        decorative
                      />
                      <span className="hidden sm:inline text-xs font-semibold text-[#10213D] dark:text-slate-100 max-w-[120px] truncate whitespace-nowrap">
                        {visibleAccountLabel}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-300 shrink-0" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="min-h-[40px] sm:h-9 inline-flex items-center justify-center gap-2 px-3.5 sm:px-4 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white text-xs font-semibold shadow-[0_2px_10px_-2px_rgba(37,99,235,0.5)] hover:brightness-105 active:brightness-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <UserIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{dict.nav.signIn}</span>
                    </button>
                  )}

                  {user && accountOpen && (
                    <div className="absolute right-0 mt-2 w-64 rounded-xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] shadow-xl overflow-hidden z-40">
                      <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#1E3A5F] flex items-center gap-3">
                        <UserAvatar
                          photoUrl={avatarUrl}
                          name={displayName}
                          email={user.email}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#10213D] dark:text-white truncate">
                            {displayName}
                          </div>
                          {user && !hasExplicitDisplayName && (
                            <button
                              type="button"
                              onClick={() => {
                                setAccountOpen(false);
                                onNavigate('privacy', 'profile');
                              }}
                              className="text-[11px] font-semibold text-[#1D4ED8] dark:text-[#38BDF8] hover:underline"
                            >
                              Add your name
                            </button>
                          )}
                          <div className="text-[11px] text-[#475569] dark:text-slate-300 truncate">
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
                          <span>Appearance &amp; Language</span>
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
                            <kbd className="text-[10px] font-mono text-[#475569] dark:text-slate-300">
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
                          <HelpCircle className="w-3.5 h-3.5 text-[#0891B2] dark:text-[#22D3EE]" />
                          <span>Help &amp; Documentation</span>
                        </button>
                        {onExploreBriefReady && (
                          <button
                            type="button"
                            onClick={() => {
                              setAccountOpen(false);
                              onExploreBriefReady();
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#1D4ED8] dark:text-[#38BDF8] hover:bg-[#EFF6FF] dark:hover:bg-[#13325C] transition-colors font-medium"
                          >
                            <Compass className="w-3.5 h-3.5" />
                            <span>Explore BriefReady</span>
                          </button>
                        )}
                      </div>

                      <div className="p-1.5 border-t border-[#E2E8F0] dark:border-[#1E3A5F] text-xs">
                        {user ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAccountOpen(false);
                              void onSignOut();
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors font-medium"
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
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#1D4ED8] dark:text-[#38BDF8] hover:bg-[#2563EB]/10 transition-colors font-semibold"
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
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-7">
          {children}
        </main>

        {/* Quiet Footer */}
        <footer className="border-t border-[#E2E8F0] dark:border-[#1E3A5F] py-4 px-4 sm:px-6 pb-20 lg:pb-4 text-xs text-[#475569] dark:text-slate-300">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-medium text-[#10243A] dark:text-slate-200">
              <BrandMark className="w-4 h-4" />
              <span>BriefReady | {BRAND_TAGLINE}</span>
            </span>
            <span>Browser-first deterministic verification · Optional server-side Gemini assist</span>
          </div>
        </footer>
      </div>

      {/* Mobile Bottom Navigation Bar (5 primary destinations + More) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 inset-x-0 z-30 lg:hidden bg-white/95 dark:bg-[#0B2545]/95 backdrop-blur-md border-t border-[#E2E8F0] dark:border-[#1E3A5F] px-1 py-1 grid grid-cols-6 gap-0.5"
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const isActive = resolvedRoute.primaryNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNav(item.targetPage)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-lg text-[10px] font-semibold transition-colors ${
                isActive
                  ? 'text-[#1D4ED8] dark:text-[#38BDF8] bg-[#EFF6FF] dark:bg-[#13325C]'
                  : 'text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          aria-label="More navigation options"
          className={`min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-lg text-[10px] font-semibold transition-colors ${
            resolvedRoute.primaryNav === 'privacy'
              ? 'text-[#1D4ED8] dark:text-[#38BDF8] bg-[#EFF6FF] dark:bg-[#13325C]'
              : 'text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white'
          }`}
        >
          <MoreHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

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
            className="fixed bottom-16 lg:bottom-4 right-4 z-50 px-3.5 py-2.5 rounded-xl bg-[#071A33] text-white border border-[#3B82F6]/50 shadow-2xl text-[11px] flex flex-wrap items-center gap-x-3 gap-y-1 max-w-md"
          >
            <span className="font-semibold text-[#22D3EE]">Go to:</span>
            <span><kbd className="font-mono text-[#38BDF8]">O</kbd> Home</span>
            <span><kbd className="font-mono text-[#38BDF8]">A</kbd> New Brief</span>
            <span><kbd className="font-mono text-[#38BDF8]">P</kbd> Projects</span>
            <span><kbd className="font-mono text-[#38BDF8]">B</kbd> Saved Briefs</span>
            <span><kbd className="font-mono text-[#38BDF8]">R</kbd> Readiness</span>
            <span><kbd className="font-mono text-[#38BDF8]">D</kbd> Scope Changes</span>
            <span><kbd className="font-mono text-[#38BDF8]">K</kbd> Versions &amp; CRs</span>
            <span><kbd className="font-mono text-[#38BDF8]">L</kbd> Languages</span>
            <span><kbd className="font-mono text-[#38BDF8]">I</kbd> Chat Thread</span>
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
