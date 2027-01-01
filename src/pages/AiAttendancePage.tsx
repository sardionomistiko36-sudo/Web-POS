import { useEffect, useRef, useState } from 'react';
import { Camera, Check, ShieldCheck, UserCheck, X, MapPin, Loader2 } from 'lucide-react';
import type {
  AttendanceRecord,
  CompanySetting,
  Employee,
  FaceSample,
  LeaveRequest,
  UserProfile,
} from '../types.ts';
import { createRecord, updateRecord, writeAuditLog } from '../lib/db.ts';
import { captureVideoFrame, formatDateID, isTimeLate, nowTimeLabel, safeId, todayISO } from '../lib/utils.ts';
import {
  Field,
  Modal,
  PageHeader,
  StatusText,
  btnPrimary,
  btnSecondary,
  inputCls,
  statusTone,
} from '../components/UI.tsx';

interface AttendanceProps {
  user: UserProfile;
  settings: CompanySetting;
  employees: Employee[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export function AiAttendancePage({
  user,
  settings,
  employees,
  faceSamples,
  attendance,
  leaves,
  onReload,
  notify,
}: AttendanceProps) {
  const AUTO_DETECT_ID = '__auto__';
  const [tab, setTab] = useState<'clock' | 'register' | 'logs' | 'leave'>('clock');
  const [selectedEmpId, setSelectedEmpId] = useState<string>(() =>
    faceSamples.length > 0 ? AUTO_DETECT_ID : employees[0]?.id || ''
  );
  const [clockType, setClockType] = useState<'auto' | 'in' | 'out'>('auto');
  const [autoRecord, setAutoRecord] = useState(true);
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState('');
  const [snapshot, setSnapshot] = useState('');
  const [aiResult, setAiResult] = useState<{
    faceDetected: boolean;
    livenessOk: boolean;
    isMatch: boolean;
    matchedEmployeeId?: string;
    matchedEmployeeName?: string;
    confidence: number;
    summary: string;
    warning: string;
  } | null>(null);
  const [autoSavedInfo, setAutoSavedInfo] = useState<{
    employeeName: string;
    type: 'in' | 'out';
    timeLabel: string;
    status: AttendanceRecord['status'];
    confidence: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);

  // Leave form
  const [leaveModal, setLeaveModal] = useState(false);
  const [leaveType, setLeaveType] = useState<'izin' | 'sakit' | 'cuti'>('izin');
  const [leaveStart, setLeaveStart] = useState(todayISO());
  const [leaveEnd, setLeaveEnd] = useState(todayISO());
  const [leaveReason, setLeaveReason] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const isAdmin = user.role === 'super_admin' || user.role === 'admin';
  const canWrite = user.role !== 'viewer';
  const isAutoMode = tab === 'clock' && selectedEmpId === AUTO_DETECT_ID;
  const selectedEmp =
    employees.find((e) => e.id === selectedEmpId) || (tab === 'register' || tab === 'leave' ? employees[0] : undefined);

  // Build unique latest face sample per active employee (max 10 for fast AI identification)
  const registeredCandidates = employees
    .map((emp) => {
      const sample = faceSamples.find((s) => s.employeeId === emp.id && s.imageData);
      if (!sample) return null;
      return { employeeId: emp.id, employeeName: emp.name, image: sample.imageData };
    })
    .filter((c): c is { employeeId: string; employeeName: string; image: string } => Boolean(c))
    .slice(0, 10);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    setCamError('');
    setSnapshot('');
    setAiResult(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCamActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setCamError('Tidak dapat mengakses kamera perangkat. Pastikan izin kamera sudah aktif.');
    }
  };

  const fetchGps = () => {
    if (!navigator.geolocation) {
      notify('error', 'Perangkat tidak mendukung GPS.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
        notify('success', 'Lokasi GPS berhasil diambil.');
      },
      () => notify('error', 'Izin lokasi ditolak.')
    );
  };

  const resolveClockTypeForEmployee = (empId: string): { type: 'in' | 'out'; alreadyComplete: boolean } => {
    const today = todayISO();
    const todayLogs = attendance.filter((a) => a.employeeId === empId && a.date === today && a.status !== 'rejected');
    const hasIn = todayLogs.some((a) => a.type === 'in');
    const hasOut = todayLogs.some((a) => a.type === 'out');

    if (clockType === 'in') return { type: 'in', alreadyComplete: hasIn };
    if (clockType === 'out') return { type: 'out', alreadyComplete: hasOut };
    if (!hasIn) return { type: 'in', alreadyComplete: false };
    if (!hasOut) return { type: 'out', alreadyComplete: false };
    return { type: 'out', alreadyComplete: true };
  };

  const persistAttendanceRecord = async (opts: {
    employee: Employee;
    method: 'ai_face' | 'manual';
    type: 'in' | 'out';
    confidence: number;
    livenessOk: boolean;
    summary: string;
    frameData: string;
  }): Promise<{ status: AttendanceRecord['status']; timeLabel: string }> => {
    const timeLabel = nowTimeLabel();
    const late =
      opts.type === 'in' && isTimeLate(timeLabel, settings.workStart || '08:00', settings.lateToleranceMin || 15);
    const status: AttendanceRecord['status'] =
      opts.method === 'manual' ? 'manual_pending' : late ? 'late' : 'present';

    const id = safeId('att');
    await createRecord('attendance', id, {
      employeeId: opts.employee.id,
      employeeName: opts.employee.name,
      date: todayISO(),
      type: opts.type,
      timeLabel,
      status,
      method: opts.method,
      confidence: opts.confidence,
      livenessOk: opts.livenessOk,
      aiSummary: (
        opts.summary || (opts.method === 'manual' ? 'Absensi manual menunggu persetujuan admin' : '')
      ).slice(0, 300),
      gpsLat: gps?.lat ?? 0,
      gpsLng: gps?.lng ?? 0,
      photoData: opts.frameData.slice(0, 175000),
      recordedBy: user.uid,
    });
    await writeAuditLog(
      user,
      `ATTENDANCE_${opts.type.toUpperCase()}`,
      'absensi',
      `${opts.employee.name} (${opts.method}, ${status})`,
      id
    );
    return { status, timeLabel };
  };

  const handleCaptureAndVerify = async () => {
    if (!videoRef.current) return;
    if (isAutoMode && registeredCandidates.length === 0) {
      notify(
        'error',
        'Belum ada sampel wajah terdaftar. Daftarkan wajah karyawan di menu Karyawan → Edit → Deteksi Wajah AI atau tab Registrasi Wajah.'
      );
      return;
    }
    if (!isAutoMode && !selectedEmp) {
      notify('error', 'Pilih karyawan terlebih dahulu.');
      return;
    }

    const frame = captureVideoFrame(videoRef.current, 520, 0.6);
    if (!frame) {
      notify('error', 'Gagal mengambil gambar dari kamera.');
      return;
    }
    setSnapshot(frame);
    setBusy(true);
    setAiResult(null);
    setAutoSavedInfo(null);

    try {
      let result: {
        faceDetected: boolean;
        livenessOk: boolean;
        isMatch: boolean;
        matchedEmployeeId?: string;
        matchedEmployeeName?: string;
        confidence: number;
        summary: string;
        warning: string;
      };

      if (isAutoMode) {
        const resp = await fetch('/api/ai/identify-face', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            liveImage: frame,
            candidates: registeredCandidates,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          notify('error', data.error || 'Identifikasi wajah otomatis AI gagal.');
          return;
        }
        result = data;
      } else {
        const refSample = faceSamples.find((s) => s.employeeId === selectedEmp!.id);
        const resp = await fetch('/api/ai/verify-face', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employeeName: selectedEmp!.name,
            liveImage: frame,
            referenceImage: refSample?.imageData,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          notify('error', data.error || 'Verifikasi AI gagal.');
          return;
        }
        result = {
          ...data,
          matchedEmployeeId: data.isMatch ? selectedEmp!.id : '',
          matchedEmployeeName: data.isMatch ? selectedEmp!.name : '',
        };
      }

      setAiResult(result);

      // Automatically record presence when AI face check passes & confidence >= 65%
      const matchedEmp = result.matchedEmployeeId
        ? employees.find((e) => e.id === result.matchedEmployeeId)
        : selectedEmp;

      if (
        autoRecord &&
        canWrite &&
        result.faceDetected &&
        result.livenessOk &&
        result.isMatch &&
        Number(result.confidence || 0) >= 65 &&
        matchedEmp
      ) {
        const { type: resolvedType, alreadyComplete } = resolveClockTypeForEmployee(matchedEmp.id);
        if (alreadyComplete) {
          notify(
            'error',
            `${matchedEmp.name} sudah mencatat absensi ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} hari ini.`
          );
          return;
        }

        const saved = await persistAttendanceRecord({
          employee: matchedEmp,
          method: 'ai_face',
          type: resolvedType,
          confidence: Number(result.confidence || 0),
          livenessOk: true,
          summary: result.summary,
          frameData: frame,
        });
        setAutoSavedInfo({
          employeeName: matchedEmp.name,
          type: resolvedType,
          timeLabel: saved.timeLabel,
          status: saved.status,
          confidence: Number(result.confidence || 0),
        });
        stopCamera();
        await onReload();
        notify(
          'success',
          `Presensi ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} otomatis tercatat untuk ${matchedEmp.name} (${saved.timeLabel}${saved.status === 'late' ? ' · Terlambat' : ''}).`
        );
      }
    } catch {
      notify('error', 'Tidak dapat menghubungi layanan verifikasi AI.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAttendance = async (method: 'ai_face' | 'manual') => {
    const targetEmp =
      (method === 'ai_face' && aiResult?.matchedEmployeeId
        ? employees.find((e) => e.id === aiResult.matchedEmployeeId)
        : selectedEmp) || employees[0];
    if (!targetEmp || !canWrite) return;

    const { type: resolvedType, alreadyComplete } = resolveClockTypeForEmployee(targetEmp.id);
    if (method === 'ai_face' && alreadyComplete) {
      notify(
        'error',
        `${targetEmp.name} sudah mencatat absensi ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} hari ini.`
      );
      return;
    }

    setBusy(true);
    try {
      const saved = await persistAttendanceRecord({
        employee: targetEmp,
        method,
        type: method === 'manual' && clockType !== 'auto' ? clockType : resolvedType,
        confidence: aiResult?.confidence ?? 0,
        livenessOk: aiResult?.livenessOk ?? false,
        summary: aiResult?.summary || '',
        frameData: snapshot,
      });
      if (method === 'ai_face') {
        setAutoSavedInfo({
          employeeName: targetEmp.name,
          type: resolvedType,
          timeLabel: saved.timeLabel,
          status: saved.status,
          confidence: aiResult?.confidence ?? 0,
        });
      }
      stopCamera();
      setSnapshot('');
      setAiResult(null);
      await onReload();
      notify(
        'success',
        method === 'manual'
          ? 'Absensi manual diajukan & menunggu persetujuan admin.'
          : `Absensi ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} ${targetEmp.name} berhasil dicatat.`
      );
    } catch {
      notify('error', 'Gagal menyimpan catatan absensi.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterFace = async () => {
    if (!isAdmin || !videoRef.current || !selectedEmp) return;
    if (!consentChecked) {
      notify('error', 'Centang persetujuan biometrik karyawan terlebih dahulu.');
      return;
    }
    const frame = captureVideoFrame(videoRef.current, 480, 0.58);
    if (!frame) return;
    setSnapshot(frame);
    setBusy(true);
    try {
      const resp = await fetch('/api/ai/inspect-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: frame, employeeName: selectedEmp.name }),
      });
      const inspect = await resp.json();
      if (!resp.ok) {
        notify('error', inspect.error || 'Pemeriksaan kualitas foto AI gagal.');
        return;
      }
      if (!inspect.suitable) {
        notify('error', inspect.feedback || 'Foto kurang jelas. Posisikan wajah lurus di tempat terang.');
        return;
      }

      const existingCount = faceSamples.filter((s) => s.employeeId === selectedEmp.id).length;
      const sampleId = safeId('face');
      await createRecord(
        'faceSamples',
        sampleId,
        {
          employeeId: selectedEmp.id,
          employeeName: selectedEmp.name,
          sampleIndex: Math.min(10, existingCount + 1),
          imageData: frame.slice(0, 215000),
          descriptorNote: String(inspect.descriptorNote || '').slice(0, 300),
          consentAt: new Date().toISOString(),
          registeredBy: user.uid,
        },
        false
      );
      await updateRecord('employees', selectedEmp.id, {
        faceRegistered: true,
        faceConsent: true,
      });
      await writeAuditLog(user, 'REGISTER_FACE', 'absensi', `Registrasi wajah ${selectedEmp.name}`, sampleId);
      stopCamera();
      await onReload();
      notify('success', `Wajah ${selectedEmp.name} berhasil didaftarkan (${inspect.qualityScore}% kualitas).`);
    } catch {
      notify('error', 'Gagal mendaftarkan sampel wajah.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAtt = async (a: AttendanceRecord, decision: 'approved' | 'rejected') => {
    if (!isAdmin) return;
    try {
      await updateRecord('attendance', a.id, { status: decision });
      await writeAuditLog(user, 'REVIEW_ATTENDANCE', 'absensi', `${a.employeeName} -> ${decision}`, a.id);
      await onReload();
      notify('success', `Absensi ${decision === 'approved' ? 'disetujui' : 'ditolak'}.`);
    } catch {
      notify('error', 'Gagal memperbarui status absensi.');
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmp || !leaveReason.trim()) return;
    setBusy(true);
    try {
      const id = safeId('lv');
      await createRecord('leaveRequests', id, {
        employeeId: selectedEmp.id,
        employeeName: selectedEmp.name,
        userUid: user.uid,
        type: leaveType,
        startDate: leaveStart,
        endDate: leaveEnd,
        reason: leaveReason.trim(),
        status: 'pending',
      });
      await writeAuditLog(user, 'REQUEST_LEAVE', 'absensi', `Pengajuan ${leaveType} ${selectedEmp.name}`, id);
      setLeaveModal(false);
      setLeaveReason('');
      await onReload();
      notify('success', 'Pengajuan izin/cuti berhasil dikirim.');
    } catch {
      notify('error', 'Gagal mengirim pengajuan izin/cuti.');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewLeave = async (lv: LeaveRequest, decision: 'approved' | 'rejected') => {
    if (!isAdmin) return;
    try {
      await updateRecord('leaveRequests', lv.id, { status: decision, reviewedBy: user.uid });
      await writeAuditLog(user, 'REVIEW_LEAVE', 'absensi', `${lv.employeeName} -> ${decision}`, lv.id);
      await onReload();
      notify('success', `Pengajuan ${decision === 'approved' ? 'disetujui' : 'ditolak'}.`);
    } catch {
      notify('error', 'Gagal memproses pengajuan izin.');
    }
  };

  const today = todayISO();
  const attToday = attendance.filter((a) => a.date === today && a.type === 'in');
  const presentCount = attToday.filter((a) => a.status === 'present' || a.status === 'approved').length;
  const lateCount = attToday.filter((a) => a.status === 'late').length;
  const pendingCount = attendance.filter((a) => a.status === 'manual_pending').length;

  return (
    <div>
      <PageHeader
        title="Absensi AI Pengenalan Wajah"
        subtitle={`Jam kerja ${settings.workStart}–${settings.workEnd} · Toleransi telat ${settings.lateToleranceMin} menit · Liveness detection AI`}
      />

      {/* Summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Hadir Hari Ini</p>
          <p className="font-mono-num text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{presentCount}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Terlambat</p>
          <p className="font-mono-num text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1">{lateCount}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Wajah Terdaftar</p>
          <p className="font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {employees.filter((e) => e.faceRegistered).length} / {employees.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Menunggu Persetujuan</p>
          <p className="font-mono-num text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1">{pendingCount}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit mb-5">
        {(
          [
            ['clock', 'Absensi Masuk / Pulang'],
            ...(isAdmin ? [['register', 'Registrasi Wajah'] as const] : []),
            ['logs', 'Riwayat Absensi'],
            ['leave', 'Izin & Cuti'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => { stopCamera(); setTab(k); }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
              tab === k ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {(tab === 'clock' || tab === 'register') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="aspect-video bg-slate-950 rounded-lg overflow-hidden relative flex items-center justify-center">
              {camActive ? (
                <video ref={videoRef} playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
              ) : snapshot ? (
                <img src={snapshot} alt="Tangkapan kamera" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                <div className="text-center text-slate-400 p-6">
                  <Camera className="w-10 h-10 mx-auto mb-2 opacity-60" />
                  <p className="text-xs">Kamera belum diaktifkan</p>
                </div>
              )}
            </div>
            {camError && <p className="text-xs text-rose-600">{camError}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {!camActive ? (
                <button type="button" onClick={startCamera} className={btnPrimary}>
                  <Camera className="w-4 h-4" />
                  Aktifkan Kamera
                </button>
              ) : (
                <>
                  {tab === 'clock' ? (
                    <button
                      type="button"
                      onClick={handleCaptureAndVerify}
                      disabled={busy || (!isAutoMode && !selectedEmp)}
                      className={btnPrimary}
                    >
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                      {autoRecord ? 'Pindai & Catat Presensi Otomatis' : 'Ambil Foto & Verifikasi AI'}
                    </button>
                  ) : (
                    <button type="button" onClick={handleRegisterFace} disabled={busy || !selectedEmp} className={btnPrimary}>
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                      Simpan Sampel Wajah AI
                    </button>
                  )}
                  <button type="button" onClick={stopCamera} className={btnSecondary}>
                    Matikan Kamera
                  </button>
                </>
              )}
              {tab === 'clock' && (
                <button type="button" onClick={fetchGps} className={btnSecondary}>
                  <MapPin className="w-4 h-4" />
                  {gps ? `${gps.lat}, ${gps.lng}` : 'Ambil GPS'}
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <Field label={tab === 'clock' ? 'Mode Deteksi / Karyawan' : 'Pilih Karyawan'} required>
              <select
                value={tab === 'clock' ? selectedEmpId : selectedEmp?.id || ''}
                onChange={(e) => {
                  setSelectedEmpId(e.target.value);
                  setAutoSavedInfo(null);
                  setAiResult(null);
                }}
                className={inputCls}
              >
                {tab === 'clock' && (
                  <option value={AUTO_DETECT_ID}>
                    Deteksi Otomatis ({registeredCandidates.length} wajah terdaftar)
                  </option>
                )}
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.position}) {e.faceRegistered ? '· Wajah Terdaftar' : ''}
                  </option>
                ))}
              </select>
            </Field>

            {tab === 'clock' ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['auto', 'Otomatis'],
                      ['in', 'Masuk'],
                      ['out', 'Pulang'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setClockType(val)}
                      className={`py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                        clockType === val
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoRecord}
                    onChange={(e) => setAutoRecord(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-blue-800 dark:text-blue-300">Catat Presensi Otomatis</strong> — Saat wajah cocok (skor &ge; 65%) dan lolos uji keaslian, absensi langsung tersimpan ke riwayat presensi.
                  </span>
                </label>

                {autoSavedInfo && (
                  <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                        Presensi Otomatis Tercatat
                      </span>
                      <StatusText
                        label={autoSavedInfo.status === 'late' ? 'Terlambat' : 'Hadir'}
                        tone={autoSavedInfo.status === 'late' ? 'warning' : 'success'}
                      />
                    </div>
                    <p className="text-slate-800 dark:text-slate-100 font-medium">
                      {autoSavedInfo.employeeName} · Absen {autoSavedInfo.type === 'in' ? 'Masuk' : 'Pulang'}
                    </p>
                    <p className="font-mono-num text-[11px] text-slate-600 dark:text-slate-300">
                      Jam {autoSavedInfo.timeLabel} · Kecocokan AI {Math.round(autoSavedInfo.confidence)}%
                    </p>
                  </div>
                )}

                {aiResult && (
                  <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Deteksi Wajah</span>
                      <StatusText label={aiResult.faceDetected ? 'Terdeteksi' : 'Tidak Terdeteksi'} tone={aiResult.faceDetected ? 'success' : 'danger'} />
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Uji Keaslian (Liveness)</span>
                      <StatusText label={aiResult.livenessOk ? 'Wajah Asli' : 'Indikasi Spoof'} tone={aiResult.livenessOk ? 'success' : 'danger'} />
                    </div>
                    {aiResult.matchedEmployeeName && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Karyawan Teridentifikasi</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {aiResult.matchedEmployeeName}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-500">Kecocokan</span>
                      <span className="font-mono-num font-semibold">
                        {aiResult.isMatch ? 'Cocok' : 'Tidak Cocok'} ({Math.round(aiResult.confidence)}%)
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200 dark:border-slate-700">
                      {aiResult.summary}
                    </p>
                    {aiResult.warning && <p className="text-amber-700 dark:text-amber-400">{aiResult.warning}</p>}
                    {!autoSavedInfo && aiResult.faceDetected && aiResult.livenessOk && aiResult.isMatch && (
                      <button type="button" onClick={() => handleSaveAttendance('ai_face')} disabled={busy} className={`${btnPrimary} w-full mt-2`}>
                        Catat Absensi AI
                      </button>
                    )}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500 mb-2">
                    Jika kamera/AI terkendala, pilih nama karyawan lalu ajukan absensi manual untuk diverifikasi admin.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSaveAttendance('manual')}
                    disabled={busy || (!selectedEmp && !isAutoMode) || employees.length === 0 || !canWrite}
                    className={`${btnSecondary} w-full`}
                  >
                    Ajukan Absensi Manual
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-slate-500 leading-relaxed">
                  Pastikan karyawan menghadap lurus ke kamera dengan pencahayaan merata. Sampel disimpan terkompresi dan hanya dapat diakses oleh Admin/Super Admin.
                </p>
                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={consentChecked} onChange={(e) => setConsentChecked(e.target.checked)} className="mt-0.5" />
                  <span>Karyawan telah memberikan persetujuan penyimpanan data biometrik wajah untuk keperluan absensi internal.</span>
                </label>
                {selectedEmp && (
                  <p className="text-xs text-slate-500">
                    Sampel tersimpan untuk {selectedEmp.name}:{' '}
                    <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                      {faceSamples.filter((s) => s.employeeId === selectedEmp.id).length} foto
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Tanggal · Jam</th>
                  <th className="py-3 px-4 font-medium">Karyawan</th>
                  <th className="py-3 px-4 font-medium">Jenis · Metode</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Aksi Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {attendance.length === 0 ? (
                  <tr><td colSpan={5} className="py-10 text-center text-xs text-slate-400">Belum ada riwayat absensi.</td></tr>
                ) : (
                  attendance.map((a) => (
                    <tr key={a.id}>
                      <td className="py-3 px-4 font-mono-num text-xs">{formatDateID(a.date)} · {a.timeLabel}</td>
                      <td className="py-3 px-4 text-xs font-medium">{a.employeeName}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {a.type === 'in' ? 'Masuk' : 'Pulang'} · {a.method === 'ai_face' ? `AI (${Math.round(a.confidence || 0)}%)` : 'Manual'}
                      </td>
                      <td className="py-3 px-4"><StatusText label={a.status} tone={statusTone(a.status)} /></td>
                      <td className="py-3 px-4 text-right">
                        {isAdmin && a.status === 'manual_pending' && (
                          <div className="inline-flex gap-1">
                            <button type="button" onClick={() => handleApproveAtt(a, 'approved')} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"><Check className="w-3.5 h-3.5" /></button>
                            <button type="button" onClick={() => handleApproveAtt(a, 'rejected')} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'leave' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setLeaveModal(true)} className={btnPrimary}>Ajukan Izin / Sakit / Cuti</button>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Karyawan</th>
                  <th className="py-3 px-4 font-medium">Jenis · Tanggal</th>
                  <th className="py-3 px-4 font-medium">Alasan</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {leaves.length === 0 ? (
                  <tr><td colSpan={5} className="py-10 text-center text-xs text-slate-400">Belum ada pengajuan izin atau cuti.</td></tr>
                ) : (
                  leaves.map((lv) => (
                    <tr key={lv.id}>
                      <td className="py-3 px-4 text-xs font-medium">{lv.employeeName}</td>
                      <td className="py-3 px-4 text-xs capitalize text-slate-600 dark:text-slate-400">
                        {lv.type} · {formatDateID(lv.startDate)} – {formatDateID(lv.endDate)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">{lv.reason}</td>
                      <td className="py-3 px-4"><StatusText label={lv.status} tone={statusTone(lv.status)} /></td>
                      <td className="py-3 px-4 text-right">
                        {isAdmin && lv.status === 'pending' && (
                          <div className="inline-flex gap-1">
                            <button type="button" onClick={() => handleReviewLeave(lv, 'approved')} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"><Check className="w-3.5 h-3.5" /></button>
                            <button type="button" onClick={() => handleReviewLeave(lv, 'rejected')} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={leaveModal} title="Ajukan Izin / Sakit / Cuti" onClose={() => setLeaveModal(false)}>
        <form onSubmit={handleSubmitLeave} className="space-y-4">
          <Field label="Karyawan" required>
            <select value={selectedEmp?.id || ''} onChange={(e) => setSelectedEmpId(e.target.value)} className={inputCls}>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </Field>
          <Field label="Jenis Pengajuan" required>
            <select value={leaveType} onChange={(e) => setLeaveType(e.target.value as 'izin' | 'sakit' | 'cuti')} className={inputCls}>
              <option value="izin">Izin</option>
              <option value="sakit">Sakit</option>
              <option value="cuti">Cuti</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Mulai"><input type="date" value={leaveStart} onChange={(e) => setLeaveStart(e.target.value)} className={inputCls} /></Field>
            <Field label="Selesai"><input type="date" value={leaveEnd} onChange={(e) => setLeaveEnd(e.target.value)} className={inputCls} /></Field>
          </div>
          <Field label="Alasan" required>
            <textarea rows={3} value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} className={inputCls} required />
          </Field>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setLeaveModal(false)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={busy} className={btnPrimary}>Kirim Pengajuan</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
