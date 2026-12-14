import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { ProjectType, SavedProject, SupportedUiLanguage, UserProfile } from '../engine/core';
import { auth, testFirestoreConnection } from '../firebase/firebase';
import {
  getLocalAvatarFallback,
  getUserProfile,
  listUserProjects,
} from '../firebase/projectStore';

function formatSafeFirestoreUiError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : '';
  if (!raw) return fallback;
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (
        typeof parsed?.error === 'string' &&
        (parsed.error.toLowerCase().includes('permission') ||
          parsed.error.includes('PERMISSION_DENIED'))
      ) {
        return 'Permission denied while accessing your saved projects. Confirm your account is verified.';
      }
    } catch {
      // Ignore parse failure
    }
    return fallback;
  }
  return raw.length <= 200 ? raw : fallback;
}

interface UseAuthAndProfileOptions {
  initialUiLanguage: SupportedUiLanguage;
  initialProjectType: ProjectType;
  onApplyProfilePreferences: (prefs: {
    preferredLanguage: SupportedUiLanguage;
    defaultProjectType: ProjectType;
  }) => void;
}

export function useAuthAndProfile({
  initialUiLanguage,
  initialProjectType,
  onApplyProfilePreferences,
}: UseAuthAndProfileOptions) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const latestUidRef = useRef<string | null>(null);

  const refreshProjects = useCallback(async (uid: string) => {
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const list = await listUserProjects(uid);
      if (latestUidRef.current !== uid) {
        return;
      }
      setProjects(list);
    } catch (err) {
      if (latestUidRef.current === uid) {
        setProjectsError(
          formatSafeFirestoreUiError(err, 'Could not load saved projects right now.')
        );
      }
    } finally {
      if (latestUidRef.current === uid || latestUidRef.current === null) {
        setProjectsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const activeUid = currentUser?.uid ?? null;
      latestUidRef.current = activeUid;

      setUser(currentUser);
      setAuthReady(true);

      // Immediately clear previous account data before async profile/project fetches settle
      setProfile(null);
      setAvatarUrl(null);
      setProjects([]);
      setProjectsError(null);
      setShowOnboarding(false);

      if (currentUser) {
        try {
          const existingProfile = await getUserProfile(currentUser.uid);
          if (latestUidRef.current !== currentUser.uid) return;

          if (existingProfile) {
            setProfile(existingProfile);
            onApplyProfilePreferences({
              preferredLanguage: existingProfile.preferredLanguage,
              defaultProjectType: existingProfile.defaultProjectType,
            });
            setAvatarUrl(
              existingProfile.photoUrl ??
                currentUser.photoURL ??
                getLocalAvatarFallback(currentUser.uid)
            );
          } else {
            const draftProfile: UserProfile = {
              uid: currentUser.uid,
              displayName: currentUser.displayName || '',
              email: currentUser.email || '',
              preferredLanguage: initialUiLanguage,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
              professionalRole: 'Freelancer',
              defaultProjectType: initialProjectType,
              photoUrl: currentUser.photoURL ?? null,
              onboardingCompleted: false,
            };
            setProfile(draftProfile);
            setAvatarUrl(currentUser.photoURL ?? getLocalAvatarFallback(currentUser.uid));
            if (currentUser.emailVerified) {
              setShowOnboarding(true);
            }
          }
          await refreshProjects(currentUser.uid);
        } catch (err) {
          if (latestUidRef.current === currentUser.uid) {
            setProjectsError(
              formatSafeFirestoreUiError(err, 'Could not initialize your account.')
            );
          }
        }
      } else {
        setProjectsLoading(false);
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshProjects]);

  return {
    user,
    authReady,
    profile,
    setProfile,
    avatarUrl,
    setAvatarUrl,
    showOnboarding,
    setShowOnboarding,
    projects,
    setProjects,
    projectsLoading,
    projectsError,
    refreshProjects,
  };
}
