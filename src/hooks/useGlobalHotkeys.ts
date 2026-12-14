import { useEffect, useRef } from 'react';
import type { WorkspacePageId } from '../components/AppShell';

export interface ShortcutEntry {
  id: string;
  category: 'actions' | 'workspace' | 'navigation';
  label: string;
  description: string;
  macKeys: string[];
  winKeys: string[];
}

export const GLOBAL_SHORTCUT_REGISTRY: ShortcutEntry[] = [
  {
    id: 'search',
    category: 'actions',
    label: 'Global Search',
    description: 'Search saved projects, analysed requirements, and open questions',
    macKeys: ['⌘', 'K'],
    winKeys: ['Ctrl', 'K'],
  },
  {
    id: 'analyse',
    category: 'actions',
    label: 'Run / Re-run Analysis',
    description: 'Run deterministic verification on the current client request',
    macKeys: ['⌘', '↵'],
    winKeys: ['Ctrl', '↵'],
  },
  {
    id: 'save',
    category: 'actions',
    label: 'Save Project',
    description: 'Save or update the active analysis in Cloud Firestore',
    macKeys: ['⌘', 'S'],
    winKeys: ['Ctrl', 'S'],
  },
  {
    id: 'export_pdf',
    category: 'actions',
    label: 'Download Brief PDF',
    description: 'Export the active structured scope brief as a PDF document',
    macKeys: ['⌘', '⇧', 'E'],
    winKeys: ['Ctrl', 'Shift', 'E'],
  },
  {
    id: 'toggle_sidebar',
    category: 'workspace',
    label: 'Toggle Sidebar',
    description: 'Collapse or expand the left workspace navigation sidebar',
    macKeys: ['⌘', 'B'],
    winKeys: ['Ctrl', 'B'],
  },
  {
    id: 'shortcuts_help',
    category: 'workspace',
    label: 'Keyboard Shortcuts',
    description: 'Show or hide this global hotkey reference',
    macKeys: ['⌘', '/'],
    winKeys: ['Ctrl', '/'],
  },
  {
    id: 'escape',
    category: 'workspace',
    label: 'Close Dialog / Popover',
    description: 'Dismiss the active modal, dropdown, or search popover',
    macKeys: ['Esc'],
    winKeys: ['Esc'],
  },
  {
    id: 'nav_overview',
    category: 'navigation',
    label: 'Home',
    description: 'Jump to the Home workspace overview',
    macKeys: ['G', 'O'],
    winKeys: ['G', 'O'],
  },
  {
    id: 'nav_analyse',
    category: 'navigation',
    label: 'New Brief',
    description: 'Jump to the New Brief email/document analysis mode',
    macKeys: ['G', 'A'],
    winKeys: ['G', 'A'],
  },
  {
    id: 'nav_projects',
    category: 'navigation',
    label: 'Projects · All projects',
    description: 'Jump to saved Cloud Firestore projects',
    macKeys: ['G', 'P'],
    winKeys: ['G', 'P'],
  },
  {
    id: 'nav_briefs',
    category: 'navigation',
    label: 'Projects · Saved briefs',
    description: 'Jump to generated scope briefs and PDF/Markdown exports',
    macKeys: ['G', 'B'],
    winKeys: ['G', 'B'],
  },
  {
    id: 'nav_radar',
    category: 'navigation',
    label: 'Project · Readiness',
    description: 'Jump to priority-ranked blockers and contradictions',
    macKeys: ['G', 'R'],
    winKeys: ['G', 'R'],
  },
  {
    id: 'nav_scope_drift',
    category: 'navigation',
    label: 'Scope Control · Scope changes',
    description: 'Compare new client messages against approved baseline scope',
    macKeys: ['G', 'D'],
    winKeys: ['G', 'D'],
  },
  {
    id: 'nav_traceability',
    category: 'navigation',
    label: 'Project · Evidence',
    description: 'Jump to verbatim quote offsets and verification matrix',
    macKeys: ['G', 'M'],
    winKeys: ['G', 'M'],
  },
  {
    id: 'nav_multilingual',
    category: 'navigation',
    label: 'New Brief · Languages',
    description: 'Open language selection, automatic detection, and script coverage',
    macKeys: ['G', 'L'],
    winKeys: ['G', 'L'],
  },
  {
    id: 'nav_conversation',
    category: 'navigation',
    label: 'New Brief · Paste a chat thread',
    description: 'Analyse multi-message email or WhatsApp threads and reversals',
    macKeys: ['G', 'I'],
    winKeys: ['G', 'I'],
  },
  {
    id: 'nav_scope_versions',
    category: 'navigation',
    label: 'Scope Control · Versions & CRs',
    description: 'Manage immutable scope baselines (v1.0, v1.1) and formal Change Requests',
    macKeys: ['G', 'K'],
    winKeys: ['G', 'K'],
  },
  {
    id: 'nav_communication',
    category: 'navigation',
    label: 'Client · Messages',
    description: 'Draft evidence-backed clarification emails, messages, and WhatsApp replies',
    macKeys: ['G', 'C'],
    winKeys: ['G', 'C'],
  },
  {
    id: 'nav_approvals',
    category: 'navigation',
    label: 'Client · Sign-off',
    description: 'Prepare scope snapshots and revocable client review links',
    macKeys: ['G', 'V'],
    winKeys: ['G', 'V'],
  },
  {
    id: 'nav_timeline',
    category: 'navigation',
    label: 'Project · History',
    description: 'Jump to decision history and milestone schedule',
    macKeys: ['G', 'T'],
    winKeys: ['G', 'T'],
  },
  {
    id: 'nav_privacy',
    category: 'navigation',
    label: 'Settings & Privacy',
    description: 'Jump to profile, appearance, security, and data controls',
    macKeys: ['G', 'S'],
    winKeys: ['G', 'S'],
  },
];

