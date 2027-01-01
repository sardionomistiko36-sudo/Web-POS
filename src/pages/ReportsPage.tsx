import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type {
  AttendanceRecord,
  Customer,
  Employee,
  FinancialTx,
  PayrollRecord,
  PhotoBooking,
  PrintOrder,
  Product,
  Sale,
  ServiceOrder,
  Supplier,
} from '../types.ts';
import { exportToCsv, formatDateID, formatRp, todayISO } from '../lib/utils.ts';
import { PageHeader, PrintButton, btnPrimary, inputCls } from '../components/UI.tsx';

type ReportType =
  | 'gabungan'
  | 'percetakan'
  | 'penjualan'
  | 'servis'
  | 'fotografi'
  | 'pemasukan'
  | 'pengeluaran'
  | 'stok'
  | 'piutang'
  | 'hutang'
  | 'absensi'
  | 'gaji';

const REPORT_OPTIONS: Array<[ReportType, string]> = [
  ['gabungan', 'Rekap Gabungan (Penjualan · Servis · Foto · Cetak)'],
  ['pemasukan', 'Laporan Pemasukan'],
  ['pengeluaran', 'Laporan Pengeluaran'],
  ['penjualan', 'Laporan Penjualan POS'],
  ['percetakan', 'Laporan Percetakan'],
  ['servis', 'Laporan Jasa Servis'],
  ['fotografi', 'Laporan Booking Foto'],
  ['stok', 'Laporan Stok Produk'],
  ['piutang', 'Laporan Piutang Pelanggan'],
  ['hutang', 'Laporan Hutang Supplier'],
  ['absensi', 'Laporan Absensi Karyawan'],
  ['gaji', 'Laporan Penggajian'],
];

