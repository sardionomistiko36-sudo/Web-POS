import { MessageCircle, Printer } from 'lucide-react';
import type { CompanySetting } from '../types.ts';
import { formatDateID, formatRp } from '../lib/utils.ts';
import { Modal, btnPrimary, btnSecondary } from './UI.tsx';

export interface ReceiptItem {
  label: string;
  amount: number;
}

export interface ReceiptData {
  title?: string;
  refNo: string;
  date: string;
  partyLabel?: string;
  partyName: string;
  metaText?: string;
  items: ReceiptItem[];
  subtotal: number;
  discount?: number;
  tax?: number;
  total: number;
  paidLabel?: string;
  paidAmount: number;
  remaining?: number;
  note?: string;
  printLabel?: string;
}

export function triggerReceiptPrint() {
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
}

export function ReceiptModal({
  open,
  receipt,
  settings,
  onClose,
  onSendWa,
}: {
  open: boolean;
  receipt: ReceiptData | null;
  settings: CompanySetting;
  onClose: () => void;
  onSendWa?: () => void;
}) {
  return (
    <Modal
      open={open && Boolean(receipt)}
      title={receipt?.title || 'Struk / Nota Transaksi'}
      onClose={onClose}
      printable
    >
      {receipt && (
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
                <span>No: {receipt.refNo}</span>
                <span className="shrink-0">{formatDateID(receipt.date)}</span>
              </div>
              <div className="text-xs text-slate-500">
                {receipt.partyLabel || 'Pelanggan'}: {receipt.partyName}
                {receipt.metaText ? ` · ${receipt.metaText}` : ''}
              </div>
            </div>

            <div className="border-t border-b border-dashed border-slate-300 my-3.5 py-3 space-y-2">
              {receipt.items.map((item, idx) => (
                <div key={idx} className="flex items-baseline justify-between gap-4 text-xs text-slate-900">
                  <span className="min-w-0">{item.label}</span>
                  <span className="font-mono-num shrink-0">{formatRp(item.amount)}</span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 font-mono-num text-xs text-slate-900">
              <div className="flex items-baseline justify-between gap-4">
                <span>Subtotal</span>
                <span>{formatRp(receipt.subtotal)}</span>
              </div>
              {Boolean(receipt.discount && receipt.discount > 0) && (
                <div className="flex items-baseline justify-between gap-4">
                  <span>Diskon</span>
                  <span>-{formatRp(receipt.discount || 0)}</span>
                </div>
              )}
              {Boolean(receipt.tax && receipt.tax > 0) && (
                <div className="flex items-baseline justify-between gap-4">
                  <span>Pajak</span>
                  <span>{formatRp(receipt.tax || 0)}</span>
                </div>
              )}
              <div className="flex items-baseline justify-between gap-4 font-bold text-sm pt-1">
                <span>Total</span>
                <span>{formatRp(receipt.total)}</span>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <span>{receipt.paidLabel || 'Dibayar'}</span>
                <span>{formatRp(receipt.paidAmount)}</span>
              </div>
              {Boolean(receipt.remaining && receipt.remaining > 0) && (
                <div className="flex items-baseline justify-between gap-4">
                  <span>Sisa</span>
                  <span>{formatRp(receipt.remaining || 0)}</span>
                </div>
              )}
            </div>

            {receipt.note && (
              <p className="text-[11px] text-slate-500 pt-3 border-t border-dashed border-slate-200 mt-3">
                Catatan: {receipt.note}
              </p>
            )}

            {settings.receiptFooter && (
              <p className="text-center text-[11px] text-slate-500 pt-5">
                {settings.receiptFooter}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 no-print">
            {onSendWa && (
              <button type="button" onClick={onSendWa} className={btnSecondary}>
                <MessageCircle className="w-4 h-4 text-emerald-700" />
                Kirim WA
              </button>
            )}
            <button type="button" onClick={triggerReceiptPrint} className={btnPrimary}>
              <Printer className="w-4 h-4" />
              {receipt.printLabel ||
                (receipt.title?.toLowerCase().includes('struk')
                  ? 'Cetak Struk'
                  : receipt.title?.toLowerCase().includes('bukti')
                    ? 'Cetak Bukti'
                    : 'Cetak Nota')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
