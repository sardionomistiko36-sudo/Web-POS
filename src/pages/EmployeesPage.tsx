import { useMemo, useState } from 'react';
import { Calculator, Camera, Clock, Edit3, FileText, Image as ImageIcon, Plus, Printer, QrCode, ShieldCheck } from 'lucide-react';
import type { AttendanceRecord, CashAccount, CompanySetting, Employee, FaceSample, PayrollRecord, UserProfile } from '../types.ts';
import { createRecord, recordCashTransaction, removeRecord, updateRecord, writeAuditLog } from '../lib/db.ts';
import { calcOvertimeHours, currentMonthISO, formatDateID, formatRp, genDocNo, safeId, todayISO } from '../lib/utils.ts';
import { Field, Modal, PageHeader, StatusText, btnPrimary, btnSecondary, inputCls, statusTone } from '../components/UI.tsx';
import { EmployeeFaceCapture, type PendingFaceSample } from '../components/EmployeeFaceCapture.tsx';
import { EmployeeQrModal } from '../components/EmployeeQrModal.tsx';

interface EmpProps {
  user: UserProfile;
  settings: CompanySetting;
  employees: Employee[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  payrolls: PayrollRecord[];
  accounts: CashAccount[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export function EmployeesPage({
  user,
  settings,
  employees,
  faceSamples,
  attendance,
  payrolls,
  accounts,
  onReload,
  notify,
}: EmpProps) {
  const [tab, setTab] = useState<'list' | 'payroll'>('list');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'info' | 'face' | 'attendance'>('info');
  const [editing, setEditing] = useState<Employee | null>(null);
  const [slip, setSlip] = useState<PayrollRecord | null>(null);
  const [previewAtt, setPreviewAtt] = useState<AttendanceRecord | null>(null);
  const [qrEmp, setQrEmp] = useState<Employee | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [position, setPosition] = useState('');
  const [department, setDepartment] = useState('Operasional');
  const [joinDate, setJoinDate] = useState(todayISO());
  const [status, setStatus] = useState<Employee['status']>('aktif');
  const [baseSalary, setBaseSalary] = useState('3000000');
  const [allowance, setAllowance] = useState('0');
  const [bonus, setBonus] = useState('0');
  const [overtimePay, setOvertimePay] = useState('0');
  const [deduction, setDeduction] = useState('0');
  const [pendingFace, setPendingFace] = useState<PendingFaceSample | null>(null);
  const [faceConsent, setFaceConsent] = useState(false);

  // Payroll calculator modal state (auto late deduction & overtime pay from attendance)
  const [payModalEmp, setPayModalEmp] = useState<Employee | null>(null);
  const [payPeriod, setPayPeriod] = useState(currentMonthISO());
  const [lateRate, setLateRate] = useState('25000');
  const [overtimeRate, setOvertimeRate] = useState('20000');
  const [extraAllowance, setExtraAllowance] = useState('0');
  const [extraBonus, setExtraBonus] = useState('0');
  const [extraDeduction, setExtraDeduction] = useState('0');
  const [paySaving, setPaySaving] = useState(false);

  const isAdmin = user.role === 'super_admin' || user.role === 'admin';
  const editingSamples = editing ? faceSamples.filter((s) => s.employeeId === editing.id) : [];
  const editingLogs = editing
    ? attendance
        .filter((a) => a.employeeId === editing.id)
        .sort((a, b) => `${b.date} ${b.timeLabel}`.localeCompare(`${a.date} ${a.timeLabel}`))
    : [];

  const openNew = () => {
    setEditing(null);
    setModalTab('info');
    setName(''); setPhone(''); setAddress(''); setPosition(''); setDepartment('Operasional');
    setJoinDate(todayISO()); setStatus('aktif'); setBaseSalary('3000000');
    setAllowance('0'); setBonus('0'); setOvertimePay('0'); setDeduction('0');
    setPendingFace(null); setFaceConsent(false);
    setModalOpen(true);
  };

  const openEdit = (e: Employee, initialTab: 'info' | 'face' | 'attendance' = 'info') => {
    setEditing(e);
    setModalTab(initialTab);
    setName(e.name); setPhone(e.phone); setAddress(e.address || '');
    setPosition(e.position); setDepartment(e.department); setJoinDate(e.joinDate || todayISO());
    setStatus(e.status); setBaseSalary(String(e.baseSalary));
    setAllowance(String(e.allowance || 0)); setBonus(String(e.bonus || 0));
    setOvertimePay(String(e.overtimePay || 0)); setDeduction(String(e.deduction || 0));
    setPendingFace(null); setFaceConsent(Boolean(e.faceConsent));
    setModalOpen(true);
  };

  const handleDeleteFaceSample = async (sample: FaceSample) => {
    if (!isAdmin || !editing) return;
    try {
      await removeRecord('faceSamples', sample.id);
      const remainingCount = faceSamples.filter(
        (s) => s.employeeId === editing.id && s.id !== sample.id
      ).length;
      if (remainingCount === 0) {
        await updateRecord('employees', editing.id, { faceRegistered: false });
      }
      await writeAuditLog(user, 'DELETE_FACE_SAMPLE', 'karyawan', `Hapus sampel wajah ${editing.name}`, sample.id);
      await onReload();
      notify('success', 'Sampel wajah berhasil dihapus.');
    } catch {
      notify('error', 'Gagal menghapus sampel wajah.');
    }
  };

  const saveFaceSampleForEmployee = async (
    empId: string,
    empName: string,
    existingCount: number,
    sample: PendingFaceSample
  ) => {
    const sampleId = safeId('face');
    await createRecord(
      'faceSamples',
      sampleId,
      {
        employeeId: empId,
        employeeName: empName.slice(0, 120),
        sampleIndex: Math.min(10, existingCount + 1),
        imageData: sample.imageData.slice(0, 215000),
        descriptorNote: (sample.inspect.descriptorNote || '').slice(0, 300),
        consentAt: new Date().toISOString(),
        registeredBy: user.uid,
      },
      false
    );
    await writeAuditLog(
      user,
      'REGISTER_FACE',
      'karyawan',
      `Registrasi deteksi wajah AI ${empName} (${sample.inspect.qualityScore}%)`,
      sampleId
    );
  };

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!name.trim() || !position.trim()) {
      setModalTab('info');
      notify('error', 'Lengkapi nama lengkap dan jabatan karyawan terlebih dahulu.');
      return;
    }
    if (pendingFace && !faceConsent) {
      setModalTab('face');
      notify('error', 'Centang persetujuan biometrik untuk menyimpan sampel deteksi wajah AI.');
      return;
    }
    setSaving(true);
    try {
      const willRegisterFace = Boolean(pendingFace && faceConsent);
      const data = {
        name: name.trim(),
        phone: phone.trim() || '-',
        address: address.trim(),
        position: position.trim(),
        department: department.trim(),
        joinDate,
        status,
        baseSalary: Math.max(0, Number(baseSalary) || 0),
        allowance: Math.max(0, Number(allowance) || 0),
        bonus: Math.max(0, Number(bonus) || 0),
        overtimePay: Math.max(0, Number(overtimePay) || 0),
        deduction: Math.max(0, Number(deduction) || 0),
      };
      if (editing) {
        const updatePayload: Record<string, unknown> = { ...data };
        if (willRegisterFace) {
          updatePayload.faceRegistered = true;
          updatePayload.faceConsent = true;
        }
        await updateRecord('employees', editing.id, updatePayload);
        if (willRegisterFace && pendingFace) {
          await saveFaceSampleForEmployee(
            editing.id,
            data.name,
            editingSamples.length,
            pendingFace
          );
        }
        await writeAuditLog(user, 'UPDATE_EMPLOYEE', 'karyawan', `Ubah data ${data.name}`, editing.id);
        notify(
          'success',
          willRegisterFace
            ? `Data ${data.name} & deteksi wajah AI berhasil diperbarui.`
            : 'Data karyawan diperbarui.'
        );
      } else {
        const id = safeId('emp');
        await createRecord('employees', id, {
          employeeNo: `EMP-${String(employees.length + 1).padStart(3, '0')}`,
          ...data,
          faceRegistered: willRegisterFace,
          faceConsent: willRegisterFace,
          createdBy: user.uid,
        });
        if (willRegisterFace && pendingFace) {
          await saveFaceSampleForEmployee(id, data.name, 0, pendingFace);
        }
        await writeAuditLog(user, 'CREATE_EMPLOYEE', 'karyawan', `Tambah karyawan ${data.name}`, id);
        notify(
          'success',
          willRegisterFace
            ? `Karyawan ${data.name} & sampel deteksi wajah AI berhasil disimpan.`
            : 'Karyawan baru ditambahkan.'
        );
      }
      setPendingFace(null);
      setModalOpen(false);
      await onReload();
    } catch {
      notify('error', 'Gagal menyimpan data karyawan.');
    } finally {
      setSaving(false);
    }
  };

  const openPayrollCalculator = (emp: Employee) => {
    setPayModalEmp(emp);
    setPayPeriod(currentMonthISO());
    setExtraAllowance(String(emp.allowance || 0));
    setExtraBonus(String(emp.bonus || 0));
    setExtraDeduction('0');
  };

  const payrollCalc = useMemo(() => {
    if (!payModalEmp) return null;
    const periodLogs = attendance.filter(
      (a) => a.employeeId === payModalEmp.id && (a.date || '').startsWith(payPeriod) && a.status !== 'rejected'
    );
    const presentDays = periodLogs.filter(
      (a) => a.type === 'in' && (a.status === 'present' || a.status === 'approved')
    ).length;
    const lateDays = periodLogs.filter((a) => a.type === 'in' && a.status === 'late').length;
    const overtimeHours = Number(
      periodLogs
        .filter((a) => a.type === 'out')
        .reduce((acc, a) => acc + calcOvertimeHours(a.timeLabel, settings.workEnd || '17:00'), 0)
        .toFixed(1)
    );
    const autoLateDeduction = lateDays * Math.max(0, Number(lateRate) || 0);
    const autoOvertimePay = Math.round(overtimeHours * Math.max(0, Number(overtimeRate) || 0));
    const baseSalaryVal = payModalEmp.baseSalary || 0;
    const allowanceVal = Math.max(0, Number(extraAllowance) || 0);
    const bonusVal = Math.max(0, Number(extraBonus) || 0);
    const totalOvertime = (payModalEmp.overtimePay || 0) + autoOvertimePay;
    const totalDeduction =
      (payModalEmp.deduction || 0) + autoLateDeduction + Math.max(0, Number(extraDeduction) || 0);
    const netPay = Math.max(0, baseSalaryVal + allowanceVal + bonusVal + totalOvertime - totalDeduction);

    return {
      presentDays,
      lateDays,
      overtimeHours,
      autoLateDeduction,
      autoOvertimePay,
      baseSalaryVal,
      allowanceVal,
      bonusVal,
      totalOvertime,
      totalDeduction,
      netPay,
      totalLogs: periodLogs.length,
    };
  }, [payModalEmp, attendance, payPeriod, settings.workEnd, lateRate, overtimeRate, extraAllowance, extraBonus, extraDeduction]);

  const handleConfirmPaySalary = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!isAdmin || !payModalEmp || !payrollCalc) return;
    const payrollNo = genDocNo('SLP');
    const id = safeId('pay');
    setPaySaving(true);
    try {
      const record: Omit<PayrollRecord, 'id' | 'createdAt'> = {
        payrollNo,
        employeeId: payModalEmp.id,
        employeeName: payModalEmp.name,
        period: payPeriod,
        baseSalary: payrollCalc.baseSalaryVal,
        allowance: payrollCalc.allowanceVal,
        bonus: payrollCalc.bonusVal,
        overtime: payrollCalc.totalOvertime,
        deduction: payrollCalc.totalDeduction,
        netPay: payrollCalc.netPay,
        paidDate: todayISO(),
        status: 'paid',
        createdBy: user.uid,
      };
      await createRecord('payroll', id, record, false);
      if (accounts[0] && payrollCalc.netPay > 0) {
        await recordCashTransaction(
          {
            txNumber: genDocNo('EX'),
            type: 'expense',
            category: 'Gaji karyawan',
            unit: 'gaji',
            amount: payrollCalc.netPay,
            accountId: accounts[0].id,
            paymentMethod: 'Transfer Bank',
            partyName: payModalEmp.name,
            description: `Gaji periode ${payPeriod} (${payrollNo}) · Telat ${payrollCalc.lateDays}x · Lembur ${payrollCalc.overtimeHours} jam`,
            refNumber: payrollNo,
            status: 'approved',
            approvedBy: user.uid,
            txDate: todayISO(),
          },
          user
        );
      }
      await writeAuditLog(
        user,
        'CREATE_PAYROLL',
        'karyawan',
        `Slip gaji ${payModalEmp.name} periode ${payPeriod} (${formatRp(payrollCalc.netPay)})`,
        id
      );
      setPayModalEmp(null);
      setSlip({ id, ...record });
      await onReload();
      notify('success', `Slip gaji ${payModalEmp.name} (${payPeriod}) dibuat & tercatat di pengeluaran.`);
    } catch {
      notify('error', 'Gagal membuat slip gaji.');
    } finally {
      setPaySaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Karyawan & Penggajian"
        subtitle="Data pegawai, komponen gaji, slip gaji cetak, dan riwayat pembayaran"
        actions={
          isAdmin && (
            <button type="button" onClick={openNew} className={btnPrimary}>
              <Plus className="w-4 h-4" />
              Tambah Karyawan
            </button>
          )
        }
      />

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit mb-4">
        <button type="button" onClick={() => setTab('list')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'list' ? 'bg-white dark:bg-slate-900' : 'text-slate-500'}`}>
          Data Karyawan ({employees.length})
        </button>
        <button type="button" onClick={() => setTab('payroll')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'payroll' ? 'bg-white dark:bg-slate-900' : 'text-slate-500'}`}>
          Riwayat Slip Gaji ({payrolls.length})
        </button>
      </div>

