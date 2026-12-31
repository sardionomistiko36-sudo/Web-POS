import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase.ts';
import type { UserProfile } from '../types.ts';

interface LoginPageProps {
  onPasswordLogin: (token: string, user: UserProfile, claimedAdminHash?: string) => void;
}

export function LoginPage({ onPasswordLogin }: LoginPageProps) {
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [adminUsernameHint, setAdminUsernameHint] = useState('admin');
  const [setupMode, setSetupMode] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const configured = Boolean(data?.adminConfigured);
        const hint = typeof data?.adminUsername === 'string' && data.adminUsername ? data.adminUsername : 'admin';
        setAdminConfigured(configured);
        setAdminUsernameHint(hint);
        if (!configured) {
          setSetupMode(true);
          setUsername(hint);
        }
      })
      .catch(() => {
        if (active) setAdminConfigured(true);
      })
      .finally(() => {
        if (active) setCheckingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Masukkan username dan password.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        if (data?.needsSetup) {
          setAdminConfigured(false);
          setSetupMode(true);
        }
        setError(data?.error || 'Username atau password salah.');
        return;
      }
      onPasswordLogin(String(data.token), {
        id: data.user.uid,
        uid: data.user.uid,
        username: data.user.username,
        email: data.user.email || '',
        displayName: data.user.displayName || data.user.username,
        photoUrl: '/src/assets/images/avatar_owner_default_1798735259755.jpg',
        phone: data.user.phone || '',
        position: data.user.position || '',
        role: data.user.role,
        active: Boolean(data.user.active),
      });
    } catch {
      setError('Tidak dapat terhubung ke server autentikasi. Coba beberapa saat lagi.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUser = (username.trim() || adminUsernameHint).toLowerCase();
    if (password.length < 6) {
      setError('Password minimal 6 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const resp = await fetch('/api/auth/setup-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: targetUser, password }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data?.error || 'Gagal mengatur password admin.');
        return;
      }
      onPasswordLogin(
        String(data.token),
        {
          id: data.user.uid,
          uid: data.user.uid,
          username: data.user.username,
          email: data.user.email || '',
          displayName: data.user.displayName || 'Administrator Utama',
          photoUrl: '/src/assets/images/avatar_owner_default_1798735259755.jpg',
          phone: data.user.phone || '',
          position: data.user.position || 'Super Admin',
          role: data.user.role,
          active: true,
        },
        typeof data.passwordHash === 'string' ? data.passwordHash : undefined
      );
    } catch {
      setError('Tidak dapat terhubung ke server. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
      setError(
        msg.includes('popup-closed-by-user')
          ? 'Jendela login Google ditutup sebelum selesai.'
          : msg.includes('popup-blocked')
            ? 'Popup login diblokir oleh browser. Izinkan popup lalu coba lagi.'
            : 'Gagal menghubungkan akun Google. Pastikan koneksi stabil lalu coba kembali.'
      );
    } finally {
      setGoogleLoading(false);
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
              <p className="font-mono-num text-xl font-semibold text-white">8 Peran</p>
              <p className="text-slate-300 text-xs mt-0.5">Kontrol Akses Staf</p>
            </div>
            <div>
              <p className="font-mono-num text-xl font-semibold text-white">AI Vision</p>
              <p className="text-slate-300 text-xs mt-0.5">Verifikasi Wajah</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-in Panel */}
      <div className="lg:col-span-5 flex flex-col justify-center px-6 sm:px-12 lg:px-16 py-12">
        <div className="w-full max-w-sm mx-auto">
          <div className="flex lg:hidden items-center gap-2.5 text-slate-900 dark:text-white mb-8">
            <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight">KaryaTerpadu</span>
          </div>

          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {setupMode ? 'Pengaturan Awal Admin' : 'Masuk ke Ruang Kerja'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 mb-6">
            {setupMode
              ? 'Atur password utama untuk akun admin pertama kali sebelum digunakan. Password dienkripsi aman di server.'
              : 'Masukkan username dan password akun pengguna yang terdaftar di database.'}
          </p>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {checkingStatus ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              <span>Memeriksa konfigurasi autentikasi...</span>
            </div>
          ) : setupMode ? (
            <form onSubmit={handleSetupAdmin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Username Admin
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={username}
                    readOnly
                    className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Password Admin Baru
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    autoComplete="new-password"
                    required
                    className="w-full pl-9 pr-10 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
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

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Konfirmasi Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password"
                    autoComplete="new-password"
                    required
                    className="w-full pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Simpan Password Admin &amp; Masuk</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              {adminConfigured && (
                <button
                  type="button"
                  onClick={() => {
                    setSetupMode(false);
                    setError('');
                  }}
                  className="w-full text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Kembali ke halaman login
                </button>
              )}
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={`Contoh: ${adminUsernameHint}`}
                    autoComplete="username"
                    required
                    className="w-full pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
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

              <button
                type="submit"
                disabled={loading || googleLoading}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Masuk</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* Secondary option: Link Google account for cloud database sync */}
          <div className="my-6 flex items-center gap-3">
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
            <span className="text-[11px] text-slate-400">atau sinkronisasi cloud</span>
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
          </div>

          <button
            type="button"
            onClick={() => void handleGoogleSignIn()}
            disabled={loading || googleLoading}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {googleLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <span>Hubungkan / Masuk dengan Google</span>
            )}
          </button>

          <div className="mt-7 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Password diverifikasi di sisi server dengan enkripsi acak (scrypt) dan tidak pernah
                disimpan sebagai teks polos. Akun pengguna dan hak akses dikelola melalui menu{' '}
                <strong className="text-slate-700 dark:text-slate-300">Pengguna</strong>.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
