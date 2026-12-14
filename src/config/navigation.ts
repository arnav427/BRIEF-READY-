import {
  getItem as safeGetStorageItem,
  setItem as safeSetStorageItem,
} from '../utils/safeStorage';
import type { Dictionary } from '../i18n';

export type SidebarThemeMode = 'dark' | 'light';

export const SIDEBAR_THEME_STORAGE_KEY = 'briefready_sidebar_theme';

export function getStoredSidebarTheme(): SidebarThemeMode {
  const stored = safeGetStorageItem(SIDEBAR_THEME_STORAGE_KEY);
  return stored === 'light' ? 'light' : 'dark';
}

export function setStoredSidebarTheme(theme: SidebarThemeMode): void {
  safeSetStorageItem(SIDEBAR_THEME_STORAGE_KEY, theme);
}

export type WorkspacePageId =
  | 'overview'
  | 'analyse'
  | 'projects'
  | 'briefs'
  | 'radar'
  | 'scope'
  | 'scope_drift'
  | 'scope_versions'
  | 'multilingual'
  | 'conversation'
  | 'client'
  | 'communication'
  | 'timeline'
  | 'traceability'
  | 'approvals'
  | 'privacy'
  | 'game';

export type PrimaryNavId =
  | 'overview'
  | 'analyse'
  | 'projects'
  | 'scope'
  | 'client'
  | 'privacy';

export type NewBriefMode = 'email' | 'conversation' | 'multilingual';
export type ProjectsTabId = 'projects' | 'briefs';
export type ScopeTabId = 'scope_drift' | 'scope_versions';
export type ClientTabId = 'communication' | 'approvals';
export type ProjectWorkspaceTabId =
  | 'review'
  | 'evidence'
  | 'readiness'
  | 'scope'
  | 'client'
  | 'history';

export interface PrimaryNavDefinition {
  id: PrimaryNavId;
  targetPage: WorkspacePageId;
  titleKey: keyof Dictionary['nav'] | 'home' | 'newBrief' | 'scopeControl' | 'client';
  defaultLabel: string;
}

/**
 * Exact 6 top-level workspace navigation items in strict order.
 */
export const PRIMARY_NAV_ITEMS: readonly PrimaryNavDefinition[] = [
  { id: 'overview', targetPage: 'overview', titleKey: 'home', defaultLabel: 'Home' },
  { id: 'analyse', targetPage: 'analyse', titleKey: 'newBrief', defaultLabel: 'New Brief' },
  { id: 'projects', targetPage: 'projects', titleKey: 'projects', defaultLabel: 'Projects' },
  { id: 'scope', targetPage: 'scope_drift', titleKey: 'scopeControl', defaultLabel: 'Scope Control' },
  { id: 'client', targetPage: 'communication', titleKey: 'client', defaultLabel: 'Client' },
  { id: 'privacy', targetPage: 'privacy', titleKey: 'privacy', defaultLabel: 'Settings & Privacy' },
] as const;

export const PROJECT_TABS: ReadonlyArray<{
  id: ProjectWorkspaceTabId;
  label: string;
  targetPage: WorkspacePageId;
}> = [
  { id: 'review', label: 'Review', targetPage: 'analyse' },
  { id: 'evidence', label: 'Evidence', targetPage: 'traceability' },
  { id: 'readiness', label: 'Readiness', targetPage: 'radar' },
  { id: 'scope', label: 'Scope', targetPage: 'scope_drift' },
  { id: 'client', label: 'Client', targetPage: 'communication' },
  { id: 'history', label: 'History', targetPage: 'timeline' },
] as const;

export interface ResolvedNavigationTarget {
  primaryNav: PrimaryNavId;
  activePage: WorkspacePageId;
  newBriefMode: NewBriefMode;
  projectsTab: ProjectsTabId;
  scopeTab: ScopeTabId;
  clientTab: ClientTabId;
  projectTab: ProjectWorkspaceTabId | null;
  title: string;
}

export const LEGACY_PAGE_MAP: Record<
  WorkspacePageId,
  Omit<ResolvedNavigationTarget, 'activePage'> & {
    canonicalPage: WorkspacePageId;
    legacyTitles: string[];
  }