      {tab === 'list' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">ID · Nama</th>
                  <th className="py-3 px-4 font-medium">Jabatan · Bagian</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Biometrik</th>
                  <th className="py-3 px-4 font-medium">Rekap Absensi</th>
                  <th className="py-3 px-4 font-medium text-right">Take Home Pay</th>
                  <th className="py-3 px-4 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {employees.length === 0 ? (
                  <tr><td colSpan={7} className="py-10 text-center text-xs text-slate-400">Belum ada data karyawan.</td></tr>
                ) : (
                  employees.map((e) => {
                    const net = e.baseSalary + (e.allowance || 0) + (e.bonus || 0) + (e.overtimePay || 0) - (e.deduction || 0);
                    const empSamples = faceSamples.filter((s) => s.employeeId === e.id);
                    const empLogs = attendance
                      .filter((a) => a.employeeId === e.id && a.status !== 'rejected')
                      .sort((a, b) => `${b.date} ${b.timeLabel}`.localeCompare(`${a.date} ${a.timeLabel}`));
                    const empPresent = empLogs.filter((a) => a.type === 'in' && (a.status === 'present' || a.status === 'approved')).length;
                    const empLate = empLogs.filter((a) => a.type === 'in' && a.status === 'late').length;
                    const empPhotos = empLogs.filter((a) => Boolean(a.photoData)).length;
                    const latestLog = empLogs[0];
                    const thumb = empSamples[0]?.imageData || latestLog?.photoData;
                    return (
                      <tr key={e.id}>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={e.name}
                                referrerPolicy="no-referrer"
                                className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-[11px] font-semibold text-slate-500 shrink-0">
                                {e.name.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <p className="text-xs font-semibold">{e.name}</p>
                              <p className="font-mono-num text-[11px] text-slate-500">{e.employeeNo} · {e.phone}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{e.position} · {e.department}</td>
                        <td className="py-3 px-4"><StatusText label={e.status} tone={statusTone(e.status)} /></td>
                        <td className="py-3 px-4">
                          <StatusText
                            label={
                              e.faceRegistered || empSamples.length > 0
                                ? `Terdaftar (${empSamples.length})`
                                : 'Belum'
                            }
                            tone={e.faceRegistered || empSamples.length > 0 ? 'success' : 'neutral'}
                          />
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <p className="font-mono-num text-slate-800 dark:text-slate-200">
                            Hadir {empPresent} · Telat {empLate} · Foto {empPhotos}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {latestLog ? `Terakhir: ${formatDateID(latestLog.date)} ${latestLog.timeLabel}` : 'Belum ada absensi'}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold">{formatRp(net)}</td>
                        <td className="py-3 px-4 text-right">
                          {isAdmin && (
                            <div className="inline-flex gap-1">
                              <button
                                type="button"
                                onClick={() => setQrEmp(e)}
                                title="Kartu QR Code Absensi"
                                className="p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(e, 'face')}
                                title="Deteksi Wajah AI"
                                className="p-1.5 text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded cursor-pointer"
                              >
                                <Camera className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(e, 'attendance')}
                                title="Riwayat Absensi & Foto"
                                className="p-1.5 text-indigo-700 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded cursor-pointer"
                              >
                                <Clock className="w-3.5 h-3.5" />
                              </button>
                              <button type="button" onClick={() => openPayrollCalculator(e)} title="Hitung & Buat Slip Gaji Otomatis" className="p-1.5 text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded cursor-pointer"><FileText className="w-3.5 h-3.5" /></button>
                              <button type="button" onClick={() => openEdit(e, 'info')} title="Edit" className="p-1.5 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"><Edit3 className="w-3.5 h-3.5" /></button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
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
                <th className="py-3 px-4 font-medium">No. Slip · Periode</th>
                <th className="py-3 px-4 font-medium">Karyawan</th>
                <th className="py-3 px-4 font-medium">Tgl Bayar</th>
                <th className="py-3 px-4 font-medium text-right">Gaji Bersih</th>
                <th className="py-3 px-4 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {payrolls.length === 0 ? (
                <tr><td colSpan={5} className="py-10 text-center text-xs text-slate-400">Belum ada slip gaji.</td></tr>
              ) : (
                payrolls.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-mono-num text-xs">{p.payrollNo} · {p.period}</td>
                    <td className="py-3 px-4 text-xs font-medium">{p.employeeName}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">{formatDateID(p.paidDate)}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold">{formatRp(p.netPay)}</td>
                    <td className="py-3 px-4 text-right">
                      <button type="button" onClick={() => setSlip(p)} className="p-1.5 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"><Printer className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title={editing ? `Edit Karyawan · ${editing.name}` : 'Tambah Karyawan Baru'} onClose={() => setModalOpen(false)} wide>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setModalTab('info')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                modalTab === 'info'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Data &amp; Gaji
            </button>
            <button
              type="button"
              onClick={() => setModalTab('face')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                modalTab === 'face'
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Deteksi Wajah AI
              {(editingSamples.length > 0 || pendingFace) && (
                <span className="font-mono-num text-[11px] text-emerald-700 dark:text-emerald-400">
                  ({editingSamples.length + (pendingFace ? 1 : 0)})
                </span>
              )}
            </button>
            {editing && (
              <button
                type="button"
                onClick={() => setModalTab('attendance')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                  modalTab === 'attendance'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                Riwayat Absensi &amp; Foto ({editingLogs.length})
              </button>
            )}
          </div>

          {modalTab === 'info' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Nama Lengkap" required><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required /></Field>
                <Field label="No. WhatsApp" required><input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} required /></Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field label="Jabatan" required><input value={position} onChange={(e) => setPosition(e.target.value)} className={inputCls} required /></Field>
                <Field label="Bagian Kerja" required><input value={department} onChange={(e) => setDepartment(e.target.value)} className={inputCls} required /></Field>
                <Field label="Status">
                  <select value={status} onChange={(e) => setStatus(e.target.value as Employee['status'])} className={inputCls}>
                    <option value="aktif">Aktif</option>
                    <option value="cuti">Cuti</option>
                    <option value="nonaktif">Nonaktif</option>
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <Field label="Gaji Pokok"><input type="number" min={0} value={baseSalary} onChange={(e) => setBaseSalary(e.target.value)} className={inputCls} /></Field>
                <Field label="Tunjangan"><input type="number" min={0} value={allowance} onChange={(e) => setAllowance(e.target.value)} className={inputCls} /></Field>
                <Field label="Bonus"><input type="number" min={0} value={bonus} onChange={(e) => setBonus(e.target.value)} className={inputCls} /></Field>
                <Field label="Lembur"><input type="number" min={0} value={overtimePay} onChange={(e) => setOvertimePay(e.target.value)} className={inputCls} /></Field>
                <Field label="Potongan"><input type="number" min={0} value={deduction} onChange={(e) => setDeduction(e.target.value)} className={inputCls} /></Field>
              </div>
              <Field label="Alamat"><input value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} /></Field>

              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40">
                <div className="flex items-center gap-2.5">
                  <Camera className="w-4 h-4 text-blue-600 shrink-0" />
                  <div className="text-xs">
                    <p className="font-medium text-slate-900 dark:text-slate-100">Deteksi Wajah AI (Absensi Biometrik)</p>
                    <p className="text-[11px] text-slate-500">
                      {pendingFace
                        ? 'Foto wajah baru siap disimpan bersama data karyawan.'
                        : editingSamples.length > 0
                          ? `${editingSamples.length} sampel wajah tersimpan.`
                          : 'Belum ada sampel wajah terdaftar.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalTab('face')}
                  className={btnSecondary}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {editingSamples.length > 0 || pendingFace ? 'Kelola Wajah AI' : 'Daftarkan Wajah AI'}
                </button>
              </div>
            </div>
          ) : modalTab === 'face' ? (
            <EmployeeFaceCapture
              employeeName={name}
              existingSamples={editingSamples}
              pendingSample={pendingFace}
              onPendingChange={setPendingFace}
              consentChecked={faceConsent}
              onConsentChange={setFaceConsent}
              onDeleteExisting={editing ? handleDeleteFaceSample : undefined}
              disabled={saving}
            />
          ) : (
            <div className="space-y-3">
              {editingLogs.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  Belum ada catatan absensi untuk {editing?.name}.
                </p>
              ) : (
                <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {editingLogs.map((a) => (
                    <div key={a.id} className="flex items-center gap-3 p-3">
                      {a.photoData ? (
                        <button
                          type="button"
                          onClick={() => setPreviewAtt(a)}
                          className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 cursor-pointer"
                        >
                          <img
                            src={a.photoData}
                            alt={a.employeeName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                          <ImageIcon className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 text-xs">
                        <p className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                          {formatDateID(a.date)} · {a.timeLabel}{' '}
                          <span className="font-sans font-normal text-slate-500">
                            ({a.type === 'in' ? 'Masuk' : 'Pulang'})
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {a.method === 'ai_face'
                            ? `AI Wajah (${Math.round(a.confidence || 0)}%)`
                            : a.method === 'qr_code'
                              ? 'QR Code'
                              : 'Manual'}
                          {a.gpsLat || a.gpsLng ? ` · GPS ${a.gpsLat}, ${a.gpsLng}` : ''}
                        </p>
                      </div>
                      <StatusText label={a.status} tone={statusTone(a.status)} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              {modalTab === 'attendance' ? 'Tutup' : 'Batal'}
            </button>
            {modalTab !== 'attendance' && (
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving ? 'Menyimpan...' : pendingFace ? 'Simpan Karyawan & Wajah AI' : 'Simpan'}
              </button>
            )}
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(previewAtt)}
        title={previewAtt ? `Foto Absensi · ${previewAtt.employeeName}` : 'Foto Absensi'}
        onClose={() => setPreviewAtt(null)}
      >
        {previewAtt && (
          <div className="space-y-3 text-xs">
            {previewAtt.photoData && (
              <img
                src={previewAtt.photoData}
                alt={previewAtt.employeeName}
                referrerPolicy="no-referrer"
                className="w-full max-h-96 object-contain rounded-lg bg-slate-950 border border-slate-200 dark:border-slate-700"
              />
            )}
            <div className="flex items-center justify-between">
              <span className="font-mono-num font-semibold">
                {formatDateID(previewAtt.date)} · {previewAtt.timeLabel} ({previewAtt.type === 'in' ? 'Masuk' : 'Pulang'})
              </span>
              <StatusText label={previewAtt.status} tone={statusTone(previewAtt.status)} />
            </div>
            {previewAtt.aiSummary && <p className="text-slate-600 dark:text-slate-300">{previewAtt.aiSummary}</p>}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(payModalEmp)}
        title={payModalEmp ? `Hitung & Buat Slip Gaji · ${payModalEmp.name}` : 'Hitung Slip Gaji'}
        onClose={() => setPayModalEmp(null)}
        wide
      >
        {payModalEmp && payrollCalc && (
          <form onSubmit={handleConfirmPaySalary} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Periode Gaji" required>
                <input
                  type="month"
                  value={payPeriod}
                  onChange={(e) => setPayPeriod(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <Field label="Potongan per Telat (Rp)">
                <input
                  type="number"
                  min={0}
                  value={lateRate}
                  onChange={(e) => setLateRate(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Tarif Lembur per Jam (Rp)">
                <input
                  type="number"
                  min={0}
                  value={overtimeRate}
                  onChange={(e) => setOvertimeRate(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 text-xs">
              <div>
                <p className="text-slate-500">Hadir Tepat Waktu</p>
                <p className="font-mono-num text-base font-bold text-emerald-700 dark:text-emerald-400">
                  {payrollCalc.presentDays} hari
                </p>
              </div>
              <div>
                <p className="text-slate-500">Terlambat</p>
                <p className="font-mono-num text-base font-bold text-amber-700 dark:text-amber-400">
                  {payrollCalc.lateDays} hari
                </p>
              </div>
              <div>
                <p className="text-slate-500">Total Lembur</p>
                <p className="font-mono-num text-base font-bold text-blue-700 dark:text-blue-400">
                  {payrollCalc.overtimeHours} jam
                </p>
              </div>
              <div>
                <p className="text-slate-500">Batas Jam Pulang</p>
                <p className="font-mono-num text-base font-bold text-slate-800 dark:text-slate-200">
                  {settings.workEnd || '17:00'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Tunjangan (Rp)">
                <input
                  type="number"
                  min={0}
                  value={extraAllowance}
                  onChange={(e) => setExtraAllowance(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Bonus (Rp)">
                <input
                  type="number"
                  min={0}
                  value={extraBonus}
                  onChange={(e) => setExtraBonus(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Potongan Tambahan (Rp)">
                <input
                  type="number"
                  min={0}
                  value={extraDeduction}
                  onChange={(e) => setExtraDeduction(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-4 text-xs space-y-1.5 font-mono-num">
              <div className="flex items-center gap-1.5 font-sans text-xs font-semibold text-slate-700 dark:text-slate-200 pb-1.5 border-b border-slate-200 dark:border-slate-700">
                <Calculator className="w-3.5 h-3.5 text-blue-600" />
                Rincian Perhitungan Gaji Otomatis
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-600 dark:text-slate-400">Gaji Pokok</span>
                <span>{formatRp(payrollCalc.baseSalaryVal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-600 dark:text-slate-400">Tunjangan</span>
                <span>{formatRp(payrollCalc.allowanceVal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-600 dark:text-slate-400">Bonus</span>
                <span>{formatRp(payrollCalc.bonusVal)}</span>
              </div>
              <div className="flex justify-between text-blue-700 dark:text-blue-400">
                <span className="font-sans">
                  Lembur (tetap {formatRp(payModalEmp.overtimePay || 0)} + otomatis {payrollCalc.overtimeHours} jam)
                </span>
                <span>+{formatRp(payrollCalc.totalOvertime)}</span>
              </div>
              <div className="flex justify-between text-rose-600 dark:text-rose-400">
                <span className="font-sans">
                  Potongan (tetap {formatRp(payModalEmp.deduction || 0)} + telat {payrollCalc.lateDays}x + tambahan)
                </span>
                <span>-{formatRp(payrollCalc.totalDeduction)}</span>
              </div>
              <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100">
                <span className="font-sans">Total Gaji Bersih (Diterima)</span>
                <span>{formatRp(payrollCalc.netPay)}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button type="button" onClick={() => setPayModalEmp(null)} className={btnSecondary}>
                Batal
              </button>
              <button type="submit" disabled={paySaving} className={btnPrimary}>
                {paySaving ? 'Menyimpan...' : 'Simpan & Cetak Slip Gaji'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(slip)} title="Slip Gaji Karyawan" onClose={() => setSlip(null)}>
        {slip && (
          <div className="space-y-4">
            <div className="print-container border border-slate-200 dark:border-slate-700 rounded-lg p-5 text-xs space-y-2.5">
              <div className="border-b border-slate-200 pb-3">
                <h4 className="font-display font-bold text-base">{settings.businessName}</h4>
                <p className="text-slate-500">Slip Gaji · {slip.payrollNo} · Periode {slip.period}</p>
              </div>
              <p className="font-semibold text-sm">{slip.employeeName}</p>
              <div className="space-y-1 font-mono-num border-t border-b border-slate-200 py-2.5">
                <div className="flex justify-between"><span>Gaji Pokok</span><span>{formatRp(slip.baseSalary)}</span></div>
                <div className="flex justify-between"><span>Tunjangan</span><span>{formatRp(slip.allowance)}</span></div>
                <div className="flex justify-between"><span>Bonus</span><span>{formatRp(slip.bonus)}</span></div>
                <div className="flex justify-between"><span>Lembur</span><span>{formatRp(slip.overtime)}</span></div>
                <div className="flex justify-between text-rose-600"><span>Potongan</span><span>-{formatRp(slip.deduction)}</span></div>
              </div>
              <div className="flex justify-between font-mono-num font-bold text-sm">
                <span>Total Diterima</span><span>{formatRp(slip.netPay)}</span>
              </div>
            </div>
            <div className="flex justify-end no-print">
              <button type="button" onClick={() => window.print()} className={btnPrimary}><Printer className="w-4 h-4" /> Cetak Slip</button>
            </div>
          </div>
        )}
      </Modal>
      <EmployeeQrModal
        open={Boolean(qrEmp)}
        employee={qrEmp}
        settings={settings}
        onClose={() => setQrEmp(null)}
        notify={notify}
      />
    </div>
  );
}
