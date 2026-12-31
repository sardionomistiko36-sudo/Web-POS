import { useState } from 'react';
import { MessageCircle, Save } from 'lucide-react';
import type { CompanySetting, Customer, UserProfile, WaLog, WaTemplates } from '../types.ts';
import { DEFAULT_WA_TEMPLATES } from '../types.ts';
import { createRecord, saveCompanySettings } from '../lib/db.ts';
import { buildWaUrl, safeId } from '../lib/utils.ts';
import { Field, PageHeader, StatusText, btnPrimary, inputCls } from '../components/UI.tsx';

export function WhatsappPage({
  user,
  settings,
  customers,
  waLogs,
  onReload,
  notify,
}: {
  user: UserProfile;
  settings: CompanySetting;
  customers: Customer[];
  waLogs: WaLog[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}) {
  const [templates, setTemplates] = useState<WaTemplates>(settings.waTemplates || DEFAULT_WA_TEMPLATES);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState(templates.orderReceived);
  const [saving, setSaving] = useState(false);

  const isAdmin = user.role === 'super_admin' || user.role === 'admin';

  const handleSaveTemplates = async () => {
    setSaving(true);
    try {
      await saveCompanySettings({ ...settings, waTemplates: templates }, user);
      await onReload();
      notify('success', 'Template pesan WhatsApp berhasil disimpan.');
    } catch {
      notify('error', 'Gagal menyimpan template.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogQuick = async () => {
    if (!phone.trim() || !message.trim()) return;
    await createRecord(
      'waLogs',
      safeId('wa'),
      {
        customerName: name.trim() || 'Pelanggan',
        phone: phone.trim(),
        module: 'manual',
        refNumber: '-',
        templateName: 'Pesan Langsung',
        message: message.slice(0, 1500),
        status: 'opened',
        sentBy: user.uid,
      },
      false
    );
    await onReload();
    notify('success', 'Pesan WhatsApp dibuka & dicatat ke riwayat.');
  };

  const waUrl = buildWaUrl(phone || '0', message);

  return (
    <div>
      <PageHeader
        title="Integrasi WhatsApp Pelanggan"
        subtitle="Pengiriman notifikasi, template pesan dinamis, dan riwayat komunikasi"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold">Kirim Pesan Cepat</h3>
          <Field label="Pilih Pelanggan">
            <select
              onChange={(e) => {
                const c = customers.find((x) => x.id === e.target.value);
                if (c) { setName(c.name); setPhone(c.phone); }
              }}
              className={inputCls}
            >
              <option value="">-- Input Manual --</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nama"><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
            <Field label="Nomor WA"><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0812..." className={inputCls} /></Field>
          </div>
          <Field label="Pesan">
            <textarea rows={6} value={message} onChange={(e) => setMessage(e.target.value)} className={inputCls} />
          </Field>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void handleLogQuick()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            Buka WhatsApp & Catat Log
          </a>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Template Pesan Otomatis</h3>
            {isAdmin && (
              <button type="button" onClick={handleSaveTemplates} disabled={saving} className={btnPrimary}>
                <Save className="w-3.5 h-3.5" /> Simpan Template
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            Variabel: [Nama Pelanggan], [Nomor Pesanan], [Jenis Pesanan], [Total], [DP], [Sisa], [Tanggal], [Status]
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                ['orderReceived', 'Konfirmasi Pesanan'],
                ['orderDone', 'Pesanan Selesai'],
                ['serviceUpdate', 'Update Servis'],
                ['photoBooking', 'Booking Foto'],
                ['paymentReminder', 'Pengingat Pelunasan'],
                ['invoiceSent', 'Kirim Invoice'],
              ] as const
            ).map(([k, lbl]) => (
              <Field key={k} label={lbl}>
                <textarea
                  rows={4}
                  value={templates[k]}
                  onChange={(e) => setTemplates((t) => ({ ...t, [k]: e.target.value }))}
                  disabled={!isAdmin}
                  className={inputCls}
                />
              </Field>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold">Riwayat Pengiriman WhatsApp ({waLogs.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Pelanggan</th>
                <th className="py-3 px-4 font-medium">Modul · Ref</th>
                <th className="py-3 px-4 font-medium">Cuplikan Pesan</th>
                <th className="py-3 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {waLogs.length === 0 ? (
                <tr><td colSpan={4} className="py-8 text-center text-xs text-slate-400">Belum ada riwayat pengiriman WhatsApp.</td></tr>
              ) : (
                waLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-3 px-4 text-xs"><p className="font-medium">{l.customerName}</p><p className="font-mono-num text-[11px] text-slate-500">{l.phone}</p></td>
                    <td className="py-3 px-4 text-xs text-slate-500 capitalize">{l.module} · {l.refNumber || '-'}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-md truncate">{l.message}</td>
                    <td className="py-3 px-4"><StatusText label={l.status === 'sent' ? 'Terkirim' : 'Dibuka'} tone="success" /></td>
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