> = {
  overview: {
    canonicalPage: 'overview',
    primaryNav: 'overview',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: null,
    title: 'Home',
    legacyTitles: ['Home', 'Overview', 'Explore BriefReady'],
  },
  analyse: {
    canonicalPage: 'analyse',
    primaryNav: 'analyse',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'review',
    title: 'New Brief',
    legacyTitles: ['Create Project Brief', 'Analyse', 'Paste an email or brief'],
  },
  conversation: {
    canonicalPage: 'conversation',
    primaryNav: 'analyse',
    newBriefMode: 'conversation',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'review',
    title: 'New Brief · Paste a chat thread',
    legacyTitles: ['Conversation Intelligence', 'Thread Intel', 'Chat Thread'],
  },
  multilingual: {
    canonicalPage: 'multilingual',
    primaryNav: 'analyse',
    newBriefMode: 'multilingual',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'review',
    title: 'New Brief · Languages',
    legacyTitles: ['Multilingual Analysis', 'Languages', 'Language Detection'],
  },
  projects: {
    canonicalPage: 'projects',
    primaryNav: 'projects',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: null,
    title: 'Projects',
    legacyTitles: ['Projects', 'All projects'],
  },
  briefs: {
    canonicalPage: 'briefs',
    primaryNav: 'projects',
    newBriefMode: 'email',
    projectsTab: 'briefs',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: null,
    title: 'Projects · Saved briefs',
    legacyTitles: ['My Briefs', 'Saved briefs'],
  },
  scope: {
    canonicalPage: 'scope_drift',
    primaryNav: 'scope',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'scope',
    title: 'Scope Control',
    legacyTitles: ['Scope Control', 'Scope Changes'],
  },
  scope_drift: {
    canonicalPage: 'scope_drift',
    primaryNav: 'scope',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'scope',
    title: 'Scope Control · Scope changes',
    legacyTitles: ['Scope Changes', 'Scope Drift'],
  },
  scope_versions: {
    canonicalPage: 'scope_versions',
    primaryNav: 'scope',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_versions',
    clientTab: 'communication',
    projectTab: 'scope',
    title: 'Scope Control · Versions and change requests',
    legacyTitles: ['Scope Versions & CRs', 'Versions and change requests', 'Change Requests'],
  },
  client: {
    canonicalPage: 'communication',
    primaryNav: 'client',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'client',
    title: 'Client',
    legacyTitles: ['Client', 'Client Messages'],
  },
  communication: {
    canonicalPage: 'communication',
    primaryNav: 'client',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'client',
    title: 'Client · Messages',
    legacyTitles: ['Client Messages', 'Messages', 'Official Reply'],
  },
  approvals: {
    canonicalPage: 'approvals',
    primaryNav: 'client',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'approvals',
    projectTab: 'client',
    title: 'Client · Sign-off',
    legacyTitles: ['Client Sign-off', 'Sign-off', 'Client Approvals'],
  },
  radar: {
    canonicalPage: 'radar',
    primaryNav: 'analyse',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'readiness',
    title: 'Readiness',
    legacyTitles: ['Readiness Check', 'Scope Gap Radar', 'Missing Decisions'],
  },
  traceability: {
    canonicalPage: 'traceability',
    primaryNav: 'analyse',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'evidence',
    title: 'Evidence',
    legacyTitles: ['Evidence & Sources', 'Traceability', 'Source Quotes'],
  },
  timeline: {
    canonicalPage: 'timeline',
    primaryNav: 'analyse',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: 'history',
    title: 'History',
    legacyTitles: ['Project History', 'Decision Timeline', 'Audit Log'],
  },
  privacy: {
    canonicalPage: 'privacy',
    primaryNav: 'privacy',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: null,
    title: 'Settings & Privacy',
    legacyTitles: ['Settings & Privacy', 'Privacy & Settings', 'Account'],
  },
  game: {
    canonicalPage: 'game',
    primaryNav: 'overview',
    newBriefMode: 'email',
    projectsTab: 'projects',
    scopeTab: 'scope_drift',
    clientTab: 'communication',
    projectTab: null,
    title: 'ScopeCraft 3D Game',
    legacyTitles: ['ScopeCraft 3D', '3D Game', '3D Simulator'],
  },
};

export function resolveNavigationTarget(page: WorkspacePageId): ResolvedNavigationTarget {
  const entry = LEGACY_PAGE_MAP[page] ?? LEGACY_PAGE_MAP.overview;
  return {
    primaryNav: entry.primaryNav,
    activePage: entry.canonicalPage,
    newBriefMode: entry.newBriefMode,
    projectsTab: entry.projectsTab,
    scopeTab: entry.scopeTab,
    clientTab: entry.clientTab,
    projectTab: entry.projectTab,
    title: entry.title,
  };
}

export interface SearchableNavDestination {
  page: WorkspacePageId;
  title: string;
  sectionLabel: string;
  keywords: string[];
}

export function getSearchableNavigationEntries(): SearchableNavDestination[] {
  const map = new Map<WorkspacePageId, SearchableNavDestination>();
  (Object.keys(LEGACY_PAGE_MAP) as WorkspacePageId[]).forEach((pageKey) => {
    const meta = LEGACY_PAGE_MAP[pageKey];
    const existing = map.get(meta.canonicalPage);
    if (existing) {
      const merged = new Set([...existing.keywords, meta.title, ...meta.legacyTitles]);
      existing.keywords = Array.from(merged);
      return;
    }
    map.set(meta.canonicalPage, {
      page: meta.canonicalPage,
      title: meta.title,
      sectionLabel:
        PRIMARY_NAV_ITEMS.find((p) => p.id === meta.primaryNav)?.defaultLabel ?? 'Workspace',
      keywords: Array.from(new Set([meta.title, ...meta.legacyTitles])),
    });
  });
  return Array.from(map.values());
}
