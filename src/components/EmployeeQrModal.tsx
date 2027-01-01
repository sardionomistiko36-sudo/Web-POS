import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, Printer } from 'lucide-react';
import type { CompanySetting, Employee } from '../types.ts';
import { buildEmployeeQrUrl } from '../lib/qrAttendance.ts';
import { Modal, btnPrimary, btnSecondary } from './UI.tsx';

export function EmployeeQrModal({
  open,
  employee,
  settings,
  onClose,
  notify,
}: {
  open: boolean;
  employee: Employee | null;
  settings: CompanySetting;
  onClose: () => void;
  notify: (type: 'success' | 'error', text: string) => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const qrUrl = employee ? buildEmployeeQrUrl(origin, employee) : '';

  useEffect(() => {
    let active = true;
    if (!employee || !qrUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(qrUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [employee, qrUrl]);

  const handleCopy = async () => {
    if (!qrUrl) return;
    try {
      await navigator.clipboard.writeText(qrUrl);
      notify('success', 'Link absensi QR karyawan disalin.');
    } catch {
      notify('error', 'Tidak dapat menyalin link.');
    }
  };

  const handleDownload = () => {
    if (!qrDataUrl || !employee) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `qr-${employee.employeeNo}-${employee.name.replace(/\s+/g, '-').toLowerCase()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <Modal
      open={open && Boolean(employee)}
      title={employee ? `Kartu QR Absensi · ${employee.name}` : 'Kartu QR Absensi'}
      onClose={onClose}
      printable
    >
      {employee && (
        <div className="space-y-4">
          <div className="receipt-print-target bg-white text-slate-900 border border-dashed border-slate-300 rounded-xl px-6 py-6 text-center space-y-3">
            <div>
              <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                {settings.businessName}
              </p>
              <h4 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                {employee.name}
              </h4>
              <p className="text-xs text-slate-600">
                {employee.position} · {employee.department}
              </p>
              <p className="font-mono-num text-xs font-semibold text-blue-700 mt-0.5">
                {employee.employeeNo}
              </p>
            </div>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt={`QR Code ${employee.name}`}
                className="w-52 h-52 mx-auto rounded-lg border border-slate-200 p-2 bg-white"
              />
            )}
            <p className="text-[11px] text-slate-500 max-w-xs mx-auto leading-relaxed">
              Pindai QR ini dengan kamera HP atau mesin scanner absensi untuk mencatat kehadiran Masuk/Pulang secara otomatis.
            </p>
          </div>

          <div className="flex flex-wrap justify-end gap-2 no-print">
            <button type="button" onClick={handleCopy} className={btnSecondary}>
              <Copy className="w-4 h-4" />
              Salin Link
            </button>
            <button type="button" onClick={handleDownload} disabled={!qrDataUrl} className={btnSecondary}>
              <Download className="w-4 h-4" />
              Unduh PNG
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
              Cetak Kartu QR
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
