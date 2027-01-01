import { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Download, Plus, Ban, Eye, Printer } from 'lucide-react';
import type { BusinessUnit, CashAccount, CompanySetting, FinancialTx, UserProfile } from '../types.ts';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, PAYMENT_METHODS } from '../types.ts';
import {
  createRecord,
  loadAttachmentsByRef,
  recordCashTransaction,
  saveAttachment,
  updateRecord,
  writeAuditLog,
} from '../lib/db.ts';
import { exportToCsv, formatDateID, formatRp, genDocNo, mergeOptionsWithCustom, safeId, todayISO } from '../lib/utils.ts';
import {
  EmptyState,
  Field,
  ImageUploadField,
  Modal,
  PageHeader,
  PrintButton,
  StatusText,
  btnPrimary,
  btnSecondary,
  inputCls,
  statusTone,
} from '../components/UI.tsx';
import { ReceiptModal } from '../components/ReceiptModal.tsx';
import { doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase.ts';

interface FinanceProps {
  user: UserProfile;
  settings: CompanySetting;
  accounts: CashAccount[];
  transactions: FinancialTx[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export function FinancePage({ user, settings, accounts, transactions, onReload, notify }: FinanceProps) {
  const [tab, setTab] = useState<'ledger' | 'accounts' | 'pnl'>('ledger');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState<'income' | 'expense' | 'transfer' | 'account' | null>(null);
  const [proofView, setProofView] = useState<string | null>(null);
  const [receiptTx, setReceiptTx] = useState<FinancialTx | null>(null);
  const [saving, setSaving] = useState(false);

  // Transaction form
  const [category, setCategory] = useState(INCOME_CATEGORIES[0]);
  const [customCategory, setCustomCategory] = useState('');
  const [unit, setUnit] = useState<BusinessUnit>('penjualan');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [toAccountId, setToAccountId] = useState(accounts[1]?.id || '');
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS[0]);
  const [partyName, setPartyName] = useState('');
  const [description, setDescription] = useState('');
  const [txDate, setTxDate] = useState(todayISO());
  const [proofData, setProofData] = useState('');

  // Account form
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<'cash' | 'petty_cash' | 'bank'>('cash');
  const [accNumber, setAccNumber] = useState('');
  const [accBalance, setAccBalance] = useState('0');

  const isAdmin = user.role === 'super_admin' || user.role === 'admin';
  const canWrite = user.role !== 'viewer';

  const accountMap = useMemo(() => {
    const m = new Map<string, CashAccount>();
    for (const a of accounts) m.set(a.id, a);
    return m;
  }, [accounts]);

  const incomeCategoryOptions = useMemo(
    () =>
      mergeOptionsWithCustom(
        INCOME_CATEGORIES,
        transactions.filter((t) => t.type === 'income').map((t) => t.category),
        'Lainnya'
      ),
    [transactions]
  );

  const expenseCategoryOptions = useMemo(
    () =>
      mergeOptionsWithCustom(
        EXPENSE_CATEGORIES,
        transactions.filter((t) => t.type === 'expense').map((t) => t.category),
        'Lainnya'
      ),
    [transactions]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...transactions]
      .filter((t) => (typeFilter === 'all' ? true : t.type === typeFilter))
      .filter(
        (t) =>
          !q ||
          t.txNumber.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.partyName.toLowerCase().includes(q) ||
          (t.description || '').toLowerCase().includes(q)
      )
      .sort((a, b) => (b.txDate || '').localeCompare(a.txDate || ''));
  }, [transactions, typeFilter, search]);

  const approved = useMemo(() => transactions.filter((t) => t.status === 'approved'), [transactions]);
  const totalIn = approved.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const totalOut = approved.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

  const openTxModal = (mode: 'income' | 'expense' | 'transfer') => {
    setCategory(
      mode === 'income'
        ? incomeCategoryOptions[0] || INCOME_CATEGORIES[0]
        : mode === 'expense'
          ? expenseCategoryOptions[0] || EXPENSE_CATEGORIES[0]
          : 'Transfer antar kas'
    );
    setCustomCategory('');
    setUnit(mode === 'expense' ? 'operasional' : 'penjualan');
    setAmount('');
    setAccountId(accounts[0]?.id || '');
    setToAccountId(accounts[1]?.id || accounts[0]?.id || '');
    setPaymentMethod(PAYMENT_METHODS[0]);
    setPartyName(mode === 'transfer' ? 'Internal' : '');
    setDescription('');
    setTxDate(todayISO());
    setProofData('');
    setModalOpen(mode);
  };

  const handleSaveTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!num || num <= 0) {
      notify('error', 'Nominal harus lebih besar dari 0.');
      return;
    }
    if (!accountId) {
      notify('error', 'Buat akun kas atau rekening terlebih dahulu.');
      return;
    }
    if (modalOpen === 'transfer' && accountId === toAccountId) {
      notify('error', 'Akun asal dan akun tujuan transfer harus berbeda.');
      return;
    }
    const finalCategory =
      modalOpen === 'transfer'
        ? 'Transfer antar kas'
        : category === 'Lainnya'
          ? customCategory.trim()
          : category.trim();
    if (modalOpen !== 'transfer' && !finalCategory) {
      notify('error', 'Isi nama kategori lainnya terlebih dahulu.');
      return;
    }
    setSaving(true);
    try {
      let attachmentId = '';
      const txNo = genDocNo(modalOpen === 'income' ? 'IN' : modalOpen === 'expense' ? 'EX' : 'TRF');
      if (proofData) {
        attachmentId = await saveAttachment(
          'keuangan',
          txNo,
          `Bukti ${txNo}`,
          'image/jpeg',
          proofData,
          user
        );
      }
      const status = modalOpen === 'expense' && !isAdmin ? 'pending' : 'approved';
      await recordCashTransaction(
        {
          txNumber: txNo,
          type: modalOpen as 'income' | 'expense' | 'transfer',
          category: finalCategory.slice(0, 80),
          unit,
          amount: num,
          accountId,
          toAccountId: modalOpen === 'transfer' ? toAccountId : '',
          paymentMethod,
          partyName: partyName.trim() || 'Umum',
          description: description.trim(),
          refNumber: '',
          status,
          attachmentId,
          approvedBy: status === 'approved' ? user.uid : '',
          txDate,
        },
        user
      );
      setModalOpen(null);
      await onReload();
      notify('success', status === 'pending' ? 'Pengeluaran disimpan & menunggu persetujuan admin.' : 'Transaksi keuangan berhasil dicatat.');
    } catch {
      notify('error', 'Gagal menyimpan transaksi keuangan.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) {
      notify('error', 'Nama akun kas wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      const id = safeId('acc');
      await createRecord('cashAccounts', id, {
        name: accName.trim(),
        type: accType,
        accountNumber: accNumber.trim(),
        balance: Number(accBalance) || 0,
        active: true,
        createdBy: user.uid,
      });
      await writeAuditLog(user, 'CREATE_ACCOUNT', 'keuangan', `Menambah akun ${accName.trim()}`, id);
      setModalOpen(null);
      setAccName('');
      setAccNumber('');
      setAccBalance('0');
      await onReload();
      notify('success', 'Akun kas berhasil ditambahkan.');
    } catch {
      notify('error', 'Gagal menambah akun kas.');
    } finally {
      setSaving(false);
    }
  };

  const handleApproveExpense = async (tx: FinancialTx) => {
    if (!isAdmin) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'transactions', tx.id), {
        status: 'approved',
        approvedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'cashAccounts', tx.accountId), {
        balance: increment(-tx.amount),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await writeAuditLog(user, 'APPROVE_EXPENSE', 'keuangan', `Menyetujui pengeluaran ${tx.txNumber}`, tx.id);
      await onReload();
      notify('success', `Pengeluaran ${tx.txNumber} disetujui.`);
    } catch {
      notify('error', 'Gagal menyetujui pengeluaran.');
    }
  };

  const handleVoid = async (tx: FinancialTx) => {
    if (!isAdmin || tx.status === 'void') return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'transactions', tx.id), {
        status: 'void',
        updatedAt: serverTimestamp(),
      });
      if (tx.status === 'approved') {
        if (tx.type === 'income') {
          batch.update(doc(db, 'cashAccounts', tx.accountId), {
            balance: increment(-tx.amount),
            updatedAt: serverTimestamp(),
          });
        } else if (tx.type === 'expense') {
          batch.update(doc(db, 'cashAccounts', tx.accountId), {
            balance: increment(tx.amount),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      await writeAuditLog(user, 'VOID_TX', 'keuangan', `Membatalkan transaksi ${tx.txNumber}`, tx.id);
      await onReload();
      notify('success', `Transaksi ${tx.txNumber} dibatalkan (tercatat di audit log).`);
    } catch {
      notify('error', 'Gagal membatalkan transaksi.');
    }
  };

  const handleViewProof = async (tx: FinancialTx) => {
    try {
      const atts = await loadAttachmentsByRef(tx.txNumber);
      if (atts.length > 0) setProofView(atts[0].dataUrl);
      else notify('error', 'Lampiran tidak ditemukan.');
    } catch {
      notify('error', 'Gagal memuat bukti transaksi.');
    }
  };

  const handleExport = () => {
    exportToCsv(
      `keuangan-${todayISO()}`,
      ['No Transaksi', 'Tanggal', 'Jenis', 'Kategori', 'Unit', 'Pihak', 'Metode', 'Status', 'Nominal'],
      filtered.map((t) => [t.txNumber, t.txDate, t.type, t.category, t.unit, t.partyName, t.paymentMethod, t.status, t.amount])
    );
  };

  const pnlByUnit = useMemo(() => {
    const units: BusinessUnit[] = ['percetakan', 'penjualan', 'servis', 'fotografi', 'operasional', 'gaji', 'lainnya'];
    return units.map((u) => {
      const income = approved.filter((t) => t.unit === u && t.type === 'income').reduce((s, t) => s + t.amount, 0);
      const expense = approved.filter((t) => t.unit === u && t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      return { unit: u, income, expense, net: income - expense };
    });
  }, [approved]);

  return (
    <div>
      <PageHeader
        title="Keuangan & Arus Kas"
        subtitle="Pencatatan pemasukan, pengeluaran, persetujuan admin, dan saldo kas/bank"
        actions={
          <>
            {canWrite && (
              <>
                <button type="button" onClick={() => openTxModal('income')} className={btnPrimary}>
                  <Plus className="w-4 h-4" />
                  Pemasukan
                </button>
                <button type="button" onClick={() => openTxModal('expense')} className={btnSecondary}>
                  <Plus className="w-4 h-4" />
                  Pengeluaran
                </button>
                <button type="button" onClick={() => openTxModal('transfer')} className={btnSecondary}>
                  <ArrowLeftRight className="w-4 h-4" />
                  Transfer Kas
                </button>
              </>
            )}
            <button type="button" onClick={handleExport} className={btnSecondary}>
              <Download className="w-4 h-4" />
              CSV
            </button>
            <PrintButton />
          </>
        }
      />

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit mb-5 no-print">
        {(
          [
            ['ledger', 'Buku Transaksi'],
            ['accounts', 'Akun Kas & Bank'],
            ['pnl', 'Laba Rugi'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === k
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {tab === 'ledger' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500">Total Pemasukan</p>
              <p className="font-mono-num text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                {formatRp(totalIn)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500">Total Pengeluaran</p>
              <p className="font-mono-num text-xl font-bold text-rose-700 dark:text-rose-400 mt-1">
                {formatRp(totalOut)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500">Surplus / Laba Bersih</p>
              <p className="font-mono-num text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">
                {formatRp(totalIn - totalOut)}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 no-print">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
              {(
                [
                  ['all', 'Semua'],
                  ['income', 'Pemasukan'],
                  ['expense', 'Pengeluaran'],
                  ['transfer', 'Transfer'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTypeFilter(k)}
                  className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    typeFilter === k ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor, kategori, pihak..."
              className={`${inputCls} sm:max-w-xs`}
            />
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-3 px-4 font-medium">No · Tanggal</th>
                    <th className="py-3 px-4 font-medium">Kategori & Deskripsi</th>
                    <th className="py-3 px-4 font-medium">Akun · Metode</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Nominal</th>
                    <th className="py-3 px-4 font-medium text-right no-print">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                        Belum ada data transaksi.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <p className="font-mono-num text-xs font-medium text-slate-800 dark:text-slate-200">
                            {tx.txNumber}
                          </p>
                          <p className="text-[11px] text-slate-500">{formatDateID(tx.txDate)}</p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                            {tx.category}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {tx.partyName}
                            {tx.description ? ` · ${tx.description}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                          <p>{accountMap.get(tx.accountId)?.name || 'Kas'}</p>
                          <p className="text-[11px] text-slate-500">{tx.paymentMethod}</p>
                        </td>
                        <td className="py-3 px-4">
                          <StatusText
                            label={tx.status === 'approved' ? 'Disetujui' : tx.status === 'pending' ? 'Menunggu' : 'Dibatalkan'}
                            tone={statusTone(tx.status)}
                          />
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono-num text-xs font-semibold whitespace-nowrap ${
                            tx.status === 'void'
                              ? 'line-through text-slate-400'
                              : tx.type === 'income'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : tx.type === 'expense'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                          {formatRp(tx.amount)}
                        </td>
                        <td className="py-3 px-4 text-right no-print">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setReceiptTx(tx)}
                              title="Cetak nota"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Cetak Nota
                            </button>
                            {tx.attachmentId && (
                              <button
                                type="button"
                                onClick={() => handleViewProof(tx)}
                                title="Lihat bukti"
                                className="p-1.5 text-slate-500 hover:text-blue-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isAdmin && tx.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => handleApproveExpense(tx)}
                                title="Setujui pengeluaran"
                                className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isAdmin && tx.status !== 'void' && (
                              <button
                                type="button"
                                onClick={() => handleVoid(tx)}
                                title="Batalkan (Void)"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" />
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
        </>
      )}

      {tab === 'accounts' && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="flex justify-end no-print">
              <button type="button" onClick={() => setModalOpen('account')} className={btnPrimary}>
                <Plus className="w-4 h-4" />
                Tambah Akun Kas / Bank
              </button>
            </div>
          )}
          {accounts.length === 0 ? (
            <EmptyState
              title="Belum Ada Akun Kas"
              description="Tambahkan Kas Utama, Kas Kecil, atau Rekening Bank agar pencatatan saldo otomatis berjalan."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
                >
                  <p className="text-xs text-slate-500">
                    {acc.type === 'cash' ? 'Kas Utama' : acc.type === 'petty_cash' ? 'Kas Kecil' : 'Rekening Bank'}
                    {acc.accountNumber ? ` · ${acc.accountNumber}` : ''}
                  </p>
                  <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                    {acc.name}
                  </h4>
                  <p className="font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-50 mt-4">
                    {formatRp(acc.balance)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'pnl' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Laporan Laba Rugi per Unit Usaha
            </h3>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-5 font-medium">Unit Usaha</th>
                <th className="py-3 px-4 font-medium text-right">Pemasukan</th>
                <th className="py-3 px-4 font-medium text-right">Pengeluaran</th>
                <th className="py-3 px-5 font-medium text-right">Laba / Rugi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {pnlByUnit.map((row) => (
                <tr key={row.unit}>
                  <td className="py-3 px-5 text-xs font-medium capitalize text-slate-800 dark:text-slate-200">
                    {row.unit}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs text-emerald-700 dark:text-emerald-400">
                    {formatRp(row.income)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs text-rose-700 dark:text-rose-400">
                    {formatRp(row.expense)}
                  </td>
                  <td className={`py-3 px-5 text-right font-mono-num text-xs font-semibold ${row.net >= 0 ? 'text-blue-700 dark:text-blue-400' : 'text-rose-700 dark:text-rose-400'}`}>
                    {formatRp(row.net)}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-50 dark:bg-slate-800/60 font-semibold">
                <td className="py-3 px-5 text-xs">Total Keseluruhan</td>
                <td className="py-3 px-4 text-right font-mono-num text-xs text-emerald-700">{formatRp(totalIn)}</td>
                <td className="py-3 px-4 text-right font-mono-num text-xs text-rose-700">{formatRp(totalOut)}</td>
                <td className="py-3 px-5 text-right font-mono-num text-xs text-blue-700">{formatRp(totalIn - totalOut)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* Transaction Modal */}
      <Modal
        open={modalOpen === 'income' || modalOpen === 'expense' || modalOpen === 'transfer'}
        title={
          modalOpen === 'income'
            ? 'Catat Pemasukan Baru'
            : modalOpen === 'expense'
              ? 'Catat Pengeluaran Baru'
              : 'Transfer Antar Kas / Rekening'
        }
        onClose={() => setModalOpen(null)}
      >
        <form onSubmit={handleSaveTx} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Tanggal" required>
              <input type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} className={inputCls} required />
            </Field>
            <Field label="Nominal (Rp)" required>
              <input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="150000" className={inputCls} required />
            </Field>
          </div>
          {modalOpen !== 'transfer' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Kategori" required>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                    {(modalOpen === 'income' ? incomeCategoryOptions : expenseCategoryOptions).map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Unit Usaha" required>
                  <select value={unit} onChange={(e) => setUnit(e.target.value as BusinessUnit)} className={inputCls}>
                    <option value="penjualan">Penjualan POS</option>
                    <option value="percetakan">Percetakan</option>
                    <option value="servis">Jasa Servis</option>
                    <option value="fotografi">Fotografi</option>
                    <option value="operasional">Operasional</option>
                    <option value="gaji">Gaji Karyawan</option>
                    <option value="lainnya">Lainnya</option>
                  </select>
                </Field>
              </div>
              {category === 'Lainnya' && (
                <Field
                  label={modalOpen === 'income' ? 'Tulis Kategori Pemasukan Lainnya' : 'Tulis Kategori Pengeluaran Lainnya'}
                  required
                  hint="Kategori baru ini akan tersimpan dan otomatis muncul pada pilihan berikutnya."
                >
                  <input
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder={modalOpen === 'income' ? 'Contoh: Komisi / Sewa Alat' : 'Contoh: Konsumsi / Iuran Kebersihan'}
                    className={inputCls}
                    required
                  />
                </Field>
              )}
            </>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={modalOpen === 'transfer' ? 'Dari Akun' : 'Akun Kas / Bank'} required>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={inputCls} required>
                <option value="">-- Pilih Akun --</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatRp(a.balance)})
                  </option>
                ))}
              </select>
            </Field>
            {modalOpen === 'transfer' ? (
              <Field label="Ke Akun Tujuan" required>
                <select value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} className={inputCls} required>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </Field>
            ) : (
              <Field label="Metode Pembayaran" required>
                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputCls}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          {modalOpen !== 'transfer' && (
            <Field label={modalOpen === 'income' ? 'Nama Pelanggan / Pembayar' : 'Penerima Pembayaran'} required>
              <input value={partyName} onChange={(e) => setPartyName(e.target.value)} placeholder="Contoh: Budi Santoso" className={inputCls} required />
            </Field>
          )}
          <Field label="Deskripsi / Catatan">
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} />
          </Field>
          <ImageUploadField
            label="Bukti Pembayaran / Nota"
            value={proofData}
            onChange={setProofData}
            aiContext={
              modalOpen === 'income'
                ? 'bukti pemasukan / transfer / nota penjualan'
                : modalOpen === 'expense'
                  ? 'struk / nota pembelian / bukti pengeluaran usaha'
                  : 'bukti transfer antar rekening kas'
            }
            onAiResult={(res) => {
              if (!amount && res.detectedAmount > 0) {
                setAmount(String(Math.round(res.detectedAmount)));
              }
              if (res.summary) {
                setDescription((prev) => (prev.trim() ? prev : res.summary.slice(0, 380)));
              }
            }}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(null)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Menyimpan...' : 'Simpan Transaksi'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Account Modal */}
      <Modal open={modalOpen === 'account'} title="Tambah Akun Kas / Rekening" onClose={() => setModalOpen(null)}>
        <form onSubmit={handleSaveAccount} className="space-y-4">
          <Field label="Nama Akun" required>
            <input value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="Contoh: Bank BRI Usaha" className={inputCls} required />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Jenis Akun" required>
              <select value={accType} onChange={(e) => setAccType(e.target.value as 'cash' | 'petty_cash' | 'bank')} className={inputCls}>
                <option value="cash">Kas Utama</option>
                <option value="petty_cash">Kas Kecil</option>
                <option value="bank">Rekening Bank</option>
              </select>
            </Field>
            <Field label="Saldo Awal (Rp)">
              <input type="number" value={accBalance} onChange={(e) => setAccBalance(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Nomor Rekening (opsional)">
            <input value={accNumber} onChange={(e) => setAccNumber(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(null)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Menyimpan...' : 'Simpan Akun'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Proof Modal */}
      <Modal open={Boolean(proofView)} title="Bukti Transaksi" onClose={() => setProofView(null)}>
        {proofView && (
          <img
            src={proofView}
            alt="Bukti pembayaran"
            referrerPolicy="no-referrer"
            className="w-full max-h-[65vh] object-contain rounded-lg border border-slate-200 dark:border-slate-700"
          />
        )}
      </Modal>

      <ReceiptModal
        open={Boolean(receiptTx)}
        receipt={
          receiptTx
            ? {
                title:
                  receiptTx.type === 'income'
                    ? 'Nota Pemasukan'
                    : receiptTx.type === 'expense'
                      ? 'Nota Pengeluaran'
                      : 'Bukti Transfer Kas',
                refNo: receiptTx.txNumber,
                date: receiptTx.txDate,
                partyLabel: receiptTx.type === 'expense' ? 'Penerima' : 'Pelanggan',
                partyName: receiptTx.partyName || '-',
                metaText: receiptTx.paymentMethod,
                items: [
                  {
                    label: receiptTx.description
                      ? `${receiptTx.category} — ${receiptTx.description}`
                      : receiptTx.category,
                    amount: receiptTx.amount,
                  },
                ],
                subtotal: receiptTx.amount,
                total: receiptTx.amount,
                paidLabel: receiptTx.type === 'expense' ? 'Dibayarkan' : 'Dibayar',
                paidAmount: receiptTx.amount,
              }
            : null
        }
        settings={settings}
        onClose={() => setReceiptTx(null)}
      />
    </div>
  );
}
