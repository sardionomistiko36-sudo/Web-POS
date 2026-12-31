import { useState } from 'react';
import { MessageCircle, Plus, Trash2 } from 'lucide-react';
import type { Customer, Supplier, UserProfile } from '../types.ts';
import { createRecord, removeRecord, writeAuditLog } from '../lib/db.ts';
import { formatRp, safeId } from '../lib/utils.ts';
import { Field, Modal, PageHeader, WaQuickModal, btnPrimary, btnSecondary, inputCls } from '../components/UI.tsx';

export function CustomersPage({
  user,
  customers,
  onReload,
  notify,
}: {
  user: UserProfile;
  customers: Customer[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [waConsent, setWaConsent] = useState(true);
  const [waTarget, setWaTarget] = useState<Customer | null>(null);
  const isAdmin = user.role === 'super_admin' || user.role === 'admin';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;
    try {
      const id = safeId('cust');
      await createRecord('customers', id, {
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        totalSpent: 0,
        receivable: 0,
        waConsent,
        notes: notes.trim(),
        createdBy: user.uid,
      });
      await writeAuditLog(user, 'CREATE_CUSTOMER', 'pelanggan', `Tambah pelanggan ${name}`, id);
      setOpen(false); setName(''); setPhone(''); setAddress(''); setNotes('');
      await onReload();
      notify('success', 'Pelanggan berhasil ditambahkan.');
    } catch {
      notify('error', 'Gagal menyimpan pelanggan.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Database Pelanggan"
        subtitle="Kontak WhatsApp, persetujuan komunikasi, total transaksi, dan saldo piutang"
        actions={
          user.role !== 'viewer' && (
            <button type="button" onClick={() => setOpen(true)} className={btnPrimary}>
              <Plus className="w-4 h-4" /> Tambah Pelanggan
            </button>
          )
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
              <th className="py-3 px-4 font-medium">Nama · Alamat</th>
              <th className="py-3 px-4 font-medium">WhatsApp</th>
              <th className="py-3 px-4 font-medium text-right">Total Belanja</th>
              <th className="py-3 px-4 font-medium text-right">Piutang</th>
              <th className="py-3 px-4 font-medium text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {customers.length === 0 ? (
              <tr><td colSpan={5} className="py-10 text-center text-xs text-slate-400">Belum ada data pelanggan.</td></tr>
            ) : (
              customers.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 px-4">
                    <p className="text-xs font-semibold">{c.name}</p>
                    <p className="text-[11px] text-slate-500">{c.address || '-'}</p>
                  </td>
                  <td className="py-3 px-4 font-mono-num text-xs">{c.phone}</td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs">{formatRp(c.totalSpent)}</td>
                  <td className={`py-3 px-4 text-right font-mono-num text-xs font-semibold ${c.receivable > 0 ? 'text-amber-700' : 'text-slate-400'}`}>{formatRp(c.receivable)}</td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex gap-1">
                      <button type="button" onClick={() => setWaTarget(c)} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"><MessageCircle className="w-3.5 h-3.5" /></button>
                      {isAdmin && (
                        <button type="button" onClick={async () => { await removeRecord('customers', c.id); await onReload(); }} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={open} title="Tambah Pelanggan Baru" onClose={() => setOpen(false)}>
        <form onSubmit={handleSave} className="space-y-4">
          <Field label="Nama Pelanggan" required><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required /></Field>
          <Field label="Nomor WhatsApp" required><input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} required /></Field>
          <Field label="Alamat"><input value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} /></Field>
          <Field label="Catatan"><input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={waConsent} onChange={(e) => setWaConsent(e.target.checked)} />
            Pelanggan menyetujui notifikasi pesanan via WhatsApp
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>Batal</button>
            <button type="submit" className={btnPrimary}>Simpan</button>
          </div>
        </form>
      </Modal>

      {waTarget && (
        <WaQuickModal
          open={Boolean(waTarget)}
          onClose={() => setWaTarget(null)}
          customerName={waTarget.name}
          phone={waTarget.phone}
          module="pelanggan"
          refNumber="-"
          templateName="Sapaan Pelanggan"
          initialMessage={`Halo ${waTarget.name}, terima kasih telah menjadi pelanggan kami.`}
          user={user}
          onSent={(m) => { setWaTarget(null); notify('success', m); }}
        />
      )}
    </div>
  );
}

export function SuppliersPage({
  user,
  suppliers,
  onReload,
  notify,
}: {
  user: UserProfile;
  suppliers: Supplier[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [payable, setPayable] = useState('0');
  const isAdmin = user.role === 'super_admin' || user.role === 'admin';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const id = safeId('sup');
      await createRecord('suppliers', id, {
        name: name.trim(),
        phone: phone.trim() || '-',
        address: address.trim(),
        totalPurchased: 0,
        payable: Math.max(0, Number(payable) || 0),
        notes: '',
        createdBy: user.uid,
      });
      await writeAuditLog(user, 'CREATE_SUPPLIER', 'supplier', `Tambah supplier ${name}`, id);
      setOpen(false); setName(''); setPhone(''); setAddress(''); setPayable('0');
      await onReload();
      notify('success', 'Supplier ditambahkan.');
    } catch {
      notify('error', 'Gagal menyimpan supplier.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Data Supplier"
        subtitle="Pemasok bahan percetakan, barang dagangan, dan pemantauan hutang usaha"
        actions={
          isAdmin && (
            <button type="button" onClick={() => setOpen(true)} className={btnPrimary}>
              <Plus className="w-4 h-4" /> Tambah Supplier
            </button>
          )
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
              <th className="py-3 px-4 font-medium">Nama Supplier · Alamat</th>
              <th className="py-3 px-4 font-medium">Telepon</th>
              <th className="py-3 px-4 font-medium text-right">Total Pembelian</th>
              <th className="py-3 px-4 font-medium text-right">Hutang</th>
              <th className="py-3 px-4 font-medium text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {suppliers.length === 0 ? (
              <tr><td colSpan={5} className="py-10 text-center text-xs text-slate-400">Belum ada data supplier.</td></tr>
            ) : (
              suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="py-3 px-4">
                    <p className="text-xs font-semibold">{s.name}</p>
                    <p className="text-[11px] text-slate-500">{s.address || '-'}</p>
                  </td>
                  <td className="py-3 px-4 font-mono-num text-xs">{s.phone}</td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs">{formatRp(s.totalPurchased)}</td>
                  <td className={`py-3 px-4 text-right font-mono-num text-xs font-semibold ${s.payable > 0 ? 'text-rose-700' : 'text-slate-400'}`}>{formatRp(s.payable)}</td>
                  <td className="py-3 px-4 text-right">
                    {isAdmin && (
                      <button type="button" onClick={async () => { await removeRecord('suppliers', s.id); await onReload(); }} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={open} title="Tambah Supplier" onClose={() => setOpen(false)}>
        <form onSubmit={handleSave} className="space-y-4">
          <Field label="Nama Supplier" required><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required /></Field>
          <Field label="Nomor Telepon" required><input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} required /></Field>
          <Field label="Alamat"><input value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} /></Field>
          <Field label="Hutang Awal (Rp)"><input type="number" min={0} value={payable} onChange={(e) => setPayable(e.target.value)} className={inputCls} /></Field>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>Batal</button>
            <button type="submit" className={btnPrimary}>Simpan</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
