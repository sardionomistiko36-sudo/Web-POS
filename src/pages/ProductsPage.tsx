import { useMemo, useState } from 'react';
import { ArrowDownUp, Barcode, Edit3, Package, Plus, Printer, RefreshCw, Trash2 } from 'lucide-react';
import type { Product, StockMovement, Supplier, UserProfile } from '../types.ts';
import { PRODUCT_CATEGORIES } from '../types.ts';
import { createRecord, removeRecord, updateRecord, writeAuditLog } from '../lib/db.ts';
import {
  formatDateID,
  formatRp,
  generateEan13Barcode,
  mergeOptionsWithCustom,
  safeId,
} from '../lib/utils.ts';
import {
  Field,
  ImageUploadField,
  Modal,
  PageHeader,
  StatusText,
  btnPrimary,
  btnSecondary,
  inputCls,
} from '../components/UI.tsx';
import { BarcodeSvg } from '../components/BarcodeSvg.tsx';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase.ts';

interface ProductsProps {
  user: UserProfile;
  products: Product[];
  suppliers: Supplier[];
  movements: StockMovement[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export function ProductsPage({
  user,
  products,
  suppliers,
  movements,
  onReload,
  notify,
}: ProductsProps) {
  const [tab, setTab] = useState<'list' | 'movements'>('list');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [adjustProd, setAdjustProd] = useState<Product | null>(null);
  const [barcodeProd, setBarcodeProd] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  const [sku, setSku] = useState('');
  const [barcodeMode, setBarcodeMode] = useState<'manual' | 'auto'>('auto');
  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [categorySelect, setCategorySelect] = useState(PRODUCT_CATEGORIES[0]);
  const [customCategory, setCustomCategory] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [costPrice, setCostPrice] = useState('0');
  const [sellPrice, setSellPrice] = useState('0');
  const [stock, setStock] = useState('0');
  const [minStock, setMinStock] = useState('5');
  const [supplierId, setSupplierId] = useState('');
  const [imageUrl, setImageUrl] = useState('');

  // Adjust form
  const [adjType, setAdjType] = useState<'in' | 'out' | 'adjust'>('in');
  const [adjQty, setAdjQty] = useState('1');
  const [adjNote, setAdjNote] = useState('');

  const isAdmin = user.role === 'super_admin' || user.role === 'admin';

  const categoryOptions = useMemo(
    () =>
      mergeOptionsWithCustom(
        PRODUCT_CATEGORIES,
        products.map((p) => p.category),
        'Lainnya'
      ),
    [products]
  );

  const existingBarcodes = useMemo(
    () => products.map((p) => p.barcode || '').filter(Boolean),
    [products]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [products, search]);

  const lowStockCount = products.filter((p) => p.active && p.stock <= p.minStock).length;

  const openNew = () => {
    setEditing(null);
    setSku(`PRD-${Math.floor(100 + Math.random() * 900)}`);
    setBarcodeMode('auto');
    setBarcode(generateEan13Barcode(existingBarcodes));
    setName('');
    setCategorySelect(categoryOptions[0] || PRODUCT_CATEGORIES[0]);
    setCustomCategory('');
    setUnit('pcs');
    setCostPrice('0');
    setSellPrice('0');
    setStock('0');
    setMinStock('5');
    setSupplierId(suppliers[0]?.id || '');
    setImageUrl('');
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setSku(p.sku);
    setBarcodeMode('manual');
    setBarcode(p.barcode || '');
    setName(p.name);
    if (categoryOptions.includes(p.category) && p.category !== 'Lainnya') {
      setCategorySelect(p.category);
      setCustomCategory('');
    } else {
      setCategorySelect('Lainnya');
      setCustomCategory(p.category === 'Lainnya' ? '' : p.category);
    }
    setUnit(p.unit || 'pcs');
    setCostPrice(String(p.costPrice));
    setSellPrice(String(p.sellPrice));
    setStock(String(p.stock));
    setMinStock(String(p.minStock));
    setSupplierId(p.supplierId || '');
    setImageUrl(p.imageUrl || '');
    setModalOpen(true);
  };

  const handleGenerateBarcode = () => {
    setBarcodeMode('auto');
    setBarcode(generateEan13Barcode([...existingBarcodes, barcode]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !sku.trim()) return;
    const finalCategory =
      categorySelect === 'Lainnya' ? customCategory.trim() : categorySelect.trim();
    if (!finalCategory) {
      notify('error', 'Isi nama kategori produk lainnya terlebih dahulu.');
      return;
    }
    if (imageUrl && imageUrl.length > 199000) {
      notify('error', 'Ukuran foto produk terlalu besar. Silakan pilih foto lain atau foto ulang.');
      return;
    }
    setSaving(true);
    try {
      const data = {
        sku: sku.trim().slice(0, 48),
        barcode: barcode.trim().slice(0, 64),
        name: name.trim().slice(0, 140),
        category: finalCategory.slice(0, 64),
        unit: (unit.trim() || 'pcs').slice(0, 24),
        costPrice: Math.max(0, Number(costPrice) || 0),
        sellPrice: Math.max(0, Number(sellPrice) || 0),
        stock: Math.max(0, Number(stock) || 0),
        minStock: Math.max(0, Number(minStock) || 0),
        supplierId,
        imageUrl: imageUrl.trim(),
        active: true,
      };
      if (editing) {
        await updateRecord('products', editing.id, data);
        await writeAuditLog(user, 'UPDATE_PRODUCT', 'produk', `Ubah produk ${data.name}`, editing.id);
        notify('success', 'Produk berhasil diperbarui.');
      } else {
        const id = safeId('prod');
        await createRecord('products', id, { ...data, createdBy: user.uid });
        await writeAuditLog(user, 'CREATE_PRODUCT', 'produk', `Tambah produk ${data.name}`, id);
        notify('success', 'Produk baru ditambahkan.');
      }
      setModalOpen(false);
      await onReload();
    } catch {
      notify('error', 'Gagal menyimpan produk.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProd) return;
    const qty = Math.max(0, Number(adjQty) || 0);
    const nextStock =
      adjType === 'in'
        ? adjustProd.stock + qty
        : adjType === 'out'
          ? Math.max(0, adjustProd.stock - qty)
          : qty;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'products', adjustProd.id), {
        stock: nextStock,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'stockMovements', safeId('mv')), {
        productId: adjustProd.id,
        productName: adjustProd.name,
        type: adjType,
        qty,
        stockAfter: nextStock,
        refNumber: 'OPNAME',
        note: adjNote.trim() || 'Penyesuaian stok manual',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      await writeAuditLog(user, 'ADJUST_STOCK', 'produk', `${adjustProd.name} -> ${nextStock}`, adjustProd.id);
      setAdjustProd(null);
      setAdjNote('');
      await onReload();
      notify('success', 'Stok berhasil disesuaikan.');
    } catch {
      notify('error', 'Gagal menyesuaikan stok.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: Product) => {
    if (!isAdmin) return;
    try {
      await removeRecord('products', p.id);
      await writeAuditLog(user, 'DELETE_PRODUCT', 'produk', `Hapus produk ${p.name}`, p.id);
      await onReload();
      notify('success', 'Produk dihapus.');
    } catch {
      notify('error', 'Gagal menghapus produk.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Produk & Stok Inventaris"
        subtitle={`${products.length} produk terdaftar · ${lowStockCount} stok menipis`}
        actions={
          isAdmin && (
            <button type="button" onClick={openNew} className={btnPrimary}>
              <Plus className="w-4 h-4" />
              Tambah Produk
            </button>
          )
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'list' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Daftar Produk
          </button>
          <button
            type="button"
            onClick={() => setTab('movements')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'movements' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Riwayat Stok ({movements.length})
          </button>
        </div>
        {tab === 'list' && (
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, SKU, barcode, kategori..."
            className={`${inputCls} sm:max-w-xs`}
          />
        )}
      </div>

      {tab === 'list' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Produk</th>
                  <th className="py-3 px-4 font-medium">SKU · Barcode</th>
                  <th className="py-3 px-4 font-medium text-right">Harga Modal</th>
                  <th className="py-3 px-4 font-medium text-right">Harga Jual</th>
                  <th className="py-3 px-4 font-medium text-right">Stok</th>
                  <th className="py-3 px-4 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                      Belum ada produk.
                    </td>
                  </tr>
                ) : (
                  filtered.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4 text-slate-400" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">{p.name}</p>
                            <p className="text-[11px] text-slate-500">{p.category} · {p.unit || 'pcs'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs">
                        <p>{p.sku}</p>
                        {p.barcode && (
                          <button
                            type="button"
                            onClick={() => setBarcodeProd(p)}
                            className="text-[11px] text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                            title="Lihat & cetak label barcode"
                          >
                            {p.barcode}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-600 dark:text-slate-400">
                        {formatRp(p.costPrice)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold">
                        {formatRp(p.sellPrice)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className={`font-mono-num text-xs font-semibold ${p.stock <= p.minStock ? 'text-rose-600' : 'text-slate-900 dark:text-slate-100'}`}>
                          {p.stock}
                        </span>
                        {p.stock <= p.minStock && (
                          <p className="text-[10px] text-rose-600">Menipis (min {p.minStock})</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          {p.barcode && (
                            <button
                              type="button"
                              onClick={() => setBarcodeProd(p)}
                              title="Cetak Barcode"
                              className="p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                            >
                              <Barcode className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {user.role !== 'viewer' && (
                            <button type="button" onClick={() => { setAdjustProd(p); setAdjQty('1'); setAdjType('in'); }} title="Sesuaikan Stok" className="p-1.5 text-blue-700 hover:bg-blue-50 rounded cursor-pointer">
                              <ArrowDownUp className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              <button type="button" onClick={() => openEdit(p)} title="Edit" className="p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer">
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button type="button" onClick={() => handleDelete(p)} title="Hapus" className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Produk</th>
                <th className="py-3 px-4 font-medium">Jenis</th>
                <th className="py-3 px-4 font-medium text-right">Qty</th>
                <th className="py-3 px-4 font-medium text-right">Stok Akhir</th>
                <th className="py-3 px-4 font-medium">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {movements.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                    Belum ada riwayat pergerakan stok.
                  </td>
                </tr>
              ) : (
                movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-3 px-4 text-xs font-medium">{m.productName}</td>
                    <td className="py-3 px-4">
                      <StatusText
                        label={m.type === 'in' ? 'Masuk' : m.type === 'out' ? 'Keluar' : 'Opname'}
                        tone={m.type === 'in' ? 'success' : m.type === 'out' ? 'danger' : 'info'}
                      />
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs">{m.qty}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold">{m.stockAfter}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">{m.note || m.refNumber || formatDateID()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Product Modal */}
      <Modal open={modalOpen} title={editing ? 'Edit Produk' : 'Tambah Produk Baru'} onClose={() => setModalOpen(false)} wide>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Kode SKU" required>
              <input value={sku} onChange={(e) => setSku(e.target.value)} className={inputCls} required />
            </Field>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Barcode</span>
                <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                  <button
                    type="button"
                    onClick={handleGenerateBarcode}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                      barcodeMode === 'auto' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400' : 'text-slate-500'
                    }`}
                  >
                    Otomatis
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarcodeMode('manual')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                      barcodeMode === 'manual' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-500'
                    }`}
                  >
                    Manual
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  value={barcode}
                  onChange={(e) => {
                    setBarcodeMode('manual');
                    setBarcode(e.target.value);
                  }}
                  placeholder={barcodeMode === 'auto' ? 'Otomatis EAN-13' : 'Ketik atau scan barcode'}
                  className={`${inputCls} font-mono-num`}
                />
                <button
                  type="button"
                  onClick={handleGenerateBarcode}
                  title="Buat ulang barcode otomatis EAN-13"
                  className={`${btnSecondary} px-3`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {barcode.trim() && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
              <BarcodeSvg value={barcode} height={42} className="shrink-0" />
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  Pratinjau Barcode {/^\d{13}$/.test(barcode.trim()) ? '(EAN-13)' : '(Code 39)'}
                </p>
                <p className="mt-0.5">
                  Siap dipindai di halaman Kasir POS atau dicetak sebagai label rak/kemasan.
                </p>
              </div>
            </div>
          )}

          <Field label="Nama Produk" required>
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Kategori Produk" required>
              <select
                value={categorySelect}
                onChange={(e) => setCategorySelect(e.target.value)}
                className={inputCls}
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </Field>
            <Field label="Satuan">
              <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="pcs/rim/box" className={inputCls} />
            </Field>
            <Field label="Supplier">
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={inputCls}>
                <option value="">-- Umum --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </Field>
          </div>

          {categorySelect === 'Lainnya' && (
            <Field label="Tulis Kategori Produk Lainnya" required hint="Kategori baru ini akan tersimpan dan otomatis muncul pada pilihan berikutnya.">
              <input
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Contoh: Kabel & Konektor"
                className={inputCls}
                required
              />
            </Field>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Harga Modal" required>
              <input type="number" min={0} value={costPrice} onChange={(e) => setCostPrice(e.target.value)} className={inputCls} required />
            </Field>
            <Field label="Harga Jual" required>
              <input type="number" min={0} value={sellPrice} onChange={(e) => setSellPrice(e.target.value)} className={inputCls} required />
            </Field>
            <Field label="Stok Awal" required>
              <input type="number" min={0} value={stock} onChange={(e) => setStock(e.target.value)} className={inputCls} required />
            </Field>
            <Field label="Stok Min." required>
              <input type="number" min={0} value={minStock} onChange={(e) => setMinStock(e.target.value)} className={inputCls} required />
            </Field>
          </div>

          <ImageUploadField
            label="Foto Produk"
            value={imageUrl}
            onChange={setImageUrl}
            aiContext="foto produk barang dagangan toko"
            hint="Pilih gambar atau foto live dengan Kamera AI. Otomatis dikompresi agar cepat tampil di POS."
            onAiResult={(res) => {
              if (!name.trim() && res.category && res.category !== 'Dokumentasi') {
                setName(res.category.slice(0, 80));
              }
            }}
          />

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Menyimpan...' : 'Simpan'}</button>
          </div>
        </form>
      </Modal>

      {/* Barcode Label Modal */}
      <Modal
        open={Boolean(barcodeProd)}
        title={`Label Barcode · ${barcodeProd?.name || ''}`}
        onClose={() => setBarcodeProd(null)}
      >
        {barcodeProd && barcodeProd.barcode && (
          <div className="space-y-4">
            <div className="print-container flex flex-col items-center text-center p-6 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-white">
              <p className="text-xs font-semibold text-slate-900">{barcodeProd.name}</p>
              <p className="text-[11px] text-slate-500 mt-0.5 mb-3">
                {barcodeProd.sku} · {formatRp(barcodeProd.sellPrice)}
              </p>
              <BarcodeSvg value={barcodeProd.barcode} height={64} />
            </div>
            <div className="flex justify-end gap-2 no-print">
              <button type="button" onClick={() => setBarcodeProd(null)} className={btnSecondary}>Tutup</button>
              <button type="button" onClick={() => window.print()} className={btnPrimary}>
                <Printer className="w-4 h-4" />
                Cetak Label
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal open={Boolean(adjustProd)} title={`Penyesuaian Stok · ${adjustProd?.name || ''}`} onClose={() => setAdjustProd(null)}>
        <form onSubmit={handleAdjust} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Jenis Pergerakan" required>
              <select value={adjType} onChange={(e) => setAdjType(e.target.value as 'in' | 'out' | 'adjust')} className={inputCls}>
                <option value="in">Stok Masuk (+)</option>
                <option value="out">Stok Keluar (-)</option>
                <option value="adjust">Stok Opname (Set Nilai)</option>
              </select>
            </Field>
            <Field label="Jumlah" required>
              <input type="number" min={0} value={adjQty} onChange={(e) => setAdjQty(e.target.value)} className={inputCls} required />
            </Field>
          </div>
          <Field label="Catatan">
            <input value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder="Contoh: Pembelian supplier" className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setAdjustProd(null)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Menyimpan...' : 'Simpan'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
