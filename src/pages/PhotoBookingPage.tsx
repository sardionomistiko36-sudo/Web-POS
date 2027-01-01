import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, MessageCircle, Plus, Edit3, Trash2, Sparkles, Printer } from 'lucide-react';
import type { CashAccount, CompanySetting, Customer, PhotoBooking, PhotoPackage, UserProfile } from '../types.ts';
import { DEFAULT_WA_TEMPLATES, PHOTO_PACKAGES, PHOTO_SESSION_TYPES, PHOTO_STATUS_LABELS } from '../types.ts';
import { createRecord, recordCashTransaction, removeRecord, updateRecord, writeAuditLog } from '../lib/db.ts';
import { fillTemplate, formatDateID, formatRp, genDocNo, mergeOptionsWithCustom, safeId, todayISO } from '../lib/utils.ts';
import {
  Field,
  Modal,
  PageHeader,
  StatusText,
  WaQuickModal,
  btnDanger,
  btnPrimary,
  btnSecondary,
  inputCls,
  statusTone,
} from '../components/UI.tsx';
import { ReceiptModal } from '../components/ReceiptModal.tsx';

interface BookingProps {
  user: UserProfile;
  settings: CompanySetting;
  bookings: PhotoBooking[];
  photoPackages: PhotoPackage[];
  customers: Customer[];
  accounts: CashAccount[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

const STUDIOS = ['Studio A (Backdrop Abu)', 'Studio B (Putih Seamless)', 'Outdoor / Lokasi Klien', 'Lainnya'];

export function PhotoBookingPage({
  user,
  settings,
  bookings,
  photoPackages,
  customers,
  accounts,
  onReload,
  notify,
}: BookingProps) {
  const today = new Date();
  const [viewMode, setViewMode] = useState<'calendar' | 'list' | 'packages'>('calendar');
  const [calMonth, setCalMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PhotoBooking | null>(null);
  const [waItem, setWaItem] = useState<PhotoBooking | null>(null);
  const [receiptItem, setReceiptItem] = useState<PhotoBooking | null>(null);
  const [saving, setSaving] = useState(false);

  // Package CRUD modal
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<PhotoPackage | null>(null);
  const [pkgName, setPkgName] = useState('');
  const [pkgSessionType, setPkgSessionType] = useState(PHOTO_SESSION_TYPES[0]);
  const [pkgCustomSessionType, setPkgCustomSessionType] = useState('');
  const [pkgDurationMin, setPkgDurationMin] = useState('60');
  const [pkgPrice, setPkgPrice] = useState('0');
  const [pkgDesc, setPkgDesc] = useState('');
  const [pkgActive, setPkgActive] = useState(true);
  const [pkgSaving, setPkgSaving] = useState(false);

  const sessionTypeOptions = useMemo(
    () =>
      mergeOptionsWithCustom(
        PHOTO_SESSION_TYPES,
        [...photoPackages.map((p) => p.sessionType), ...bookings.map((b) => b.sessionType)],
        'Lainnya'
      ),
    [photoPackages, bookings]
  );

  const studioOptions = useMemo(
    () => mergeOptionsWithCustom(STUDIOS, bookings.map((b) => b.studio), 'Lainnya'),
    [bookings]
  );

  // Available packages for booking dropdown (DB active packages, fallback to defaults)
  const selectablePackages = useMemo(() => {
    const activeDb = photoPackages.filter((p) => p.active);
    if (activeDb.length > 0) {
      return activeDb.map((p) => ({
        name: p.name,
        type: p.sessionType,
        price: p.price,
        duration: p.durationMin,
      }));
    }
    return PHOTO_PACKAGES;
  }, [photoPackages]);

  const sortedPackages = useMemo(
    () => [...photoPackages].sort((a, b) => a.price - b.price),
    [photoPackages]
  );

  // Booking Form
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [sessionType, setSessionType] = useState(PHOTO_SESSION_TYPES[0]);
  const [customSessionType, setCustomSessionType] = useState('');
  const [packageName, setPackageName] = useState(selectablePackages[0]?.name || PHOTO_PACKAGES[2].name);
  const [customPackageName, setCustomPackageName] = useState('');
  const [durationMin, setDurationMin] = useState(String(selectablePackages[0]?.duration || 60));
  const [shootDate, setShootDate] = useState(todayISO());
  const [shootTime, setShootTime] = useState('10:00');
  const [studio, setStudio] = useState(STUDIOS[0]);
  const [customStudio, setCustomStudio] = useState('');
  const [location, setLocation] = useState('Studio KaryaTerpadu');
  const [peopleCount, setPeopleCount] = useState('1');
  const [price, setPrice] = useState(String(selectablePackages[0]?.price || PHOTO_PACKAGES[2].price));
  const [dp, setDp] = useState('0');
  const [status, setStatus] = useState<PhotoBooking['status']>('booked');
  const [editingStatus, setEditingStatus] = useState('Menunggu sesi');
  const [galleryLink, setGalleryLink] = useState('');
  const [notes, setNotes] = useState('');

  const canWrite = user.role !== 'viewer';
  const isAdmin = user.role === 'super_admin' || user.role === 'admin';

  const year = calMonth.getFullYear();
  const month = calMonth.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const calCells = useMemo(() => {
    const arr: Array<number | null> = [];
    for (let i = 0; i < firstDay; i++) arr.push(null);
    for (let d = 1; d <= daysInMonth; d++) arr.push(d);
    return arr;
  }, [firstDay, daysInMonth]);

  const monthStr = `${year}-${String(month + 1).padStart(2, '0')}`;

  const openNew = (presetDate?: string) => {
    const defPkg = selectablePackages[2] || selectablePackages[0] || PHOTO_PACKAGES[2];
    setEditing(null);
    setCustomerId('');
    setCustomerName('');
    setCustomerPhone('');
    setSessionType(defPkg.type);
    setCustomSessionType('');
    setPackageName(defPkg.name);
    setCustomPackageName('');
    setDurationMin(String(defPkg.duration || 60));
    setShootDate(presetDate || todayISO());
    setShootTime('10:00');
    setStudio(STUDIOS[0]);
    setCustomStudio('');
    setLocation('Studio KaryaTerpadu');
    setPeopleCount('2');
    setPrice(String(defPkg.price));
    setDp('0');
    setStatus('booked');
    setEditingStatus('Menunggu sesi');
    setGalleryLink('');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (b: PhotoBooking) => {
    setEditing(b);
    setCustomerId(b.customerId || '');
    setCustomerName(b.customerName);
    setCustomerPhone(b.customerPhone || '');
    if (sessionTypeOptions.includes(b.sessionType) && b.sessionType !== 'Lainnya') {
      setSessionType(b.sessionType);
      setCustomSessionType('');
    } else {
      setSessionType('Lainnya');
      setCustomSessionType(b.sessionType === 'Lainnya' ? '' : b.sessionType);
    }
    if (selectablePackages.some((p) => p.name === b.packageName)) {
      setPackageName(b.packageName);
      setCustomPackageName('');
    } else {
      setPackageName('Lainnya');
      setCustomPackageName(b.packageName === 'Lainnya' ? '' : b.packageName);
    }
    setDurationMin(String(b.durationMin || 60));
    setShootDate(b.shootDate);
    setShootTime(b.shootTime);
    if (studioOptions.includes(b.studio) && b.studio !== 'Lainnya') {
      setStudio(b.studio);
      setCustomStudio('');
    } else {
      setStudio('Lainnya');
      setCustomStudio(b.studio === 'Lainnya' ? '' : b.studio);
    }
    setLocation(b.location || '');
    setPeopleCount(String(b.peopleCount || 1));
    setPrice(String(b.price));
    setDp(String(b.dp));
    setStatus(b.status);
    setEditingStatus(b.editingStatus || '');
    setGalleryLink(b.galleryLink || '');
    setNotes(b.notes || '');
    setModalOpen(true);
  };

  const openNewPkg = () => {
    setEditingPkg(null);
    setPkgName('');
    setPkgSessionType(PHOTO_SESSION_TYPES[0]);
    setPkgCustomSessionType('');
    setPkgDurationMin('60');
    setPkgPrice('');
    setPkgDesc('');
    setPkgActive(true);
    setPkgModalOpen(true);
  };

  const openEditPkg = (p: PhotoPackage) => {
    setEditingPkg(p);
    setPkgName(p.name);
    if (sessionTypeOptions.includes(p.sessionType) && p.sessionType !== 'Lainnya') {
      setPkgSessionType(p.sessionType);
      setPkgCustomSessionType('');
    } else {
      setPkgSessionType('Lainnya');
      setPkgCustomSessionType(p.sessionType === 'Lainnya' ? '' : p.sessionType);
    }
    setPkgDurationMin(String(p.durationMin));
    setPkgPrice(String(p.price));
    setPkgDesc(p.description || '');
    setPkgActive(p.active);
    setPkgModalOpen(true);
  };

  const handleSavePkg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !pkgName.trim()) return;
    const finalSessionType =
      pkgSessionType === 'Lainnya' ? pkgCustomSessionType.trim() : pkgSessionType.trim();
    if (!finalSessionType) {
      notify('error', 'Isi jenis sesi foto lainnya terlebih dahulu.');
      return;
    }
    const priceNum = Math.max(0, Number(pkgPrice) || 0);
    const durNum = Math.max(5, Math.min(1440, Number(pkgDurationMin) || 60));
    setPkgSaving(true);
    try {
      if (editingPkg) {
        await updateRecord('photoPackages', editingPkg.id, {
          name: pkgName.trim().slice(0, 100),
          sessionType: finalSessionType.slice(0, 64),
          durationMin: durNum,
          price: priceNum,
          description: pkgDesc.trim().slice(0, 300),
          active: pkgActive,
        });
        await writeAuditLog(user, 'UPDATE_PHOTO_PKG', 'fotografi', `Update paket ${pkgName.trim()} (${priceNum})`, editingPkg.id);
        notify('success', `Paket "${pkgName.trim()}" diperbarui.`);
      } else {
        const id = safeId('pkg');
        await createRecord('photoPackages', id, {
          name: pkgName.trim().slice(0, 100),
          sessionType: finalSessionType.slice(0, 64),
          durationMin: durNum,
          price: priceNum,
          description: pkgDesc.trim().slice(0, 300),
          active: pkgActive,
          createdBy: user.uid,
        });
        await writeAuditLog(user, 'CREATE_PHOTO_PKG', 'fotografi', `Tambah paket ${pkgName.trim()} (${priceNum})`, id);
        notify('success', `Paket "${pkgName.trim()}" ditambahkan.`);
      }
      setPkgModalOpen(false);
      await onReload();
    } catch {
      notify('error', 'Gagal menyimpan jenis paket foto.');
    } finally {
      setPkgSaving(false);
    }
  };

  const handleTogglePkg = async (p: PhotoPackage) => {
    if (!isAdmin) return;
    try {
      await updateRecord('photoPackages', p.id, {
        name: p.name,
        sessionType: p.sessionType,
        durationMin: p.durationMin,
        price: p.price,
        description: p.description || '',
        active: !p.active,
      });
      await writeAuditLog(user, 'TOGGLE_PHOTO_PKG', 'fotografi', `${p.name} -> ${!p.active ? 'Aktif' : 'Nonaktif'}`, p.id);
      await onReload();
      notify('success', `Status paket "${p.name}" diubah.`);
    } catch {
      notify('error', 'Gagal mengubah status paket.');
    }
  };

  const handleDeletePkg = async (p: PhotoPackage) => {
    if (!isAdmin) return;
    try {
      await removeRecord('photoPackages', p.id);
      await writeAuditLog(user, 'DELETE_PHOTO_PKG', 'fotografi', `Hapus paket ${p.name}`, p.id);
      await onReload();
      notify('success', `Paket "${p.name}" dihapus.`);
    } catch {
      notify('error', 'Gagal menghapus paket.');
    }
  };

  const handleSeedDefaultPkgs = async () => {
    if (!isAdmin) return;
    setPkgSaving(true);
    try {
      for (const p of PHOTO_PACKAGES) {
        await createRecord('photoPackages', safeId('pkg'), {
          name: p.name,
          sessionType: p.type,
          durationMin: p.duration,
          price: p.price,
          description: `Paket layanan ${p.type.toLowerCase()} durasi ${p.duration} menit.`,
          active: true,
          createdBy: user.uid,
        });
      }
      await writeAuditLog(user, 'SEED_PHOTO_PKG', 'fotografi', 'Memuat paket foto default');
      await onReload();
      notify('success', 'Paket foto default berhasil dimuat.');
    } catch {
      notify('error', 'Gagal memuat paket foto default.');
    } finally {
      setPkgSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) return;
    const finalPackageName = packageName === 'Lainnya' ? customPackageName.trim() : packageName.trim();
    const finalSessionType = sessionType === 'Lainnya' ? customSessionType.trim() : sessionType.trim();
    const finalStudio = studio === 'Lainnya' ? customStudio.trim() : studio.trim();
    if (!finalPackageName) {
      notify('error', 'Isi nama paket foto lainnya terlebih dahulu.');
      return;
    }
    if (!finalSessionType) {
      notify('error', 'Isi jenis sesi foto lainnya terlebih dahulu.');
      return;
    }
    if (!finalStudio) {
      notify('error', 'Isi nama studio / lokasi lainnya terlebih dahulu.');
      return;
    }

    // Prevent studio double-booking conflict
    const conflict = bookings.find(
      (b) =>
        b.id !== editing?.id &&
        b.status !== 'cancelled' &&
        b.shootDate === shootDate &&
        b.shootTime === shootTime &&
        b.studio === finalStudio
    );
    if (conflict) {
      notify('error', `Jadwal bentrok! ${finalStudio} pada ${shootDate} pukul ${shootTime} sudah dipesan ${conflict.customerName}.`);
      return;
    }

    setSaving(true);
    try {
      const priceNum = Math.max(0, Number(price) || 0);
      const dpNum = Math.min(priceNum, Math.max(0, Number(dp) || 0));
      const remaining = Math.max(0, priceNum - dpNum);
      const durNum = Math.max(10, Number(durationMin) || 60);

      if (editing) {
        await updateRecord('photoBookings', editing.id, {
          shootDate,
          shootTime,
          durationMin: durNum,
          studio: finalStudio.slice(0, 64),
          location: location.trim(),
          peopleCount: Math.max(1, Number(peopleCount) || 1),
          price: priceNum,
          dp: dpNum,
          remaining,
          photographerUid: user.uid,
          photographerName: user.displayName,
          status,
          editingStatus: editingStatus.trim(),
          galleryLink: galleryLink.trim(),
          notes: notes.trim(),
        });
        await writeAuditLog(user, 'UPDATE_BOOKING', 'fotografi', `Update ${editing.bookingNo} -> ${status}`, editing.id);
        notify('success', `Booking ${editing.bookingNo} diperbarui.`);
      } else {
        const bookingNo = genDocNo(settings.bookingPrefix || 'FTO');
        const id = safeId('fto');
        await createRecord('photoBookings', id, {
          bookingNo,
          customerId,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          sessionType: finalSessionType.slice(0, 64),
          packageName: finalPackageName.slice(0, 80),
          shootDate,
          shootTime,
          durationMin: durNum,
          studio: finalStudio.slice(0, 64),
          location: location.trim(),
          peopleCount: Math.max(1, Number(peopleCount) || 1),
          price: priceNum,
          dp: dpNum,
          remaining,
          photographerUid: user.uid,
          photographerName: user.displayName,
          status: 'confirmed',
          editingStatus: 'Menunggu sesi',
          galleryLink: galleryLink.trim(),
          notes: notes.trim(),
          createdBy: user.uid,
        });
        if (dpNum > 0 && accounts[0]) {
          await recordCashTransaction(
            {
              txNumber: genDocNo('IN'),
              type: 'income',
              category: 'Booking foto',
              unit: 'fotografi',
              amount: dpNum,
              accountId: accounts[0].id,
              paymentMethod: 'Transfer Bank',
              partyName: customerName.trim(),
              description: `DP booking foto ${bookingNo}`,
              refNumber: bookingNo,
              status: 'approved',
              approvedBy: user.uid,
              txDate: todayISO(),
            },
            user
          );
        }
        await writeAuditLog(user, 'CREATE_BOOKING', 'fotografi', `Booking ${bookingNo} (${shootDate} ${shootTime})`, id);
        notify('success', `Booking foto ${bookingNo} tersimpan.`);
      }
      setModalOpen(false);
      await onReload();
    } catch {
      notify('error', 'Gagal menyimpan booking foto.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Booking Foto & Studio"
        subtitle="Kalender interaktif, pencegahan jadwal bentrok, daftar jenis paket & harga, serta galeri hasil"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${viewMode === 'calendar' ? 'bg-white dark:bg-slate-900' : 'text-slate-500'}`}
              >
                Kalender
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${viewMode === 'list' ? 'bg-white dark:bg-slate-900' : 'text-slate-500'}`}
              >
                Daftar ({bookings.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('packages')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${viewMode === 'packages' ? 'bg-white dark:bg-slate-900' : 'text-slate-500'}`}
              >
                Jenis Paket ({photoPackages.length || PHOTO_PACKAGES.length})
              </button>
            </div>
            {viewMode === 'packages'
              ? isAdmin && (
                  <button type="button" onClick={openNewPkg} className={btnPrimary}>
                    <Plus className="w-4 h-4" />
                    Tambah Paket
                  </button>
                )
              : canWrite && (
                  <button type="button" onClick={() => openNew()} className={btnPrimary}>
                    <Plus className="w-4 h-4" />
                    Booking Baru
                  </button>
                )}
          </div>
        }
      />

      {/* Studio Banner */}
      <div className="relative h-40 rounded-xl overflow-hidden mb-5 border border-slate-200 dark:border-slate-800">
        <img
          src="/src/assets/images/studio_booking_banner_1798735261126.jpg"
          alt="Studio foto KaryaTerpadu"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-950/45 to-transparent flex items-end p-6">
          <div className="text-white">
            <p className="text-xs text-slate-300">Ketersediaan 2 Studio &amp; Tim Outdoor</p>
            <h2 className="text-lg font-bold mt-0.5">
              {bookings.filter((b) => b.shootDate === todayISO() && b.status !== 'cancelled').length} Sesi Terjadwal Hari Ini
            </h2>
          </div>
        </div>
      </div>

      {viewMode === 'calendar' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {calMonth.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}
              </h3>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setCalMonth(new Date(year, month - 1, 1))} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => setCalMonth(new Date(year, month + 1, 1))} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 text-center">
            {['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((d) => (
              <div key={d} className="py-2">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-slate-800">
            {calCells.map((day, idx) => {
              const iso = day ? `${monthStr}-${String(day).padStart(2, '0')}` : '';
              const dayBookings = day ? bookings.filter((b) => b.shootDate === iso && b.status !== 'cancelled') : [];
              const isToday = iso === todayISO();
              return (
                <div
                  key={idx}
                  onClick={() => day && canWrite && openNew(iso)}
                  className={`min-h-[88px] p-1.5 text-xs ${day ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40' : 'bg-slate-50/50 dark:bg-slate-950/50'}`}
                >
                  {day && (
                    <>
                      <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full font-mono-num text-[11px] ${isToday ? 'bg-blue-700 text-white font-semibold' : 'text-slate-700 dark:text-slate-300'}`}>
                        {day}
                      </span>
                      <div className="mt-1 space-y-1">
                        {dayBookings.slice(0, 3).map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={(e) => { e.stopPropagation(); openEdit(b); }}
                            className="w-full text-left text-[10px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 truncate cursor-pointer"
                          >
                            {b.shootTime} {b.customerName}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {viewMode === 'list' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">No. Booking</th>
                  <th className="py-3 px-4 font-medium">Pelanggan · Paket</th>
                  <th className="py-3 px-4 font-medium">Jadwal · Studio</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Harga / Sisa</th>
                  <th className="py-3 px-4 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {bookings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                      Belum ada jadwal booking foto.
                    </td>
                  </tr>
                ) : (
                  bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono-num text-xs">{b.bookingNo}</td>
                      <td className="py-3 px-4">
                        <p className="text-xs font-medium">{b.customerName}</p>
                        <p className="text-[11px] text-slate-500">{b.packageName}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                        <p>{formatDateID(b.shootDate)} · {b.shootTime}</p>
                        <p className="text-[11px] text-slate-500">{b.studio}{b.durationMin ? ` · ${b.durationMin} mnt` : ''}</p>
                      </td>
                      <td className="py-3 px-4">
                        <StatusText label={PHOTO_STATUS_LABELS[b.status]} tone={statusTone(b.status)} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs">
                        <p className="font-semibold">{formatRp(b.price)}</p>
                        {b.remaining > 0 && <p className="text-[11px] text-amber-700">Sisa {formatRp(b.remaining)}</p>}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button type="button" onClick={() => openEdit(b)} className="p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer" title="Detail / Edit"><Edit3 className="w-3.5 h-3.5" /></button>
                          <button
                            type="button"
                            onClick={() => setReceiptItem(b)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                            title="Cetak Nota Booking Foto"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Cetak Nota
                          </button>
                          <button type="button" onClick={() => setWaItem(b)} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer" title="WhatsApp"><MessageCircle className="w-3.5 h-3.5" /></button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {viewMode === 'packages' && (
        <div className="space-y-4">
          {photoPackages.length === 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Daftar paket masih menggunakan standar bawaan
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Muat paket default ke database atau tambahkan jenis paket kustom beserta harga dan durasi sesi.
                </p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={pkgSaving}
                  onClick={() => void handleSeedDefaultPkgs()}
                  className={btnSecondary}
                >
                  <Sparkles className="w-4 h-4 text-blue-600" />
                  {pkgSaving ? 'Memuat...' : 'Muat Paket Default'}
                </button>
              )}
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-3 px-4 font-medium">Nama Paket</th>
                    <th className="py-3 px-4 font-medium">Jenis Sesi</th>
                    <th className="py-3 px-4 font-medium">Durasi</th>
                    <th className="py-3 px-4 font-medium text-right">Harga</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    {isAdmin && <th className="py-3 px-4 font-medium text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {photoPackages.length === 0
                    ? PHOTO_PACKAGES.map((p) => (
                        <tr key={p.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{p.name}</p>
                            <p className="text-[11px] text-slate-500">Paket standar bawaan</p>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{p.type}</td>
                          <td className="py-3 px-4 text-xs font-mono-num text-slate-600 dark:text-slate-400">{p.duration} menit</td>
                          <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-slate-900 dark:text-slate-100">{formatRp(p.price)}</td>
                          <td className="py-3 px-4"><StatusText label="Aktif" tone="success" /></td>
                          {isAdmin && (
                            <td className="py-3 px-4 text-right text-[11px] text-slate-400">
                              Muat default untuk mengedit
                            </td>
                          )}
                        </tr>
                      ))
                    : sortedPackages.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{p.name}</p>
                            {p.description && <p className="text-[11px] text-slate-500 max-w-sm truncate">{p.description}</p>}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{p.sessionType}</td>
                          <td className="py-3 px-4 text-xs font-mono-num text-slate-600 dark:text-slate-400">{p.durationMin} menit</td>
                          <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-slate-900 dark:text-slate-100">{formatRp(p.price)}</td>
                          <td className="py-3 px-4">
                            {isAdmin ? (
                              <button
                                type="button"
                                onClick={() => void handleTogglePkg(p)}
                                className="cursor-pointer hover:underline"
                                title="Klik untuk ubah status"
                              >
                                <StatusText label={p.active ? 'Aktif' : 'Nonaktif'} tone={p.active ? 'success' : 'danger'} />
                              </button>
                            ) : (
                              <StatusText label={p.active ? 'Aktif' : 'Nonaktif'} tone={p.active ? 'success' : 'danger'} />
                            )}
                          </td>
                          {isAdmin && (
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditPkg(p)}
                                  title="Edit paket"
                                  className="p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePkg(p)}
                                  title="Hapus paket"
                                  className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Booking Modal */}
      <Modal open={modalOpen} title={editing ? `Edit Booking · ${editing.bookingNo}` : 'Booking Sesi Foto Baru'} onClose={() => setModalOpen(false)} wide>
        <form onSubmit={handleSave} className="space-y-4">
          {!editing && (
            <Field label="Pelanggan Tersimpan">
              <select
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  const c = customers.find((x) => x.id === e.target.value);
                  if (c) { setCustomerName(c.name); setCustomerPhone(c.phone); }
                }}
                className={inputCls}
              >
                <option value="">-- Input Manual --</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>)}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nama Pelanggan" required>
              <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} className={inputCls} required />
            </Field>
            <Field label="Nomor WhatsApp">
              <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Paket Foto">
              <select
                value={packageName}
                onChange={(e) => {
                  const val = e.target.value;
                  setPackageName(val);
                  if (val !== 'Lainnya') {
                    setCustomPackageName('');
                    const pkg = selectablePackages.find((p) => p.name === val);
                    if (pkg) {
                      if (sessionTypeOptions.includes(pkg.type) && pkg.type !== 'Lainnya') {
                        setSessionType(pkg.type);
                        setCustomSessionType('');
                      } else {
                        setSessionType('Lainnya');
                        setCustomSessionType(pkg.type === 'Lainnya' ? '' : pkg.type);
                      }
                      setPrice(String(pkg.price));
                      setDurationMin(String(pkg.duration || 60));
                    }
                  }
                }}
                className={inputCls}
              >
                {selectablePackages.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} ({formatRp(p.price)} · {p.duration} mnt)
                  </option>
                ))}
                <option value="Lainnya">Lainnya (Paket Kustom)</option>
              </select>
            </Field>
            <Field label="Jenis Sesi">
              <select value={sessionType} onChange={(e) => setSessionType(e.target.value)} className={inputCls}>
                {sessionTypeOptions.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Durasi (menit)">
              <input type="number" min={10} max={1440} value={durationMin} onChange={(e) => setDurationMin(e.target.value)} className={inputCls} />
            </Field>
          </div>
          {(packageName === 'Lainnya' || sessionType === 'Lainnya') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {packageName === 'Lainnya' && (
                <Field label="Nama Paket Foto Lainnya" required>
                  <input
                    value={customPackageName}
                    onChange={(e) => setCustomPackageName(e.target.value)}
                    placeholder="Contoh: Foto Prewedding Indoor"
                    className={inputCls}
                    required
                  />
                </Field>
              )}
              {sessionType === 'Lainnya' && (
                <Field label="Jenis Sesi Lainnya" required hint="Akan tersimpan dan muncul otomatis di pilihan berikutnya.">
                  <input
                    value={customSessionType}
                    onChange={(e) => setCustomSessionType(e.target.value)}
                    placeholder="Contoh: Foto Prewedding"
                    className={inputCls}
                    required
                  />
                </Field>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Tanggal" required><input type="date" value={shootDate} onChange={(e) => setShootDate(e.target.value)} className={inputCls} required /></Field>
            <Field label="Jam" required><input type="time" value={shootTime} onChange={(e) => setShootTime(e.target.value)} className={inputCls} required /></Field>
            <Field label="Studio / Lokasi" required>
              <select value={studio} onChange={(e) => setStudio(e.target.value)} className={inputCls}>
                {studioOptions.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </Field>
          </div>
          {studio === 'Lainnya' && (
            <Field label="Nama Studio / Lokasi Lainnya" required>
              <input
                value={customStudio}
                onChange={(e) => setCustomStudio(e.target.value)}
                placeholder="Contoh: Studio C / Taman Kota"
                className={inputCls}
                required
              />
            </Field>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Jumlah Orang"><input type="number" min={1} value={peopleCount} onChange={(e) => setPeopleCount(e.target.value)} className={inputCls} /></Field>
            <Field label="Harga Paket (Rp)" required><input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} className={inputCls} required /></Field>
            <Field label="DP Dibayar (Rp)"><input type="number" min={0} value={dp} onChange={(e) => setDp(e.target.value)} className={inputCls} /></Field>
          </div>
          {editing && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Status Booking">
                <select value={status} onChange={(e) => setStatus(e.target.value as PhotoBooking['status'])} className={inputCls}>
                  {Object.entries(PHOTO_STATUS_LABELS).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
                </select>
              </Field>
              <Field label="Status Editing">
                <input value={editingStatus} onChange={(e) => setEditingStatus(e.target.value)} placeholder="Seleksi / Retouch / Selesai" className={inputCls} />
              </Field>
            </div>
          )}
          <Field label="Link Galeri Privat Pelanggan">
            <input value={galleryLink} onChange={(e) => setGalleryLink(e.target.value)} placeholder="https://drive.google.com/..." className={inputCls} />
          </Field>
          <Field label="Catatan Khusus">
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            {editing && (
              <button
                type="button"
                onClick={() => setReceiptItem(editing)}
                className={btnSecondary}
              >
                <Printer className="w-4 h-4" />
                Cetak Nota
              </button>
            )}
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Menyimpan...' : 'Simpan Jadwal'}</button>
          </div>
        </form>
      </Modal>

      {/* Package CRUD Modal */}
      <Modal
        open={pkgModalOpen}
        title={editingPkg ? `Edit Paket · ${editingPkg.name}` : 'Tambah Jenis Paket Foto'}
        onClose={() => setPkgModalOpen(false)}
      >
        <form onSubmit={handleSavePkg} className="space-y-4">
          <Field label="Nama Paket" required>
            <input
              value={pkgName}
              onChange={(e) => setPkgName(e.target.value)}
              placeholder="Contoh: Wisuda Premium (20 Edit)"
              className={inputCls}
              required
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Jenis Sesi" required>
              <select value={pkgSessionType} onChange={(e) => setPkgSessionType(e.target.value)} className={inputCls}>
                {sessionTypeOptions.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Durasi (menit)" required>
              <input type="number" min={5} max={1440} value={pkgDurationMin} onChange={(e) => setPkgDurationMin(e.target.value)} className={inputCls} required />
            </Field>
          </div>
          {pkgSessionType === 'Lainnya' && (
            <Field label="Tulis Jenis Sesi Lainnya" required hint="Jenis sesi baru akan otomatis tampil pada pilihan booking & paket.">
              <input
                value={pkgCustomSessionType}
                onChange={(e) => setPkgCustomSessionType(e.target.value)}
                placeholder="Contoh: Foto Prewedding"
                className={inputCls}
                required
              />
            </Field>
          )}
          <Field label="Harga Paket (Rp)" required>
            <input type="number" min={0} value={pkgPrice} onChange={(e) => setPkgPrice(e.target.value)} placeholder="350000" className={inputCls} required />
          </Field>
          <Field label="Deskripsi / Fasilitas Paket">
            <textarea
              rows={2}
              value={pkgDesc}
              onChange={(e) => setPkgDesc(e.target.value)}
              placeholder="Termasuk 10 file edit, 2 cetak 4R, bebas pilih backdrop"
              className={inputCls}
            />
          </Field>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={pkgActive}
              onChange={(e) => setPkgActive(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>Aktif (tampil di pilihan booking foto)</span>
          </label>
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div>
              {editingPkg && (
                <button
                  type="button"
                  onClick={() => {
                    setPkgModalOpen(false);
                    void handleDeletePkg(editingPkg);
                  }}
                  className={btnDanger}
                >
                  <Trash2 className="w-4 h-4" />
                  Hapus
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setPkgModalOpen(false)} className={btnSecondary}>Batal</button>
              <button type="submit" disabled={pkgSaving} className={btnPrimary}>
                {pkgSaving ? 'Menyimpan...' : 'Simpan Paket'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <ReceiptModal
        open={Boolean(receiptItem)}
        receipt={
          receiptItem
            ? {
                title: 'Nota Booking Foto',
                refNo: receiptItem.bookingNo,
                date: receiptItem.shootDate,
                partyLabel: 'Pelanggan',
                partyName: receiptItem.customerName,
                metaText: `${receiptItem.shootTime} · ${PHOTO_STATUS_LABELS[receiptItem.status]}`,
                items: [
                  {
                    label: `${receiptItem.packageName}${receiptItem.studio ? ` (${receiptItem.studio})` : ''}`,
                    amount: receiptItem.price,
                  },
                ],
                subtotal: receiptItem.price,
                total: receiptItem.price,
                paidLabel: receiptItem.remaining > 0 ? 'DP / Dibayar' : 'Dibayar',
                paidAmount: receiptItem.dp,
                remaining: receiptItem.remaining,
                note: receiptItem.notes || undefined,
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
          module="fotografi"
          refNumber={waItem.bookingNo}
          templateName="Konfirmasi Booking Foto"
          initialMessage={fillTemplate(
            settings.waTemplates?.photoBooking || DEFAULT_WA_TEMPLATES.photoBooking,
            {
              'Nama Pelanggan': waItem.customerName,
              'Nomor Pesanan': waItem.bookingNo,
              'Jenis Pesanan': waItem.packageName,
              Tanggal: `${formatDateID(waItem.shootDate)} pukul ${waItem.shootTime}`,
              Total: formatRp(waItem.price),
              DP: formatRp(waItem.dp),
              Sisa: formatRp(waItem.remaining),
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