export function ReportsPage({
  transactions,
  sales,
  printOrders,
  serviceOrders,
  photoBookings,
  products,
  customers,
  suppliers,
  employees,
  attendance,
  payrolls,
}: {
  transactions: FinancialTx[];
  sales: Sale[];
  printOrders: PrintOrder[];
  serviceOrders: ServiceOrder[];
  photoBookings: PhotoBooking[];
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  employees: Employee[];
  attendance: AttendanceRecord[];
  payrolls: PayrollRecord[];
}) {
  const [report, setReport] = useState<ReportType>('gabungan');
  const [from, setFrom] = useState(`${todayISO().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayISO());

  const inRange = (d?: string) => !d || (d.slice(0, 10) >= from && d.slice(0, 10) <= to);

  const table = useMemo((): {
    headers: string[];
    rows: (string | number)[][];
    total?: number;
    paidTotal?: number;
    remainingTotal?: number;
    moneyCols?: number[];
  } => {
    switch (report) {
      case 'gabungan': {
        const knownRefs = new Set<string>();
        sales.forEach((s) => s.invoiceNo && knownRefs.add(s.invoiceNo));
        serviceOrders.forEach((s) => s.serviceNo && knownRefs.add(s.serviceNo));
        photoBookings.forEach((b) => b.bookingNo && knownRefs.add(b.bookingNo));
        printOrders.forEach((p) => p.orderNo && knownRefs.add(p.orderNo));

        const items: Array<{
          docNo: string;
          unit: string;
          date: string;
          customer: string;
          desc: string;
          status: string;
          paid: number;
          remaining: number;
          total: number;
        }> = [];

        for (const s of sales) {
          if (s.paymentStatus === 'void' || !inRange(s.saleDate)) continue;
          const paid = Math.max(0, s.paidAmount ?? Math.max(0, (s.total || 0) - (s.remaining || 0)));
          items.push({
            docNo: s.invoiceNo,
            unit: 'Penjualan POS',
            date: s.saleDate,
            customer: s.customerName || 'Pelanggan Umum',
            desc: `${s.items?.length || 0} item (${s.paymentMethod})`,
            status: s.paymentStatus === 'paid' ? 'Lunas' : s.paymentStatus === 'partial' ? 'Sebagian' : 'Belum Lunas',
            paid,
            remaining: Math.max(0, s.remaining || 0),
            total: Math.max(0, s.total || 0),
          });
        }
        for (const sv of serviceOrders) {
          if (!inRange(sv.receivedDate)) continue;
          items.push({
            docNo: sv.serviceNo,
            unit: 'Jasa Servis',
            date: sv.receivedDate,
            customer: sv.customerName,
            desc: `${sv.deviceType} ${sv.brand}`.trim(),
            status: sv.status,
            paid: Math.max(0, sv.dp || 0),
            remaining: Math.max(0, sv.remaining || 0),
            total: Math.max(0, sv.totalCost || 0),
          });
        }
        for (const b of photoBookings) {
          if (b.status === 'cancelled' || !inRange(b.shootDate)) continue;
          items.push({
            docNo: b.bookingNo,
            unit: 'Jasa Foto',
            date: b.shootDate,
            customer: b.customerName,
            desc: b.packageName || b.sessionType,
            status: b.status,
            paid: Math.max(0, b.dp || 0),
            remaining: Math.max(0, b.remaining || 0),
            total: Math.max(0, b.price || 0),
          });
        }
        for (const p of printOrders) {
          if (p.status === 'Dibatalkan' || !inRange(p.orderDate)) continue;
          items.push({
            docNo: p.orderNo,
            unit: 'Percetakan',
            date: p.orderDate,
            customer: p.customerName,
            desc: `${p.serviceType} (${p.qty} pcs)`,
            status: p.status,
            paid: Math.max(0, p.dp || 0),
            remaining: Math.max(0, p.remaining || 0),
            total: Math.max(0, p.total || 0),
          });
        }
        for (const tx of transactions) {
          if (tx.type !== 'income' || tx.status !== 'approved' || !inRange(tx.txDate)) continue;
          if (tx.refNumber && knownRefs.has(tx.refNumber)) continue;
          items.push({
            docNo: tx.txNumber,
            unit: 'Pemasukan Lain',
            date: tx.txDate,
            customer: tx.partyName,
            desc: tx.category,
            status: 'Disetujui',
            paid: Math.max(0, tx.amount || 0),
            remaining: 0,
            total: Math.max(0, tx.amount || 0),
          });
        }

        items.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.docNo.localeCompare(a.docNo));
        return {
          headers: ['No Dokumen', 'Unit', 'Tanggal', 'Pelanggan', 'Keterangan', 'Status', 'Dibayar', 'Sisa', 'Total'],
          rows: items.map((x) => [x.docNo, x.unit, x.date, x.customer, x.desc, x.status, x.paid, x.remaining, x.total]),
          paidTotal: items.reduce((s, x) => s + x.paid, 0),
          remainingTotal: items.reduce((s, x) => s + x.remaining, 0),
          total: items.reduce((s, x) => s + x.total, 0),
          moneyCols: [6, 7, 8],
        };
      }
      case 'pemasukan': {
        const list = transactions.filter((t) => t.type === 'income' && t.status === 'approved' && inRange(t.txDate));
        return {
          headers: ['No Transaksi', 'Tanggal', 'Kategori', 'Unit', 'Pihak', 'Metode', 'Nominal'],
          rows: list.map((t) => [t.txNumber, t.txDate, t.category, t.unit, t.partyName, t.paymentMethod, t.amount]),
          total: list.reduce((s, t) => s + t.amount, 0),
        };
      }
      case 'pengeluaran': {
        const list = transactions.filter((t) => t.type === 'expense' && t.status === 'approved' && inRange(t.txDate));
        return {
          headers: ['No Transaksi', 'Tanggal', 'Kategori', 'Unit', 'Penerima', 'Metode', 'Nominal'],
          rows: list.map((t) => [t.txNumber, t.txDate, t.category, t.unit, t.partyName, t.paymentMethod, t.amount]),
          total: list.reduce((s, t) => s + t.amount, 0),
        };
      }
      case 'penjualan': {
        const list = sales.filter((s) => inRange(s.saleDate));
        return {
          headers: ['Invoice', 'Tanggal', 'Pelanggan', 'Metode', 'Status', 'Total'],
          rows: list.map((s) => [s.invoiceNo, s.saleDate, s.customerName, s.paymentMethod, s.paymentStatus, s.total]),
          total: list.reduce((s, x) => s + x.total, 0),
        };
      }
      case 'percetakan': {
        const list = printOrders.filter((p) => inRange(p.orderDate));
        return {
          headers: ['No Order', 'Tanggal', 'Pelanggan', 'Layanan', 'Qty', 'Status', 'Total'],
          rows: list.map((p) => [p.orderNo, p.orderDate, p.customerName, p.serviceType, p.qty, p.status, p.total]),
          total: list.reduce((s, x) => s + x.total, 0),
        };
      }
      case 'servis': {
        const list = serviceOrders.filter((s) => inRange(s.receivedDate));
        return {
          headers: ['No Servis', 'Tanggal', 'Pelanggan', 'Perangkat', 'Status', 'Total Biaya'],
          rows: list.map((s) => [s.serviceNo, s.receivedDate, s.customerName, `${s.deviceType} ${s.brand}`, s.status, s.totalCost]),
          total: list.reduce((s, x) => s + x.totalCost, 0),
        };
      }
      case 'fotografi': {
        const list = photoBookings.filter((b) => inRange(b.shootDate));
        return {
          headers: ['No Booking', 'Tgl Foto', 'Pelanggan', 'Paket', 'Studio', 'Status', 'Harga'],
          rows: list.map((b) => [b.bookingNo, b.shootDate, b.customerName, b.packageName, b.studio, b.status, b.price]),
          total: list.reduce((s, x) => s + x.price, 0),
        };
      }
      case 'stok': {
        return {
          headers: ['SKU', 'Produk', 'Kategori', 'Modal', 'Jual', 'Stok', 'Min'],
          rows: products.map((p) => [p.sku, p.name, p.category, p.costPrice, p.sellPrice, p.stock, p.minStock]),
          total: products.reduce((s, p) => s + p.stock * p.costPrice, 0),
        };
      }
      case 'piutang': {
        const list = customers.filter((c) => c.receivable > 0);
        return {
          headers: ['Nama Pelanggan', 'WhatsApp', 'Total Belanja', 'Sisa Piutang'],
          rows: list.map((c) => [c.name, c.phone, c.totalSpent, c.receivable]),
          total: list.reduce((s, c) => s + c.receivable, 0),
        };
      }
      case 'hutang': {
        const list = suppliers.filter((sp) => sp.payable > 0);
        return {
          headers: ['Supplier', 'Telepon', 'Total Pembelian', 'Sisa Hutang'],
          rows: list.map((sp) => [sp.name, sp.phone, sp.totalPurchased, sp.payable]),
          total: list.reduce((s, sp) => s + sp.payable, 0),
        };
      }
      case 'absensi': {
        const empMap = new Map(employees.map((e) => [e.id, e]));
        const list = attendance
          .filter((a) => inRange(a.date))
          .sort((a, b) => `${b.date} ${b.timeLabel}`.localeCompare(`${a.date} ${a.timeLabel}`));
        return {
          headers: ['Tanggal', 'Jam', 'Kode', 'Karyawan', 'Jabatan', 'Jenis', 'Metode', 'Skor AI (%)', 'Foto', 'Status'],
          rows: list.map((a) => {
            const emp = empMap.get(a.employeeId);
            return [
              a.date,
              a.timeLabel,
              emp?.employeeNo || '-',
              emp?.name || a.employeeName,
              emp?.position || '-',
              a.type === 'in' ? 'Masuk' : 'Pulang',
              a.method === 'ai_face' ? 'AI Wajah' : a.method === 'qr_code' ? 'QR Code' : 'Manual',
              a.method === 'ai_face' ? Math.round(a.confidence || 0) : '-',
              a.photoData ? 'Tersimpan' : 'Tidak Ada',
              a.status,
            ];
          }),
        };
      }
      case 'gaji': {
        return {
          headers: ['No Slip', 'Periode', 'Karyawan', 'Tgl Bayar', 'Gaji Bersih'],
          rows: payrolls.map((p) => [p.payrollNo, p.period, p.employeeName, p.paidDate, p.netPay]),
          total: payrolls.reduce((s, p) => s + p.netPay, 0),
        };
      }
    }
  }, [report, from, to, transactions, sales, printOrders, serviceOrders, photoBookings, products, customers, suppliers, employees, attendance, payrolls]);

  const handleExport = () => {
    exportToCsv(`laporan-${report}-${todayISO()}`, table.headers, table.rows);
  };

  return (
    <div>
      <PageHeader
        title="Laporan & Analisis Usaha"
        subtitle={`Periode ${formatDateID(from)} s/d ${formatDateID(to)}`}
        actions={
          <>
            <button type="button" onClick={handleExport} className={btnPrimary}>
              <Download className="w-4 h-4" /> Ekspor CSV / Excel
            </button>
            <PrintButton label="Cetak / PDF" />
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5 no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Jenis Laporan</label>
          <select value={report} onChange={(e) => setReport(e.target.value as ReportType)} className={inputCls}>
            {REPORT_OPTIONS.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Dari Tanggal</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Sampai Tanggal</label>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} />
        </div>
      </div>

      <div className="print-container bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{REPORT_OPTIONS.find((r) => r[0] === report)?.[1]}</h3>
          {table.total !== undefined && (
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono-num">
              {table.paidTotal !== undefined && (
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  Masuk: {formatRp(table.paidTotal)}
                </span>
              )}
              {table.remainingTotal !== undefined && table.remainingTotal > 0 && (
                <span className="text-amber-700 dark:text-amber-400 font-semibold">
                  Sisa: {formatRp(table.remainingTotal)}
                </span>
              )}
              <span className="text-sm font-bold text-blue-700 dark:text-blue-400">
                Total: {formatRp(table.total)}
              </span>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                {table.headers.map((h) => <th key={h} className="py-3 px-4 font-medium whitespace-nowrap">{h}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {table.rows.length === 0 ? (
                <tr>
                  <td colSpan={table.headers.length} className="py-10 text-center text-xs text-slate-400">
                    Tidak ada data pada periode yang dipilih.
                  </td>
                </tr>
              ) : (
                table.rows.map((r, ri) => (
                  <tr key={ri}>
                    {r.map((cell, ci) => (
                      <td key={ci} className="py-2.5 px-4 text-xs font-mono-num whitespace-nowrap">
                        {typeof cell === 'number' &&
                        ((table.moneyCols && table.moneyCols.includes(ci)) ||
                          (!table.moneyCols && ci === r.length - 1 && report !== 'absensi'))
                          ? formatRp(cell)
                          : cell}
                      </td>
                    ))}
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
