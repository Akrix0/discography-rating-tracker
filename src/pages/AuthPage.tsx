import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Send,
  User,
} from 'lucide-react';
import { api } from '../api';
import { PreferencesToggle } from '../components/PreferencesToggle';
import { VinylStackEmblem } from '../components/VinylStackEmblem';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';

function GoogleLogoIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.16-4.06 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.29V6.62H1.29a12 12 0 0 0 0 10.76l3.99-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09C6.23 6.86 8.88 4.75 12 4.75Z"
      />
    </svg>
  );
}

export function AuthPage() {
  const { login, register } = useAuth();
  const { t, lang } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialResetToken = searchParams.get('resetToken') || '';
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(() =>
    initialResetToken ? 'forgot' : 'login'
  );
  const [forgotStep, setForgotStep] = useState<'email' | 'confirm' | 'token'>(() =>
    initialResetToken ? 'token' : 'email'
  );
  const [resetToken, setResetToken] = useState(initialResetToken);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [googleEnabled, setGoogleEnabled] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    api
      .getAuthProviders()
      .then((res) => setGoogleEnabled(Boolean(res.googleEnabled)))
      .catch(() => setGoogleEnabled(false));
  }, []);

  useEffect(() => {
    const oauthErr = searchParams.get('oauthError');
    const urlToken = searchParams.get('resetToken');
    if (urlToken) {
      setResetToken(urlToken);
      setMode('forgot');
      setForgotStep('token');
    }
    if (oauthErr) {
      setError(
        oauthErr === 'google_not_configured' ? t.authGoogleNotConfigured : t.authGoogleFailed
      );
      const next = new URLSearchParams(searchParams);
      next.delete('oauthError');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, t.authGoogleFailed, t.authGoogleNotConfigured]);

  const switchMode = (nextMode: 'login' | 'register' | 'forgot') => {
    setMode(nextMode);
    setError(null);
    setSuccessMsg(null);
    setShowPassword(false);
    if (nextMode === 'forgot') {
      setForgotStep(resetToken ? 'token' : 'email');
    } else {
      setResetToken('');
      setCode('');
      setPassword('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else if (mode === 'register') {
        await register(email, password, displayName);
      } else if (forgotStep === 'email') {
        await api.forgotPassword(email, lang);
        setForgotStep('confirm');
        setPassword('');
        setSuccessMsg(t.authTelegramCodeSentMsg);
      } else if (forgotStep === 'confirm') {
        await api.confirmPasswordReset({ email, code, newPassword: password });
        setMode('login');
        setForgotStep('email');
        setCode('');
        setPassword('');
        setSuccessMsg(t.authPasswordResetSuccess);
      } else {
        await api.confirmPasswordReset({ resetToken, newPassword: password });
        setMode('login');
        setForgotStep('email');
        setResetToken('');
        setPassword('');
        const next = new URLSearchParams(searchParams);
        next.delete('resetToken');
        setSearchParams(next, { replace: true });
        setSuccessMsg(t.authPasswordResetSuccess);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.authFallbackError);
    } finally {
      setSubmitting(false);
    }
  };

  const cardHeading =
    mode === 'login'
      ? t.authWelcomeBackTitle
      : mode === 'register'
        ? t.authCreateAccountTitle
        : t.authForgotTitle;

  return (
    <div className="min-h-screen flex flex-col px-4 py-6">
      <div className="w-full max-w-5xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <VinylStackEmblem size="sm" />
          <span className="font-display text-xs sm:text-sm font-bold text-[#f3efe6] truncate">
            {t.appTitle}
          </span>
        </div>
        <PreferencesToggle />
      </div>

      <div className="flex-1 flex items-center justify-center py-8">
        <div className="w-full max-w-[420px]">
          <div
            key={`${mode}-${forgotStep}`}
            className="animate-auth-card rounded-3xl bg-[#13151c] border border-white/[0.1] p-6 sm:p-8 shadow-2xl shadow-black/40 space-y-5"
          >
            <div className="space-y-1.5 text-center">
              <div className="flex justify-center pb-1">
                <VinylStackEmblem size="md" />
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#f3efe6] tracking-tight">
                {cardHeading}
              </h1>
              <p className="text-xs sm:text-sm text-[#9ca3af] leading-snug">
                {mode === 'forgot' && forgotStep === 'email' ? t.authForgotDesc : t.authSubtitle}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#9ca3af] mb-1.5">
                    {t.displayNameLabel}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#6b7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={t.displayNamePlaceholder}
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a] transition-colors"
                    />
                  </div>
                </div>
              )}

              {!(mode === 'forgot' && forgotStep === 'token') && (
                <div>
                  <label className="block text-xs font-medium text-[#9ca3af] mb-1.5">
                    {t.emailLabel}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#6b7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a] transition-colors"
                    />
                  </div>
                </div>
              )}

              {mode === 'forgot' && forgotStep === 'confirm' && (
                <div>
                  <label className="block text-xs font-medium text-[#9ca3af] mb-1.5">
                    {t.authCodeLabel}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#6b7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#0b0c10] border border-white/10 font-mono-num tracking-widest text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a] transition-colors"
                    />
                  </div>
                </div>
              )}

              {(mode === 'login' ||
                mode === 'register' ||
                (mode === 'forgot' && (forgotStep === 'confirm' || forgotStep === 'token'))) && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-medium text-[#9ca3af]">
                      {mode === 'forgot' ? t.authNewPasswordLabel : t.passwordLabel}
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs font-medium text-[#e09f5a] hover:text-[#f0b475] hover:underline cursor-pointer"
                      >
                        {t.authForgotPasswordLink}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#6b7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'login' ? 1 : 8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        mode === 'login' ? t.passwordPlaceholder : t.passwordMinHint
                      }
                      className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-[#9ca3af] hover:text-[#f3efe6] hover:bg-white/5 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {successMsg && (
                <div className="rounded-xl bg-[#5fb38e]/15 border border-[#5fb38e]/40 p-3 flex items-start gap-2 text-xs text-[#5fb38e]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-[#d95d4e]/15 border border-[#d95d4e]/40 p-3 flex items-start gap-2 text-xs text-[#e87c6f]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#d95d4e]/25 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : mode === 'forgot' && forgotStep === 'email' ? (
                  <Send className="w-4 h-4" />
                ) : null}
                <span>
                  {mode === 'login'
                    ? t.submitLogin
                    : mode === 'register'
                      ? t.submitRegister
                      : forgotStep === 'email'
                        ? t.authSendTelegramCodeBtn
                        : t.authResetConfirmBtn}
                </span>
              </button>
            </form>

            {googleEnabled && mode !== 'forgot' && (
              <>
                <div className="relative flex items-center gap-3 py-0.5">
                  <div className="flex-1 h-px bg-white/[0.08]" />
                  <span className="text-[11px] uppercase tracking-wider text-[#6b7280]">
                    {t.authOrDivider}
                  </span>
                  <div className="flex-1 h-px bg-white/[0.08]" />
                </div>

                <a
                  href="/api/auth/google"
                  className="w-full h-11 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/12 text-sm font-semibold text-[#f3efe6] inline-flex items-center justify-center gap-2.5 transition-colors"
                >
                  <GoogleLogoIcon />
                  <span>{t.authContinueGoogle}</span>
                </a>
              </>
            )}

            <div className="pt-2 border-t border-white/[0.06] text-center text-xs text-[#9ca3af]">
              {mode === 'login' ? (
                <span>
                  {t.authNoAccountPrompt}{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="font-semibold text-[#e09f5a] hover:underline cursor-pointer"
                  >
                    {t.authCreateAccountLink}
                  </button>
                </span>
              ) : mode === 'register' ? (
                <span>
                  {t.authHaveAccountPrompt}{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-semibold text-[#e09f5a] hover:underline cursor-pointer"
                  >
                    {t.signIn}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 font-semibold text-[#e09f5a] hover:underline cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{t.authBackToLogin}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
