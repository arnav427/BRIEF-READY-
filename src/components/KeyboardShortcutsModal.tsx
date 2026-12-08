import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Keyboard, X } from 'lucide-react';
import {
  GLOBAL_SHORTCUT_REGISTRY,
  isMacPlatform,
  type ShortcutEntry,
} from '../hooks/useGlobalHotkeys';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GROUPS: Array<{
  id: ShortcutEntry['category'];
  title: string;
  subtitle: string;
}> = [
  {
    id: 'actions',
    title: 'Core Actions',
    subtitle: 'Work directly from anywhere—even while typing inside the request editor.',
  },
  {
    id: 'workspace',
    title: 'Workspace & Layout',
    subtitle: 'Control panels, overlays, and global hotkey discovery.',
  },
  {
    id: 'navigation',
    title: 'Quick Navigation (Press G, then key)',
    subtitle: 'Two-step chord navigation when outside text inputs.',
  },
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  open,
  onClose,
}) => {
  const isMac = isMacPlatform();

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071A33]/70 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="keyboard-shortcuts-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-[#1E3A5F] flex items-center justify-between gap-4 bg-[#F5F8FD]/80 dark:bg-[#071A33]/50">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#06B6D4]/15 dark:text-[#22D3EE]">
                  <Keyboard className="w-4 h-4" />
                </div>
                <div>
                  <h2
                    id="keyboard-shortcuts-title"
                    className="text-base font-bold text-[#10243A] dark:text-white"
                  >
                    Keyboard Shortcuts
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Power-user hotkeys across your BriefReady workspace ({isMac ? 'macOS' : 'Windows / Linux'}).
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close keyboard shortcuts"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-[#F5F8FD] dark:text-slate-300 dark:hover:bg-[#13325C] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {GROUPS.map((group) => {
                const items = GLOBAL_SHORTCUT_REGISTRY.filter(
                  (entry) => entry.category === group.id
                );
                return (
                  <section key={group.id} className="space-y-2.5">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#22D3EE]">
                        {group.title}
                      </h3>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                        {group.subtitle}
                      </p>
                    </div>

                    <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl overflow-hidden bg-[#F5F8FD]/50 dark:bg-[#071A33]/40">
                      {items.map((item) => {
                        const keys = isMac ? item.macKeys : item.winKeys;
                        return (
                          <div
                            key={item.id}
                            className="px-4 py-2.5 flex items-center justify-between gap-4"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#10243A] dark:text-white">
                                {item.label}
                              </div>
                              <div className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
                                {item.description}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {keys.map((k, idx) => (
                                <React.Fragment key={`${item.id}_${idx}`}>
                                  {idx > 0 && item.category === 'navigation' && (
                                    <span className="text-[10px] text-[#64748B] dark:text-slate-500 px-0.5">
                                      then
                                    </span>
                                  )}
                                  <kbd className="min-w-[24px] h-6 px-1.5 inline-flex items-center justify-center rounded-md border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[11px] font-mono font-semibold text-[#10243A] dark:text-slate-100 shadow-2xs">
                                    {k}
                                  </kbd>
                                </React.Fragment>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>

            <div className="px-6 py-3.5 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-2 bg-[#F5F8FD]/70 dark:bg-[#071A33]/50 text-xs text-[#64748B] dark:text-slate-400">
              <span>
                Tip: Press <kbd className="px-1.5 py-0.5 rounded border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] font-mono text-[11px]">?</kbd> anytime outside text inputs to toggle this guide.
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors"
              >
                Done
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
