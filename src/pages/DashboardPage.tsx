import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { Database, Printer, RefreshCw, ShoppingCart } from 'lucide-react';
import type {
  AttendanceRecord,
  CashAccount,
  CompanySetting,
  Customer,
  Employee,
  FinancialTx,
  NavKey,
  PhotoBooking,
  PrintOrder,
  Sale,
  ServiceOrder,
  Supplier,
  UserProfile,
} from '../types.ts';
import { PHOTO_STATUS_LABELS } from '../types.ts';
import { formatDateID, formatRp, todayISO } from '../lib/utils.ts';
import { PageHeader, StatusText, btnPrimary, btnSecondary, inputCls, statusTone } from '../components/UI.tsx';
import { ReceiptModal, type ReceiptData } from '../components/ReceiptModal.tsx';

interface DashboardProps {
  user: UserProfile;
  settings: CompanySetting;
  accounts: CashAccount[];
  transactions: FinancialTx[];
  sales: Sale[];
  printOrders: PrintOrder[];
  serviceOrders: ServiceOrder[];
  photoBookings: PhotoBooking[];
  customers: Customer[];
  suppliers: Supplier[];
  employees: Employee[];
  attendance: AttendanceRecord[];
  loading: boolean;
  onRefresh: () => void;
  onSeedDemo: () => Promise<void>;
  onNavigate: (tab: NavKey) => void;
}

type PeriodKey = 'today' | 'week' | 'month' | 'year' | 'custom';
type RecapFilterKey = 'all' | 'penjualan' | 'servis' | 'fotografi' | 'percetakan';

interface CombinedRecapRow {
  id: string;
  unit: Exclude<RecapFilterKey, 'all'>;
  unitLabel: string;
  docNo: string;
  date: string;
  customerName: string;
  description: string;
  statusLabel: string;
  statusRaw: string;
  paid: number;
  remaining: number;
  total: number;
}

const CHART_COLORS = ['#4f46e5', '#0ea5e9', '#d97706', '#059669', '#64748b', '#dc2626'];

