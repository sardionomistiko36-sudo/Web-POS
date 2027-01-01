export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'kasir'
  | 'operator'
  | 'teknisi'
  | 'fotografer'
  | 'karyawan'
  | 'viewer';

export type NavKey =
  | 'dashboard'
  | 'keuangan'
  | 'penjualan'
  | 'produk'
  | 'percetakan'
  | 'servis'
  | 'booking'
  | 'whatsapp'
  | 'absensi'
  | 'karyawan'
  | 'pelanggan'
  | 'supplier'
  | 'laporan'
  | 'pengguna'
  | 'pengaturan';

export interface UserProfile {
  id?: string;
  uid: string;
  username?: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  phone?: string;
  position?: string;
  role: UserRole;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserCredential {
  id?: string;
  userId: string;
  username: string;
  passwordHash: string;
  displayName: string;
  email?: string;
  phone?: string;
  position?: string;
  role: UserRole;
  active: boolean;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WaTemplates {
  orderReceived: string;
  orderDone: string;
  serviceUpdate: string;
  photoBooking: string;
  paymentReminder: string;
  invoiceSent: string;
}

export interface CompanySetting {
  businessName: string;
  tagline?: string;
  address?: string;
  whatsapp?: string;
  email?: string;
  bankInfo?: string;
  taxPercent: number;
  invoicePrefix?: string;
  printPrefix?: string;
  servicePrefix?: string;
  bookingPrefix?: string;
  receiptFooter?: string;
  workStart: string;
  workEnd: string;
  lateToleranceMin: number;
  geofenceEnabled?: boolean;
  officeLat?: number;
  officeLng?: number;
  officeRadiusMeters?: number;
  waTemplates?: WaTemplates;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface CashAccount {
  id: string;
  name: string;
  type: 'cash' | 'petty_cash' | 'bank';
  accountNumber?: string;
  balance: number;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type BusinessUnit =
  | 'percetakan'
  | 'penjualan'
  | 'servis'
  | 'fotografi'
  | 'operasional'
  | 'gaji'
  | 'lainnya';

export interface FinancialTx {
  id: string;
  txNumber: string;
  type: 'income' | 'expense' | 'transfer';
  category: string;
  unit: BusinessUnit;
  amount: number;
  accountId: string;
  toAccountId?: string;
  paymentMethod: string;
  partyName: string;
  description?: string;
  refNumber?: string;
  status: 'approved' | 'pending' | 'void';
  attachmentId?: string;
  createdBy: string;
  approvedBy?: string;
  txDate: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  sku: string;
  barcode?: string;
  name: string;
  category: string;
  unit?: string;
  costPrice: number;
  sellPrice: number;
  stock: number;
  minStock: number;
  supplierId?: string;
  imageUrl?: string;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  type: 'in' | 'out' | 'adjust';
  qty: number;
  stockAfter: number;
  refNumber?: string;
  note?: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  totalSpent: number;
  receivable: number;
  waConsent: boolean;
  notes?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  address?: string;
  totalPurchased: number;
  payable: number;
  notes?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SaleItem {
  productId: string;
  name: string;
  qty: number;
  price: number;
  subtotal: number;
}

export interface Sale {
  id: string;
  invoiceNo: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  items: SaleItem[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paidAmount: number;
  remaining: number;
  paymentMethod: string;
  paymentStatus: 'paid' | 'partial' | 'unpaid' | 'void';
  accountId?: string;
  cashierUid: string;
  cashierName?: string;
  saleDate: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StatusHistoryEntry {
  status: string;
  at: string;
  note: string;
  by: string;
}

export interface PrintOrder {
  id: string;
  orderNo: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  serviceType: string;
  size?: string;
  qty: number;
  unitPrice: number;
  total: number;
  dp: number;
  remaining: number;
  deadline?: string;
  status: string;
  notes?: string;
  operatorUid?: string;
  attachmentId?: string;
  statusHistory?: StatusHistoryEntry[];
  orderDate: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServicePart {
  name: string;
  qty: number;
  cost: number;
}

export interface ServiceOrder {
  id: string;
  serviceNo: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  deviceType: string;
  brand: string;
  model?: string;
  serialNo?: string;
  complaint: string;
  condition?: string;
  accessories?: string;
  technicianUid?: string;
  technicianName?: string;
  diagnosis?: string;
  damage?: string;
  partsList?: ServicePart[];
  partsCost?: number;
  laborCost?: number;
  totalCost: number;
  dp: number;
  remaining: number;
  estimateDone?: string;
  status: string;
  attachmentId?: string;
  statusHistory?: StatusHistoryEntry[];
  receivedDate: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PhotoBooking {
  id: string;
  bookingNo: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  sessionType: string;
  packageName: string;
  shootDate: string;
  shootTime: string;
  durationMin?: number;
  studio: string;
  location?: string;
  peopleCount?: number;
  price: number;
  dp: number;
  remaining: number;
  photographerUid?: string;
  photographerName?: string;
  status: 'booked' | 'confirmed' | 'shooting' | 'editing' | 'ready' | 'delivered' | 'cancelled';
  editingStatus?: string;
  galleryLink?: string;
  notes?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PhotoPackage {
  id: string;
  name: string;
  sessionType: string;
  durationMin: number;
  price: number;
  description?: string;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Employee {
  id: string;
  employeeNo: string;
  name: string;
  userUid?: string;
  phone: string;
  address?: string;
  position: string;
  department: string;
  joinDate?: string;
  status: 'aktif' | 'cuti' | 'nonaktif';
  baseSalary: number;
  allowance?: number;
  deduction?: number;
  bonus?: number;
  overtimePay?: number;
  faceRegistered: boolean;
  faceConsent: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FaceSample {
  id: string;
  employeeId: string;
  employeeName: string;
  sampleIndex: number;
  imageData: string;
  descriptorNote?: string;
  consentAt?: string;
  registeredBy: string;
  createdAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  type: 'in' | 'out';
  timeLabel: string;
  status: 'present' | 'late' | 'manual_pending' | 'approved' | 'rejected';
  method: 'ai_face' | 'manual' | 'qr_code';
  confidence?: number;
  livenessOk?: boolean;
  aiSummary?: string;
  gpsLat?: number;
  gpsLng?: number;
  photoData?: string;
  recordedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  userUid: string;
  type: 'izin' | 'sakit' | 'cuti';
  startDate: string;
  endDate: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PayrollRecord {
  id: string;
  payrollNo: string;
  employeeId: string;
  employeeName: string;
  period: string;
  baseSalary: number;
  allowance?: number;
  bonus?: number;
  overtime?: number;
  deduction?: number;
  netPay: number;
  paidDate: string;
  status: 'paid' | 'draft';
  createdBy: string;
  createdAt?: unknown;
}

export interface WaLog {
  id: string;
  customerName: string;
  phone: string;
  module: string;
  refNumber?: string;
  templateName?: string;
  message: string;
  status: 'queued' | 'opened' | 'sent';
  sentBy: string;
  createdAt?: unknown;
}

export interface Attachment {
  id: string;
  module: string;
  refId: string;
  label: string;
  mimeType: string;
  dataUrl: string;
  uploadedBy: string;
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  module: string;
  targetId?: string;
  summary: string;
  createdAt?: unknown;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  kasir: 'Kasir',
  operator: 'Operator Percetakan',
  teknisi: 'Teknisi',
  fotografer: 'Fotografer',
  karyawan: 'Karyawan',
  viewer: 'Viewer',
};

export const PRINT_STATUSES = [
  'Pesanan masuk',
  'Menunggu desain',
  'Menunggu persetujuan pelanggan',
  'Menunggu pembayaran DP',
  'Dalam proses produksi',
  'Siap diambil',
  'Sudah diserahkan',
  'Selesai',
  'Dibatalkan',
] as const;

export const PRINT_SERVICES = [
  'Cetak dokumen',
  'Fotokopi',
  'Print warna',
  'Print hitam putih',
  'Banner',
  'Spanduk',
  'Brosur',
  'Undangan',
  'Stiker',
  'Kartu nama',
  'Laminating',
  'Jilid',
  'Desain grafis',
  'Lainnya',
];

export const PRODUCT_CATEGORIES = [
  'Kertas & ATK',
  'Tinta & Toner',
  'Sparepart',
  'Bahan Cetak',
  'Aksesoris Komputer',
  'Produk Foto',
  'Jasa',
  'Lainnya',
];

export const SERVICE_STATUSES = [
  'Barang diterima',
  'Menunggu pemeriksaan',
  'Sedang diperiksa',
  'Menunggu persetujuan pelanggan',
  'Menunggu sparepart',
  'Dalam proses perbaikan',
  'Pengujian',
  'Selesai',
  'Siap diambil',
  'Sudah diserahkan',
] as const;

export const DEVICE_TYPES = ['Laptop', 'Komputer', 'Printer', 'Monitor', 'Elektronik', 'Lainnya'];

export const PHOTO_SESSION_TYPES = [
  'Foto formal',
  'Foto ijazah',
  'Foto keluarga',
  'Foto wisuda',
  'Foto produk',
  'Foto pernikahan',
  'Foto acara',
  'Video dokumentasi',
  'Studio foto',
  'Lainnya',
];

export const PHOTO_PACKAGES = [
  { name: 'Pas Foto & Ijazah Kilat', type: 'Foto ijazah', price: 45000, duration: 20 },
  { name: 'Portrait Studio Personal', type: 'Studio foto', price: 175000, duration: 45 },
  { name: 'Wisuda / Keluarga Standar', type: 'Foto wisuda', price: 350000, duration: 60 },
  { name: 'Katalog Produk UMKM (15 foto)', type: 'Foto produk', price: 500000, duration: 90 },
  { name: 'Dokumentasi Acara Half-Day', type: 'Foto acara', price: 1200000, duration: 240 },
];

export const PHOTO_STATUS_LABELS: Record<PhotoBooking['status'], string> = {
  booked: 'Terjadwal',
  confirmed: 'Dikonfirmasi',
  shooting: 'Pemotretan',
  editing: 'Proses Editing',
  ready: 'Siap Dikirim',
  delivered: 'Sudah Diserahkan',
  cancelled: 'Dibatalkan',
};

export const INCOME_CATEGORIES = [
  'Penjualan barang',
  'Jasa percetakan',
  'Jasa servis',
  'Jasa fotografi',
  'Booking foto',
  'Uang muka (DP)',
  'Pelunasan',
  'Lainnya',
];

export const EXPENSE_CATEGORIES = [
  'Pembelian bahan percetakan',
  'Pembelian barang dagangan',
  'Pembelian sparepart',
  'Gaji karyawan',
  'Listrik',
  'Internet',
  'Sewa tempat',
  'Transportasi',
  'Perawatan mesin',
  'Biaya operasional',
  'Lainnya',
];

export const PAYMENT_METHODS = ['Tunai', 'Transfer Bank', 'QRIS', 'DP / Sebagian'];

export const DEFAULT_WA_TEMPLATES: WaTemplates = {
  orderReceived:
    'Yth. Bapak/Ibu [Nama Pelanggan],\n\nPesanan Anda dengan nomor [Nomor Pesanan] telah diterima.\n\nJenis pekerjaan: [Jenis Pesanan]\nTotal biaya: [Total]\nDP: [DP]\nSisa pembayaran: [Sisa]\nEstimasi selesai: [Tanggal]\n\nTerima kasih telah menggunakan layanan kami.',
  orderDone:
    'Yth. Bapak/Ibu [Nama Pelanggan],\n\nPesanan [Nomor Pesanan] ([Jenis Pesanan]) sudah SELESAI dan siap diambil di gerai kami.\nSisa pembayaran: [Sisa].\n\nTerima kasih!',
  serviceUpdate:
    'Yth. Bapak/Ibu [Nama Pelanggan],\n\nInformasi servis nomor [Nomor Pesanan] ([Jenis Pesanan]): status saat ini *[Status]*.\nTotal estimasi: [Total] | Sisa: [Sisa].\n\nSilakan konfirmasi jika ada pertanyaan.',
  photoBooking:
    'Yth. Bapak/Ibu [Nama Pelanggan],\n\nKonfirmasi booking foto [Nomor Pesanan]:\nPaket: [Jenis Pesanan]\nJadwal: [Tanggal]\nTotal: [Total] | DP: [DP] | Sisa: [Sisa].\n\nMohon hadir 10 menit sebelum sesi dimulai.',
  paymentReminder:
    'Yth. Bapak/Ibu [Nama Pelanggan],\n\nMengingatkan sisa pembayaran untuk transaksi [Nomor Pesanan] sebesar *[Sisa]* dari total [Total].\n\nTerima kasih atas kerja samanya.',
  invoiceSent:
    'Yth. Bapak/Ibu [Nama Pelanggan],\n\nBerikut ringkasan invoice [Nomor Pesanan] untuk [Jenis Pesanan].\nTotal: [Total]\nDibayar: [DP]\nSisa: [Sisa]\n\nTerima kasih telah bertransaksi bersama kami.',
};
