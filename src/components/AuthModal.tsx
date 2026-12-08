import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, User as UserIcon, X } from 'lucide-react';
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
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pendingVerification, setPendingVerification] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);

  if (!open) return null;

  const switchMode = (nextMode: 'login' | 'register' | 'reset') => {
    setMode(nextMode);
    setPendingVerification(false);
    setError(null);
    setInfo(null);
    if (nextMode !== mode) {
      setPassword('');
      setConfirmPassword('');
    }
  };

  const handleGoogleSignIn = async () => {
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071A33]/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full max-w-md bg-white dark:bg-[#0B2545] border border-slate-200 dark:border-[#1E3A5F] rounded-2xl shadow-2xl p-6 space-y-5">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute right-4 top-4 p-1.5 rounded-lg text-slate-500 hover:text-[#14243A] dark:text-slate-400 dark:hover:text-white hover:bg-[#F4F7FC] dark:hover:bg-[#13325C] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center pt-1 space-y-2">
          <BrandMark className="w-12 h-12" decorative={false} />
          <div className="space-y-0.5">
            <div className="text-lg font-extrabold tracking-tight text-[#071A33] dark:text-white">
              {BRAND_NAME}
            </div>
            <p className="text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8]">
              {BRAND_TAGLINE}
            </p>
          </div>
          <div className="pt-1">
            <h2
              id="auth-modal-title"
              className="text-base font-bold text-[#14243A] dark:text-white"
            >
              {mode === 'login'
                ? 'Sign in to your workspace'
                : mode === 'register'
                  ? 'Create your account'
                  : 'Reset password'}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              Temporary analysis works without signing in. Sign in only when you want to save projects privately.
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Authentication mode"
          className="flex items-center gap-1 p-1 bg-[#F4F7FC] dark:bg-[#071A33] border border-slate-200 dark:border-[#1E3A5F] rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => switchMode('login')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
              mode === 'login'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'text-[#64748B] dark:text-slate-400 hover:text-[#14243A] dark:hover:text-white'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => switchMode('register')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
              mode === 'register'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'text-[#64748B] dark:text-slate-400 hover:text-[#14243A] dark:hover:text-white'
            }`}
          >
            Sign Up
          </button>
        </div>

        {mode !== 'reset' && (
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#14243A] dark:text-white hover:bg-[#F4F7FC] dark:hover:bg-[#13325C] transition-colors disabled:opacity-60"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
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
        )}

        {mode !== 'reset' && (
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <div className="h-px flex-1 bg-slate-200 dark:bg-[#1E3A5F]" />
            <span>or email</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-[#1E3A5F]" />
          </div>
        )}

        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-fullname"
                className="block text-xs font-medium text-[#14243A] dark:text-slate-300 mb-1"
              >
                Full name
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  id="auth-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  maxLength={120}
                  placeholder="Alex Rivera"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#14243A] dark:text-white"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-medium text-[#14243A] dark:text-slate-300 mb-1"
            >
              Email address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="you@studio.com"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#14243A] dark:text-white"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[#14243A] dark:text-slate-300 mb-1"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-9 pr-10 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#14243A] dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-[#14243A] dark:hover:text-white p-0.5"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {mode === 'register' && (
            <>
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-[#14243A] dark:text-slate-300 mb-1"
                >
                  Confirm password
                </label>
                <input
                  id="auth-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="Re-enter password"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#14243A] dark:text-white"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#64748B] dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 dark:border-[#1E3A5F] accent-[#2563EB]"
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
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
            >
              {error}
            </div>
          )}

          {info && (
            <div
              role="status"
              className="p-3 rounded-xl bg-[#2563EB]/10 dark:bg-[#2563EB]/20 border border-[#2563EB]/30 text-xs text-[#14243A] dark:text-slate-200 leading-relaxed space-y-2.5"
            >
              <p>{info}</p>
              {pendingVerification && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleCheckVerification()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#2563EB] text-white font-semibold hover:bg-[#1D4ED8] transition-colors disabled:opacity-60"
                  >
                    Check verification status
                  </button>
                  <button
                    type="button"
                    disabled={resendingVerification}
                    onClick={() => void handleResendVerification()}
                    className="px-2.5 py-1.5 rounded-lg border border-[#2563EB]/40 text-[#2563EB] dark:text-[#38BDF8] font-medium hover:bg-[#2563EB]/10 transition-colors disabled:opacity-60"
                  >
                    {resendingVerification ? 'Sending...' : 'Resend email'}
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-2.5 py-1.5 rounded-lg text-[#64748B] dark:text-slate-300 hover:underline font-medium"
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
            className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white hover:brightness-110 transition-all disabled:opacity-60"
          >
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Send Reset Link'}
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
            {mode === 'login' ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => switchMode('reset')}
                  className="font-medium text-[#2563EB] dark:text-[#22D3EE] hover:underline"
                >
                  Forgot password?
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-medium text-[#2563EB] dark:text-[#22D3EE] hover:underline"
                >
                  Create account
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-medium text-[#2563EB] dark:text-[#22D3EE] hover:underline"
              >
                Already have an account? Sign In
              </button>
            )}
            <span className="inline-flex items-center gap-1 text-[#64748B] dark:text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-[#06B6D4]" /> Firebase Auth
            </span>
          </div>
        </form>
      </div>
    </div>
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
      <div className="w-full max-w-lg bg-white dark:bg-[#0B2545] border border-slate-200 dark:border-[#1E3A5F] rounded-2xl shadow-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#2563EB] dark:text-[#22D3EE] tabular-nums">
            Step {step} of 4 · Workspace setup
          </span>
          <button
            type="button"
            onClick={onSkip}
            className="text-xs text-[#64748B] hover:text-[#14243A] dark:text-slate-400 dark:hover:text-white"
          >
            Skip for now
          </button>
        </div>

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
            <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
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
            <p className="text-sm text-[#64748B] dark:text-slate-300">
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
                  <span className="text-xs text-[#64748B] dark:text-slate-400">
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
            <p className="text-sm text-[#64748B] dark:text-slate-300">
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
            <div className="space-y-2.5 text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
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

        <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-[#1E3A5F]">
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