export function DashboardPage({
  user,
  settings,
  accounts,
  transactions,
  sales,
  printOrders,
  serviceOrders,
  photoBookings,
  customers,
  suppliers,
  employees,
  attendance,
  loading,
  onRefresh,
  onSeedDemo,
  onNavigate,
}: DashboardProps) {
  const today = todayISO();
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [customFrom, setCustomFrom] = useState(today.slice(0, 8) + '01');
  const [customTo, setCustomTo] = useState(today);
  const [seeding, setSeeding] = useState(false);
  const [recapFilter, setRecapFilter] = useState<RecapFilterKey>('all');
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);

  const openReceiptForRow = (item: CombinedRecapRow) => {
    if (item.unit === 'penjualan') {
      const rawId = item.id.replace(/^sale-/, '');
      const s = sales.find((x) => x.id === rawId);
      if (s) {
        setReceiptData({
          title: 'Struk / Invoice Penjualan',
          refNo: s.invoiceNo,
          date: s.saleDate,
          partyLabel: 'Pelanggan',
          partyName: s.customerName,
          metaText: s.paymentMethod,
          items: s.items.map((i) => ({ label: `${i.name} × ${i.qty}`, amount: i.subtotal })),
          subtotal: s.subtotal,
          discount: s.discount,
          tax: s.tax,
          total: s.total,
          paidLabel: 'Dibayar',
          paidAmount: s.paidAmount,
          remaining: s.remaining,
        });
        return;
      }
    }
    if (item.unit === 'servis') {
      const rawId = item.id.replace(/^srv-/, '');
      const sv = serviceOrders.find((x) => x.id === rawId);
      if (sv) {
        setReceiptData({
          title: 'Nota Jasa Servis',
          refNo: sv.serviceNo,
          date: sv.receivedDate,
          partyLabel: 'Pelanggan',
          partyName: sv.customerName,
          metaText: sv.status,
          items: [
            {
              label: `Servis ${sv.deviceType}${sv.brand ? ` ${sv.brand}` : ''}${sv.model ? ` ${sv.model}` : ''}`,
              amount: (sv.laborCost ?? 0) > 0 || (sv.partsCost ?? 0) > 0 ? sv.laborCost ?? 0 : sv.totalCost,
            },
            ...((sv.partsCost ?? 0) > 0
              ? [{ label: 'Sparepart / Komponen', amount: sv.partsCost ?? 0 }]
              : []),
          ],
          subtotal: sv.totalCost,
          total: sv.totalCost,
          paidLabel: sv.remaining > 0 ? 'DP / Dibayar' : 'Dibayar',
          paidAmount: sv.dp,
          remaining: sv.remaining,
          note: sv.diagnosis || sv.complaint || undefined,
        });
        return;
      }
    }
    if (item.unit === 'percetakan') {
      const rawId = item.id.replace(/^ctk-/, '');
      const p = printOrders.find((x) => x.id === rawId);
      if (p) {
        setReceiptData({
          title: 'Nota Pesanan Percetakan',
          refNo: p.orderNo,
          date: p.orderDate,
          partyLabel: 'Pelanggan',
          partyName: p.customerName,
          metaText: p.status,
          items: [
            {
              label: `${p.serviceType}${p.size ? ` (${p.size})` : ''} × ${p.qty}`,
              amount: p.total,
            },
          ],
          subtotal: p.total,
          total: p.total,
          paidLabel: p.remaining > 0 ? 'DP / Dibayar' : 'Dibayar',
          paidAmount: p.dp,
          remaining: p.remaining,
          note: p.notes || undefined,
        });
        return;
      }
    }
    if (item.unit === 'fotografi') {
      const rawId = item.id.replace(/^fto-/, '');
      const b = photoBookings.find((x) => x.id === rawId);
      if (b) {
        setReceiptData({
          title: 'Nota Booking Foto',
          refNo: b.bookingNo,
          date: b.shootDate,
          partyLabel: 'Pelanggan',
          partyName: b.customerName,
          metaText: `${b.shootTime} · ${PHOTO_STATUS_LABELS[b.status]}`,
          items: [
            {
              label: `${b.packageName}${b.studio ? ` (${b.studio})` : ''}`,
              amount: b.price,
            },
          ],
          subtotal: b.price,
          total: b.price,
          paidLabel: b.remaining > 0 ? 'DP / Dibayar' : 'Dibayar',
          paidAmount: b.dp,
          remaining: b.remaining,
          note: b.notes || undefined,
        });
        return;
      }
    }
    setReceiptData({
      title: `Nota ${item.unitLabel}`,
      refNo: item.docNo,
      date: item.date,
      partyLabel: 'Pelanggan',
      partyName: item.customerName,
      metaText: item.statusLabel,
      items: [{ label: item.description, amount: item.total }],
      subtotal: item.total,
      total: item.total,
      paidLabel: item.remaining > 0 ? 'DP / Dibayar' : 'Dibayar',
      paidAmount: item.paid,
      remaining: item.remaining,
    });
  };

  const openReceiptForTx = (tx: FinancialTx) => {
    setReceiptData({
      title: tx.type === 'income' ? 'Bukti Penerimaan Kas' : tx.type === 'expense' ? 'Bukti Pengeluaran Kas' : 'Bukti Transfer Kas',
      refNo: tx.txNumber,
      date: tx.txDate,
      partyLabel: tx.type === 'income' ? 'Diterima dari' : 'Dibayarkan kepada',
      partyName: tx.partyName || '-',
      metaText: tx.paymentMethod,
      items: [{ label: tx.description ? `${tx.category} — ${tx.description}` : tx.category, amount: tx.amount }],
      subtotal: tx.amount,
      total: tx.amount,
      paidLabel: tx.status === 'void' ? 'Status' : 'Dibayar',
      paidAmount: tx.amount,
    });
  };

  const isAdmin = user.role === 'super_admin' || user.role === 'admin';
  const isEmpty =
    accounts.length === 0 &&
    transactions.length === 0 &&
    sales.length === 0 &&
    printOrders.length === 0 &&
    serviceOrders.length === 0 &&
    photoBookings.length === 0;

  const dateBounds = useMemo(() => {
    const now = new Date();
    if (period === 'today') return { from: today, to: today };
    if (period === 'week') {
      const start = new Date(now);
      start.setDate(now.getDate() - 6);
      return { from: start.toISOString().slice(0, 10), to: today };
    }
    if (period === 'month') {
      return { from: `${today.slice(0, 7)}-01`, to: today };
    }
    if (period === 'year') {
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    }
    return { from: customFrom, to: customTo };
  }, [period, today, customFrom, customTo]);

  const inRange = (iso?: string) => {
    if (!iso) return false;
    const d = iso.slice(0, 10);
    return d >= dateBounds.from && d <= dateBounds.to;
  };

  const approvedTx = useMemo(
    () => transactions.filter((t) => t.status === 'approved'),
    [transactions]
  );

  const todayIncome = approvedTx
    .filter((t) => t.type === 'income' && t.txDate === today)
    .reduce((s, t) => s + t.amount, 0);
  const todayExpense = approvedTx
    .filter((t) => t.type === 'expense' && t.txDate === today)
    .reduce((s, t) => s + t.amount, 0);

  const periodIncome = approvedTx
    .filter((t) => t.type === 'income' && inRange(t.txDate))
    .reduce((s, t) => s + t.amount, 0);
  const periodExpense = approvedTx
    .filter((t) => t.type === 'expense' && inRange(t.txDate))
    .reduce((s, t) => s + t.amount, 0);

  const validSales = useMemo(
    () => sales.filter((s) => s.paymentStatus !== 'void'),
    [sales]
  );
  const validServices = serviceOrders;
  const validBookings = useMemo(
    () => photoBookings.filter((b) => b.status !== 'cancelled'),
    [photoBookings]
  );
  const validPrints = useMemo(
    () => printOrders.filter((p) => p.status !== 'Dibatalkan'),
    [printOrders]
  );

  const saleStatusLabel = (status: Sale['paymentStatus']) => {
    if (status === 'paid') return 'Lunas';
    if (status === 'partial') return 'Sebagian';
    if (status === 'unpaid') return 'Belum Lunas';
    return 'Dibatalkan';
  };

  // Anti double-count index of approved cash income linked to module doc numbers
  const { txIncomeByRef, knownDocRefs } = useMemo(() => {
    const byRef = new Map<string, number>();
    for (const tx of approvedTx) {
      if (tx.type === 'income' && tx.refNumber) {
        byRef.set(tx.refNumber, (byRef.get(tx.refNumber) || 0) + (tx.amount || 0));
      }
    }
    const refs = new Set<string>();
    for (const s of sales) if (s.invoiceNo) refs.add(s.invoiceNo);
    for (const sv of serviceOrders) if (sv.serviceNo) refs.add(sv.serviceNo);
    for (const b of photoBookings) if (b.bookingNo) refs.add(b.bookingNo);
    for (const p of printOrders) if (p.orderNo) refs.add(p.orderNo);
    return { txIncomeByRef: byRef, knownDocRefs: refs };
  }, [approvedTx, sales, serviceOrders, photoBookings, printOrders]);

  // All combined operational records (Penjualan + Jasa Servis + Jasa Foto + Percetakan)
  const allCombinedEntries = useMemo<CombinedRecapRow[]>(() => {
    const list: CombinedRecapRow[] = [];
    for (const s of validSales) {
      const paid = Math.max(0, s.paidAmount ?? Math.max(0, (s.total || 0) - (s.remaining || 0)));
      list.push({
        id: `sale-${s.id}`,
        unit: 'penjualan',
        unitLabel: 'Penjualan POS',
        docNo: s.invoiceNo,
        date: s.saleDate || '',
        customerName: s.customerName || 'Pelanggan Umum',
        description: `${s.items?.length || 0} item · ${s.paymentMethod}`,
        statusLabel: saleStatusLabel(s.paymentStatus),
        statusRaw: s.paymentStatus,
        paid,
        remaining: Math.max(0, s.remaining || 0),
        total: Math.max(0, s.total || 0),
      });
    }
    for (const sv of validServices) {
      list.push({
        id: `srv-${sv.id}`,
        unit: 'servis',
        unitLabel: 'Jasa Servis',
        docNo: sv.serviceNo,
        date: sv.receivedDate || '',
        customerName: sv.customerName || 'Pelanggan',
        description: `${sv.deviceType || 'Perangkat'} ${sv.brand || ''}`.trim(),
        statusLabel: sv.status,
        statusRaw: sv.status,
        paid: Math.max(0, sv.dp || 0),
        remaining: Math.max(0, sv.remaining || 0),
        total: Math.max(0, sv.totalCost || 0),
      });
    }
    for (const b of validBookings) {
      list.push({
        id: `fto-${b.id}`,
        unit: 'fotografi',
        unitLabel: 'Jasa Foto',
        docNo: b.bookingNo,
        date: b.shootDate || '',
        customerName: b.customerName || 'Pelanggan',
        description: `${b.packageName || b.sessionType}${b.studio ? ` · ${b.studio}` : ''}`,
        statusLabel: PHOTO_STATUS_LABELS[b.status] || b.status,
        statusRaw: b.status,
        paid: Math.max(0, b.dp || 0),
        remaining: Math.max(0, b.remaining || 0),
        total: Math.max(0, b.price || 0),
      });
    }
    for (const p of validPrints) {
      list.push({
        id: `ctk-${p.id}`,
        unit: 'percetakan',
        unitLabel: 'Percetakan',
        docNo: p.orderNo,
        date: p.orderDate || '',
        customerName: p.customerName || 'Pelanggan',
        description: `${p.serviceType} (${p.qty} pcs)`,
        statusLabel: p.status,
        statusRaw: p.status,
        paid: Math.max(0, p.dp || 0),
        remaining: Math.max(0, p.remaining || 0),
        total: Math.max(0, p.total || 0),
      });
    }
    return list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.docNo.localeCompare(a.docNo));
  }, [validSales, validServices, validBookings, validPrints]);

  const periodCombinedEntries = useMemo(
    () => allCombinedEntries.filter((e) => inRange(e.date)),
    [allCombinedEntries, dateBounds]
  );

  const todayCombinedEntries = useMemo(
    () => allCombinedEntries.filter((e) => e.date.slice(0, 10) === today),
    [allCombinedEntries, today]
  );

  const otherPeriodIncomeTx = useMemo(
    () =>
      approvedTx.filter(
        (t) => t.type === 'income' && inRange(t.txDate) && (!t.refNumber || !knownDocRefs.has(t.refNumber))
      ),
    [approvedTx, dateBounds, knownDocRefs]
  );

  const otherPeriodIncomeTotal = otherPeriodIncomeTx.reduce((sum, t) => sum + (t.amount || 0), 0);

  // Unlogged paid amounts (paid in module without matching approvedTx refNumber)
  const unloggedPaidToday = useMemo(
    () =>
      todayCombinedEntries.reduce(
        (sum, e) => sum + Math.max(0, e.paid - (txIncomeByRef.get(e.docNo) || 0)),
        0
      ),
    [todayCombinedEntries, txIncomeByRef]
  );
  const unloggedPaidPeriod = useMemo(
    () =>
      periodCombinedEntries.reduce(
        (sum, e) => sum + Math.max(0, e.paid - (txIncomeByRef.get(e.docNo) || 0)),
        0
      ),
    [periodCombinedEntries, txIncomeByRef]
  );

  // Total Pemasukan Semua (Anti Double-Count): kas masuk dari transactions + pembayaran modul yg blm tercatat di transactions
  const todayAllIncome = todayIncome + unloggedPaidToday;
  const periodAllIncome = periodIncome + unloggedPaidPeriod;

  // Total Omzet Gabungan (nilai transaksi semua unit termasuk yg masih DP/belum lunas + pemasukan lain manual)
  const todayOtherIncome = approvedTx
    .filter((t) => t.type === 'income' && t.txDate === today && (!t.refNumber || !knownDocRefs.has(t.refNumber)))
    .reduce((sum, t) => sum + (t.amount || 0), 0);
  const todayCombinedOmzet = todayCombinedEntries.reduce((sum, e) => sum + e.total, 0) + todayOtherIncome;
  const periodCombinedOmzet = periodCombinedEntries.reduce((sum, e) => sum + e.total, 0) + otherPeriodIncomeTotal;
  const periodCombinedCount = periodCombinedEntries.length;
  const avgCombinedValue = periodCombinedCount > 0 ? Math.round(periodCombinedEntries.reduce((s, e) => s + e.total, 0) / periodCombinedCount) : 0;

  // Per-unit recap rows for the unified summary card
  const unitRecapRows = useMemo(() => {
    const agg = (unit: Exclude<RecapFilterKey, 'all'>) => {
      const items = periodCombinedEntries.filter((e) => e.unit === unit);
      return {
        count: items.length,
        paid: items.reduce((s, e) => s + e.paid, 0),
        remaining: items.reduce((s, e) => s + e.remaining, 0),
        omzet: items.reduce((s, e) => s + e.total, 0),
      };
    };
    const pos = agg('penjualan');
    const srv = agg('servis');
    const fto = agg('fotografi');
    const ctk = agg('percetakan');
    return [
      { key: 'penjualan', label: 'Penjualan POS', tab: 'penjualan' as NavKey, color: '#4f46e5', ...pos },
      { key: 'servis', label: 'Jasa Servis', tab: 'servis' as NavKey, color: '#0ea5e9', ...srv },
      { key: 'fotografi', label: 'Jasa Foto (Booking)', tab: 'booking' as NavKey, color: '#d97706', ...fto },
      { key: 'percetakan', label: 'Percetakan', tab: 'percetakan' as NavKey, color: '#059669', ...ctk },
      {
        key: 'lainnya',
        label: 'Pemasukan Lain / Manual',
        tab: 'keuangan' as NavKey,
        color: '#64748b',
        count: otherPeriodIncomeTx.length,
        paid: otherPeriodIncomeTotal,
        remaining: 0,
        omzet: otherPeriodIncomeTotal,
      },
    ];
  }, [periodCombinedEntries, otherPeriodIncomeTx.length, otherPeriodIncomeTotal]);

  const recapGrandTotal = useMemo(
    () =>
      unitRecapRows.reduce(
        (acc, r) => ({
          count: acc.count + r.count,
          paid: acc.paid + r.paid,
          remaining: acc.remaining + r.remaining,
          omzet: acc.omzet + r.omzet,
        }),
        { count: 0, paid: 0, remaining: 0, omzet: 0 }
      ),
    [unitRecapRows]
  );

  const filteredCombinedEntries = useMemo(() => {
    const base = recapFilter === 'all' ? periodCombinedEntries : periodCombinedEntries.filter((e) => e.unit === recapFilter);
    return base;
  }, [periodCombinedEntries, recapFilter]);

  const filteredRecapTotals = useMemo(
    () =>
      filteredCombinedEntries.reduce(
        (acc, e) => ({
          paid: acc.paid + e.paid,
          remaining: acc.remaining + e.remaining,
          total: acc.total + e.total,
        }),
        { paid: 0, remaining: 0, total: 0 }
      ),
    [filteredCombinedEntries]
  );

  const totalCash = accounts
    .filter((a) => a.type === 'cash' || a.type === 'petty_cash')
    .reduce((s, a) => s + a.balance, 0);
  const totalBank = accounts.filter((a) => a.type === 'bank').reduce((s, a) => s + a.balance, 0);

  const totalReceivable = customers.reduce((s, c) => s + (c.receivable || 0), 0);
  const totalPayable = suppliers.reduce((s, sp) => s + (sp.payable || 0), 0);

  const attToday = attendance.filter((a) => a.date === today && a.type === 'in');
  const presentToday = attToday.filter((a) => a.status === 'present' || a.status === 'approved').length;
  const lateToday = attToday.filter((a) => a.status === 'late').length;

  const unfinishedOrders =
    printOrders.filter((p) => !['Selesai', 'Sudah diserahkan', 'Dibatalkan'].includes(p.status)).length +
    serviceOrders.filter((s) => !['Selesai', 'Sudah diserahkan'].includes(s.status)).length +
    photoBookings.filter((b) => !['delivered', 'cancelled'].includes(b.status)).length;

  // Chart 1 & 2: Income vs Expense & Profit by Date (includes unlogged paid module amounts)
  const cashflowSeries = useMemo(() => {
    const map = new Map<string, { label: string; pemasukan: number; pengeluaran: number; keuntungan: number }>();
    for (const tx of approvedTx) {
      if (!inRange(tx.txDate)) continue;
      const key = period === 'year' ? tx.txDate.slice(0, 7) : tx.txDate.slice(0, 10);
      const cur = map.get(key) || { label: key.slice(5), pemasukan: 0, pengeluaran: 0, keuntungan: 0 };
      if (tx.type === 'income') cur.pemasukan += tx.amount;
      if (tx.type === 'expense') cur.pengeluaran += tx.amount;
      cur.keuntungan = cur.pemasukan - cur.pengeluaran;
      map.set(key, cur);
    }
    for (const e of periodCombinedEntries) {
      const missing = Math.max(0, e.paid - (txIncomeByRef.get(e.docNo) || 0));
      if (missing <= 0 || !e.date) continue;
      const key = period === 'year' ? e.date.slice(0, 7) : e.date.slice(0, 10);
      const cur = map.get(key) || { label: key.slice(5), pemasukan: 0, pengeluaran: 0, keuntungan: 0 };
      cur.pemasukan += missing;
      cur.keuntungan = cur.pemasukan - cur.pengeluaran;
      map.set(key, cur);
    }
    const list = Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, v]) => v);
    return list.length > 0
      ? list
      : [{ label: today.slice(5), pemasukan: todayAllIncome, pengeluaran: todayExpense, keuntungan: todayAllIncome - todayExpense }];
  }, [approvedTx, periodCombinedEntries, txIncomeByRef, dateBounds, period, today, todayAllIncome, todayExpense]);

  // Stacked Chart: Combined Penjualan POS + Jasa Servis + Jasa Foto + Percetakan
  const combinedSeries = useMemo(() => {
    const map = new Map<
      string,
      { label: string; penjualan: number; servis: number; fotografi: number; percetakan: number }
    >();
    for (const e of periodCombinedEntries) {
      if (!e.date) continue;
      const key = period === 'year' ? e.date.slice(0, 7) : e.date.slice(0, 10);
      const cur = map.get(key) || {
        label: key.slice(5),
        penjualan: 0,
        servis: 0,
        fotografi: 0,
        percetakan: 0,
      };
      cur[e.unit] += e.total;
      map.set(key, cur);
    }
    const list = Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, v]) => v);
    return list.length > 0
      ? list
      : [{ label: today.slice(5), penjualan: 0, servis: 0, fotografi: 0, percetakan: 0 }];
  }, [periodCombinedEntries, period, today]);

  // Chart 3: Revenue by Business Unit (from combined recap so unpaid/unlogged orders also show)
  const unitData = useMemo(
    () =>
      unitRecapRows
        .filter((r) => r.omzet > 0)
        .map((r) => ({ name: r.label, value: r.omzet })),
    [unitRecapRows]
  );

  // Chart 4: Print Order Status breakdown
  const printStatusData = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of printOrders) {
      map.set(p.status, (map.get(p.status) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, jumlah]) => ({ name: name.slice(0, 16), jumlah }));
  }, [printOrders]);

  // Chart 5: Service Status breakdown
  const serviceStatusData = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of serviceOrders) {
      map.set(s.status, (map.get(s.status) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, jumlah]) => ({ name: name.slice(0, 16), jumlah }));
  }, [serviceOrders]);

  // Chart 6: Employee attendance count
  const empPerformance = useMemo(() => {
    const map = new Map<string, { name: string; hadir: number; terlambat: number }>();
    for (const emp of employees) {
      map.set(emp.id, { name: emp.name.split(' ')[0], hadir: 0, terlambat: 0 });
    }
    for (const a of attendance) {
      if (a.type !== 'in') continue;
      const cur = map.get(a.employeeId) || { name: a.employeeName.split(' ')[0], hadir: 0, terlambat: 0 };
      if (a.status === 'late') cur.terlambat += 1;
      else if (a.status === 'present' || a.status === 'approved') cur.hadir += 1;
      map.set(a.employeeId, cur);
    }
    return Array.from(map.values()).slice(0, 8);
  }, [employees, attendance]);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedDemo();
    } finally {
      setSeeding(false);
    }
  };

  const recentTx = [...transactions].sort((a, b) => (b.txDate || '').localeCompare(a.txDate || '')).slice(0, 8);

  return (
    <div>
      <PageHeader
        title="Dashboard Utama"
        subtitle={`Ringkasan operasional · ${formatDateID(dateBounds.from)} s/d ${formatDateID(dateBounds.to)}`}
        actions={
          <div className="flex items-center flex-wrap gap-2">
            <div className="flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  ['today', 'Hari Ini'],
                  ['week', '7 Hari'],
                  ['month', 'Bulan Ini'],
                  ['year', 'Tahun Ini'],
                  ['custom', 'Khusus'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setPeriod(k)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    period === k
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button type="button" onClick={onRefresh} className={btnSecondary} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Segarkan
            </button>
            <button type="button" onClick={() => onNavigate('penjualan')} className={btnPrimary}>
              <ShoppingCart className="w-3.5 h-3.5" />
              Penjualan POS
            </button>
          </div>
        }
      />

      {period === 'custom' && (
        <div className="flex flex-wrap items-end gap-3 mb-6 p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Dari Tanggal</label>
            <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Sampai Tanggal</label>
            <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className={inputCls} />
          </div>
        </div>
      )}

      {isEmpty && isAdmin && (
        <div className="mb-6 p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Database Siap Digunakan
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Tambahkan data nyata melalui menu masing-masing, atau muat contoh data awal (akun kas,
              produk, pelanggan, pesanan cetak, servis, booking foto, dan karyawan).
            </p>
          </div>
          <button type="button" onClick={handleSeed} disabled={seeding} className={btnPrimary}>
            <Database className="w-4 h-4" />
            {seeding ? 'Memuat...' : 'Muat Data Contoh Usaha'}
          </button>
        </div>
      )}

      {/* Row 1: Primary Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 mb-5">
        {[
          {
            label: 'Total Pemasukan Semua',
            val: formatRp(todayAllIncome),
            sub: `Periode: ${formatRp(periodAllIncome)}`,
            tone: 'text-emerald-700 dark:text-emerald-400',
            tab: 'laporan' as NavKey,
          },
          {
            label: 'Total Omzet Gabungan',
            val: formatRp(todayCombinedOmzet),
            sub: `Periode: ${formatRp(periodCombinedOmzet)} (${periodCombinedCount} trx)`,
            tone: 'text-indigo-700 dark:text-indigo-400',
            tab: 'laporan' as NavKey,
          },
          {
            label: 'Pengeluaran Hari Ini',
            val: formatRp(todayExpense),
            sub: `Periode: ${formatRp(periodExpense)}`,
            tone: 'text-rose-700 dark:text-rose-400',
            tab: 'keuangan' as NavKey,
          },
          {
            label: 'Keuntungan Hari Ini',
            val: formatRp(todayAllIncome - todayExpense),
            sub: `Periode: ${formatRp(periodAllIncome - periodExpense)}`,
            tone: 'text-blue-700 dark:text-blue-400',
            tab: 'laporan' as NavKey,
          },
          {
            label: 'Total Saldo Kas & Bank',
            val: formatRp(totalCash + totalBank),
            sub: `Kas ${formatRp(totalCash)} · Bank ${formatRp(totalBank)}`,
            tone: 'text-slate-900 dark:text-slate-100',
            tab: 'keuangan' as NavKey,
          },
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => onNavigate(kpi.tab)}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 rounded-xl p-5 transition-colors cursor-pointer"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
            <p className={`font-mono-num text-xl sm:text-2xl font-bold mt-2 ${kpi.tone}`}>{kpi.val}</p>
            <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 mt-1.5 truncate">{kpi.sub}</p>
          </button>
        ))}
      </div>

      {/* Unified Recap Summary Card: Penjualan POS + Jasa Servis + Jasa Foto + Percetakan */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden mb-5">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Rekap Gabungan Penjualan, Jasa Servis, Jasa Foto &amp; Percetakan
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Seluruh pemasukan penjualan &amp; jasa dihitung otomatis tanpa hitung ganda · Periode {formatDateID(dateBounds.from)} s/d {formatDateID(dateBounds.to)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('laporan')}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline self-start sm:self-auto cursor-pointer"
          >
            Buka Laporan &amp; Ekspor
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                <th className="py-2.5 px-5 font-medium">Sumber / Unit Usaha</th>
                <th className="py-2.5 px-4 font-medium text-right">Transaksi</th>
                <th className="py-2.5 px-4 font-medium text-right">Sudah Dibayar (Masuk)</th>
                <th className="py-2.5 px-4 font-medium text-right">Sisa / Belum Lunas</th>
                <th className="py-2.5 px-5 font-medium text-right">Total Nilai (Omzet)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {unitRecapRows.map((row) => (
                <tr
                  key={row.key}
                  onClick={() => onNavigate(row.tab)}
                  className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                >
                  <td className="py-3 px-5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        {row.label}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-700 dark:text-slate-300">
                    {row.count}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {formatRp(row.paid)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs text-amber-700 dark:text-amber-400">
                    {formatRp(row.remaining)}
                  </td>
                  <td className="py-3 px-5 text-right font-mono-num text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {formatRp(row.omzet)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
                <td className="py-3 px-5 text-xs font-bold text-slate-900 dark:text-slate-100">
                  TOTAL SEMUA PEMASUKAN &amp; PENJUALAN
                </td>
                <td className="py-3 px-4 text-right font-mono-num text-xs font-bold text-slate-900 dark:text-slate-100">
                  {recapGrandTotal.count}
                </td>
                <td className="py-3 px-4 text-right font-mono-num text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  {formatRp(recapGrandTotal.paid)}
                </td>
                <td className="py-3 px-4 text-right font-mono-num text-xs font-bold text-amber-700 dark:text-amber-400">
                  {formatRp(recapGrandTotal.remaining)}
                </td>
                <td className="py-3 px-5 text-right font-mono-num text-sm font-bold text-indigo-700 dark:text-indigo-400">
                  {formatRp(recapGrandTotal.omzet)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Row 2: Operational Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
        {[
          { label: 'Transaksi POS', val: validSales.length, tab: 'penjualan' as NavKey },
          { label: 'Pesanan Cetak', val: printOrders.length, tab: 'percetakan' as NavKey },
          { label: 'Pekerjaan Servis', val: serviceOrders.length, tab: 'servis' as NavKey },
          { label: 'Booking Foto', val: photoBookings.length, tab: 'booking' as NavKey },
          { label: 'Belum Selesai', val: unfinishedOrders, tab: 'percetakan' as NavKey },
          { label: 'Hadir / Telat', val: `${presentToday} / ${lateToday}`, tab: 'absensi' as NavKey },
        ].map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => onNavigate(c.tab)}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 rounded-xl p-4 transition-colors cursor-pointer"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">{c.label}</p>
            <p className="font-mono-num text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
              {c.val}
            </p>
          </button>
        ))}
      </div>

      {/* Receivables & Payables strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Piutang Pelanggan</p>
            <p className="font-mono-num text-lg font-bold text-amber-700 dark:text-amber-400 mt-1">
              {formatRp(totalReceivable)}
            </p>
          </div>
          <button type="button" onClick={() => onNavigate('pelanggan')} className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer">
            Lihat Pelanggan
          </button>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Hutang Usaha (Supplier)</p>
            <p className="font-mono-num text-lg font-bold text-rose-700 dark:text-rose-400 mt-1">
              {formatRp(totalPayable)}
            </p>
          </div>
          <button type="button" onClick={() => onNavigate('supplier')} className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer">
            Lihat Supplier
          </button>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tren Gabungan Penjualan, Jasa Servis, Jasa Foto &amp; Percetakan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                Total omzet: {formatRp(periodCombinedOmzet)} · {periodCombinedCount} transaksi · Rata-rata: {formatRp(avgCombinedValue)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('penjualan')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline self-start sm:self-auto cursor-pointer"
            >
              Buka Kasir POS
            </button>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={combinedSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => formatRp(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="penjualan" name="Penjualan POS" stackId="a" fill="#4f46e5" />
                <Bar dataKey="servis" name="Jasa Servis" stackId="a" fill="#0ea5e9" />
                <Bar dataKey="fotografi" name="Jasa Foto" stackId="a" fill="#d97706" />
                <Bar dataKey="percetakan" name="Percetakan" stackId="a" fill="#059669" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Pemasukan & Pengeluaran
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cashflowSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => formatRp(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="pemasukan" name="Pemasukan" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pengeluaran" name="Pengeluaran" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Tren Keuntungan Bersih
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={cashflowSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => formatRp(Number(v))} />
                <Area type="monotone" dataKey="keuntungan" name="Keuntungan" stroke="#1d4ed8" fill="#1d4ed8" fillOpacity={0.14} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Pendapatan per Unit Usaha
          </h3>
          <div className="h-64">
            {unitData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Belum ada pemasukan pada periode ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={unitData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={82} label>
                    {unitData.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => formatRp(Number(v))} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Performa Kehadiran Karyawan
          </h3>
          <div className="h-64">
            {empPerformance.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Belum ada data karyawan & absensi.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={empPerformance}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="hadir" name="Hadir" fill="#059669" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="terlambat" name="Terlambat" fill="#d97706" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Antrean Pesanan Percetakan
          </h3>
          <div className="h-56">
            {printStatusData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Belum ada pesanan percetakan.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={printStatusData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="jumlah" name="Pesanan" fill="#1d4ed8" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Status Pekerjaan Jasa Servis
          </h3>
          <div className="h-56">
            {serviceStatusData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Belum ada tiket jasa servis.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serviceStatusData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="jumlah" name="Unit" fill="#0ea5e9" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Unified Combined Transactions Table (Penjualan · Servis · Foto · Percetakan) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden mb-5">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Rekap Transaksi Gabungan (Penjualan · Servis · Foto · Percetakan)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
              {filteredCombinedEntries.length} transaksi · Dibayar: {formatRp(filteredRecapTotals.paid)} · Sisa: {formatRp(filteredRecapTotals.remaining)} · Total: {formatRp(filteredRecapTotals.total)}
            </p>
          </div>
          <div className="flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
            {(
              [
                ['all', 'Semua'],
                ['penjualan', 'Penjualan'],
                ['servis', 'Jasa Servis'],
                ['fotografi', 'Jasa Foto'],
                ['percetakan', 'Percetakan'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRecapFilter(k)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  recapFilter === k
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5 font-medium">No. Dokumen</th>
                <th className="py-3 px-4 font-medium">Unit</th>
                <th className="py-3 px-4 font-medium">Tanggal</th>
                <th className="py-3 px-4 font-medium">Pelanggan · Keterangan</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Dibayar</th>
                <th className="py-3 px-4 font-medium text-right">Total</th>
                <th className="py-3 px-5 font-medium text-right no-print">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredCombinedEntries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                    Belum ada transaksi pada periode &amp; kategori ini.
                  </td>
                </tr>
              ) : (
                filteredCombinedEntries.slice(0, 20).map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-5 font-mono-num text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {item.docNo}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {item.unitLabel}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDateID(item.date)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        {item.customerName}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate max-w-xs">
                        {item.description}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <StatusText label={item.statusLabel} tone={statusTone(item.statusRaw)} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {formatRp(item.paid)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatRp(item.total)}
                      {item.remaining > 0 && (
                        <p className="text-[10px] font-normal text-amber-700 dark:text-amber-400">
                          Sisa {formatRp(item.remaining)}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right no-print">
                      <button
                        type="button"
                        onClick={() => openReceiptForRow(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        {item.unit === 'penjualan' ? 'Cetak Struk' : 'Cetak Nota'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {filteredCombinedEntries.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
                  <td colSpan={5} className="py-3 px-5 text-xs font-bold text-slate-900 dark:text-slate-100">
                    TOTAL REKAP {recapFilter === 'all' ? 'SEMUA UNIT' : recapFilter.toUpperCase()} ({filteredCombinedEntries.length} transaksi)
                    {filteredCombinedEntries.length > 20 ? ' · menampilkan 20 terbaru' : ''}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {formatRp(filteredRecapTotals.paid)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-sm font-bold text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                    {formatRp(filteredRecapTotals.total)}
                  </td>
                  <td className="py-3 px-5 no-print" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Recent Cash Ledger Transactions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Mutasi Kas &amp; Keuangan Terbaru
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('keuangan')}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Semua Transaksi
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5 font-medium">No. Transaksi</th>
                <th className="py-3 px-4 font-medium">Tanggal</th>
                <th className="py-3 px-4 font-medium">Kategori · Pihak</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Nominal</th>
                <th className="py-3 px-5 font-medium text-right no-print">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentTx.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-400">
                    Belum ada transaksi tercatat.
                  </td>
                </tr>
              ) : (
                recentTx.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-5 font-mono-num text-xs text-slate-700 dark:text-slate-300">
                      {tx.txNumber}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDateID(tx.txDate)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        {tx.category}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {tx.partyName} · {tx.paymentMethod}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <StatusText
                        label={tx.status === 'approved' ? 'Disetujui' : tx.status === 'pending' ? 'Menunggu' : 'Dibatalkan'}
                        tone={statusTone(tx.status)}
                      />
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono-num text-xs font-semibold whitespace-nowrap ${
                        tx.type === 'income'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : tx.type === 'expense'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                      {formatRp(tx.amount)}
                    </td>
                    <td className="py-3 px-5 text-right no-print">
                      <button
                        type="button"
                        onClick={() => openReceiptForTx(tx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Cetak Nota
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ReceiptModal
        open={Boolean(receiptData)}
        receipt={receiptData}
        settings={settings}
        onClose={() => setReceiptData(null)}
      />
    </div>
  );
}
