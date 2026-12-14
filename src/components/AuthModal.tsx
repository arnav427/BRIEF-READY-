import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  auth,
  registerWithEmailPassword,
  resendVerificationEmail,
  resetPasswordWithEmail,
  signInWithEmailPassword,
  signInWithGoogle,
} from '../firebase/firebase';
import type { ProjectType, SupportedUiLanguage, UserProfile } from '../engine/types';
import { PROJECT_TYPE_LABELS } from '../engine/brief';
import { UI_LANGUAGE_OPTIONS } from '../i18n';
import { BRAND_NAME, BRAND_TAGLINE, BrandMark } from './BrandMark';
import firebaseConfig from '../../firebase-applet-config.json';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => void;
}

function formatFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing. You can try again anytime.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and retry.';
    case 'auth/operation-not-allowed':
      return `Email/Password sign-up is not yet turned on in Firebase Console for "${firebaseConfig.projectId}". Open Firebase Console → Authentication → Sign-in method → Enable Email/Password, or use Continue with Google now.`;
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Double-check your credentials or reset your password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Wait a few minutes before trying again.';
    default:
      return err instanceof Error
        ? err.message
        : 'Authentication failed. Please try again.';
  }
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pendingVerification, setPendingVerification] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Escape key support when AuthModal is open
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loading) {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, loading]);

  // Browser back-button integration: pressing Back closes AuthModal without page reload or losing state
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;

    if (!pushedHistoryRef.current) {
      try {
        window.history.pushState(
          { ...(window.history.state ?? {}), briefreadyAuthModal: true },
          ''
        );
        pushedHistoryRef.current = true;
      } catch {
        pushedHistoryRef.current = false;
      }
    }

    const handlePopState = () => {
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false;
        if (window.history.state?.briefreadyAuthModal) {
          try {
            window.history.back();
          } catch {
            // Ignore history cleanup failure in sandboxed frames
          }
        }
      }
    };
  }, [open]);

  const switchMode = (nextMode: 'login' | 'register' | 'reset') => {
    setMode(nextMode);
    setPendingVerification(false);
    setError(null);
    setInfo(null);
    if (nextMode !== mode) {
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);
    }
    scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoogleSignIn = async () => {
    if (loading) return;
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      onAuthenticated();
      onClose();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setInfo(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }

    if (mode === 'reset') {
      setLoading(true);
      try {
        await resetPasswordWithEmail(trimmedEmail);
        setInfo('Password reset link sent. Check your inbox and spam folder.');
      } catch (err) {
        setError(formatFirebaseAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'register') {
      if (!fullName.trim()) {
        setError('Enter your full name.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (!acceptedTerms) {
        setError('Please confirm that you understand the privacy model before creating an account.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmailPassword(trimmedEmail, password);
        onAuthenticated();
        onClose();
      } else {
        await registerWithEmailPassword(fullName, trimmedEmail, password);
        setPendingVerification(true);
        setInfo(
          'Account created! We sent a verification link to your email. Click it, then choose "Check verification status" below (or continue in temporary mode).'
        );
        onAuthenticated();
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setResendingVerification(true);
    setError(null);
    try {
      await resendVerificationEmail(auth.currentUser);
      setInfo('Verification email resent. Check your inbox and spam folder.');
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setResendingVerification(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    setError(null);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      if (auth.currentUser.emailVerified) {
        setPendingVerification(false);
        onAuthenticated();
        onClose();
      } else {
        setInfo('Email is not marked verified yet. Click the link in your inbox, then check again.');
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const passwordsMismatch =
    mode === 'register' && confirmPassword.length > 0 && password !== confirmPassword;
  const passwordsMatch =
    mode === 'register' &&
    password.length >= 6 &&
    confirmPassword.length >= 6 &&
    password === confirmPassword;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="auth-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !loading) {
              onClose();
            }
          }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#071A33]/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="br-auth-dialog flex flex-col w-full sm:max-w-[460px] bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
          >
            {/* Compact Sticky Auth Header */}
            <div className="shrink-0 bg-white/95 dark:bg-[#0B2545]/95 border-b border-[#E2E8F0] dark:border-[#1E3A5F] px-4 sm:px-6 pt-3.5 pb-4 space-y-3">
              {/* Top Navigation Bar: Back to Workspace + Close */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  title="Back to workspace"
                  aria-label="Back to workspace"
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 -ml-1.5 rounded-xl text-xs font-semibold text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                >
                  <ArrowLeft className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8]" aria-hidden="true" />
                  <span>Back</span>
                </button>

                <div className="flex items-center gap-2 min-w-0">
                  <BrandMark className="w-7 h-7" decorative={false} />
                  <div className="leading-tight min-w-0">
                    <div className="text-sm font-extrabold tracking-tight text-[#071A33] dark:text-white truncate">
                      {BRAND_NAME}
                    </div>
                    <div className="text-[11px] font-semibold text-[#2563EB] dark:text-[#38BDF8] truncate">
                      {BRAND_TAGLINE}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close sign in dialog"
                  title="Close"
                  className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] -mr-1.5 rounded-xl text-[#475569] hover:text-[#10243A] dark:text-slate-400 dark:hover:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Compact Title & Explanation */}
              <div className="text-center space-y-0.5">
                <h2
                  id="auth-modal-title"
                  className="text-base sm:text-lg font-bold tracking-tight text-[#10243A] dark:text-white"
                >
                  {mode === 'login'
                    ? 'Sign in to your workspace'
                    : mode === 'register'
                      ? 'Create your account'
                      : 'Reset password'}
                </h2>
                <p className="text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
                  Temporary analysis works without signing in. Sign in to save projects privately.
                </p>
              </div>

              {/* Mode Switch Tabs */}
              {mode !== 'reset' ? (
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="flex items-center gap-1 p-1 bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'login'}
                    onClick={() => switchMode('login')}
                    className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all duration-150 ${
                      mode === 'login'
                        ? 'bg-[#2563EB] text-white shadow-xs'
                        : 'text-[#475569] dark:text-slate-400 hover:text-[#10243A] dark:hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    onClick={() => switchMode('register')}
                    className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all duration-150 ${
                      mode === 'register'
                        ? 'bg-[#2563EB] text-white shadow-xs'
                        : 'text-[#475569] dark:text-slate-400 hover:text-[#10243A] dark:hover:text-white'
                    }`}
                  >
                    Sign Up
                  </button>
                </div>
              ) : (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] hover:underline"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Return to Sign In</span>
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable Auth Body */}
            <div
              ref={scrollBodyRef}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain scroll-smooth px-4 sm:px-6 py-4 sm:py-5 pb-6 space-y-4"
            >
              {mode !== 'reset' && (
                <>
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={loading}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] hover:border-[#2563EB]/40 transition-all duration-150 disabled:opacity-60"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </button>

                  <div className="flex items-center gap-3 text-xs text-[#475569] dark:text-slate-400">
                    <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#1E3A5F]" />
                    <span>or continue with email</span>
                    <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#1E3A5F]" />
                  </div>
                </>
              )}

              <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
                {mode === 'register' && (
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="block text-xs font-semibold text-[#10243A] dark:text-slate-200 mb-1.5"
                    >
                      Full name
                    </label>
                    <div className="relative">
                      <UserIcon
                        className="w-4 h-4 text-[#475569] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="auth-fullname"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        required
                        maxLength={120}
                        placeholder="Alex Rivera"
                        className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-sm rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/50 dark:bg-[#071A33] text-[#10243A] dark:text-white focus:bg-white dark:focus:bg-[#071A33] focus:outline-none focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 dark:focus:border-[#06B6D4] dark:focus:ring-[#06B6D4]/20 transition-all duration-150"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-semibold text-[#10243A] dark:text-slate-200 mb-1.5"
                  >
                    Email address
                  </label>
                  <div className="relative">
                    <Mail
                      className="w-4 h-4 text-[#475569] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="you@studio.com"
                      className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-sm rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/50 dark:bg-[#071A33] text-[#10243A] dark:text-white focus:bg-white dark:focus:bg-[#071A33] focus:outline-none focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 dark:focus:border-[#06B6D4] dark:focus:ring-[#06B6D4]/20 transition-all duration-150"
                    />
                  </div>
                </div>

                {mode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-semibold text-[#10243A] dark:text-slate-200"
                      >
                        Password
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => switchMode('reset')}
                          className="text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] hover:underline"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-[#475569] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={6}
                        placeholder="Minimum 6 characters"
                        className="w-full min-h-[42px] pl-10 pr-11 py-2 text-sm rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/50 dark:bg-[#071A33] text-[#10243A] dark:text-white focus:bg-white dark:focus:bg-[#071A33] focus:outline-none focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 dark:focus:border-[#06B6D4] dark:focus:ring-[#06B6D4]/20 transition-all duration-150"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#475569] hover:text-[#10243A] dark:text-slate-400 dark:hover:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {mode === 'register' && (
                      <p className="text-[11px] text-[#475569] dark:text-slate-400 mt-1">
                        Use at least 6 characters; mix letters, numbers, and symbols for stronger account security.
                      </p>
                    )}
                  </div>
                )}

                {mode === 'register' && (
                  <>
                    <div>
                      <label
                        htmlFor="auth-confirm-password"
                        className="block text-xs font-semibold text-[#10243A] dark:text-slate-200 mb-1.5"
                      >
                        Confirm password
                      </label>
                      <div className="relative">
                        <Lock
                          className="w-4 h-4 text-[#475569] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="auth-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                          minLength={6}
                          placeholder="Re-enter password"
                          className={`w-full min-h-[42px] pl-10 pr-11 py-2 text-sm rounded-xl border bg-[#F5F8FD]/50 dark:bg-[#071A33] text-[#10243A] dark:text-white focus:bg-white dark:focus:bg-[#071A33] focus:outline-none focus:ring-3 transition-all duration-150 ${
                            passwordsMismatch
                              ? 'border-rose-400 dark:border-rose-600 focus:border-rose-500 focus:ring-rose-500/15'
                              : 'border-[#E2E8F0] dark:border-[#1E3A5F] focus:border-[#2563EB] focus:ring-[#2563EB]/15 dark:focus:border-[#06B6D4] dark:focus:ring-[#06B6D4]/20'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((v) => !v)}
                          aria-label={
                            showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                          }
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#475569] hover:text-[#10243A] dark:text-slate-400 dark:hover:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {passwordsMismatch && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                          Passwords do not match yet.
                        </p>
                      )}
                      {passwordsMatch && (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>Passwords match</span>
                        </p>
                      )}
                    </div>

                    <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/70 dark:bg-[#071A33]/70 text-xs text-[#475569] dark:text-slate-300 leading-relaxed cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-[#1E3A5F] accent-[#2563EB] shrink-0"
                      />
                      <span>
                        I understand that saved projects are stored privately under my account in Cloud Firestore and can be exported or permanently deleted at any time.
                      </span>
                    </label>
                  </>
                )}

                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 leading-relaxed flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                {info && (
                  <div
                    role="status"
                    className="p-3.5 rounded-xl bg-[#2563EB]/[0.08] dark:bg-[#2563EB]/20 border border-[#2563EB]/25 text-xs text-[#10243A] dark:text-slate-200 leading-relaxed space-y-2.5"
                  >
                    <p>{info}</p>
                    {pendingVerification && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => void handleCheckVerification()}
                          className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white font-semibold hover:bg-[#1D4ED8] transition-colors disabled:opacity-60"
                        >
                          Check verification status
                        </button>
                        <button
                          type="button"
                          disabled={resendingVerification}
                          onClick={() => void handleResendVerification()}
                          className="px-3 py-1.5 rounded-lg border border-[#2563EB]/40 text-[#2563EB] dark:text-[#38BDF8] font-medium hover:bg-[#2563EB]/10 transition-colors disabled:opacity-60"
                        >
                          {resendingVerification ? 'Sending...' : 'Resend email'}
                        </button>
                        <button
                          type="button"
                          onClick={onClose}
                          className="px-2.5 py-1.5 rounded-lg text-[#475569] dark:text-slate-300 hover:underline font-medium"
                        >
                          Continue to workspace
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white shadow-sm hover:brightness-110 transition-all duration-150 disabled:opacity-60 inline-flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
                  <span>
                    {loading
                      ? 'Please wait...'
                      : mode === 'login'
                        ? 'Sign In'
                        : mode === 'register'
                          ? 'Create Account'
                          : 'Send Reset Link'}
                  </span>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                  {mode === 'login' ? (
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="font-semibold text-[#2563EB] dark:text-[#38BDF8] hover:underline"
                    >
                      Need an account? Sign Up
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-[#2563EB] dark:text-[#38BDF8] hover:underline"
                    >
                      Already have an account? Sign In
                    </button>
                  )}
                  <span className="inline-flex items-center gap-1 text-[#475569] dark:text-slate-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#06B6D4]" aria-hidden="true" />
                    <span>Firebase Auth</span>
                  </span>
                </div>
              </form>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface OnboardingModalProps {
  open: boolean;
  initialProfile: UserProfile;
  onComplete: (updated: UserProfile) => Promise<void>;
  onSkip: () => void;
}

const ROLES = [
  'Freelancer',
  'Developer',
  'Designer',
  'Writer',
  'Agency',
  'Team Leader',
  'Other',
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  initialProfile,
  onComplete,
  onSkip,
}) => {
  const [step, setStep] = useState(1);
  const [role, setRole] = useState(initialProfile.professionalRole || 'Freelancer');
  const [lang, setLang] = useState<SupportedUiLanguage>(initialProfile.preferredLanguage || 'en');
  const [projectType, setProjectType] = useState<ProjectType>(
    initialProfile.defaultProjectType || 'website'
  );
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleFinish = async () => {
    setSaving(true);
    try {
      await onComplete({
        ...initialProfile,
        professionalRole: role,
        preferredLanguage: lang,
        defaultProjectType: projectType,
        onboardingCompleted: true,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071A33]/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="br-auth-dialog flex flex-col w-full max-w-lg bg-white dark:bg-[#0B2545] border border-slate-200 dark:border-[#1E3A5F] rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 pt-5 pb-3 flex items-center justify-between border-b border-slate-200/80 dark:border-[#1E3A5F] shrink-0">
          <span className="text-xs font-semibold text-[#2563EB] dark:text-[#22D3EE] tabular-nums">
            Step {step} of 4 · Workspace setup
          </span>
          <button
            type="button"
            onClick={onSkip}
            className="text-xs text-[#475569] hover:text-[#14243A] dark:text-slate-400 dark:hover:text-white"
          >
            Skip for now
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 space-y-4">
          {step === 1 && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <BrandMark className="w-9 h-9" />
                <h2
                  id="onboarding-title"
                  className="text-xl font-bold text-[#14243A] dark:text-white"
                >
                  Welcome to BriefReady
                </h2>
              </div>
              <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed">
                BriefReady separates verified client statements from vague wording and missing decisions so you never treat an assumption as a confirmed requirement.
              </p>
              <div>
                <label className="block text-xs font-semibold text-[#14243A] dark:text-slate-300 mb-2">
                  Select your professional role
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ROLES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRole(r)}
                      className={`px-3 py-2 text-xs font-medium rounded-xl border text-left transition-colors ${
                        role === r
                          ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#22D3EE]'
                          : 'border-slate-200 dark:border-[#1E3A5F] text-[#14243A] dark:text-slate-300 hover:bg-[#F4F7FC] dark:hover:bg-[#13325C]'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <h2
                id="onboarding-title"
                className="text-xl font-bold text-[#14243A] dark:text-white"
              >
                Preferred interface language
              </h2>
              <p className="text-sm text-[#475569] dark:text-slate-300">
                You can switch languages anytime. Client quotations always stay verbatim in their original script.
              </p>
              <div className="space-y-2">
                {UI_LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setLang(opt.code)}
                    className={`w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-xl border transition-colors ${
                      lang === opt.code
                        ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#22D3EE] font-semibold'
                        : 'border-slate-200 dark:border-[#1E3A5F] text-[#14243A] dark:text-slate-300 hover:bg-[#F4F7FC] dark:hover:bg-[#13325C]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="text-xs text-[#475569] dark:text-slate-400">
                      {opt.nativeLabel}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <h2
                id="onboarding-title"
                className="text-xl font-bold text-[#14243A] dark:text-white"
              >
                Default project category
              </h2>
              <p className="text-sm text-[#475569] dark:text-slate-300">
                Determines the default Readiness Check checklist pack. You can switch it per analysis.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(Object.keys(PROJECT_TYPE_LABELS) as ProjectType[]).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setProjectType(pt)}
                    className={`px-3 py-2 text-xs font-medium rounded-xl border text-left transition-colors ${
                      projectType === pt
                        ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#22D3EE]'
                        : 'border-slate-200 dark:border-[#1E3A5F] text-[#14243A] dark:text-slate-300 hover:bg-[#F4F7FC] dark:hover:bg-[#13325C]'
                    }`}
                  >
                    {PROJECT_TYPE_LABELS[pt]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <h2
                id="onboarding-title"
                className="text-xl font-bold text-[#14243A] dark:text-white"
              >
                Privacy-first workspace model
              </h2>
              <div className="space-y-2.5 text-sm text-[#475569] dark:text-slate-300 leading-relaxed">
                <p>
                  <strong className="text-[#14243A] dark:text-white">Temporary analysis by default:</strong>{' '}
                  Rule-based analysis runs strictly in your browser with zero network transmission and no automatic saving.
                </p>
                <p>
                  <strong className="text-[#14243A] dark:text-white">Opt-in AI assistance:</strong>{' '}
                  Gemini AI only runs when you toggle it on and approve the consent prompt showing the exact text sent.
                </p>
                <p>
                  <strong className="text-[#14243A] dark:text-white">Explicit cloud saving:</strong>{' '}
                  Projects are stored under your private UID only when you confirm Save, and you can export or permanently delete all data anytime.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 flex items-center justify-between border-t border-slate-200 dark:border-[#1E3A5F] bg-[#F5F8FD]/60 dark:bg-[#071A33]/60 shrink-0">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              className="px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#1E3A5F] text-[#14243A] dark:text-slate-300 hover:bg-[#F4F7FC] dark:hover:bg-[#13325C]"
            >
              Back
            </button>
          ) : (
            <div />
          )}

          {step < 4 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
            >
              Continue
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleFinish}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white hover:brightness-110 disabled:opacity-60"
            >
              {saving ? 'Opening workspace...' : 'Open My Workspace'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
