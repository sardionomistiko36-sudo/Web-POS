import { useState } from 'react';
import { Download, KeyRound, Plus, Save, Shield, Trash2 } from 'lucide-react';
import type { AuditLog, CompanySetting, UserCredential, UserProfile, UserRole } from '../types.ts';
import { ROLE_LABELS } from '../types.ts';
import { createRecord, removeRecord, saveCompanySettings, updateRecord, writeAuditLog } from '../lib/db.ts';
import { safeId } from '../lib/utils.ts';
import { Field, Modal, PageHeader, StatusText, btnPrimary, btnSecondary, inputCls } from '../components/UI.tsx';

export function UsersPage({
  currentUser,
  users,
  credentials,
  getAuthHeader,
  firebaseLinked,
  onReload,
  notify,
}: {
  currentUser: UserProfile;
  users: UserProfile[];
  credentials: UserCredential[];
  getAuthHeader: () => Promise<Record<string, string>>;
  firebaseLinked: boolean;
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}) {
  const isSuper = currentUser.role === 'super_admin';
  const isAdmin = isSuper || currentUser.role === 'admin';

  const [credModalOpen, setCredModalOpen] = useState(false);
  const [editingCred, setEditingCred] = useState<UserCredential | null>(null);
  const [saving, setSaving] = useState(false);

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [position, setPosition] = useState('');
  const [role, setRole] = useState<UserRole>('kasir');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(true);

  const syncToServer = async (nextList: UserCredential[]) => {
    const headers = await getAuthHeader();
    if (!headers.Authorization) return;
    await fetch('/api/auth/sync-users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        credentials: nextList.map((c) => ({
          userId: c.userId,
          username: c.username,
          passwordHash: c.passwordHash,
          displayName: c.displayName,
          email: c.email || '',
          phone: c.phone || '',
          position: c.position || '',
          role: c.role,
          active: c.active,
        })),
      }),
    });
  };

  const openNewCred = () => {
    setEditingCred(null);
    setUsername('');
    setDisplayName('');
    setEmail('');
    setPhone('');
    setPosition('');
    setRole('kasir');
    setPassword('');
    setActive(true);
    setCredModalOpen(true);
  };

  const openEditCred = (c: UserCredential) => {
    setEditingCred(c);
    setUsername(c.username);
    setDisplayName(c.displayName);
    setEmail(c.email || '');
    setPhone(c.phone || '');
    setPosition(c.position || '');
    setRole(c.role);
    setPassword('');
    setActive(c.active);
    setCredModalOpen(true);
  };

  const openLinkFromGoogleUser = (u: UserProfile) => {
    const existing = credentials.find((c) => c.userId === u.uid || (u.username && c.username === u.username));
    if (existing) {
      openEditCred(existing);
      return;
    }
    setEditingCred(null);
    setUsername((u.username || u.email.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9._-]/g, ''));
    setDisplayName(u.displayName);
    setEmail(u.email);
    setPhone(u.phone || '');
    setPosition(u.position || '');
    setRole(u.role);
    setPassword('');
    setActive(u.active);
    setCredModalOpen(true);
  };

  const handleSaveCred = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!firebaseLinked) {
      notify('error', 'Hubungkan akun Google di bagian atas halaman terlebih dahulu untuk menyimpan ke database cloud.');
      return;
    }
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(cleanUsername)) {
      notify('error', 'Username 3–40 karakter (huruf kecil, angka, titik, garis bawah, atau tanda hubung).');
      return;
    }
    if (!editingCred && password.length < 6) {
      notify('error', 'Password minimal 6 karakter.');
      return;
    }
    if (editingCred && password && password.length < 6) {
      notify('error', 'Password baru minimal 6 karakter.');
      return;
    }
    const duplicate = credentials.find(
      (c) => c.username.toLowerCase() === cleanUsername && c.id !== editingCred?.id
    );
    if (duplicate) {
      notify('error', `Username "${cleanUsername}" sudah digunakan.`);
      return;
    }
    if (!isSuper && role === 'super_admin') {
      notify('error', 'Hanya Super Admin yang dapat menetapkan peran Super Admin.');
      return;
    }

    setSaving(true);
    try {
      let nextHash = editingCred?.passwordHash || '';
      if (password) {
        const headers = await getAuthHeader();
        const resp = await fetch('/api/auth/hash-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ password }),
        });
        const json = await resp.json();
        if (!resp.ok || !json.passwordHash) {
          notify('error', json?.error || 'Gagal mengenkripsi password di server.');
          return;
        }
        nextHash = String(json.passwordHash);
      }

      const credId = editingCred?.id || `cred_${cleanUsername.replace(/[^a-z0-9]/g, '_')}_${Date.now().toString(36).slice(-4)}`;
      const payload = {
        userId: editingCred?.userId || safeId('usr'),
        username: cleanUsername,
        passwordHash: nextHash,
        displayName: displayName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        position: position.trim(),
        role,
        active,
        updatedBy: currentUser.uid,
      };

      if (editingCred?.id) {
        await updateRecord('userCredentials', editingCred.id, payload);
        await writeAuditLog(currentUser, 'UPDATE_USER_CRED', 'pengguna', `Ubah akun ${cleanUsername} (${role})`, editingCred.id);
      } else {
        await createRecord('userCredentials', credId, payload);
        await writeAuditLog(currentUser, 'CREATE_USER_CRED', 'pengguna', `Tambah akun ${cleanUsername} (${role})`, credId);
      }

      const linkedProfile = users.find((u) => u.uid === payload.userId || (email && u.email === email.trim()));
      if (linkedProfile?.id) {
        await updateRecord('users', linkedProfile.id, { username: cleanUsername }).catch(() => {});
      }

      const nextList: UserCredential[] = editingCred?.id
        ? credentials.map((c) => (c.id === editingCred.id ? { ...c, ...payload, id: editingCred.id } : c))
        : [...credentials, { ...payload, id: credId }];
      await syncToServer(nextList);

      setCredModalOpen(false);
      await onReload();
      notify(
        'success',
        editingCred
          ? `Akun "${cleanUsername}" berhasil diperbarui.`
          : `Akun "${cleanUsername}" ditambahkan & siap digunakan untuk login.`
      );
    } catch {
      notify('error', 'Gagal menyimpan akun pengguna.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCredActive = async (c: UserCredential) => {
    if (!isAdmin || !c.id) return;
    if (!isSuper && c.role === 'super_admin') return;
    try {
      await updateRecord('userCredentials', c.id, { active: !c.active, updatedBy: currentUser.uid });
      const nextList = credentials.map((x) => (x.id === c.id ? { ...x, active: !c.active } : x));
      await syncToServer(nextList);
      await writeAuditLog(currentUser, 'TOGGLE_USER_CRED', 'pengguna', `${c.username} active=${!c.active}`, c.id);
      await onReload();
      notify('success', `Status akun ${c.username} diperbarui.`);
    } catch {
      notify('error', 'Gagal mengubah status akun.');
    }
  };

  const handleDeleteCred = async (c: UserCredential) => {
    if (!isAdmin || !c.id) return;
    if (!isSuper && c.role === 'super_admin') return;
    try {
      await removeRecord('userCredentials', c.id);
      const nextList = credentials.filter((x) => x.id !== c.id);
      await syncToServer(nextList);
      await writeAuditLog(currentUser, 'DELETE_USER_CRED', 'pengguna', `Hapus akun ${c.username}`, c.id);
      await onReload();
      notify('success', `Akun "${c.username}" dihapus.`);
    } catch {
      notify('error', 'Gagal menghapus akun pengguna.');
    }
  };

  const handleRoleChange = async (target: UserProfile, nextRole: UserRole) => {
    if (!isAdmin || !target.id) return;
    if (!isSuper && (target.role === 'super_admin' || nextRole === 'super_admin')) {
      notify('error', 'Hanya Super Admin yang dapat mengelola peran Super Admin.');
      return;
    }
    try {
      await updateRecord('users', target.id, { role: nextRole });
      await writeAuditLog(currentUser, 'UPDATE_ROLE', 'pengguna', `${target.email} -> ${nextRole}`, target.uid);
      await onReload();
      notify('success', `Peran ${target.displayName} diubah menjadi ${ROLE_LABELS[nextRole]}.`);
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
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Pengguna & Hak Akses"
        subtitle="Kelola akun login Username & Password di database serta hak akses multi-peran"
        actions={
          isAdmin && (
            <button type="button" onClick={openNewCred} className={btnPrimary}>
              <Plus className="w-4 h-4" />
              Tambah Akun Pengguna
            </button>
          )
        }
      />

      {/* Username & Password Accounts Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Akun Login Username &amp; Password ({credentials.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Password disimpan terenkripsi (scrypt) di server &amp; database cloud.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Username</th>
                <th className="py-3 px-4 font-medium">Nama · Jabatan</th>
                <th className="py-3 px-4 font-medium">Hak Akses</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {credentials.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                    Belum ada akun username/password di database. Klik <strong>Tambah Akun Pengguna</strong> untuk menambahkan kasir, teknisi, operator, fotografer, atau admin.
                  </td>
                </tr>
              ) : (
                credentials.map((c) => (
                  <tr key={c.id || c.username}>
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-blue-700 dark:text-blue-400">
                      {c.username}
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{c.displayName}</p>
                      <p className="text-[11px] text-slate-500">
                        {[c.position, c.email].filter(Boolean).join(' · ') || '-'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">{ROLE_LABELS[c.role]}</td>
                    <td className="py-3 px-4">
                      <StatusText label={c.active ? 'Aktif' : 'Nonaktif'} tone={c.active ? 'success' : 'danger'} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      {isAdmin && (isSuper || c.role !== 'super_admin') && (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditCred(c)}
                            className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Edit / Password
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleCredActive(c)}
                            className="text-xs text-slate-600 dark:text-slate-400 hover:underline cursor-pointer"
                          >
                            {c.active ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCred(c)}
                            title="Hapus akun"
                            className="p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Google-linked User Profiles Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Profil Google Terhubung ({users.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Pengguna</th>
                <th className="py-3 px-4 font-medium">Email · Username</th>
                <th className="py-3 px-4 font-medium">Hak Akses</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.length === 0 ? (
                <tr><td colSpan={5} className="py-8 text-center text-xs text-slate-400">Hanya Admin / Super Admin yang dapat melihat daftar profil Google.</td></tr>
              ) : (
                users.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-3 px-4 text-xs font-semibold">{u.displayName}</td>
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-500">
                      {u.email}
                      {u.username && <span className="text-blue-700 dark:text-blue-400 ml-1.5">(@{u.username})</span>}
                    </td>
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
                      {isAdmin && (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openLinkFromGoogleUser(u)}
                            className="text-xs text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            Atur Password
                          </button>
                          {u.uid !== currentUser.uid && (isSuper || u.role !== 'super_admin') && (
                            <button type="button" onClick={() => handleToggleActive(u)} className="text-xs text-slate-600 dark:text-slate-400 hover:underline cursor-pointer">
                              {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={credModalOpen}
        title={editingCred ? `Edit Akun · ${editingCred.username}` : 'Tambah Akun Pengguna Baru'}
        onClose={() => setCredModalOpen(false)}
      >
        <form onSubmit={handleSaveCred} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Username" required hint="Huruf kecil, angka, titik, _ atau -">
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
                placeholder="kasir1"
                required
                className={`${inputCls} font-mono-num`}
              />
            </Field>
            <Field label="Nama Lengkap" required>
              <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Budi Santoso" required className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Hak Akses (Peran)" required>
              <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className={inputCls}>
                {(Object.entries(ROLE_LABELS) as [UserRole, string][]).map(([k, lbl]) => (
                  <option key={k} value={k} disabled={!isSuper && k === 'super_admin'}>{lbl}</option>
                ))}
              </select>
            </Field>
            <Field label={editingCred ? 'Password Baru (kosongkan jika tetap)' : 'Password'} required={!editingCred}>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                autoComplete="new-password"
                required={!editingCred}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Email (opsional)">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Jabatan (opsional)">
              <input value={position} onChange={(e) => setPosition(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="No. WhatsApp (opsional)">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} />
          </Field>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span>Akun aktif (dapat digunakan untuk login)</span>
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setCredModalOpen(false)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Menyimpan...' : 'Simpan Akun'}
            </button>
          </div>
        </form>
      </Modal>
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
