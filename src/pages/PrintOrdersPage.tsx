import { useMemo, useState } from 'react';
import { Eye, MessageCircle, Plus, Clock, Printer } from 'lucide-react';
import type { CashAccount, CompanySetting, Customer, PrintOrder, UserProfile } from '../types.ts';
import { DEFAULT_WA_TEMPLATES, PRINT_SERVICES, PRINT_STATUSES } from '../types.ts';
import {
  createRecord,
  loadAttachmentsByRef,
  recordCashTransaction,
  saveAttachment,
  updateRecord,
  writeAuditLog,
} from '../lib/db.ts';
import { fillTemplate, formatDateID, formatRp, genDocNo, mergeOptionsWithCustom, safeId, todayISO } from '../lib/utils.ts';
import {
  Field,
  ImageUploadField,
  Modal,
  PageHeader,
  StatusText,
  WaQuickModal,
  btnPrimary,
  btnSecondary,
  inputCls,
  statusTone,
} from '../components/UI.tsx';
import { ReceiptModal } from '../components/ReceiptModal.tsx';

interface PrintProps {
  user: UserProfile;
  settings: CompanySetting;
  orders: PrintOrder[];
  customers: Customer[];
  accounts: CashAccount[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export function PrintOrdersPage({
  user,
  settings,
  orders,
  customers,
  accounts,
  onReload,
  notify,
}: PrintProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [detailOrder, setDetailOrder] = useState<PrintOrder | null>(null);
  const [detailPhotos, setDetailPhotos] = useState<string[]>([]);
  const [waOrder, setWaOrder] = useState<PrintOrder | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<PrintOrder | null>(null);
  const [saving, setSaving] = useState(false);

  // Create form
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [serviceType, setServiceType] = useState(PRINT_SERVICES[0]);
  const [customServiceType, setCustomServiceType] = useState('');
  const [size, setSize] = useState('A4');
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('0');
  const [dp, setDp] = useState('0');
  const [deadline, setDeadline] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [designPhoto, setDesignPhoto] = useState('');

  // Status update inside detail
  const [nextStatus, setNextStatus] = useState<string>(PRINT_STATUSES[0]);
  const [statusNote, setStatusNote] = useState('');
  const [stagePhoto, setStagePhoto] = useState('');
  const [extraPay, setExtraPay] = useState('0');

  const canWrite = user.role !== 'viewer';

  const serviceTypeOptions = useMemo(
    () => mergeOptionsWithCustom(PRINT_SERVICES, orders.map((o) => o.serviceType), 'Lainnya'),
    [orders]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...orders]
      .filter((o) => (statusFilter === 'all' ? true : o.status === statusFilter))
      .filter(
        (o) =>
          !q ||
          o.orderNo.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.serviceType.toLowerCase().includes(q)
      )
      .sort((a, b) => (b.orderDate || '').localeCompare(a.orderDate || ''));
  }, [orders, search, statusFilter]);

  const handleSelectCustomer = (id: string) => {
    setCustomerId(id);
    const c = customers.find((x) => x.id === id);
    if (c) {
      setCustomerName(c.name);
      setCustomerPhone(c.phone);
    }
  };

