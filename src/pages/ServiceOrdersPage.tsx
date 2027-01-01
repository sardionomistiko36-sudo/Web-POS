import { useMemo, useState } from 'react';
import { Eye, MessageCircle, Plus, Printer } from 'lucide-react';
import type { CashAccount, CompanySetting, Customer, ServiceOrder, UserProfile } from '../types.ts';
import { DEFAULT_WA_TEMPLATES, DEVICE_TYPES, SERVICE_STATUSES } from '../types.ts';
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

interface ServiceProps {
  user: UserProfile;
  settings: CompanySetting;
  orders: ServiceOrder[];
  customers: Customer[];
  accounts: CashAccount[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export function ServiceOrdersPage({
  user,
  settings,
  orders,
  customers,
  accounts,
  onReload,
  notify,
}: ServiceProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [detail, setDetail] = useState<ServiceOrder | null>(null);
  const [detailPhotos, setDetailPhotos] = useState<string[]>([]);
  const [waItem, setWaItem] = useState<ServiceOrder | null>(null);
  const [receiptItem, setReceiptItem] = useState<ServiceOrder | null>(null);
  const [saving, setSaving] = useState(false);

  // Create fields
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deviceType, setDeviceType] = useState(DEVICE_TYPES[0]);
  const [customDeviceType, setCustomDeviceType] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [serialNo, setSerialNo] = useState('');
  const [complaint, setComplaint] = useState('');
  const [condition, setCondition] = useState('');
  const [accessories, setAccessories] = useState('');
  const [beforePhoto, setBeforePhoto] = useState('');

  // Technician update fields
  const [status, setStatus] = useState<string>(SERVICE_STATUSES[0]);
  const [diagnosis, setDiagnosis] = useState('');
  const [damage, setDamage] = useState('');
  const [partsCost, setPartsCost] = useState('0');
  const [laborCost, setLaborCost] = useState('0');
  const [extraPay, setExtraPay] = useState('0');
  const [estimateDone, setEstimateDone] = useState(todayISO());
  const [techPhoto, setTechPhoto] = useState('');

  const canWrite = user.role !== 'viewer';

  const deviceTypeOptions = useMemo(
    () => mergeOptionsWithCustom(DEVICE_TYPES, orders.map((o) => o.deviceType), 'Lainnya'),
    [orders]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...orders]
      .filter((o) => (statusFilter === 'all' ? true : o.status === statusFilter))
      .filter(
        (o) =>
          !q ||
          o.serviceNo.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.brand.toLowerCase().includes(q) ||
          (o.serialNo || '').toLowerCase().includes(q)
      )
      .sort((a, b) => (b.receivedDate || '').localeCompare(a.receivedDate || ''));
  }, [orders, search, statusFilter]);

  const handleSelectCustomer = (id: string) => {
    setCustomerId(id);
    const c = customers.find((x) => x.id === id);
    if (c) {
      setCustomerName(c.name);
      setCustomerPhone(c.phone);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !brand.trim() || !complaint.trim()) return;
    const finalDeviceType = deviceType === 'Lainnya' ? customDeviceType.trim() : deviceType.trim();
    if (!finalDeviceType) {
      notify('error', 'Isi jenis barang servis lainnya terlebih dahulu.');
      return;
    }
    setSaving(true);
    try {
      const serviceNo = genDocNo(settings.servicePrefix || 'SRV');
      let attachmentId = '';
      if (beforePhoto) {
        attachmentId = await saveAttachment('servis', serviceNo, `Kondisi awal ${serviceNo}`, 'image/jpeg', beforePhoto, user);
      }
      const id = safeId('srv');
      await createRecord('serviceOrders', id, {
        serviceNo,
        customerId,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deviceType: finalDeviceType.slice(0, 48),
        brand: brand.trim(),
        model: model.trim(),
        serialNo: serialNo.trim(),
        complaint: complaint.trim(),
        condition: condition.trim(),
        accessories: accessories.trim(),
        technicianUid: user.uid,
        technicianName: user.displayName,
        diagnosis: '',
        damage: '',
        partsList: [],
        partsCost: 0,
        laborCost: 0,
        totalCost: 0,
        dp: 0,
        remaining: 0,
        estimateDone: todayISO(),
        status: SERVICE_STATUSES[0],
        attachmentId,
        statusHistory: [{ status: SERVICE_STATUSES[0], at: todayISO(), note: 'Perangkat diterima', by: user.displayName }],
        receivedDate: todayISO(),
        createdBy: user.uid,
      });
      await writeAuditLog(user, 'CREATE_SERVICE', 'servis', `Tiket ${serviceNo} (${brand} ${model})`, id);
      setModalOpen(false);
      setCustomerName('');
      setCustomDeviceType('');
      setBrand('');
      setModel('');
      setSerialNo('');
      setComplaint('');
      setCondition('');
      setAccessories('');
      setBeforePhoto('');
      await onReload();
      notify('success', `Tiket servis ${serviceNo} berhasil dicatat.`);
    } catch {
      notify('error', 'Gagal menyimpan tiket servis.');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (s: ServiceOrder) => {
    setDetail(s);
    setStatus(s.status);
    setDiagnosis(s.diagnosis || '');
    setDamage(s.damage || '');
    setPartsCost(String(s.partsCost || 0));
    setLaborCost(String(s.laborCost || 0));
    setExtraPay('0');
    setEstimateDone(s.estimateDone || todayISO());
    setTechPhoto('');
    setDetailPhotos([]);
    try {
      const atts = await loadAttachmentsByRef(s.serviceNo);
      setDetailPhotos(atts.map((a) => a.dataUrl));
    } catch {
      // optional
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSaving(true);
    try {
      const pCost = Math.max(0, Number(partsCost) || 0);
      const lCost = Math.max(0, Number(laborCost) || 0);
      const totalCost = pCost + lCost;
      const payNow = Math.max(0, Number(extraPay) || 0);
      const nextDp = Math.min(totalCost, (detail.dp || 0) + payNow);
      const remaining = Math.max(0, totalCost - nextDp);
      let attachmentId = detail.attachmentId || '';
      if (techPhoto) {
        attachmentId = await saveAttachment('servis', detail.serviceNo, `${status} ${detail.serviceNo}`, 'image/jpeg', techPhoto, user);
      }
      const history = [...(detail.statusHistory || [])].slice(-23);
      history.push({ status, at: todayISO(), note: diagnosis.trim() || `Status: ${status}`, by: user.displayName });

      await updateRecord('serviceOrders', detail.id, {
        technicianUid: user.uid,
        technicianName: user.displayName,
        diagnosis: diagnosis.trim(),
        damage: damage.trim(),
        partsCost: pCost,
        laborCost: lCost,
        totalCost,
        dp: nextDp,
        remaining,
        estimateDone,
        status,
        attachmentId,
        statusHistory: history,
      });

      if (payNow > 0 && accounts[0]) {
        await recordCashTransaction(
          {
            txNumber: genDocNo('IN'),
            type: 'income',
            category: 'Jasa servis',
            unit: 'servis',
            amount: payNow,
            accountId: accounts[0].id,
            paymentMethod: 'Tunai',
            partyName: detail.customerName,
            description: `Pembayaran servis ${detail.serviceNo}`,
            refNumber: detail.serviceNo,
            status: 'approved',
            approvedBy: user.uid,
            txDate: todayISO(),
          },
          user
        );
      }

      await writeAuditLog(user, 'UPDATE_SERVICE', 'servis', `${detail.serviceNo} -> ${status}`, detail.id);
      setDetail(null);
      await onReload();
      notify('success', `Tiket ${detail.serviceNo} berhasil diperbarui.`);
    } catch {
      notify('error', 'Gagal memperbarui tiket servis.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Jasa Servis Elektronik & Komputer"
        subtitle="Penerimaan unit, diagnosa teknisi, biaya sparepart, dokumentasi foto, dan histori perangkat"
        actions={
          canWrite && (
            <button type="button" onClick={() => setModalOpen(true)} className={btnPrimary}>
              <Plus className="w-4 h-4" />
              Terima Barang Servis
            </button>
          )
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari tiket, pelanggan, merek, SN..." className={`${inputCls} sm:max-w-xs`} />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} sm:max-w-xs`}>
          <option value="all">Semua Status ({orders.length})</option>
          {SERVICE_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">No. Servis</th>
                <th className="py-3 px-4 font-medium">Pelanggan · Perangkat</th>
                <th className="py-3 px-4 font-medium">Keluhan</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Biaya / Sisa</th>
                <th className="py-3 px-4 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                    Belum ada tiket jasa servis.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono-num text-xs font-medium">
                      <p>{s.serviceNo}</p>
                      <p className="text-[11px] text-slate-400">{formatDateID(s.receivedDate)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">{s.customerName}</p>
                      <p className="text-[11px] text-slate-500">{s.deviceType} · {s.brand} {s.model || ''}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate">
                      {s.complaint}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText label={s.status} tone={statusTone(s.status)} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs">
                      <p className="font-semibold">{formatRp(s.totalCost)}</p>
                      {s.remaining > 0 && <p className="text-[11px] text-amber-700">Sisa {formatRp(s.remaining)}</p>}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => openDetail(s)} className="p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer" title="Diagnosa & Update">
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptItem(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                          title="Cetak Nota Jasa Servis"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Cetak Nota
                        </button>
                        <button type="button" onClick={() => setWaItem(s)} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer" title="WhatsApp">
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

      {/* Create Service Modal */}
      <Modal open={modalOpen} title="Penerimaan Barang Servis Baru" onClose={() => setModalOpen(false)} wide>
        <form onSubmit={handleCreate} className="space-y-4">
          <Field label="Pelanggan Tersimpan (opsional)">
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
              <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Jenis Barang" required>
              <select value={deviceType} onChange={(e) => setDeviceType(e.target.value)} className={inputCls}>
                {deviceTypeOptions.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </Field>
            <Field label="Merek" required>
              <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="ASUS / Epson" className={inputCls} required />
            </Field>
            <Field label="Model">
              <input value={model} onChange={(e) => setModel(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Nomor Seri">
              <input value={serialNo} onChange={(e) => setSerialNo(e.target.value)} className={inputCls} />
            </Field>
          </div>
          {deviceType === 'Lainnya' && (
            <Field label="Tulis Jenis Barang Lainnya" required hint="Akan tersimpan dan otomatis muncul pada pilihan berikutnya.">
              <input
                value={customDeviceType}
                onChange={(e) => setCustomDeviceType(e.target.value)}
                placeholder="Contoh: Proyektor / Mesin Fotokopi"
                className={inputCls}
                required
              />
            </Field>
          )}
          <Field label="Keluhan Pelanggan" required>
            <textarea rows={2} value={complaint} onChange={(e) => setComplaint(e.target.value)} className={inputCls} required />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Kondisi Fisik Saat Diterima">
              <input value={condition} onChange={(e) => setCondition(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Kelengkapan Barang">
              <input value={accessories} onChange={(e) => setAccessories(e.target.value)} placeholder="Tas, charger, kabel" className={inputCls} />
            </Field>
          </div>
          <ImageUploadField
            label="Foto Barang Saat Diterima"
            value={beforePhoto}
            onChange={setBeforePhoto}
            aiContext={`kondisi fisik perangkat servis ${deviceType} ${brand}`}
            onAiResult={(res) => {
              if (res.summary) setCondition((prev) => (prev.trim() ? prev : res.summary.slice(0, 220)));
            }}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Menyimpan...' : 'Simpan Tiket'}</button>
          </div>
        </form>
      </Modal>

      {/* Technician Detail Modal */}
      <Modal open={Boolean(detail)} title={`Pemeriksaan Teknisi · ${detail?.serviceNo || ''}`} onClose={() => setDetail(null)} wide>
        {detail && (
          <form onSubmit={handleUpdate} className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-800/60 p-4 rounded-lg">
              <div><p className="text-slate-500">Perangkat</p><p className="font-semibold">{detail.brand} {detail.model}</p></div>
              <div><p className="text-slate-500">SN</p><p className="font-mono-num">{detail.serialNo || '-'}</p></div>
              <div><p className="text-slate-500">Keluhan</p><p>{detail.complaint}</p></div>
              <div><p className="text-slate-500">Kelengkapan</p><p>{detail.accessories || '-'}</p></div>
            </div>

            {detailPhotos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {detailPhotos.map((src, i) => (
                  <img key={i} src={src} alt="Dokumentasi servis" referrerPolicy="no-referrer" className="w-24 h-24 object-cover rounded-lg border border-slate-200 dark:border-slate-700" />
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Status Servis">
                <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}>
                  {SERVICE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Estimasi Selesai">
                <input type="date" value={estimateDone} onChange={(e) => setEstimateDone(e.target.value)} className={inputCls} />
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Hasil Diagnosa">
                <textarea rows={2} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Kerusakan Ditemukan">
                <textarea rows={2} value={damage} onChange={(e) => setDamage(e.target.value)} className={inputCls} />
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Biaya Sparepart (Rp)">
                <input type="number" min={0} value={partsCost} onChange={(e) => setPartsCost(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Biaya Jasa (Rp)">
                <input type="number" min={0} value={laborCost} onChange={(e) => setLaborCost(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Pembayaran Masuk (Rp)">
                <input type="number" min={0} value={extraPay} onChange={(e) => setExtraPay(e.target.value)} className={inputCls} />
              </Field>
            </div>
            <ImageUploadField
              label="Foto Kerusakan / Proses / Setelah Servis"
              value={techPhoto}
              onChange={setTechPhoto}
              aiContext={`hasil pemeriksaan atau perbaikan servis ${detail.deviceType} ${detail.brand}`}
              onAiResult={(res) => {
                if (res.summary) setDiagnosis((prev) => (prev.trim() ? prev : res.summary.slice(0, 380)));
              }}
            />
            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button type="button" onClick={() => setReceiptItem(detail)} className={btnSecondary}>
                <Printer className="w-4 h-4" />
                Cetak Nota
              </button>
              <button type="button" onClick={() => setWaItem(detail)} className={btnSecondary}>
                <MessageCircle className="w-4 h-4 text-emerald-700" />
                Kirim WA
              </button>
              <button type="submit" disabled={saving || !canWrite} className={btnPrimary}>
                {saving ? 'Menyimpan...' : 'Simpan Diagnosa'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ReceiptModal
        open={Boolean(receiptItem)}
        receipt={
          receiptItem
            ? {
                title: 'Nota Jasa Servis',
                refNo: receiptItem.serviceNo,
                date: receiptItem.receivedDate,
                partyLabel: 'Pelanggan',
                partyName: receiptItem.customerName,
                metaText: receiptItem.status,
                items: [
                  {
                    label: `Servis ${receiptItem.deviceType}${receiptItem.brand ? ` ${receiptItem.brand}` : ''}${receiptItem.model ? ` ${receiptItem.model}` : ''}`,
                    amount:
                      (receiptItem.laborCost ?? 0) > 0 || (receiptItem.partsCost ?? 0) > 0
                        ? receiptItem.laborCost ?? 0
                        : receiptItem.totalCost,
                  },
                  ...((receiptItem.partsCost ?? 0) > 0
                    ? [{ label: 'Sparepart / Komponen', amount: receiptItem.partsCost ?? 0 }]
                    : []),
                ],
                subtotal: receiptItem.totalCost,
                total: receiptItem.totalCost,
                paidLabel: receiptItem.remaining > 0 ? 'DP / Dibayar' : 'Dibayar',
                paidAmount: receiptItem.dp,
                remaining: receiptItem.remaining,
                note: receiptItem.diagnosis || receiptItem.complaint || undefined,
              }
            : null
        }
        settings={settings}
        onClose={() => setReceiptItem(null)}
        onSendWa={receiptItem ? () => setWaItem(receiptItem) : undefined}
      />

      {waItem && (
        <WaQuickModal
          open={Boolean(waItem)}
          onClose={() => setWaItem(null)}
          customerName={waItem.customerName}
          phone={waItem.customerPhone || ''}
          module="servis"
          refNumber={waItem.serviceNo}
          templateName="Update Servis"
          initialMessage={fillTemplate(
            settings.waTemplates?.serviceUpdate || DEFAULT_WA_TEMPLATES.serviceUpdate,
            {
              'Nama Pelanggan': waItem.customerName,
              'Nomor Pesanan': waItem.serviceNo,
              'Jenis Pesanan': `${waItem.deviceType} ${waItem.brand}`,
              Status: waItem.status,
              Total: formatRp(waItem.totalCost),
              DP: formatRp(waItem.dp),
              Sisa: formatRp(waItem.remaining),
              Tanggal: formatDateID(waItem.estimateDone),
            }
          )}
          user={user}
          onSent={(m) => {
            setWaItem(null);
            notify('success', m);
          }}
        />
      )}
    </div>
  );
}
