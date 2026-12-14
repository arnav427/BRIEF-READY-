import React, { useEffect, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendEmailVerification,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  AlertTriangle,
  Camera,
  Download,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  Play,
  Settings,
  Shield,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { AI_CONFIG } from '../config/ai';
import {
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type PortableProjectData,
  type ProjectType,
  type SavedProject,
  type SupportedUiLanguage,
  type UserProfile,
} from '../engine/core';
import {
  clearLocalAvatarFallback,
  removeProfilePhotoFromAccount,
  saveLocalAvatarFallback,
  uploadProfilePhotoToStorage,
  validateAvatarFile,
} from '../firebase/projectStore';
import type { SidebarThemeMode } from '../config/navigation';
import { type Dictionary, UI_LANGUAGE_OPTIONS } from '../i18n';
import type { PrivacyAnchorSection } from './AppShell';
import { UserAvatar } from './BrandMark';
import {
  downloadPortableProjectFile,
  PortabilityButtonsRow,
  ProjectImportModal,
} from './ProjectPortabilityControls';
import { TrustSelfTestPanel } from './TrustSelfTestPanel';
import {
  Button,
  Card,
  Input,
  Modal,
  PageHeader,
  SectionHeader,
  Select,
  Toast,
} from './ui';

export type ThemeMode = 'light' | 'dark' | 'system';

interface PrivacySettingsViewProps {
  dict: Dictionary;
  user: User | null;
  profile: UserProfile | null;
  avatarUrl: string | null;
  projects: SavedProject[];
  activeAnalysis?: AnalysisState | null;
  activeProjectTitle?: string;
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  sidebarTheme?: SidebarThemeMode;
  onSidebarThemeChange?: (theme: SidebarThemeMode) => void;
  uiLanguage: SupportedUiLanguage;
  onUiLanguageChange: (lang: SupportedUiLanguage) => void;
  anchorRequest?: { section: PrivacyAnchorSection; nonce: number } | null;
  onAvatarUpdated: (nextUrl: string | null) => void;
  onSaveProfile: (updated: Omit<UserProfile, 'createdAt' | 'updatedAt'>) => Promise<void>;
  onExportPersonalData: () => Promise<void>;
  onImportProject?: (project: PortableProjectData) => Promise<void> | void;
  onDeleteAllProjects: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onSignInClick: () => void;
  onSignOut: () => Promise<void>;
  onReplayIntro?: () => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export const PrivacySettingsView: React.FC<PrivacySettingsViewProps> = ({
  dict,
  user,
  profile,
  avatarUrl,
  projects,
  activeAnalysis = null,
  activeProjectTitle = '',
  themeMode,
  onThemeModeChange,
  sidebarTheme = 'dark',
  onSidebarThemeChange,
  uiLanguage,
  onUiLanguageChange,
  anchorRequest,
  onAvatarUpdated,
  onSaveProfile,
  onExportPersonalData,
  onImportProject,
  onDeleteAllProjects,
  onDeleteAccount,
  onSignInClick,
  onSignOut,
  onReplayIntro,
}) => {
  const [displayName, setDisplayName] = useState(
    profile?.displayName ?? user?.displayName ?? ''
  );
  const [role, setRole] = useState(profile?.professionalRole ?? 'Freelancer');
  const [timezone, setTimezone] = useState(
    profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC'
  );
  const [defaultProjectType, setDefaultProjectType] = useState<ProjectType>(
    profile?.defaultProjectType ?? 'website'
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Avatar upload & preview state
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [pendingAvatarPreview, setPendingAvatarPreview] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarCloudError, setAvatarCloudError] = useState<string | null>(null);

  // Password change state (for Email/Password accounts)
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmNewPw, setConfirmNewPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const [importProjectModalOpen, setImportProjectModalOpen] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setRole(profile.professionalRole);
      setTimezone(profile.timezone);
      setDefaultProjectType(profile.defaultProjectType);
    }
  }, [profile]);

  // Cleanup object URL preview
  useEffect(() => {
    return () => {
      if (pendingAvatarPreview) {
        URL.revokeObjectURL(pendingAvatarPreview);
      }
    };
  }, [pendingAvatarPreview]);

  // Smooth scroll to anchor section when invoked from topbar account menu
  useEffect(() => {
    if (!anchorRequest) return;
    const el = document.getElementById(`settings-section-${anchorRequest.section}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [anchorRequest]);

  const hasPasswordProvider = Boolean(
    user?.providerData.some((p) => p.providerId === 'password')
  );
  const hasGoogleProvider = Boolean(
    user?.providerData.some((p) => p.providerId === 'google.com')
  );

  const accountTypeLabel =
    hasGoogleProvider && hasPasswordProvider
      ? 'Google & Email/Password'
      : hasGoogleProvider
        ? 'Google Account'
        : hasPasswordProvider
          ? 'Email & Password'
          : 'Temporary Browser Session';

  const handleAvatarFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAvatarCloudError(null);
    setErrorMsg(null);
    setStatusMsg(null);

    const validationError = validateAvatarFile(file);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    if (pendingAvatarPreview) {
      URL.revokeObjectURL(pendingAvatarPreview);
    }
    setPendingAvatarFile(file);
    setPendingAvatarPreview(URL.createObjectURL(file));
  };

  const handleUploadAvatarToCloud = async () => {
    if (!user || !pendingAvatarFile) return;
    setAvatarBusy(true);
    setAvatarCloudError(null);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const downloadUrl = await uploadProfilePhotoToStorage(user, pendingAvatarFile);
      await onSaveProfile({
        uid: user.uid,
        displayName: (displayName.trim() || user.displayName || '').trim(),
        email: user.email || '',
        preferredLanguage: uiLanguage,
        timezone: timezone.trim() || 'UTC',
        professionalRole: role,
        defaultProjectType,
        photoUrl: downloadUrl,
        onboardingCompleted: true,
      });
      onAvatarUpdated(downloadUrl);
      setPendingAvatarFile(null);
      if (pendingAvatarPreview) {
        URL.revokeObjectURL(pendingAvatarPreview);
        setPendingAvatarPreview(null);
      }
      setStatusMsg('Profile photo uploaded to Firebase Storage and synced to your account.');
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : 'Cloud storage upload could not complete.';
      setAvatarCloudError(
        `${reason} Your photo was NOT uploaded to the cloud. You can retry, cancel, or save a local browser-only preview.`
      );
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSaveAvatarLocalFallback = async () => {
    if (!user || !pendingAvatarFile) return;
    setAvatarBusy(true);
    setErrorMsg(null);
    try {
      const dataUrl = await readFileAsDataUrl(pendingAvatarFile);
      saveLocalAvatarFallback(user.uid, dataUrl);
      onAvatarUpdated(dataUrl);
      setPendingAvatarFile(null);
      if (pendingAvatarPreview) {
        URL.revokeObjectURL(pendingAvatarPreview);
        setPendingAvatarPreview(null);
      }
      setAvatarCloudError(null);
      setStatusMsg(
        'Saved photo on this browser only (local fallback — not synced across devices).'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save local browser preview.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!user) return;
    setAvatarBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setAvatarCloudError(null);
    try {
      await removeProfilePhotoFromAccount(user, avatarUrl);
      clearLocalAvatarFallback(user.uid);
      await onSaveProfile({
        uid: user.uid,
        displayName: (displayName.trim() || user.displayName || '').trim(),
        email: user.email || '',
        preferredLanguage: uiLanguage,
        timezone: timezone.trim() || 'UTC',
        professionalRole: role,
        defaultProjectType,
        photoUrl: null,
        onboardingCompleted: true,
      });
      onAvatarUpdated(null);
      setPendingAvatarFile(null);
      if (pendingAvatarPreview) {
        URL.revokeObjectURL(pendingAvatarPreview);
        setPendingAvatarPreview(null);
      }
      setStatusMsg('Profile photo removed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not remove profile photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const cleanName = (displayName.trim() || user.displayName || '').trim();
      try {
        await updateProfile(user, { displayName: cleanName });
      } catch {
        // Non-fatal if Firebase Auth updateProfile throws
      }
      await onSaveProfile({
        uid: user.uid,
        displayName: cleanName,
        email: user.email || '',
        preferredLanguage: uiLanguage,
        timezone: timezone.trim() || 'UTC',
        professionalRole: role,
        defaultProjectType,
        photoUrl: profile?.photoUrl ?? null,
        onboardingCompleted: true,
      });
      setStatusMsg('Profile and preferences saved.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not save profile changes.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email) return;
    setPwMsg(null);
    setPwError(null);

    if (newPw.length < 6) {
      setPwError('New password must be at least 6 characters long.');
      return;
    }
    if (newPw !== confirmNewPw) {
      setPwError('New password and confirmation do not match.');
      return;
    }

    setPwBusy(true);
    try {
      const cred = EmailAuthProvider.credential(user.email, currentPw);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, newPw);
      setCurrentPw('');
      setNewPw('');
      setConfirmNewPw('');
      setPwMsg('Password updated successfully.');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setPwError('Current password is incorrect.');
      } else if (code === 'auth/requires-recent-login') {
        setPwError('For security, sign out and back in before changing your password.');
      } else {
        setPwError(err instanceof Error ? err.message : 'Could not update password.');
      }
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        icon={Settings}
        title={dict.privacy.heading}
        subtitle="Manage your profile, appearance, language, security diagnostics, data portability, and Firestore deletion controls."
        meta={user ? [user.email || 'Signed in', accountTypeLabel] : [accountTypeLabel]}
        actions={
          user ? (
            <Button variant="outline" leadingIcon={LogOut} onClick={onSignOut}>
              {dict.nav.signOut}
            </Button>
          ) : undefined
        }
      />

      {/* Quick section jump bar */}
      <nav
        aria-label="Settings sections"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] shadow-[0_1px_2px_rgba(16,33,61,0.04)]"
      >
        {(
          [
            { id: 'settings-section-profile', label: 'Profile' },
            { id: 'settings-section-language', label: 'Appearance & Language' },
            { id: 'settings-section-security', label: 'Security & Privacy' },
            { id: 'settings-section-diagnostics', label: 'Diagnostics' },
          ] as const
        ).map((sec) => (
          <a
            key={sec.id}
            href={`#${sec.id}`}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold text-[#475569] dark:text-slate-300 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] hover:text-[#10213D] dark:hover:text-white transition-colors"
          >
            {sec.label}
          </a>
        ))}
      </nav>

      {statusMsg && (
        <Toast
          tone="success"
          message={statusMsg}
          onDismiss={() => setStatusMsg(null)}
        />
      )}

      {errorMsg && (
        <Toast
          tone="danger"
          message={errorMsg}
          onDismiss={() => setErrorMsg(null)}
        />
      )}

      {/* SECTION 1: PROFILE & AVATAR STUDIO */}
      <Card id="settings-section-profile" className="space-y-5">
        <SectionHeader
          title="Profile Identity & Avatar"
          subtitle="Manage your public workspace display name, avatar photo, and account metadata."
        />

        <div className="flex flex-col sm:flex-row sm:items-center gap-5 p-4 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33]/75 border border-[#E2E8F0] dark:border-[#1E3A5F]">
          <UserAvatar
            photoUrl={pendingAvatarPreview || avatarUrl}
            name={displayName || user?.displayName || ''}
            email={user?.email}
            size="xl"
          />

          <div className="flex-1 min-w-0 space-y-2">
            <div>
              <div className="text-base font-bold text-[#10243A] dark:text-white truncate flex flex-wrap items-center gap-2">
                {user ? (
                  displayName || user.displayName ? (
                    <span>{displayName || user.displayName}</span>
                  ) : (
                    <>
                      <span>{user.email?.split('@')[0] || 'Account'}</span>
                      <button
                        type="button"
                        onClick={() => document.getElementById('profile-name')?.focus()}
                        className="text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] hover:underline"
                      >
                        Add your name
                      </button>
                    </>
                  )
                ) : (
                  'Local Session (Not signed in)'
                )}
              </div>
              <div className="text-xs text-[#475569] dark:text-slate-400 truncate">
                {user?.email || 'No account signed in'} · {accountTypeLabel}
              </div>
            </div>

            {user ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  ref={avatarFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarFileSelected}
                  className="hidden"
                />
                <Button
                  variant="outline"
                  size="xs"
                  leadingIcon={Camera}
                  disabled={avatarBusy}
                  onClick={() => avatarFileInputRef.current?.click()}
                >
                  {avatarUrl ? 'Replace Photo' : 'Upload Photo'}
                </Button>

                {pendingAvatarFile && (
                  <>
                    <Button
                      variant="primary"
                      size="xs"
                      leadingIcon={Upload}
                      disabled={avatarBusy}
                      onClick={() => void handleUploadAvatarToCloud()}
                    >
                      {avatarBusy ? 'Uploading...' : 'Save Photo'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={avatarBusy}
                      onClick={() => {
                        setPendingAvatarFile(null);
                        if (pendingAvatarPreview) {
                          URL.revokeObjectURL(pendingAvatarPreview);
                          setPendingAvatarPreview(null);
                        }
                        setAvatarCloudError(null);
                      }}
                    >
                      Cancel preview
                    </Button>
                  </>
                )}

                {avatarUrl && !pendingAvatarFile && (
                  <Button
                    variant="ghost"
                    size="xs"
                    leadingIcon={Trash2}
                    disabled={avatarBusy}
                    onClick={() => void handleRemoveAvatar()}
                    className="text-rose-600 dark:text-rose-400"
                  >
                    Remove
                  </Button>
                )}

                <span className="text-[11px] text-[#475569] dark:text-slate-400">
                  JPG, PNG, or WebP · Max 2 MB
                </span>
              </div>
            ) : (
              <div className="pt-1">
                <Button variant="primary" size="xs" onClick={onSignInClick}>
                  Sign in to upload photo &amp; sync profile
                </Button>
              </div>
            )}

            {avatarUrl && avatarUrl.startsWith('data:') && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                Currently showing a local browser-only avatar preview (not synced to cloud storage).
              </p>
            )}
          </div>
        </div>

        {avatarCloudError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 space-y-2"
          >
            <p>{avatarCloudError}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="xs"
                disabled={avatarBusy}
                onClick={() => void handleSaveAvatarLocalFallback()}
              >
                Use on this browser only (local fallback)
              </Button>
            </div>
          </div>
        )}

        {/* Account Profile Details Form */}
        {user && (
          <form
            id="settings-section-account"
            onSubmit={handleProfileSubmit}
            className="space-y-3.5 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F]"
          >
            {!user.emailVerified && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Your email is not verified yet. Cloud saving requires a verified email address.
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await user.reload();
                        await user.getIdToken(true);
                        if (user.emailVerified) {
                          setStatusMsg('Email verified! Cloud saving is now unlocked.');
                        } else {
                          setErrorMsg(
                            'Email is not marked verified yet. Click the inbox link first.'
                          );
                        }
                      } catch {
                        setErrorMsg('Could not refresh verification status right now.');
                      }
                    }}
                    className="font-semibold underline"
                  >
                    I&apos;ve verified — Refresh
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await sendEmailVerification(user);
                        setStatusMsg(
                          'Verification email resent. Click the link, then press Refresh.'
                        );
                      } catch {
                        setErrorMsg('Could not resend verification email right now.');
                      }
                    }}
                    className="font-semibold underline"
                  >
                    Resend verification email
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="profile-name"
                  className="block text-xs font-medium text-[#10243A] dark:text-slate-300 mb-1"
                >
                  Display name
                </label>
                <Input
                  id="profile-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={120}
                  className="bg-white dark:bg-[#071A33] text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#10243A] dark:text-slate-300 mb-1">
                  Account email
                </label>
                <Input
                  type="email"
                  value={user.email ?? ''}
                  disabled
                  className="text-xs opacity-75"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-role"
                  className="block text-xs font-medium text-[#10243A] dark:text-slate-300 mb-1"
                >
                  Professional role
                </label>
                <Select
                  id="profile-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="bg-white dark:bg-[#071A33] text-xs"
                >
                  {[
                    'Freelancer',
                    'Developer',
                    'Designer',
                    'Writer',
                    'Agency',
                    'Team Leader',
                    'Other',
                  ].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label
                  htmlFor="profile-default-type"
                  className="block text-xs font-medium text-[#10243A] dark:text-slate-300 mb-1"
                >
                  Default project type
                </label>
                <Select
                  id="profile-default-type"
                  value={defaultProjectType}
                  onChange={(e) => setDefaultProjectType(e.target.value as ProjectType)}
                  className="bg-white dark:bg-[#071A33] text-xs"
                >
                  {(Object.keys(PROJECT_TYPE_LABELS) as ProjectType[]).map((pt) => (
                    <option key={pt} value={pt}>
                      {PROJECT_TYPE_LABELS[pt]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div>
              <label
                htmlFor="profile-tz"
                className="block text-xs font-medium text-[#10243A] dark:text-slate-300 mb-1"
              >
                Time zone
              </label>
              <Input
                id="profile-tz"
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                maxLength={80}
                className="sm:w-64 bg-white dark:bg-[#071A33] text-xs"
              />
            </div>

            <Button type="submit" variant="primary" disabled={savingProfile}>
              {savingProfile ? 'Saving...' : 'Save profile'}
            </Button>
          </form>
        )}
      </Card>

      {/* SECTION 2: APPEARANCE & LANGUAGE */}
      <Card id="settings-section-language" className="space-y-4">
        <SectionHeader
          title="Appearance & Interface Language"
          subtitle="Switch light or dark workspace surfaces and interface localization."
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#10243A] dark:text-slate-300">
              Theme
            </span>
            <div className="flex items-center gap-1 p-1 bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl">
              {(
                [
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                  { id: 'system', label: 'System', icon: Monitor },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onThemeModeChange(opt.id)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                      themeMode === opt.id
                        ? 'bg-[#2563EB] text-white shadow-xs'
                        : 'text-[#475569] dark:text-slate-400 hover:text-[#10243A] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-ui-lang"
              className="block text-xs font-medium text-[#10243A] dark:text-slate-300"
            >
              Interface language (Arabic enables RTL layout)
            </label>
            <Select
              id="settings-ui-lang"
              value={uiLanguage}
              onChange={(e) => onUiLanguageChange(e.target.value as SupportedUiLanguage)}
              className="bg-white dark:bg-[#071A33] text-xs"
            >
              {UI_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label} — {opt.nativeLabel}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {onSidebarThemeChange && (
          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[#10243A] dark:text-white">
                Sidebar Style
              </div>
              <p className="text-[11px] text-[#475569] dark:text-slate-300">
                Choose a deep navy sidebar (default) or a high-contrast light sidebar.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl">
              {(
                [
                  { id: 'dark', label: 'Dark Navy' },
                  { id: 'light', label: 'Light' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSidebarThemeChange(opt.id)}
                  aria-pressed={sidebarTheme === opt.id}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                    sidebarTheme === opt.id
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {onReplayIntro && (
          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[#10243A] dark:text-white">
                Product Introduction
              </div>
              <p className="text-[11px] text-[#475569] dark:text-slate-400">
                Revisit the animated BriefReady launch walkthrough and 8-step scope story anytime.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={Play}
              onClick={onReplayIntro}
            >
              Replay Introduction
            </Button>
          </div>
        )}
      </Card>

      {/* SECTION 3: PASSWORD & PRIVACY / DATA CONTROLS */}
      <Card id="settings-section-security" className="space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#2563EB] dark:text-[#22D3EE]" />
          <h2 className="text-sm font-bold text-[#10243A] dark:text-white">
            Security, Privacy Modes &amp; Data Controls
          </h2>
        </div>

        {/* Password change for Email/Password users */}
        {user && (
          <div className="p-4 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33]/75 border border-[#E2E8F0] dark:border-[#1E3A5F] space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#10243A] dark:text-white">
              <KeyRound className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#22D3EE]" />
              <span>Password &amp; Authentication</span>
            </div>

            {hasPasswordProvider ? (
              <form onSubmit={handlePasswordChange} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <Input
                    type="password"
                    value={currentPw}
                    onChange={(e) => setCurrentPw(e.target.value)}
                    required
                    placeholder="Current password"
                    aria-label="Current password"
                    className="bg-white dark:bg-[#0B2545] text-xs"
                  />
                  <Input
                    type="password"
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    required
                    minLength={6}
                    placeholder="New password (6+ chars)"
                    aria-label="New password"
                    className="bg-white dark:bg-[#0B2545] text-xs"
                  />
                  <Input
                    type="password"
                    value={confirmNewPw}
                    onChange={(e) => setConfirmNewPw(e.target.value)}
                    required
                    minLength={6}
                    placeholder="Confirm new password"
                    aria-label="Confirm new password"
                    className="bg-white dark:bg-[#0B2545] text-xs"
                  />
                </div>
                {pwError && (
                  <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                    {pwError}
                  </p>
                )}
                {pwMsg && (
                  <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
                    {pwMsg}
                  </p>
                )}
                <Button type="submit" variant="primary" size="xs" disabled={pwBusy}>
                  {pwBusy ? 'Updating...' : 'Update password'}
                </Button>
              </form>
            ) : (
              <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
                This session is authenticated with Google Sign-In. Password and multi-factor
                security are managed directly through your Google Account.
              </p>
            )}
          </div>
        )}

        <div className="space-y-3 text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
          <div className="p-4 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33]/75 border border-[#E2E8F0] dark:border-[#1E3A5F] space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#10243A] dark:text-white">
              What is stored and who can see it
            </h3>
            <ul className="space-y-2 list-disc list-inside">
              <li>
                <strong className="text-[#10243A] dark:text-white">Saved projects:</strong>{' '}
                Owner-only in your private Cloud Firestore workspace under your authenticated
                UID. Raw client request text is stored only when you click Save and confirm.
              </li>
              <li>
                <strong className="text-[#10243A] dark:text-white">Client review links:</strong>{' '}
                A brief snapshot (verified items, deliverables, open questions, clarity score —
                never your email, raw client message, or owner UID) is stored on the server and
                is visible to <strong>anyone who has the link</strong> until revoked or it
                expires (default 14 days).
              </li>
              <li>
                <strong className="text-[#10243A] dark:text-white">AI requests:</strong>{' '}
                Text is sent to Google’s Gemini API only after sign-in and your explicit consent.{' '}
                {AI_CONFIG.retentionNotice} BriefReady’s server never logs submitted client text.
              </li>
              <li>
                <strong className="text-[#10243A] dark:text-white">
                  Browser localStorage:
                </strong>{' '}
                Stores only UI preferences (<code>briefready_theme</code>,{' '}
                <code>briefready_lang</code>, <code>briefready_intro_skipped</code>, and an
                optional local avatar image fallback) — never client request text.
              </li>
            </ul>
          </div>

          <p>{dict.privacy.localModeNote}</p>
          <p>{dict.privacy.savedModeNote}</p>
        </div>

        <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-[#10243A] dark:text-white">
              Project Portability (JSON)
            </div>
            <div className="text-[11px] text-[#475569] dark:text-slate-300">
              Download your active project or import a validated BriefReady export file (max 2 MB).
            </div>
          </div>
          <PortabilityButtonsRow
            canDownloadCurrent={Boolean(activeAnalysis) || projects.length > 0}
            onDownloadCurrent={() => {
              if (activeAnalysis) {
                downloadPortableProjectFile({
                  title:
                    activeProjectTitle ||
                    `${PROJECT_TYPE_LABELS[activeAnalysis.projectType]} Brief`,
                  status: 'draft',
                  analysis: activeAnalysis,
                });
                setStatusMsg('Project JSON file downloaded (sensitive tokens stripped).');
                return;
              }
              if (projects.length > 0) {
                downloadPortableProjectFile(projects[0]);
                setStatusMsg(`Downloaded “${projects[0].title}” as portable JSON.`);
              }
            }}
            onOpenImport={() => setImportProjectModalOpen(true)}
          />
        </div>

        {user && (
          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#10243A] dark:text-white">
                  Export all personal data (JSON)
                </div>
                <div className="text-[11px] text-[#475569] dark:text-slate-400 tabular-nums">
                  Downloads your profile, {projects.length} saved project(s), and audit history.
                </div>
              </div>
              <Button
                variant="outline"
                size="xs"
                leadingIcon={Download}
                disabled={busyAction !== null}
                onClick={async () => {
                  setBusyAction('export');
                  setErrorMsg(null);
                  try {
                    await onExportPersonalData();
                    setStatusMsg('Personal data JSON export downloaded.');
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
                  } finally {
                    setBusyAction(null);
                  }
                }}
              >
                {busyAction === 'export' ? 'Exporting...' : 'Download JSON'}
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
              <div>
                <div className="text-xs font-semibold text-[#10243A] dark:text-white">
                  Delete all saved projects
                </div>
                <div className="text-[11px] text-[#475569] dark:text-slate-400 tabular-nums">
                  Recursively deletes all {projects.length} saved project(s) and their audit logs.
                </div>
              </div>
              <Button
                variant="outline"
                size="xs"
                leadingIcon={Trash2}
                disabled={busyAction !== null || projects.length === 0}
                onClick={() => setConfirmDeleteAll(true)}
                className="border-rose-300 dark:border-rose-900 text-rose-700 dark:text-rose-400"
              >
                Delete all projects
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
              <div>
                <div className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                  Delete account and all associated data
                </div>
                <div className="text-[11px] text-[#475569] dark:text-slate-400">
                  Permanently deletes your projects, history subcollections, profile document, and
                  Firebase Auth account.
                </div>
              </div>
              <Button
                variant="danger"
                size="xs"
                leadingIcon={AlertTriangle}
                disabled={busyAction !== null}
                onClick={() => setConfirmDeleteAccount(true)}
              >
                Delete account
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* SECTION 4: SECURITY & ENGINE DIAGNOSTICS */}
      <Card
        id="settings-section-diagnostics"
        data-testid="settings-diagnostics-section"
        className="space-y-4"
      >
        <SectionHeader
          title="Engine Verification & Diagnostics"
          subtitle="Run the local deterministic verification suite directly in your browser without sending any data over the network."
        />
        <TrustSelfTestPanel />
      </Card>

      {/* Confirm Delete All Projects Modal */}
      <Modal
        open={confirmDeleteAll}
        onClose={() => setConfirmDeleteAll(false)}
        title={`Delete all ${projects.length} saved project(s)?`}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmDeleteAll(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                setConfirmDeleteAll(false);
                setBusyAction('deleteAll');
                setErrorMsg(null);
                try {
                  await onDeleteAllProjects();
                  setStatusMsg('All saved projects and history have been deleted.');
                } catch (err) {
                  setErrorMsg(err instanceof Error ? err.message : 'Deletion failed.');
                } finally {
                  setBusyAction(null);
                }
              }}
            >
              Confirm delete all
            </Button>
          </>
        }
      >
        <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
          This permanently deletes every saved project and audit history event in your account.
          This cannot be undone.
        </p>
      </Modal>

      {/* Confirm Delete Account Modal */}
      <Modal
        open={confirmDeleteAccount}
        onClose={() => setConfirmDeleteAccount(false)}
        title="Permanently delete your BriefReady account?"
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmDeleteAccount(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                setConfirmDeleteAccount(false);
                setBusyAction('deleteAccount');
                setErrorMsg(null);
                try {
                  await onDeleteAccount();
                  setStatusMsg(
                    'Your account and all associated data have been permanently deleted.'
                  );
                } catch (err) {
                  const msg = err instanceof Error ? err.message : 'Account deletion failed.';
                  setErrorMsg(
                    msg.includes('requires-recent-login')
                      ? 'For security, please sign out and sign back in, then click Delete account again.'
                      : msg
                  );
                } finally {
                  setBusyAction(null);
                }
              }}
            >
              Permanently delete account
            </Button>
          </>
        }
      >
        <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
          All saved projects, audit logs, and your profile will be wiped from Cloud Firestore, and
          your authentication account will be removed. If Firebase requires recent login, sign out
          and back in before retrying.
        </p>
      </Modal>

      <ProjectImportModal
        open={importProjectModalOpen}
        onClose={() => setImportProjectModalOpen(false)}
        onConfirmImport={async (imported) => {
          if (onImportProject) {
            await onImportProject(imported);
            setStatusMsg(`Imported “${imported.title}” into your workspace.`);
          }
        }}
      />
    </div>
  );
};
