import { useState } from 'react';
import { Layers, ShieldCheck, ArrowRight, Loader2 } from 'lucide-react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase.ts';

export function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
      setError(
        msg.includes('popup-closed-by-user')
          ? 'Jendela login ditutup sebelum selesai.'
          : msg.includes('popup-blocked')
            ? 'Popup login diblokir oleh browser. Izinkan popup lalu coba lagi.'
            : 'Gagal masuk. Pastikan koneksi stabil lalu coba kembali.'
      );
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
            Masuk ke Ruang Kerja
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 mb-8">
            Gunakan akun Google terverifikasi Anda untuk mengakses dashboard sesuai hak akses peran.
          </p>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignIn}
            disabled={loading}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>Masuk dengan Google</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Setiap perubahan transaksi keuangan dan hak akses dicatat secara otomatis di Audit
                Log. Pengguna baru akan memperoleh peran awal Viewer sampai ditingkatkan oleh Super
                Admin.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
