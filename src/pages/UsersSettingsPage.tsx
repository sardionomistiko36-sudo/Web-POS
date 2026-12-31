import { useState } from 'react';
import { Download, Save, Shield } from 'lucide-react';
import type { AuditLog, CompanySetting, UserProfile, UserRole } from '../types.ts';
import { ROLE_LABELS } from '../types.ts';
import { saveCompanySettings, updateRecord, writeAuditLog } from '../lib/db.ts';
import { Field, PageHeader, StatusText, btnPrimary, btnSecondary, inputCls } from '../components/UI.tsx';

export function UsersPage({
  currentUser,
  users,
  onReload,
  notify,
}: {
  currentUser: UserProfile;
  users: UserProfile[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}) {
  const isSuper = currentUser.role === 'super_admin';
  const isAdmin = isSuper || currentUser.role === 'admin';

  const handleRoleChange = async (target: UserProfile, role: UserRole) => {
    if (!isAdmin || !target.id) return;
    if (!isSuper && (target.role === 'super_admin' || role === 'super_admin')) {
      notify('error', 'Hanya Super Admin yang dapat mengelola peran Super Admin.');
      return;
    }
    try {
      await updateRecord('users', target.id, { role });
      await writeAuditLog(currentUser, 'UPDATE_ROLE', 'pengguna', `${target.email} -> ${role}`, target.uid);
      await onReload();
      notify('success', `Peran ${target.displayName} diubah menjadi ${ROLE_LABELS[role]}.`);
    } catch {
      notify('error', 'Gagal mengubah peran pengguna.');
    }
  };

  const handleToggleActive = async (target: UserProfile) => {
    if (!isAdmin || !target.id || target.uid === currentUser.uid) return;
    try {
      await updateRecord('users', target.id, { active: !target.active });
      await writeAuditLog(currentUser, 'TOGGLE_USER', 'pengguna', `${target.email} active=${!target.active}`, target.uid);
      await onReload();
      notify('success', 'Status akun diperbarui.');
    } catch {
      notify('error', 'Gagal mengubah status akun.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Manajemen Pengguna & Hak Akses"
        subtitle="Kontrol akses multi-peran untuk Super Admin, Admin, Kasir, Operator, Teknisi, Fotografer, Karyawan, dan Viewer"
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Pengguna</th>
                <th className="py-3 px-4 font-medium">Email</th>
                <th className="py-3 px-4 font-medium">Hak Akses</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.length === 0 ? (
                <tr><td colSpan={5} className="py-10 text-center text-xs text-slate-400">Hanya Admin / Super Admin yang dapat melihat daftar pengguna.</td></tr>
              ) : (
                users.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-3 px-4 text-xs font-semibold">{u.displayName}</td>
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-500">{u.email}</td>
                    <td className="py-3 px-4">
                      {isAdmin && (isSuper || u.role !== 'super_admin') ? (
                        <select
                          value={u.role}
                          onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                          className="px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                        >
                          {(Object.entries(ROLE_LABELS) as [UserRole, string][]).map(([k, lbl]) => (
                            <option key={k} value={k} disabled={!isSuper && k === 'super_admin'}>{lbl}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs font-medium">{ROLE_LABELS[u.role]}</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText label={u.active ? 'Aktif' : 'Nonaktif'} tone={u.active ? 'success' : 'danger'} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      {isAdmin && u.uid !== currentUser.uid && (isSuper || u.role !== 'super_admin') && (
                        <button type="button" onClick={() => handleToggleActive(u)} className="text-xs text-blue-700 dark:text-blue-400 hover:underline cursor-pointer">
                          {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage({
  user,
  settings,
  auditLogs,
  onReload,
  notify,
}: {
  user: UserProfile;
  settings: CompanySetting;
  auditLogs: AuditLog[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}) {
  const [form, setForm] = useState<CompanySetting>(settings);
  const [tab, setTab] = useState<'company' | 'audit' | 'docs'>('company');
  const [saving, setSaving] = useState(false);

  const isAdmin = user.role === 'super_admin' || user.role === 'admin';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    try {
      await saveCompanySettings(form, user);
      await onReload();
      notify('success', 'Pengaturan usaha berhasil disimpan.');
    } catch {
      notify('error', 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Pengaturan Sistem & Audit Log"
        subtitle="Identitas perusahaan, pajak, jam kerja absensi AI, jejak audit, dan skema database"
      />

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit mb-5">
        <button type="button" onClick={() => setTab('company')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'company' ? 'bg-white dark:bg-slate-900' : 'text-slate-500'}`}>Identitas & Absensi</button>
        <button type="button" onClick={() => setTab('audit')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'audit' ? 'bg-white dark:bg-slate-900' : 'text-slate-500'}`}>Audit Log ({auditLogs.length})</button>
        <button type="button" onClick={() => setTab('docs')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'docs' ? 'bg-white dark:bg-slate-900' : 'text-slate-500'}`}>Skema SQL & Panduan</button>
      </div>

      {tab === 'company' && (
        <form onSubmit={handleSave} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nama Usaha" required><input value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} disabled={!isAdmin} className={inputCls} required /></Field>
            <Field label="Email Usaha"><input value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
          </div>
          <Field label="Tagline"><input value={form.tagline || ''} onChange={(e) => setForm({ ...form, tagline: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nomor WhatsApp Usaha"><input value={form.whatsapp || ''} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
            <Field label="Pajak Penjualan (%)"><input type="number" min={0} max={100} value={form.taxPercent} onChange={(e) => setForm({ ...form, taxPercent: Number(e.target.value) || 0 })} disabled={!isAdmin} className={inputCls} /></Field>
          </div>
          <Field label="Alamat"><input value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
          <Field label="Informasi Rekening Bank"><input value={form.bankInfo || ''} onChange={(e) => setForm({ ...form, bankInfo: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Prefix POS"><input value={form.invoicePrefix || 'INV'} onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
            <Field label="Prefix Cetak"><input value={form.printPrefix || 'CTK'} onChange={(e) => setForm({ ...form, printPrefix: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
            <Field label="Prefix Servis"><input value={form.servicePrefix || 'SRV'} onChange={(e) => setForm({ ...form, servicePrefix: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
            <Field label="Prefix Foto"><input value={form.bookingPrefix || 'FTO'} onChange={(e) => setForm({ ...form, bookingPrefix: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <Field label="Jam Masuk Kerja"><input type="time" value={form.workStart} onChange={(e) => setForm({ ...form, workStart: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
            <Field label="Jam Pulang Kerja"><input type="time" value={form.workEnd} onChange={(e) => setForm({ ...form, workEnd: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
            <Field label="Toleransi Telat (menit)"><input type="number" min={0} max={180} value={form.lateToleranceMin} onChange={(e) => setForm({ ...form, lateToleranceMin: Number(e.target.value) || 0 })} disabled={!isAdmin} className={inputCls} /></Field>
          </div>
          <Field label="Footer Struk / Nota"><textarea rows={2} value={form.receiptFooter || ''} onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })} disabled={!isAdmin} className={inputCls} /></Field>
          {isAdmin && (
            <div className="pt-2">
              <button type="submit" disabled={saving} className={btnPrimary}>
                <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>
            </div>
          )}
        </form>
      )}

      {tab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Aktor</th>
                  <th className="py-3 px-4 font-medium">Modul · Aksi</th>
                  <th className="py-3 px-4 font-medium">Ringkasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.length === 0 ? (
                  <tr><td colSpan={3} className="py-10 text-center text-xs text-slate-400">Belum ada catatan audit log (khusus Admin / Super Admin).</td></tr>
                ) : (
                  auditLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 px-4 text-xs"><p className="font-medium">{l.actorEmail}</p><p className="text-[11px] text-slate-400">{l.actorRole}</p></td>
                      <td className="py-3 px-4 font-mono-num text-xs">{l.module} · {l.action}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{l.summary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'docs' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 max-w-3xl text-sm">
          <div className="flex items-start gap-3">
            <Shield className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">Unduh Skema Relasional MySQL (.sql)</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Aplikasi web langsung ini berjalan dengan database cloud persisten dan verifikasi wajah AI di sisi server. Jika Anda juga membutuhkan referensi struktur relasional MySQL 8.x lengkap (37+ tabel untuk percetakan, POS, servis, booking foto, keuangan, absensi, dan audit log), unduh berkas SQL di bawah ini.
              </p>
              <a href="/mysql_schema.sql" download className={`${btnSecondary} mt-3`}>
                <Download className="w-4 h-4" /> Unduh mysql_schema.sql
              </a>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            <h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100">Panduan Singkat Penggunaan</h4>
            <p>1. <strong>Super Admin & Hak Akses:</strong> Masuk dengan akun Google terverifikasi. Super Admin dapat mengatur peran setiap staf di menu Pengguna.</p>
            <p>2. <strong>Transaksi & Saldo Otomatis:</strong> Penjualan POS otomatis mengurangi stok, mencatat riwayat pergerakan stok, dan menambah saldo kas/bank.</p>
            <p>3. <strong>WhatsApp Pelanggan:</strong> Setiap modul transaksi menyediakan tombol WhatsApp dengan template pesan yang dapat diedit di menu WhatsApp.</p>
            <p>4. <strong>Absensi AI Wajah:</strong> Daftarkan sampel wajah karyawan (dengan persetujuan biometrik) pada tab Registrasi Wajah. Saat absen masuk/pulang, kamera langsung diverifikasi oleh model AI untuk mengecek kecocokan dan keaslian (liveness).</p>
          </div>
        </div>
      )}
    </div>
  );
}
