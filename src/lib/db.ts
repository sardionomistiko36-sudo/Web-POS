import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  AttendanceRecord,
  Attachment,
  AuditLog,
  CashAccount,
  CompanySetting,
  Customer,
  Employee,
  FaceSample,
  FinancialTx,
  LeaveRequest,
  PayrollRecord,
  PhotoBooking,
  PrintOrder,
  Product,
  Sale,
  ServiceOrder,
  StockMovement,
  Supplier,
  UserProfile,
  WaLog,
} from '../types.ts';
import { DEFAULT_WA_TEMPLATES } from '../types.ts';
import { genDocNo, safeId, todayISO } from './utils.ts';

export async function listCollection<T>(colName: string, maxRows = 120): Promise<T[]> {
  try {
    const q = query(collection(db, colName), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
}

export async function getById<T>(colName: string, id: string): Promise<T | null> {
  try {
    const snap = await getDoc(doc(db, colName, id));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as T;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${colName}/${id}`);
  }
}

export async function createRecord(
  colName: string,
  id: string,
  data: Record<string, unknown>,
  withUpdatedAt = true
): Promise<string> {
  try {
    const payload: Record<string, unknown> = {
      ...data,
      createdAt: serverTimestamp(),
    };
    if (withUpdatedAt) payload.updatedAt = serverTimestamp();
    await setDoc(doc(db, colName, id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${colName}/${id}`);
  }
}

export async function updateRecord(
  colName: string,
  id: string,
  data: Record<string, unknown>
): Promise<void> {
  try {
    await updateDoc(doc(db, colName, id), {
      ...data,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${colName}/${id}`);
  }
}

export async function removeRecord(colName: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, colName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${colName}/${id}`);
  }
}

export async function writeAuditLog(
  user: UserProfile,
  action: string,
  module: string,
  summary: string,
  targetId = ''
): Promise<void> {
  const id = safeId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      actorUid: user.uid,
      actorEmail: user.email,
      actorRole: user.role,
      action: action.slice(0, 64),
      module: module.slice(0, 48),
      targetId: targetId.slice(0, 128),
      summary: summary.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Audit log skipped:', error);
  }
}

export async function loadCompanySettings(): Promise<CompanySetting> {
  const existing = await getById<CompanySetting>('settings', 'company');
  if (existing) return existing;
  return {
    businessName: 'KaryaTerpadu',
    tagline: 'Percetakan · Penjualan · Jasa Servis · Studio Foto',
    address: 'Jl. Merdeka No. 45, Kota Nusantara',
    whatsapp: '6281234567890',
    email: 'admin@karyaterpadu.id',
    bankInfo: 'BCA 1234567890 a.n. KaryaTerpadu',
    taxPercent: 0,
    invoicePrefix: 'INV',
    printPrefix: 'CTK',
    servicePrefix: 'SRV',
    bookingPrefix: 'FTO',
    receiptFooter: 'Terima kasih telah mempercayakan kebutuhan Anda kepada kami.',
    workStart: '08:00',
    workEnd: '17:00',
    lateToleranceMin: 15,
    geofenceEnabled: false,
    officeLat: -6.2,
    officeLng: 106.8166,
    officeRadiusMeters: 150,
    waTemplates: DEFAULT_WA_TEMPLATES,
  };
}

export async function saveCompanySettings(
  data: CompanySetting,
  user: UserProfile
): Promise<void> {
  const path = 'settings/company';
  try {
    const clean = {
      businessName: data.businessName.slice(0, 120),
      tagline: (data.tagline || '').slice(0, 160),
      address: (data.address || '').slice(0, 300),
      whatsapp: (data.whatsapp || '').slice(0, 32),
      email: (data.email || '').slice(0, 160),
      bankInfo: (data.bankInfo || '').slice(0, 300),
      taxPercent: Math.max(0, Math.min(100, Number(data.taxPercent) || 0)),
      invoicePrefix: (data.invoicePrefix || 'INV').slice(0, 16),
      printPrefix: (data.printPrefix || 'CTK').slice(0, 16),
      servicePrefix: (data.servicePrefix || 'SRV').slice(0, 16),
      bookingPrefix: (data.bookingPrefix || 'FTO').slice(0, 16),
      receiptFooter: (data.receiptFooter || '').slice(0, 300),
      workStart: data.workStart || '08:00',
      workEnd: data.workEnd || '17:00',
      lateToleranceMin: Math.max(0, Math.min(180, Number(data.lateToleranceMin) || 15)),
      geofenceEnabled: Boolean(data.geofenceEnabled),
      officeLat: Number(data.officeLat) || 0,
      officeLng: Number(data.officeLng) || 0,
      officeRadiusMeters: Number(data.officeRadiusMeters) || 150,
      waTemplates: data.waTemplates || DEFAULT_WA_TEMPLATES,
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'settings', 'company'), clean);
    await writeAuditLog(user, 'UPDATE_SETTINGS', 'pengaturan', 'Memperbarui pengaturan usaha', 'company');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordCashTransaction(
  tx: Omit<FinancialTx, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  user: UserProfile
): Promise<string> {
  const id = safeId('tx');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'transactions', id), {
      ...tx,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (tx.status === 'approved') {
      if (tx.type === 'income' && tx.accountId) {
        batch.update(doc(db, 'cashAccounts', tx.accountId), {
          balance: increment(tx.amount),
          updatedAt: serverTimestamp(),
        });
      } else if (tx.type === 'expense' && tx.accountId) {
        batch.update(doc(db, 'cashAccounts', tx.accountId), {
          balance: increment(-tx.amount),
          updatedAt: serverTimestamp(),
        });
      } else if (tx.type === 'transfer' && tx.accountId && tx.toAccountId) {
        batch.update(doc(db, 'cashAccounts', tx.accountId), {
          balance: increment(-tx.amount),
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'cashAccounts', tx.toAccountId), {
          balance: increment(tx.amount),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    await writeAuditLog(
      user,
      `CREATE_${tx.type.toUpperCase()}`,
      'keuangan',
      `${tx.txNumber}: ${tx.category} (${tx.amount})`,
      id
    );
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transactions/${id}`);
  }
}

export async function completePosSale(
  saleData: Omit<Sale, 'id' | 'cashierUid' | 'cashierName' | 'createdAt' | 'updatedAt'>,
  user: UserProfile,
  products: Product[]
): Promise<string> {
  const saleId = safeId('sale');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'sales', saleId), {
      ...saleData,
      cashierUid: user.uid,
      cashierName: user.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const item of saleData.items) {
      const prod = products.find((p) => p.id === item.productId);
      if (prod) {
        const nextStock = Math.max(0, prod.stock - item.qty);
        batch.update(doc(db, 'products', prod.id), {
          stock: nextStock,
          updatedAt: serverTimestamp(),
        });
        const mvId = safeId('mv');
        batch.set(doc(db, 'stockMovements', mvId), {
          productId: prod.id,
          productName: prod.name,
          type: 'out',
          qty: item.qty,
          stockAfter: nextStock,
          refNumber: saleData.invoiceNo,
          note: `Penjualan POS ${saleData.invoiceNo}`,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
        });
      }
    }

    if (saleData.paidAmount > 0 && saleData.accountId) {
      const txId = safeId('tx');
      batch.set(doc(db, 'transactions', txId), {
        txNumber: genDocNo('IN'),
        type: 'income',
        category: 'Penjualan barang',
        unit: 'penjualan',
        amount: saleData.paidAmount,
        accountId: saleData.accountId,
        paymentMethod: saleData.paymentMethod,
        partyName: saleData.customerName,
        description: `Pembayaran POS ${saleData.invoiceNo}`,
        refNumber: saleData.invoiceNo,
        status: 'approved',
        createdBy: user.uid,
        approvedBy: user.uid,
        txDate: saleData.saleDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'cashAccounts', saleData.accountId), {
        balance: increment(saleData.paidAmount),
        updatedAt: serverTimestamp(),
      });
    }

    if (saleData.customerId) {
      batch.update(doc(db, 'customers', saleData.customerId), {
        totalSpent: increment(saleData.total),
        receivable: increment(saleData.remaining),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    await writeAuditLog(
      user,
      'CREATE_SALE',
      'penjualan',
      `Transaksi ${saleData.invoiceNo} sebesar ${saleData.total}`,
      saleId
    );
    return saleId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sales/${saleId}`);
  }
}

export async function listMyLeaveRequests(uid: string): Promise<LeaveRequest[]> {
  try {
    const q = query(collection(db, 'leaveRequests'), where('userUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as LeaveRequest);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'leaveRequests');
  }
}

export async function saveAttachment(
  module: string,
  refId: string,
  label: string,
  mimeType: string,
  dataUrl: string,
  user: UserProfile
): Promise<string> {
  const id = safeId('att');
  await createRecord(
    'attachments',
    id,
    {
      module,
      refId,
      label: label.slice(0, 120),
      mimeType: mimeType.slice(0, 64),
      dataUrl: dataUrl.slice(0, 239000),
      uploadedBy: user.uid,
    },
    false
  );
  return id;
}

export async function loadAttachmentsByRef(refId: string): Promise<Attachment[]> {
  try {
    const q = query(collection(db, 'attachments'), where('refId', '==', refId), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Attachment);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'attachments');
  }
}

export async function seedSampleBusinessData(user: UserProfile): Promise<void> {
  const today = todayISO();
  const batch = writeBatch(db);

  // Cash Accounts
  const accCash = 'acc_kas_utama';
  const accPetty = 'acc_kas_kecil';
  const accBank = 'acc_bca_usaha';
  batch.set(doc(db, 'cashAccounts', accCash), {
    name: 'Kas Utama Toko',
    type: 'cash',
    accountNumber: '',
    balance: 4850000,
    active: true,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'cashAccounts', accPetty), {
    name: 'Kas Kecil Operasional',
    type: 'petty_cash',
    accountNumber: '',
    balance: 950000,
    active: true,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'cashAccounts', accBank), {
    name: 'Bank BCA Usaha',
    type: 'bank',
    accountNumber: '8820-4510-221',
    balance: 18420000,
    active: true,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Customers & Suppliers
  batch.set(doc(db, 'customers', 'cust_demo_1'), {
    name: 'Budi Santoso',
    phone: '081234567801',
    address: 'Jl. Diponegoro No. 12',
    totalSpent: 1450000,
    receivable: 250000,
    waConsent: true,
    notes: 'Pelanggan percetakan rutin',
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'customers', 'cust_demo_2'), {
    name: 'Siti Rahma',
    phone: '081234567802',
    address: 'Perum Asri Blok B4',
    totalSpent: 875000,
    receivable: 0,
    waConsent: true,
    notes: 'Klien studio foto wisuda',
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'suppliers', 'sup_demo_1'), {
    name: 'CV Kertas Nusantara',
    phone: '081198765432',
    address: 'Kawasan Niaga Blok C2',
    totalPurchased: 6200000,
    payable: 1200000,
    notes: 'Supplier kertas A4/F4 & tinta CMYK',
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Products
  batch.set(doc(db, 'products', 'prod_demo_1'), {
    sku: 'KRT-A4-80',
    barcode: '8991001001',
    name: 'Kertas HVS A4 80gsm (Rim)',
    category: 'Kertas & ATK',
    unit: 'rim',
    costPrice: 44000,
    sellPrice: 56000,
    stock: 38,
    minStock: 10,
    supplierId: 'sup_demo_1',
    imageUrl: '/src/assets/images/product_print_supplies_1798735259707.jpg',
    active: true,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'products', 'prod_demo_2'), {
    sku: 'TNT-CMYK-01',
    barcode: '8991001002',
    name: 'Tinta Refill CMYK 100ml',
    category: 'Tinta & Toner',
    unit: 'botol',
    costPrice: 28000,
    sellPrice: 45000,
    stock: 22,
    minStock: 6,
    supplierId: 'sup_demo_1',
    imageUrl: '/src/assets/images/product_print_supplies_1798735259707.jpg',
    active: true,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'products', 'prod_demo_3'), {
    sku: 'SPR-SSD-256',
    barcode: '8991001003',
    name: 'SSD SATA 256GB V-GeN',
    category: 'Sparepart',
    unit: 'pcs',
    costPrice: 285000,
    sellPrice: 375000,
    stock: 4,
    minStock: 5,
    supplierId: 'sup_demo_1',
    imageUrl: '',
    active: true,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Transactions
  batch.set(doc(db, 'transactions', 'tx_demo_1'), {
    txNumber: 'IN-DEMO-001',
    type: 'income',
    category: 'Jasa percetakan',
    unit: 'percetakan',
    amount: 750000,
    accountId: accBank,
    paymentMethod: 'Transfer Bank',
    partyName: 'Budi Santoso',
    description: 'DP Spanduk & Brosur Event Kantor',
    refNumber: 'CTK-DEMO-01',
    status: 'approved',
    createdBy: user.uid,
    approvedBy: user.uid,
    txDate: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'transactions', 'tx_demo_2'), {
    txNumber: 'IN-DEMO-002',
    type: 'income',
    category: 'Jasa servis',
    unit: 'servis',
    amount: 425000,
    accountId: accCash,
    paymentMethod: 'Tunai',
    partyName: 'Andi Pratama',
    description: 'Servis laptop ganti keyboard & pasta',
    refNumber: 'SRV-DEMO-01',
    status: 'approved',
    createdBy: user.uid,
    approvedBy: user.uid,
    txDate: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'transactions', 'tx_demo_3'), {
    txNumber: 'IN-DEMO-003',
    type: 'income',
    category: 'Booking foto',
    unit: 'fotografi',
    amount: 350000,
    accountId: accBank,
    paymentMethod: 'QRIS',
    partyName: 'Siti Rahma',
    description: 'Pelunasan paket wisuda studio',
    refNumber: 'FTO-DEMO-01',
    status: 'approved',
    createdBy: user.uid,
    approvedBy: user.uid,
    txDate: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'transactions', 'tx_demo_4'), {
    txNumber: 'EX-DEMO-001',
    type: 'expense',
    category: 'Pembelian bahan percetakan',
    unit: 'operasional',
    amount: 320000,
    accountId: accPetty,
    paymentMethod: 'Tunai',
    partyName: 'CV Kertas Nusantara',
    description: 'Beli roll flexi & kertas glossy',
    refNumber: '',
    status: 'approved',
    createdBy: user.uid,
    approvedBy: user.uid,
    txDate: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Print, Service, Photo, Employee
  batch.set(doc(db, 'printOrders', 'ctk_demo_1'), {
    orderNo: 'CTK-DEMO-01',
    customerId: 'cust_demo_1',
    customerName: 'Budi Santoso',
    customerPhone: '081234567801',
    serviceType: 'Spanduk',
    size: '3 x 1 meter',
    qty: 5,
    unitPrice: 200000,
    total: 1000000,
    dp: 750000,
    remaining: 250000,
    deadline: today,
    status: 'Dalam proses produksi',
    notes: 'Finishing mata ayam 4 sudut',
    statusHistory: [{ status: 'Pesanan masuk', at: today, note: 'Order diterima', by: user.displayName }],
    orderDate: today,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'serviceOrders', 'srv_demo_1'), {
    serviceNo: 'SRV-DEMO-01',
    customerName: 'Andi Pratama',
    customerPhone: '081234567803',
    deviceType: 'Laptop',
    brand: 'Lenovo',
    model: 'ThinkPad X1 Carbon',
    serialNo: 'PF-2891A',
    complaint: 'Tidak bisa charging & kipas berbunyi keras',
    condition: 'Body mulus, layar normal',
    accessories: 'Charger original',
    technicianName: 'Raka Mahendra',
    diagnosis: 'Thermal paste kering & port USB-C kotor',
    damage: 'Overheating ringan',
    partsList: [{ name: 'Thermal Paste MX-4', qty: 1, cost: 75000 }],
    partsCost: 75000,
    laborCost: 150000,
    totalCost: 225000,
    dp: 50000,
    remaining: 175000,
    estimateDone: today,
    status: 'Sedang diperiksa',
    statusHistory: [{ status: 'Barang diterima', at: today, note: 'Dicek awal di konter', by: user.displayName }],
    receivedDate: today,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'photoBookings', 'fto_demo_1'), {
    bookingNo: 'FTO-DEMO-01',
    customerId: 'cust_demo_2',
    customerName: 'Siti Rahma',
    customerPhone: '081234567802',
    sessionType: 'Foto wisuda',
    packageName: 'Wisuda / Keluarga Standar',
    shootDate: today,
    shootTime: '10:00',
    durationMin: 60,
    studio: 'Studio A (Backdrop Abu)',
    location: 'Studio KaryaTerpadu',
    peopleCount: 4,
    price: 350000,
    dp: 350000,
    remaining: 0,
    photographerName: 'Dina Lestari',
    status: 'confirmed',
    editingStatus: 'Menunggu sesi',
    galleryLink: '',
    notes: 'Bawa toga & buket bunga',
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'employees', 'emp_demo_1'), {
    employeeNo: 'EMP-001',
    name: 'Raka Mahendra',
    phone: '081299001122',
    address: 'Jl. Kartini No. 9',
    position: 'Teknisi Senior',
    department: 'Servis',
    joinDate: '2024-03-01',
    status: 'aktif',
    baseSalary: 3800000,
    allowance: 500000,
    deduction: 0,
    bonus: 250000,
    overtimePay: 150000,
    faceRegistered: false,
    faceConsent: false,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'employees', 'emp_demo_2'), {
    employeeNo: 'EMP-002',
    name: 'Dina Lestari',
    phone: '081299001133',
    address: 'Jl. Ahmad Yani No. 21',
    position: 'Fotografer & Editor',
    department: 'Fotografi',
    joinDate: '2024-06-15',
    status: 'aktif',
    baseSalary: 3600000,
    allowance: 450000,
    deduction: 0,
    bonus: 200000,
    overtimePay: 100000,
    faceRegistered: false,
    faceConsent: false,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  await writeAuditLog(user, 'SEED_DEMO', 'pengaturan', 'Memuat data contoh operasional awal', 'demo');
}

export type {
  AttendanceRecord,
  AuditLog,
  CashAccount,
  Customer,
  Employee,
  FaceSample,
  FinancialTx,
  LeaveRequest,
  PayrollRecord,
  PhotoBooking,
  PrintOrder,
  Product,
  Sale,
  ServiceOrder,
  StockMovement,
  Supplier,
  WaLog,
};
