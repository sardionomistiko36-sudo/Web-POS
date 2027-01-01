import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '../lib/firebase.ts';

type AuthMode = 'login' | 'reset';

function mapFirebaseAuthError(code: string): string {
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Format email tidak valid. Masukkan alamat email lengkap (contoh: admin@admin.com).';
    case 'auth/user-disabled':
      return 'Akun ini telah dinonaktifkan di Firebase Authentication.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      return 'Email atau password salah. Pastikan akun sudah dibuat di Firebase Console → Authentication → Users dan password sesuai.';
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation':
      return 'Metode login Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password → Enable).';
    case 'auth/configuration-not-found':
      return 'Firebase Authentication belum dikonfigurasi pada proyek ini. Buka Firebase Console → Authentication → Get Started lalu aktifkan Email/Password.';
    case 'auth/unauthorized-domain':
      return `Domain ini belum diizinkan di Firebase Authentication. Tambahkan "${host}" di Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid':
      return 'API Key Firebase tidak valid. Periksa konfigurasi proyek Firebase Anda.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan gagal. Tunggu beberapa saat lalu coba kembali.';
    case 'auth/network-request-failed':
      return 'Koneksi internet bermasalah atau diblokir. Periksa jaringan lalu coba lagi.';
    case 'auth/internal-error':
      return `Terjadi kendala internal Firebase Auth. Pastikan domain "${host}" sudah terdaftar di Authorized domains dan Email/Password sudah aktif di Firebase Console.`;
    default:
      return code
        ? `Autentikasi gagal (${code}). Periksa kembali email/password dan konfigurasi Firebase Authentication.`
        : 'Autentikasi gagal. Periksa kembali email dan password Anda.';
  }
}

export function LoginPage() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setInfo('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Masukkan alamat email.');
      return;
    }

    if (mode === 'reset') {
      setLoading(true);
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfo('Link reset password telah dikirim ke email Anda. Periksa kotak masuk atau folder spam.');
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        setError(mapFirebaseAuthError(code));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!password) {
      setError('Masukkan password.');
      return;
    }

    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      setError(mapFirebaseAuthError(code));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-white dark:bg-slate-950">
      {/* Left Brand / Hero Panel */}
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between p-12 bg-slate-900 overflow-hidden">
        <img
          src="/src/assets/images/karya_workspace_hero_1798735258973.jpg"
          alt="Ruang operasional percetakan, studio foto, dan konter servis"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/35" />

        <div className="relative z-10 flex items-center gap-2.5 text-white">
          <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center">
            <Layers className="w-5 h-5" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight">KaryaTerpadu</span>
        </div>

        <div className="relative z-10 max-w-xl text-white">
          <h1 className="text-4xl font-bold leading-tight tracking-tight mb-4">
            Satu kendali untuk percetakan, toko, servis, dan studio foto Anda.
          </h1>
          <p className="text-slate-200 text-base leading-relaxed mb-8">
            Pantau arus kas real-time, antrean cetak, diagnosa servis, kalender booking foto,
            notifikasi WhatsApp, hingga absensi wajah AI dalam satu ruang kerja yang rapi.
          </p>
          <div className="grid grid-cols-3 gap-6 pt-6 border-t border-white/20 text-sm">
            <div>
              <p className="font-mono-num text-xl font-semibold text-white">15</p>
              <p className="text-slate-300 text-xs mt-0.5">Modul Terintegrasi</p>
            </div>
            <div>
              <p className="font-mono-num text-xl font-semibold text-white">Super Admin</p>
              <p className="text-slate-300 text-xs mt-0.5">Akses Root Database</p>
            </div>
            <div>
              <p className="font-mono-num text-xl font-semibold text-white">Firebase Auth</p>
              <p className="text-slate-300 text-xs mt-0.5">Email &amp; Password</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-in Panel (Email & Password Only) */}
      <div className="lg:col-span-5 flex flex-col justify-center px-6 sm:px-12 lg:px-16 py-12">
        <div className="w-full max-w-sm mx-auto">
          <div className="flex lg:hidden items-center gap-2.5 text-slate-900 dark:text-white mb-8">
            <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight">KaryaTerpadu</span>
          </div>

          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {mode === 'login' ? 'Masuk ke Ruang Kerja' : 'Reset Password'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 mb-6">
            {mode === 'login'
              ? 'Masukkan email dan password akun yang terdaftar di Firebase Authentication.'
              : 'Masukkan email terdaftar untuk menerima tautan pengaturan ulang password.'}
          </p>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
              {error}
            </div>
          )}

          {info && (
            <div className="mb-5 p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2 leading-relaxed">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Contoh: admin@admin.com"
                  autoComplete="email"
                  required
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
              </div>
            </div>

            {mode === 'login' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Lupa password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password"
                    autoComplete="current-password"
                    required
                    className="w-full pl-9 pr-10 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Sembunyikan password' : 'Lihat password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>{mode === 'login' ? 'Masuk' : 'Kirim Link Reset'}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Kembali ke halaman masuk
              </button>
            )}
          </form>

          <div className="mt-7 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Autentikasi dan hak akses root <strong>Super Admin</strong> mengikuti akun yang
                terdaftar di{' '}
                <strong className="text-slate-700 dark:text-slate-300">Firebase Authentication</strong>.
                Tambahkan atau kelola akun langsung dari Firebase Console.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