export const GO_CHORD_ROUTES: Record<string, WorkspacePageId> = {
  o: 'overview',
  a: 'analyse',
  p: 'projects',
  b: 'briefs',
  r: 'radar',
  d: 'scope_drift',
  k: 'scope_versions',
  l: 'multilingual',
  i: 'conversation',
  c: 'communication',
  t: 'timeline',
  m: 'traceability',
  v: 'approvals',
  s: 'privacy',
};

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform =
    (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent ||
    '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export interface HotkeyMatchEvent {
  key?: string | null;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
  isEditable: boolean;
  hasBlockingModal: boolean;
  pendingGoChord: boolean;
}

export type HotkeyResolution =
  | { type: 'search' }
  | { type: 'analyse' }
  | { type: 'save' }
  | { type: 'export_pdf' }
  | { type: 'toggle_sidebar' }
  | { type: 'toggle_shortcuts' }
  | { type: 'escape' }
  | { type: 'start_go_chord' }
  | { type: 'navigate'; page: WorkspacePageId }
  | null;

/**
 * Pure deterministic hotkey matcher for cross-platform Cmd/Ctrl + chord bindings.
 */
export function resolveHotkeyAction(ev: HotkeyMatchEvent): HotkeyResolution {
  if (ev.isComposing || typeof ev.key !== 'string' || !ev.key) return null;

  const lowerKey = ev.key.toLowerCase();
  const primaryMod = (ev.metaKey || ev.ctrlKey) && !ev.altKey;

  if (lowerKey === 'escape') {
    return { type: 'escape' };
  }

  // Primary-modifier hotkeys work even when typing inside inputs/textareas
  if (primaryMod) {
    if (lowerKey === 'k' && !ev.shiftKey) {
      return { type: 'search' };
    }
    if (lowerKey === 's' && !ev.shiftKey) {
      return { type: 'save' };
    }
    if (lowerKey === 'enter' && !ev.shiftKey) {
      return { type: 'analyse' };
    }
    if (lowerKey === 'e' && ev.shiftKey) {
      return { type: 'export_pdf' };
    }
    if (lowerKey === 'b' && !ev.shiftKey) {
      return { type: 'toggle_sidebar' };
    }
    if ((lowerKey === '/' || ev.key === '?') && !ev.shiftKey) {
      return { type: 'toggle_shortcuts' };
    }
    return null;
  }

  // Non-modifier shortcuts are disabled inside inputs/textareas or blocking modals
  if (ev.isEditable || ev.hasBlockingModal || ev.altKey || ev.metaKey || ev.ctrlKey) {
    return null;
  }

  // Second key of a "G -> X" navigation chord
  if (ev.pendingGoChord) {
    const targetPage = GO_CHORD_ROUTES[lowerKey];
    if (targetPage) {
      return { type: 'navigate', page: targetPage };
    }
    return null;
  }

  if (ev.key === '/' && !ev.shiftKey) {
    return { type: 'search' };
  }

  if (ev.key === '?') {
    return { type: 'toggle_shortcuts' };
  }

  if (lowerKey === 'g' && !ev.shiftKey) {
    return { type: 'start_go_chord' };
  }

  return null;
}

export interface UseGlobalHotkeysOptions {
  hasBlockingModal: boolean;
  onSearch: () => void;
  onAnalyse: () => void;
  onSave: () => void;
  onExportPdf: () => void;
  onToggleSidebar: () => void;
  onToggleShortcuts: () => void;
  onEscape: () => void;
  onNavigate: (page: WorkspacePageId) => void;
  onGoChordStateChange?: (active: boolean) => void;
}

export function useGlobalHotkeys(options: UseGlobalHotkeysOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const goChordTimerRef = useRef<number | null>(null);
  const goChordActiveRef = useRef(false);

  useEffect(() => {
    const clearGoChord = () => {
      if (goChordTimerRef.current !== null) {
        window.clearTimeout(goChordTimerRef.current);
        goChordTimerRef.current = null;
      }
      if (goChordActiveRef.current) {
        goChordActiveRef.current = false;
        optionsRef.current.onGoChordStateChange?.(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (typeof e.key !== 'string' || !e.key) return;
      const current = optionsRef.current;
      const resolution = resolveHotkeyAction({
        key: e.key,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        isComposing: e.isComposing,
        isEditable: isEditableElement(e.target),
        hasBlockingModal: current.hasBlockingModal,
        pendingGoChord: goChordActiveRef.current,
      });

      if (!resolution) {
        if (goChordActiveRef.current && e.key !== 'Shift') {
          clearGoChord();
        }
        return;
      }

      if (resolution.type === 'start_go_chord') {
        e.preventDefault();
        clearGoChord();
        goChordActiveRef.current = true;
        current.onGoChordStateChange?.(true);
        goChordTimerRef.current = window.setTimeout(() => {
          clearGoChord();
        }, 1200);
        return;
      }

      clearGoChord();

      if (resolution.type !== 'escape') {
        e.preventDefault();
      }

      switch (resolution.type) {
        case 'search':
          current.onSearch();
          break;
        case 'analyse':
          current.onAnalyse();
          break;
        case 'save':
          current.onSave();
          break;
        case 'export_pdf':
          current.onExportPdf();
          break;
        case 'toggle_sidebar':
          current.onToggleSidebar();
          break;
        case 'toggle_shortcuts':
          current.onToggleShortcuts();
          break;
        case 'escape':
          current.onEscape();
          break;
        case 'navigate':
          current.onNavigate(resolution.page);
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      clearGoChord();
    };
  }, []);
}
