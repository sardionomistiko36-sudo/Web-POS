import { useMemo, useState } from 'react';
import { MessageCircle, Minus, Plus, Printer, Search, ShoppingCart, Trash2 } from 'lucide-react';
import type { CashAccount, CompanySetting, Customer, Product, Sale, SaleItem, UserProfile } from '../types.ts';
import { DEFAULT_WA_TEMPLATES, PAYMENT_METHODS } from '../types.ts';
import { completePosSale } from '../lib/db.ts';
import { fillTemplate, formatDateID, formatRp, genDocNo, todayISO } from '../lib/utils.ts';
import {
  Modal,
  PageHeader,
  StatusText,
  WaQuickModal,
  btnPrimary,
  btnSecondary,
  inputCls,
  statusTone,
} from '../components/UI.tsx';

interface PosProps {
  user: UserProfile;
  settings: CompanySetting;
  products: Product[];
  customers: Customer[];
  accounts: CashAccount[];
  sales: Sale[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export function SalesPosPage({
  user,
  settings,
  products,
  customers,
  accounts,
  sales,
  onReload,
  notify,
}: PosProps) {
  const [view, setView] = useState<'pos' | 'history'>('pos');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<SaleItem[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('Pelanggan Umum');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discount, setDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS[0]);
  const [paidInput, setPaidInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [waSale, setWaSale] = useState<Sale | null>(null);

  const canSell = user.role !== 'viewer';

  const activeProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => p.active)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q)
      );
  }, [products, search]);

  const subtotal = cart.reduce((s, item) => s + item.subtotal, 0);
  const tax = Math.round(((Math.max(0, subtotal - discount)) * (settings.taxPercent || 0)) / 100);
  const total = Math.max(0, subtotal - discount + tax);
  const paidAmount = paidInput === '' ? total : Math.max(0, Number(paidInput) || 0);
  const remaining = Math.max(0, total - paidAmount);

  const addToCart = (prod: Product) => {
    if (prod.stock <= 0) {
      notify('error', `Stok ${prod.name} habis.`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === prod.id);
      if (idx >= 0) {
        const nextQty = Math.min(prod.stock, prev[idx].qty + 1);
        const copy = [...prev];
        copy[idx] = { ...copy[idx], qty: nextQty, subtotal: nextQty * copy[idx].price };
        return copy;
      }
      return [...prev, { productId: prod.id, name: prod.name, qty: 1, price: prod.sellPrice, subtotal: prod.sellPrice }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    const prod = products.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = Math.min(prod ? prod.stock : 999, item.qty + delta);
          return nextQty <= 0 ? null : { ...item, qty: nextQty, subtotal: nextQty * item.price };
        })
        .filter((x): x is SaleItem => x !== null)
    );
  };

  const selectCustomer = (id: string) => {
    setCustomerId(id);
    const found = customers.find((c) => c.id === id);
    if (found) {
      setCustomerName(found.name);
      setCustomerPhone(found.phone);
    } else {
      setCustomerName('Pelanggan Umum');
      setCustomerPhone('');
    }
  };

  const handleCheckout = async () => {
    if (!canSell || cart.length === 0) return;
    const resolvedAccountId =
      paymentMethod === 'Transfer Bank' || paymentMethod === 'QRIS'
        ? accounts.find((a) => a.type === 'bank')?.id || accounts[0]?.id || ''
        : accounts.find((a) => a.type === 'cash')?.id || accounts[0]?.id || '';
    setSaving(true);
    try {
      const invoiceNo = genDocNo(settings.invoicePrefix || 'INV');
      const paymentStatus: Sale['paymentStatus'] =
        remaining <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

      const payload: Omit<Sale, 'id' | 'cashierUid' | 'cashierName' | 'createdAt' | 'updatedAt'> = {
        invoiceNo,
        customerId,
        customerName: customerName.trim() || 'Pelanggan Umum',
        customerPhone: customerPhone.trim(),
        items: cart,
        subtotal,
        discount,
        tax,
        total,
        paidAmount: Math.min(paidAmount, total),
        remaining,
        paymentMethod,
        paymentStatus,
        accountId: resolvedAccountId,
        saleDate: todayISO(),
      };
      const id = await completePosSale(payload, user, products);
      setReceiptSale({
        ...payload,
        id,
        cashierUid: user.uid,
        cashierName: user.displayName,
      });
      setCart([]);
      setDiscount(0);
      setPaidInput('');
      await onReload();
      notify('success', `Transaksi ${invoiceNo} berhasil disimpan & stok diperbarui.`);
    } catch {
      notify('error', 'Gagal memproses transaksi POS.');
    } finally {
      setSaving(false);
    }
  };

  const sortedSales = useMemo(
    () => [...sales].sort((a, b) => (b.saleDate || '').localeCompare(a.saleDate || '')),
    [sales]
  );

  return (
    <div>
      <PageHeader
        title="Penjualan (POS Kasir)"
        subtitle="Transaksi cepat dengan pengurangan stok otomatis, cetak struk, dan kirim WhatsApp"
        actions={
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setView('pos')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                view === 'pos' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Kasir POS
            </button>
            <button
              type="button"
              onClick={() => setView('history')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                view === 'history' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Riwayat ({sales.length})
            </button>
          </div>
        }
      />

      {view === 'pos' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Product Grid */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama produk, SKU, atau scan barcode..."
                className={`${inputCls} pl-9`}
              />
            </div>

            {activeProducts.length === 0 ? (
              <div className="py-16 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-400">
                Tidak ada produk ditemukan. Tambahkan produk melalui menu Produk & Stok.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {activeProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addToCart(p)}
                    disabled={p.stock <= 0 || !canSell}
                    className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 disabled:opacity-50 rounded-xl overflow-hidden transition-colors cursor-pointer"
                  >
                    <div className="h-24 bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                      {p.imageUrl ? (
                        <img
                          src={p.imageUrl}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ShoppingCart className="w-6 h-6 text-slate-400" />
                      )}
                    </div>
                    <div className="p-3">
                      <p className="text-[11px] text-slate-500 truncate">{p.category} · {p.sku}</p>
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5 line-clamp-2 min-h-[2rem]">
                        {p.name}
                      </p>
                      <div className="flex items-center justify-between mt-2">
                        <span className="font-mono-num text-xs font-bold text-blue-700 dark:text-blue-400">
                          {formatRp(p.sellPrice)}
                        </span>
                        <span className={`font-mono-num text-[11px] ${p.stock <= p.minStock ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                          Stok {p.stock}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Cart */}
          <div className="lg:col-span-5 xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Keranjang ({cart.reduce((s, i) => s + i.qty, 0)})
              </h3>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs text-rose-600 hover:underline cursor-pointer"
                >
                  Kosongkan
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                Pilih produk di samping untuk mulai transaksi.
              </p>
            ) : (
              <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div key={item.productId} className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.name}
                      </p>
                      <p className="font-mono-num text-[11px] text-slate-500">
                        {formatRp(item.price)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button type="button" onClick={() => updateQty(item.productId, -1)} className="p-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="font-mono-num text-xs w-6 text-center">{item.qty}</span>
                      <button type="button" onClick={() => updateQty(item.productId, 1)} className="p-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                        <Plus className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => updateQty(item.productId, -999)} className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <select value={customerId} onChange={(e) => selectCustomer(e.target.value)} className={inputCls}>
                <option value="">Pelanggan Umum (Walk-in)</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>
                ))}
              </select>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Diskon (Rp)</label>
                  <input type="number" min={0} value={discount} onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))} className={inputCls} />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Bayar / DP (Rp)</label>
                  <input type="number" min={0} value={paidInput} onChange={(e) => setPaidInput(e.target.value)} placeholder={String(total)} className={inputCls} />
                </div>
              </div>
            </div>

            <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span className="font-mono-num">{formatRp(subtotal)}</span>
              </div>
              {tax > 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>Pajak ({settings.taxPercent}%)</span>
                  <span className="font-mono-num">{formatRp(tax)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100 pt-1">
                <span>Total</span>
                <span className="font-mono-num">{formatRp(total)}</span>
              </div>
              {remaining > 0 && (
                <div className="flex justify-between text-amber-700 dark:text-amber-400">
                  <span>Sisa / Piutang</span>
                  <span className="font-mono-num font-semibold">{formatRp(remaining)}</span>
                </div>
              )}
              {paidAmount > total && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Kembalian</span>
                  <span className="font-mono-num font-semibold">{formatRp(paidAmount - total)}</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleCheckout}
              disabled={saving || cart.length === 0 || !canSell}
              className={`${btnPrimary} w-full py-2.5`}
            >
              {saving ? 'Memproses...' : 'Simpan & Cetak Struk'}
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Invoice · Tanggal</th>
                  <th className="py-3 px-4 font-medium">Pelanggan</th>
                  <th className="py-3 px-4 font-medium">Item</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Total</th>
                  <th className="py-3 px-4 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedSales.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                      Belum ada transaksi penjualan.
                    </td>
                  </tr>
                ) : (
                  sortedSales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <p className="font-mono-num text-xs font-medium">{s.invoiceNo}</p>
                        <p className="text-[11px] text-slate-500">{formatDateID(s.saleDate)}</p>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{s.customerName}</p>
                        <p className="text-[11px] text-slate-500">{s.paymentMethod}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                        {s.items.length} produk
                      </td>
                      <td className="py-3 px-4">
                        <StatusText
                          label={s.paymentStatus === 'paid' ? 'Lunas' : s.paymentStatus === 'partial' ? 'Sebagian' : 'Belum Lunas'}
                          tone={statusTone(s.paymentStatus)}
                        />
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold">
                        {formatRp(s.total)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button type="button" onClick={() => setReceiptSale(s)} className="p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer" title="Lihat Struk">
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {s.customerPhone && (
                            <button type="button" onClick={() => setWaSale(s)} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer" title="Kirim WA">
                              <MessageCircle className="w-3.5 h-3.5" />
                            </button>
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
      )}

      {/* Receipt Modal */}
      <Modal
        open={Boolean(receiptSale)}
        title="Struk / Invoice Penjualan"
        onClose={() => setReceiptSale(null)}
        printable
      >
        {receiptSale && (
          <div className="space-y-4">
            <div className="receipt-print-target bg-white text-slate-900 border border-dashed border-slate-300 rounded-[10px] px-7 py-6 text-xs">
              <div className="text-center border-b border-dashed border-slate-300 pb-4">
                <h4 className="font-display text-lg font-bold tracking-tight text-slate-900">
                  {settings.businessName}
                </h4>
                {settings.address && (
                  <p className="text-[11px] text-slate-500 mt-1">{settings.address}</p>
                )}
                {settings.whatsapp && (
                  <p className="text-[11px] text-slate-500 mt-0.5">{settings.whatsapp}</p>
                )}
              </div>

              <div className="pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-4 font-mono-num text-xs text-slate-900">
                  <span>No: {receiptSale.invoiceNo}</span>
                  <span className="shrink-0">{formatDateID(receiptSale.saleDate)}</span>
                </div>
                <div className="text-xs text-slate-500">
                  Pelanggan: {receiptSale.customerName} · {receiptSale.paymentMethod}
                </div>
              </div>

              <div className="border-t border-b border-dashed border-slate-300 my-3.5 py-3 space-y-2">
                {receiptSale.items.map((i, idx) => (
                  <div key={idx} className="flex items-baseline justify-between gap-4 text-xs text-slate-900">
                    <span className="min-w-0">
                      {i.name} × {i.qty}
                    </span>
                    <span className="font-mono-num shrink-0">{formatRp(i.subtotal)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 font-mono-num text-xs text-slate-900">
                <div className="flex items-baseline justify-between gap-4">
                  <span>Subtotal</span>
                  <span>{formatRp(receiptSale.subtotal)}</span>
                </div>
                {receiptSale.discount > 0 && (
                  <div className="flex items-baseline justify-between gap-4">
                    <span>Diskon</span>
                    <span>-{formatRp(receiptSale.discount)}</span>
                  </div>
                )}
                {receiptSale.tax > 0 && (
                  <div className="flex items-baseline justify-between gap-4">
                    <span>Pajak</span>
                    <span>{formatRp(receiptSale.tax)}</span>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-4 font-bold text-sm pt-1">
                  <span>Total</span>
                  <span>{formatRp(receiptSale.total)}</span>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <span>Dibayar</span>
                  <span>{formatRp(receiptSale.paidAmount)}</span>
                </div>
                {receiptSale.remaining > 0 && (
                  <div className="flex items-baseline justify-between gap-4">
                    <span>Sisa</span>
                    <span>{formatRp(receiptSale.remaining)}</span>
                  </div>
                )}
              </div>

              {settings.receiptFooter && (
                <p className="text-center text-[11px] text-slate-500 pt-5">
                  {settings.receiptFooter}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button type="button" onClick={() => setWaSale(receiptSale)} className={btnSecondary}>
                <MessageCircle className="w-4 h-4 text-emerald-700" />
                Kirim WA
              </button>
              <button
                type="button"
                onClick={() => {
                  document.body.classList.add('print-receipt-mode');
                  const cleanup = () => {
                    document.body.classList.remove('print-receipt-mode');
                    window.removeEventListener('afterprint', cleanup);
                  };
                  window.addEventListener('afterprint', cleanup);
                  window.setTimeout(() => {
                    window.print();
                    window.setTimeout(cleanup, 1200);
                  }, 40);
                }}
                className={btnPrimary}
              >
                <Printer className="w-4 h-4" />
                Cetak Struk
              </button>
            </div>
          </div>
        )}
      </Modal>

      {waSale && (
        <WaQuickModal
          open={Boolean(waSale)}
          onClose={() => setWaSale(null)}
          customerName={waSale.customerName}
          phone={waSale.customerPhone || ''}
          module="penjualan"
          refNumber={waSale.invoiceNo}
          templateName="Invoice Penjualan"
          initialMessage={fillTemplate(
            settings.waTemplates?.invoiceSent || DEFAULT_WA_TEMPLATES.invoiceSent,
            {
              'Nama Pelanggan': waSale.customerName,
              'Nomor Pesanan': waSale.invoiceNo,
              'Jenis Pesanan': `${waSale.items.length} item belanja`,
              Total: formatRp(waSale.total),
              DP: formatRp(waSale.paidAmount),
              Sisa: formatRp(waSale.remaining),
              Tanggal: formatDateID(waSale.saleDate),
            }
          )}
          user={user}
          onSent={(m) => {
            setWaSale(null);
            notify('success', m);
          }}
        />
      )}
    </div>
  );
}
