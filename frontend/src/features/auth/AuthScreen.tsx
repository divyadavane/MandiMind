import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  KeyRound,
  Loader2,
  Phone,
  Sprout,
  User,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store/useAppStore';
import {
  isFirebaseConfigured,
  signInWithGoogleAuth,
} from '../../lib/firebase';
import { ListenButton } from '../../components/ListenButton';
import type { Language } from '../../types/mandimind';

const LANG_OPTIONS: { code: Language; label: string }[] = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'en', label: 'EN' },
];

export function AuthScreen() {
  const { t, i18n } = useTranslation();
  const setAuthUser = useAppStore((s) => s.setAuthUser);
  const updateProfile = useAppStore((s) => s.updateProfile);

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [village, setVillage] = useState('');
  const [phone, setPhone] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  const currentLang = (i18n.language || 'mr').slice(0, 2);

  const handleGoogleSignIn = async () => {
    setErrorKey(null);
    setErrorDetail(null);
    setGoogleLoading(true);
    try {
      const { user } = await signInWithGoogleAuth();
      setAuthUser(user);
    } catch (err: unknown) {
      setErrorKey('auth.errorGoogle');
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : err instanceof Error
            ? err.message
            : null;
      if (code) setErrorDetail(code);
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSendOtp = () => {
    setErrorKey(null);
    const digits = phone.replace(/\D/g, '');
    if (mode === 'signup' && !name.trim()) {
      setErrorKey('auth.errorName');
      return;
    }
    if (digits.length < 10) {
      setErrorKey('auth.errorPhone');
      return;
    }
    setOtpSent(true);
  };

  const handleVerifyPhoneAuth = () => {
    setErrorKey(null);
    const otpDigits = otp.replace(/\D/g, '');
    if (otpDigits.length < 4) {
      setErrorKey('auth.errorOtp');
      return;
    }
    const cleanPhone = `+91${phone.replace(/\D/g, '').slice(-10)}`;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('mandimind_jwt', 'demo-token');
    }
    if (mode === 'signup') {
      updateProfile({
        name: name.trim(),
        ...(village.trim() ? { village: village.trim() } : {}),
      });
    }
    setAuthUser({
      uid: `phone-${cleanPhone}`,
      name: mode === 'signup' ? name.trim() : name.trim() || 'रमेश',
      phone: cleanPhone,
      provider: 'phone',
    });
  };

  return (
    <div className="min-h-screen bg-transparent px-5 sm:px-8 py-6">
      <div className="mx-auto max-w-3xl space-y-5">
        {/* Header + Language Switcher */}
        <header className="rounded-2xl bg-leaf-700 p-4 text-white shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <Sprout className="h-6 w-6 text-sun-100" aria-hidden="true" />
              </div>
              <h1 className="text-lg font-extrabold leading-tight">
                {t('auth.title')}
              </h1>
            </div>

            <div className="flex shrink-0 items-center rounded-xl bg-leaf-800 p-1">
              {LANG_OPTIONS.map((l) => {
                const active = currentLang === l.code;
                return (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => void i18n.changeLanguage(l.code)}
                    aria-pressed={active}
                    className={`min-h-[38px] min-w-[38px] rounded-lg px-2 text-xs font-bold ${
                      active
                        ? 'bg-white text-leaf-800'
                        : 'text-leaf-100 hover:bg-leaf-700'
                    }`}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-sm leading-relaxed text-white/95">
            {t('auth.subtitle')}
          </p>

          <ListenButton
            text={`${t('auth.title')}. ${t('auth.subtitle')}`}
            className="border-white bg-white text-leaf-800 hover:bg-leaf-50"
          />
        </header>

        {/* Login / Sign Up Card */}
        <section className="card-sunlight p-4 space-y-4">
          {/* Login vs Sign Up Tabs */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-soil-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setOtpSent(false);
                setErrorKey(null);
              }}
              aria-pressed={mode === 'login'}
              className={`touch-target rounded-lg px-3 py-2 text-sm font-extrabold transition-colors ${
                mode === 'login'
                  ? 'bg-leaf-700 text-white shadow-sm'
                  : 'text-soil-900 hover:bg-white/60'
              }`}
            >
              {t('auth.tabLogin')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setOtpSent(false);
                setErrorKey(null);
              }}
              aria-pressed={mode === 'signup'}
              className={`touch-target rounded-lg px-3 py-2 text-sm font-extrabold transition-colors ${
                mode === 'signup'
                  ? 'bg-leaf-700 text-white shadow-sm'
                  : 'text-soil-900 hover:bg-white/60'
              }`}
            >
              {t('auth.tabSignup')}
            </button>
          </div>

          {/* Google Sign-In / Sign-Up Button */}
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={googleLoading}
              onClick={() => void handleGoogleSignIn()}
              className="flex min-h-[54px] w-full items-center justify-center gap-3 rounded-xl border-2 border-soil-200 bg-white px-4 py-3 text-base font-extrabold text-soil-900 shadow-sm hover:bg-soil-50 disabled:opacity-60"
            >
              {googleLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-leaf-700" aria-hidden="true" />
              ) : (
                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.1A12 12 0 0 0 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.1z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.1C6.23 6.86 8.88 4.75 12 4.75z"
                  />
                </svg>
              )}
              <span>
                {googleLoading
                  ? t('auth.googleSigningIn')
                  : t('auth.googleButton')}
              </span>
            </button>
            {!isFirebaseConfigured && (
              <p className="text-center text-[11px] font-semibold text-soil-900/65">
                {t('auth.googleDemoHint')}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs font-bold text-soil-900/60">
            <span className="h-px flex-1 bg-soil-200" />
            <span>{t('auth.orDivider')}</span>
            <span className="h-px flex-1 bg-soil-200" />
          </div>

          {errorKey && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border-2 border-red-700/40 bg-red-50 p-3 text-xs font-bold text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <div>{t(errorKey)}</div>
                {errorDetail && (
                  <div className="mt-1 font-mono text-[11px] opacity-80">
                    {errorDetail}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Phone Login / Signup Form */}
          <div className="space-y-3">
            {mode === 'signup' && !otpSent && (
              <>
                <label className="block space-y-1">
                  <span className="flex items-center gap-1.5 text-xs font-extrabold text-soil-900">
                    <User className="h-4 w-4 text-leaf-700" aria-hidden="true" />
                    {t('auth.nameLabel')}
                  </span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('auth.namePlaceholder')}
                    className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 bg-white px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-extrabold text-soil-900">
                    {t('auth.villageLabel')}
                  </span>
                  <input
                    type="text"
                    value={village}
                    onChange={(e) => setVillage(e.target.value)}
                    placeholder={t('auth.villagePlaceholder')}
                    className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 bg-white px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
                  />
                </label>
              </>
            )}

            {!otpSent ? (
              <>
                <label className="block space-y-1">
                  <span className="flex items-center gap-1.5 text-xs font-extrabold text-soil-900">
                    <Phone className="h-4 w-4 text-leaf-700" aria-hidden="true" />
                    {t('auth.phoneLabel')}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="flex min-h-[48px] items-center rounded-xl border-2 border-soil-200 bg-soil-50 px-3 text-sm font-extrabold text-soil-900">
                      +91
                    </span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                      placeholder={t('auth.phonePlaceholder')}
                      className="min-h-[48px] flex-1 rounded-xl border-2 border-soil-200 bg-white px-3 py-2 text-base font-extrabold tracking-wide text-soil-900 focus:border-leaf-700 focus:outline-none"
                    />
                  </div>
                </label>

                <button
                  type="button"
                  onClick={handleSendOtp}
                  className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-3 text-base font-extrabold text-white shadow-sm hover:bg-leaf-800"
                >
                  <span>{t('auth.sendOtpButton')}</span>
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className="flex items-center gap-1.5 text-xs font-extrabold text-soil-900">
                    <KeyRound className="h-4 w-4 text-leaf-700" aria-hidden="true" />
                    {t('auth.otpLabel')} (+91 {phone})
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="1234"
                    className="min-h-[52px] w-full rounded-xl border-2 border-leaf-700 bg-white px-3 py-2 text-center text-xl font-extrabold tracking-[0.4em] text-soil-900 focus:outline-none"
                  />
                  <p className="text-xs font-semibold text-leaf-800">
                    {t('auth.otpHint')}
                  </p>
                </label>

                <button
                  type="button"
                  onClick={handleVerifyPhoneAuth}
                  className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-3 text-base font-extrabold text-white shadow-sm hover:bg-leaf-800"
                >
                  <span>
                    {mode === 'signup'
                      ? t('auth.verifySignupButton')
                      : t('auth.verifyLoginButton')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtp('');
                  }}
                  className="touch-target w-full rounded-xl border-2 border-soil-200 bg-white px-3 py-2 text-xs font-extrabold text-soil-900"
                >
                  {t('auth.changePhone')}
                </button>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