  const totalPreview = Math.max(0, (Number(qty) || 0) * (Number(unitPrice) || 0));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) return;
    const finalServiceType = serviceType === 'Lainnya' ? customServiceType.trim() : serviceType.trim();
    if (!finalServiceType) {
      notify('error', 'Isi jenis layanan percetakan lainnya terlebih dahulu.');
      return;
    }
    setSaving(true);
    try {
      const orderNo = genDocNo(settings.printPrefix || 'CTK');
      const total = totalPreview;
      const dpNum = Math.min(total, Math.max(0, Number(dp) || 0));
      let attachmentId = '';
      if (designPhoto) {
        attachmentId = await saveAttachment('percetakan', orderNo, `Desain ${orderNo}`, 'image/jpeg', designPhoto, user);
      }
      const id = safeId('ctk');
      await createRecord('printOrders', id, {
        orderNo,
        customerId,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        serviceType: finalServiceType.slice(0, 80),
        size: size.trim(),
        qty: Math.max(1, Number(qty) || 1),
        unitPrice: Math.max(0, Number(unitPrice) || 0),
        total,
        dp: dpNum,
        remaining: Math.max(0, total - dpNum),
        deadline,
        status: PRINT_STATUSES[0],
        notes: notes.trim(),
        operatorUid: user.uid,
        attachmentId,
        statusHistory: [{ status: PRINT_STATUSES[0], at: todayISO(), note: 'Pesanan baru diterima', by: user.displayName }],
        orderDate: todayISO(),
        createdBy: user.uid,
      });

      if (dpNum > 0 && accounts[0]) {
        await recordCashTransaction(
          {
            txNumber: genDocNo('IN'),
            type: 'income',
            category: 'Jasa percetakan',
            unit: 'percetakan',
            amount: dpNum,
            accountId: accounts[0].id,
            paymentMethod: 'Tunai',
            partyName: customerName.trim(),
            description: `DP pesanan cetak ${orderNo}`,
            refNumber: orderNo,
            status: 'approved',
            approvedBy: user.uid,
            txDate: todayISO(),
          },
          user
        );
      }

      await writeAuditLog(user, 'CREATE_PRINT', 'percetakan', `Order ${orderNo} · ${finalServiceType}`, id);
      setModalOpen(false);
      setCustomerName('');
      setCustomerPhone('');
      setCustomServiceType('');
      setNotes('');
      setDesignPhoto('');
      setDp('0');
      await onReload();
      notify('success', `Pesanan cetak ${orderNo} berhasil dibuat.`);
    } catch {
      notify('error', 'Gagal menyimpan pesanan percetakan.');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (o: PrintOrder) => {
    setDetailOrder(o);
    setNextStatus(o.status);
    setStatusNote('');
    setStagePhoto('');
    setExtraPay('0');
    setDetailPhotos([]);
    try {
      const atts = await loadAttachmentsByRef(o.orderNo);
      setDetailPhotos(atts.map((a) => a.dataUrl));
    } catch {
      // optional
    }
  };

  const handleUpdateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailOrder) return;
    setSaving(true);
    try {
      let attachmentId = detailOrder.attachmentId || '';
      if (stagePhoto) {
        attachmentId = await saveAttachment(
          'percetakan',
          detailOrder.orderNo,
          `${nextStatus} · ${detailOrder.orderNo}`,
          'image/jpeg',
          stagePhoto,
          user
        );
      }
      const payNow = Math.max(0, Number(extraPay) || 0);
      const nextDp = Math.min(detailOrder.total, detailOrder.dp + payNow);
      const nextRem = Math.max(0, detailOrder.total - nextDp);
      const history = [...(detailOrder.statusHistory || [])].slice(-23);
      history.push({
        status: nextStatus,
        at: todayISO(),
        note: statusNote.trim() || `Status diubah menjadi ${nextStatus}`,
        by: user.displayName,
      });

      await updateRecord('printOrders', detailOrder.id, {
        status: nextStatus,
        dp: nextDp,
        remaining: nextRem,
        attachmentId,
        statusHistory: history,
      });

      if (payNow > 0 && accounts[0]) {
        await recordCashTransaction(
          {
            txNumber: genDocNo('IN'),
            type: 'income',
            category: 'Pelunasan',
            unit: 'percetakan',
            amount: payNow,
            accountId: accounts[0].id,
            paymentMethod: 'Tunai',
            partyName: detailOrder.customerName,
            description: `Pelunasan pesanan cetak ${detailOrder.orderNo}`,
            refNumber: detailOrder.orderNo,
            status: 'approved',
            approvedBy: user.uid,
            txDate: todayISO(),
          },
          user
        );
      }

      await writeAuditLog(user, 'UPDATE_PRINT', 'percetakan', `${detailOrder.orderNo} -> ${nextStatus}`, detailOrder.id);
      setDetailOrder(null);
      await onReload();
      notify('success', `Status ${detailOrder.orderNo} diperbarui.`);
    } catch {
      notify('error', 'Gagal memperbarui pesanan cetak.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Jasa Percetakan"
        subtitle="Antrean produksi, bukti desain & hasil cetak, timeline status, dan notifikasi WhatsApp"
        actions={
          canWrite && (
            <button type="button" onClick={() => setModalOpen(true)} className={btnPrimary}>
              <Plus className="w-4 h-4" />
              Pesanan Baru
            </button>
          )
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nomor order, pelanggan, atau layanan..."
          className={`${inputCls} sm:max-w-xs`}
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} sm:max-w-xs`}>
          <option value="all">Semua Status ({orders.length})</option>
          {PRINT_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">No. Pesanan</th>
                <th className="py-3 px-4 font-medium">Pelanggan · Layanan</th>
                <th className="py-3 px-4 font-medium">Deadline</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Total / Sisa</th>
                <th className="py-3 px-4 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                    Belum ada pesanan percetakan.
                  </td>
                </tr>
              ) : (
                filtered.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono-num text-xs font-medium">{o.orderNo}</td>
                    <td className="py-3 px-4">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">{o.customerName}</p>
                      <p className="text-[11px] text-slate-500">
                        {o.serviceType} · {o.size || '-'} · {o.qty} pcs
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDateID(o.deadline)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText label={o.status} tone={statusTone(o.status)} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs">
                      <p className="font-semibold">{formatRp(o.total)}</p>
                      {o.remaining > 0 && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400">Sisa {formatRp(o.remaining)}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => openDetail(o)} className="p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer" title="Detail & Update">
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptOrder(o)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                          title="Cetak Nota Percetakan"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Cetak Nota
                        </button>
                        <button type="button" onClick={() => setWaOrder(o)} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer" title="WhatsApp">
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Print Order Modal */}
      <Modal open={modalOpen} title="Pesanan Percetakan Baru" onClose={() => setModalOpen(false)} wide>
        <form onSubmit={handleCreate} className="space-y-4">
          <Field label="Pilih Pelanggan Tersimpan (opsional)">
            <select value={customerId} onChange={(e) => handleSelectCustomer(e.target.value)} className={inputCls}>
              <option value="">-- Input Manual --</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nama Pelanggan" required>
              <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} className={inputCls} required />
            </Field>
            <Field label="Nomor WhatsApp">
              <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="0812..." className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Jenis Layanan" required>
              <select value={serviceType} onChange={(e) => setServiceType(e.target.value)} className={inputCls}>
                {serviceTypeOptions.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label="Ukuran Cetak">
              <input value={size} onChange={(e) => setSize(e.target.value)} placeholder="A3 / 3x1 meter" className={inputCls} />
            </Field>
            <Field label="Deadline">
              <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputCls} />
            </Field>
          </div>
          {serviceType === 'Lainnya' && (
            <Field label="Tulis Jenis Layanan Percetakan Lainnya" required hint="Akan tersimpan dan otomatis muncul pada pilihan berikutnya.">
              <input
                value={customServiceType}
                onChange={(e) => setCustomServiceType(e.target.value)}
                placeholder="Contoh: Cetak Mug / Sablon Kaos"
                className={inputCls}
                required
              />
            </Field>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Jumlah (Qty)" required>
              <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} className={inputCls} required />
            </Field>
            <Field label="Harga Satuan (Rp)" required>
              <input type="number" min={0} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className={inputCls} required />
            </Field>
            <Field label="DP Dibayar (Rp)">
              <input type="number" min={0} value={dp} onChange={(e) => setDp(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 dark:bg-slate-800 rounded-lg text-xs">
            <span>Estimasi Total Biaya</span>
            <span className="font-mono-num text-sm font-bold text-slate-900 dark:text-slate-100">{formatRp(totalPreview)}</span>
          </div>
          <Field label="Catatan Pelanggan">
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
          </Field>
          <ImageUploadField
            label="Upload Foto Desain / File Referensi"
            value={designPhoto}
            onChange={setDesignPhoto}
            aiContext="foto desain atau referensi cetakan pelanggan"
            onAiResult={(res) => {
              if (res.summary) setNotes((prev) => (prev.trim() ? prev : res.summary.slice(0, 380)));
            }}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Menyimpan...' : 'Buat Pesanan'}</button>
          </div>
        </form>
      </Modal>

      {/* Detail & Status Update Modal */}
      <Modal open={Boolean(detailOrder)} title={`Detail Pesanan · ${detailOrder?.orderNo || ''}`} onClose={() => setDetailOrder(null)} wide>
        {detailOrder && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-800/60 p-4 rounded-lg">
              <div><p className="text-slate-500">Pelanggan</p><p className="font-semibold mt-0.5">{detailOrder.customerName}</p></div>
              <div><p className="text-slate-500">Layanan</p><p className="font-semibold mt-0.5">{detailOrder.serviceType}</p></div>
              <div><p className="text-slate-500">Total</p><p className="font-mono-num font-semibold mt-0.5">{formatRp(detailOrder.total)}</p></div>
              <div><p className="text-slate-500">Sisa Bayar</p><p className="font-mono-num font-semibold text-amber-700 mt-0.5">{formatRp(detailOrder.remaining)}</p></div>
            </div>

            {detailPhotos.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">Dokumentasi Foto</p>
                <div className="flex flex-wrap gap-2">
                  {detailPhotos.map((src, i) => (
                    <img key={i} src={src} alt="Bukti percetakan" referrerPolicy="no-referrer" className="w-24 h-24 object-cover rounded-lg border border-slate-200 dark:border-slate-700" />
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Timeline Status
              </p>
              <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-2">
                {(detailOrder.statusHistory || []).map((h, idx) => (
                  <div key={idx} className="flex items-start justify-between text-xs py-1">
                    <div>
                      <span className="font-medium text-slate-900 dark:text-slate-100">{h.status}</span>
                      <span className="text-slate-500"> · {h.note}</span>
                    </div>
                    <span className="text-[11px] text-slate-400 whitespace-nowrap ml-3">{h.at} · {h.by}</span>
                  </div>
                ))}
              </div>
            </div>

            {canWrite && (
              <form onSubmit={handleUpdateOrder} className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Perbarui Status Pekerjaan">
                    <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} className={inputCls}>
                      {PRINT_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Terima Pembayaran / Pelunasan (Rp)">
                    <input type="number" min={0} max={detailOrder.remaining} value={extraPay} onChange={(e) => setExtraPay(e.target.value)} className={inputCls} />
                  </Field>
                </div>
                <Field label="Catatan Perubahan">
                  <input value={statusNote} onChange={(e) => setStatusNote(e.target.value)} placeholder="Contoh: Hasil cetak selesai dikeringkan" className={inputCls} />
                </Field>
                <ImageUploadField
                  label="Upload Foto Proses / Hasil Cetak / Penyerahan"
                  value={stagePhoto}
                  onChange={setStagePhoto}
                  aiContext={`dokumentasi percetakan status ${nextStatus}`}
                  onAiResult={(res) => {
                    if (res.summary) setStatusNote((prev) => (prev.trim() ? prev : res.summary.slice(0, 240)));
                  }}
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" onClick={() => setReceiptOrder(detailOrder)} className={btnSecondary}>
                    <Printer className="w-4 h-4" />
                    Cetak Nota
                  </button>
                  <button type="button" onClick={() => setWaOrder(detailOrder)} className={btnSecondary}>
                    <MessageCircle className="w-4 h-4 text-emerald-700" />
                    Kirim WA
                  </button>
                  <button type="submit" disabled={saving} className={btnPrimary}>
                    {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      <ReceiptModal
        open={Boolean(receiptOrder)}
        receipt={
          receiptOrder
            ? {
                title: 'Nota Pesanan Percetakan',
                refNo: receiptOrder.orderNo,
                date: receiptOrder.orderDate,
                partyLabel: 'Pelanggan',
                partyName: receiptOrder.customerName,
                metaText: receiptOrder.status,
                items: [
                  {
                    label: `${receiptOrder.serviceType}${receiptOrder.size ? ` (${receiptOrder.size})` : ''} × ${receiptOrder.qty}`,
                    amount: receiptOrder.total,
                  },
                ],
                subtotal: receiptOrder.total,
                total: receiptOrder.total,
                paidLabel: receiptOrder.remaining > 0 ? 'DP / Dibayar' : 'Dibayar',
                paidAmount: receiptOrder.dp,
                remaining: receiptOrder.remaining,
                note: receiptOrder.notes || undefined,
              }
            : null
        }
        settings={settings}
        onClose={() => setReceiptOrder(null)}
        onSendWa={receiptOrder ? () => setWaOrder(receiptOrder) : undefined}
      />

      {waOrder && (
        <WaQuickModal
          open={Boolean(waOrder)}
          onClose={() => setWaOrder(null)}
          customerName={waOrder.customerName}
          phone={waOrder.customerPhone || ''}
          module="percetakan"
          refNumber={waOrder.orderNo}
          templateName="Status Percetakan"
          initialMessage={fillTemplate(
            ['Siap diambil', 'Selesai'].includes(waOrder.status)
              ? settings.waTemplates?.orderDone || DEFAULT_WA_TEMPLATES.orderDone
              : settings.waTemplates?.orderReceived || DEFAULT_WA_TEMPLATES.orderReceived,
            {
              'Nama Pelanggan': waOrder.customerName,
              'Nomor Pesanan': waOrder.orderNo,
              'Jenis Pesanan': `${waOrder.serviceType} (${waOrder.qty} pcs)`,
              Total: formatRp(waOrder.total),
              DP: formatRp(waOrder.dp),
              Sisa: formatRp(waOrder.remaining),
              Tanggal: formatDateID(waOrder.deadline),
              Status: waOrder.status,
            }
          )}
          user={user}
          onSent={(m) => {
            setWaOrder(null);
            notify('success', m);
          }}
        />
      )}
    </div>
  );
}
