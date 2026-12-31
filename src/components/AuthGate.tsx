import { useState } from 'react';
import {
  Monitor,
  ShieldCheck,
  Wrench,
  BarChart3,
  ArrowRight,
  Mail,
  MessageSquare,
  KeyRound,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';
import type { UserProfile } from '../types';

type AuthMode = 'signin' | 'register' | 'recover';
type RecoveryChannel = 'smtp' | 'sms';

interface AuthGateProps {
  onPasswordAuthSuccess: (token: string, user: UserProfile) => void;
}

export function AuthGate({ onPasswordAuthSuccess }: AuthGateProps) {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Sign-in form
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Registration form
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Password recovery form
  const [recoverStep, setRecoverStep] = useState<'request' | 'verify'>('request');
  const [recoverChannel, setRecoverChannel] = useState<RecoveryChannel>('smtp');
  const [recoverIdentifier, setRecoverIdentifier] = useState('');
  const [recoverCode, setRecoverCode] = useState('');
  const [recoverNewPassword, setRecoverNewPassword] = useState('');
  const [recoverConfirmPassword, setRecoverConfirmPassword] = useState('');

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setNotice('');
    if (next === 'recover') {
      setRecoverStep('request');
      if (!recoverIdentifier && loginIdentifier) {
        setRecoverIdentifier(loginIdentifier);
      }
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError('');
    setNotice('');
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      console.error('Google Sign-In failed:', err);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/popup-blocked') {
        setError('Your browser blocked the Google Sign-In popup. Please allow popups for this site and click again.');
      } else if (code === 'auth/unauthorized-domain') {
        setError('This preview domain is not yet authorized in Firebase Auth settings.');
      } else {
        setError('Sign-in was cancelled or interrupted. Click the button below to try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginIdentifier.trim() || !loginPassword) {
      setError('Enter your email or phone number and password.');
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: loginIdentifier.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Invalid email or password.');
      }
      onPasswordAuthSuccess(data.token as string, data.user as UserProfile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regEmail.trim() || regPassword.length < 8) {
      setError('Enter your name, valid email, and a password of at least 8 characters.');
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName.trim(),
          email: regEmail.trim(),
          phone: regPhone.trim(),
          password: regPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not create account.');
      }
      onPasswordAuthSuccess(data.token as string, data.user as UserProfile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account creation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendRecoveryCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!recoverIdentifier.trim()) {
      setError('Enter your account email address or phone number.');
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/auth/recovery/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: recoverIdentifier.trim(),
          channel: recoverChannel,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not send recovery code.');
      }
      setNotice(
        data.message ||
          `If an account matches, a 6-digit recovery code has been sent via ${
            recoverChannel === 'smtp' ? 'email' : 'SMS'
          }.`,
      );
      setRecoverStep('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send recovery code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedCode = recoverCode.replace(/\D/g, '').slice(0, 6);
    if (cleanedCode.length !== 6) {
      setError('Enter the 6-digit verification code.');
      return;
    }
    if (recoverNewPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (recoverNewPassword !== recoverConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/auth/recovery/verify-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: recoverIdentifier.trim(),
          code: cleanedCode,
          newPassword: recoverNewPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not verify code or reset password.');
      }
      onPasswordAuthSuccess(data.token as string, data.user as UserProfile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 lg:p-8">
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-6 p-6 lg:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 text-slate-900">
                <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-display font-bold text-sm">
                  GM
                </div>
                <span className="font-display font-bold text-base tracking-tight">
                  G-Maarts Computer Services
                </span>
              </div>
            </div>

            <div className="mt-5">
              {mode === 'signin' && (
                <>
                  <h1 className="text-xl font-display font-bold text-slate-900 tracking-tight text-balance">
                    Sign in to Open Register
                  </h1>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Hardware Point of Sale, Bench Repairs &amp; Store Analytics
                  </p>
                </>
              )}
              {mode === 'register' && (
                <>
                  <h1 className="text-xl font-display font-bold text-slate-900 tracking-tight">
                    Create Store Account
                  </h1>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Set up email &amp; password sign-in with optional phone for SMS OTP recovery.
                  </p>
                </>
              )}
              {mode === 'recover' && (
                <>
                  <h1 className="text-xl font-display font-bold text-slate-900 tracking-tight flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>Reset Password</span>
                  </h1>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Receive a 6-digit recovery code via configured SMTP email or SMS OTP gateway.
                  </p>
                </>
              )}
            </div>

            {/* Compact Mode Tabs */}
            <div className="mt-4 flex items-center gap-4 border-b border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className={`pb-2 font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'signin'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`pb-2 font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'register'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => switchMode('recover')}
                className={`pb-2 font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'recover'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Forgot Password
              </button>
            </div>

            {error && (
              <div className="mt-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}
            {notice && (
              <div className="mt-3 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-600" />
                <span>{notice}</span>
              </div>
            )}

            {/* SIGN IN MODE */}
            {mode === 'signin' && (
              <div className="mt-4 space-y-3">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading}
                  className="w-full h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{loading ? 'Connecting...' : 'Sign in with Google'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-2 text-[11px] text-slate-400">
                  <div className="flex-1 h-px bg-slate-200" />
                  <span>or sign in with password</span>
                  <div className="flex-1 h-px bg-slate-200" />
                </div>

                <form onSubmit={handlePasswordLogin} className="space-y-2.5 text-xs">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Email or Phone
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      placeholder="manager@store.com or +2547..."
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-slate-700">Password</label>
                      <button
                        type="button"
                        onClick={() => switchMode('recover')}
                        className="text-[11px] text-blue-600 hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-9 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium cursor-pointer transition-colors"
                  >
                    {loading ? 'Signing in...' : 'Sign in with Password'}
                  </button>
                </form>
              </div>
            )}

            {/* REGISTER MODE */}
            {mode === 'register' && (
              <form onSubmit={handleRegister} className="mt-4 space-y-2.5 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Jane Wanjiku"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="manager@store.com"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Phone Number <span className="text-slate-400 font-normal">(for SMS OTP recovery)</span>
                  </label>
                  <input
                    type="tel"
                    maxLength={32}
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="+254 7XX XXX XXX"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Password * <span className="text-slate-400 font-normal">(min 8 characters)</span>
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Create a strong password"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-9 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer transition-colors"
                >
                  {loading ? 'Creating account...' : 'Create Account & Open Register'}
                </button>
              </form>
            )}

            {/* RECOVER PASSWORD MODE */}
            {mode === 'recover' && recoverStep === 'request' && (
              <form onSubmit={handleSendRecoveryCode} className="mt-4 space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1.5">
                    Recovery Method
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRecoverChannel('smtp')}
                      className={`h-9 px-2.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        recoverChannel === 'smtp'
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Email (SMTP)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecoverChannel('sms')}
                      className={`h-9 px-2.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        recoverChannel === 'sms'
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>SMS OTP</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Account Email or Phone Number
                  </label>
                  <input
                    type="text"
                    required
                    value={recoverIdentifier}
                    onChange={(e) => setRecoverIdentifier(e.target.value)}
                    placeholder={
                      recoverChannel === 'smtp' ? 'manager@store.com' : '+2547... or manager@store.com'
                    }
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-9 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer transition-colors"
                >
                  {loading
                    ? 'Sending code...'
                    : recoverChannel === 'smtp'
                      ? 'Send 6-Digit Code via Email'
                      : 'Send 6-Digit Code via SMS'}
                </button>

                <button
                  type="button"
                  onClick={() => setRecoverStep('verify')}
                  className="w-full text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Already have a 6-digit code? Enter it now
                </button>
              </form>
            )}

            {mode === 'recover' && recoverStep === 'verify' && (
              <form onSubmit={handleVerifyAndReset} className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <button
                    type="button"
                    onClick={() => {
                      setRecoverStep('request');
                      setError('');
                    }}
                    className="inline-flex items-center gap-1 hover:text-slate-800 cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Change method</span>
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleSendRecoveryCode()}
                    className="text-blue-600 hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    Resend code
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Account Email or Phone
                  </label>
                  <input
                    type="text"
                    required
                    value={recoverIdentifier}
                    onChange={(e) => setRecoverIdentifier(e.target.value)}
                    className="w-full h-8 px-3 border border-slate-200 rounded-lg bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={6}
                    value={recoverCode}
                    onChange={(e) => setRecoverCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono tracking-[0.25em] text-center text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={recoverNewPassword}
                      onChange={(e) => setRecoverNewPassword(e.target.value)}
                      placeholder="Min 8 chars"
                      className="w-full h-9 px-2.5 border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Confirm Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={recoverConfirmPassword}
                      onChange={(e) => setRecoverConfirmPassword(e.target.value)}
                      placeholder="Repeat"
                      className="w-full h-9 px-2.5 border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-9 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer transition-colors"
                >
                  {loading ? 'Updating password...' : 'Verify Code & Reset Password'}
                </button>
              </form>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 space-y-2 text-[11px] text-slate-500">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>Counter POS</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>Repair Desk</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>Cloud SQL Reports</span>
              </span>
            </div>
            <p>
              SMTP email &amp; SMS OTP recovery work automatically once configured in Settings.
            </p>
          </div>
        </div>

        <div className="lg:col-span-6 relative min-h-[240px] bg-slate-900">
          <img
            src="/src/assets/images/service_repair_bench_1797591365136.jpg"
            alt="G-Maarts Computer Services technician repair bench"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent flex flex-col justify-end p-6 text-white">
            <div className="text-xs text-slate-300">Computers · Printers · Accessories · Maintenance</div>
            <div className="mt-1 font-display font-semibold text-base">
              Built for busy front counters and repair benches
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

