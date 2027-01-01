import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  FileBarChart2,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Mail,
  Menu,
  MessageCircle,
  Moon,
  Package,
  Printer,
  Settings,
  Shield,
  ShoppingCart,
  Sun,
  Truck,
  UserCheck,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { onAuthStateChanged, sendEmailVerification, signOut, type User as FirebaseUser } from 'firebase/auth';
import { collection, doc, getDoc, limit, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { auth, db, isSuperAdminEmail } from './lib/firebase.ts';
import {
  captureQrParamsFromUrl,
  clearPendingQrParams,
  readPendingQrParams,
  type QrPayloadInfo,
} from './lib/qrAttendance.ts';
import {
  listCollection,
  listMyLeaveRequests,
  loadCompanySettings,
  seedSampleBusinessData,
  writeAuditLog,
} from './lib/db.ts';
import type {
  AttendanceRecord,
  AuditLog,
  CashAccount,
  CompanySetting,
  Customer,
  Employee,
  FaceSample,
  FinancialTx,
  LeaveRequest,
  NavKey,
  PayrollRecord,
  PhotoBooking,
  PhotoPackage,
  PrintOrder,
  Product,
  Sale,
  ServiceOrder,
  StockMovement,
  Supplier,
  UserCredential,
  UserProfile,
  WaLog,
} from './types.ts';
import { DEFAULT_WA_TEMPLATES, ROLE_LABELS } from './types.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ToastBanner } from './components/UI.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { FinancePage } from './pages/FinancePage.tsx';
import { SalesPosPage } from './pages/SalesPosPage.tsx';
import { ProductsPage } from './pages/ProductsPage.tsx';
import { PrintOrdersPage } from './pages/PrintOrdersPage.tsx';
import { ServiceOrdersPage } from './pages/ServiceOrdersPage.tsx';
import { PhotoBookingPage } from './pages/PhotoBookingPage.tsx';
import { AiAttendancePage } from './pages/AiAttendancePage.tsx';
import { EmployeesPage } from './pages/EmployeesPage.tsx';
import { CustomersPage, SuppliersPage } from './pages/CustomersSuppliersPage.tsx';
import { WhatsappPage } from './pages/WhatsappPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { SettingsPage, UsersPage } from './pages/UsersSettingsPage.tsx';

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'keuangan', label: 'Keuangan', icon: Wallet },
  { key: 'penjualan', label: 'Penjualan', icon: ShoppingCart },
  { key: 'produk', label: 'Produk & Stok', icon: Package },
  { key: 'percetakan', label: 'Percetakan', icon: Printer },
  { key: 'servis', label: 'Jasa Servis', icon: Wrench },
  { key: 'booking', label: 'Booking Foto', icon: Camera },
  { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { key: 'absensi', label: 'Absensi AI', icon: UserCheck },
  { key: 'karyawan', label: 'Karyawan', icon: Users },
  { key: 'pelanggan', label: 'Pelanggan', icon: Shield },
  { key: 'supplier', label: 'Supplier', icon: Truck },
  { key: 'laporan', label: 'Laporan', icon: FileBarChart2 },
  { key: 'pengguna', label: 'Pengguna', icon: BarChart3 },
  { key: 'pengaturan', label: 'Pengaturan', icon: Settings },
];

const INITIAL_SETTINGS: CompanySetting = {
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
  receiptFooter: 'Terima kasih telah bertransaksi bersama kami.',
  workStart: '08:00',
  workEnd: '17:00',
  lateToleranceMin: 15,
  waTemplates: DEFAULT_WA_TEMPLATES,
};

function WorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [firebaseLinked, setFirebaseLinked] = useState(false);
  const [emailVerified, setEmailVerified] = useState(true);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);
  const authTokenRef = useRef('');
  const [pendingQrLink, setPendingQrLink] = useState<QrPayloadInfo | null>(
    () => captureQrParamsFromUrl() || readPendingQrParams()
  );
  const [activeTab, setActiveTab] = useState<NavKey>(() =>
    captureQrParamsFromUrl() || readPendingQrParams() ? 'absensi' : 'dashboard'
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem('kt_theme') === 'dark');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  // Domain states
  const [settings, setSettings] = useState<CompanySetting>(INITIAL_SETTINGS);
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [transactions, setTransactions] = useState<FinancialTx[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [printOrders, setPrintOrders] = useState<PrintOrder[]>([]);
  const [serviceOrders, setServiceOrders] = useState<ServiceOrder[]>([]);
  const [photoBookings, setPhotoBookings] = useState<PhotoBooking[]>([]);
  const [photoPackages, setPhotoPackages] = useState<PhotoPackage[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [faceSamples, setFaceSamples] = useState<FaceSample[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);
  const [waLogs, setWaLogs] = useState<WaLog[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [credentials, setCredentials] = useState<UserCredential[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('kt_theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    if (profile && pendingQrLink) {
      setActiveTab('absensi');
    }
  }, [profile, pendingQrLink]);

  // Real-time Firestore listeners so phones, cashiers, and admin stay synced automatically
  useEffect(() => {
    if (!profile || !auth.currentUser || !emailVerified) return;
    const isAdmin = profile.role === 'super_admin' || profile.role === 'admin';
    const unsubs: Array<() => void> = [];

    const watch = <T,>(colName: string, maxRows: number, setter: (rows: T[]) => void) => {
      try {
        const q = query(collection(db, colName), limit(maxRows));
        unsubs.push(
          onSnapshot(
            q,
            (snap) => setter(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T)),
            () => undefined
          )
        );
      } catch {
        // ignore listener setup error
      }
    };

    watch<CashAccount>('cashAccounts', 50, setAccounts);
    watch<FinancialTx>('transactions', 200, setTransactions);
    watch<Product>('products', 200, setProducts);
    watch<Sale>('sales', 150, setSales);
    watch<PrintOrder>('printOrders', 150, setPrintOrders);
    watch<ServiceOrder>('serviceOrders', 150, setServiceOrders);
    watch<PhotoBooking>('photoBookings', 150, setPhotoBookings);
    watch<Employee>('employees', 100, setEmployees);
    watch<AttendanceRecord>('attendance', 300, setAttendance);

    try {
      const leaveQ = isAdmin
        ? query(collection(db, 'leaveRequests'), limit(100))
        : query(collection(db, 'leaveRequests'), where('userUid', '==', profile.uid), limit(50));
      unsubs.push(
        onSnapshot(
          leaveQ,
          (snap) => setLeaves(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as LeaveRequest)),
          () => undefined
        )
      );
    } catch {
      // ignore
    }

    if (isAdmin) {
      watch<FaceSample>('faceSamples', 100, setFaceSamples);
      watch<PayrollRecord>('payroll', 120, setPayrolls);
    }

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [profile, emailVerified]);

  const getAuthHeader = useCallback(async (): Promise<Record<string, string>> => {
    if (authTokenRef.current) {
      return { Authorization: `Bearer ${authTokenRef.current}` };
    }
    if (auth.currentUser) {
      try {
        const idToken = await auth.currentUser.getIdToken();
        return { Authorization: `Bearer ${idToken}` };
      } catch {
        return {};
      }
    }
    return {};
  }, []);

  const syncCredentialsToServer = useCallback(
    async (list: UserCredential[]) => {
      if (list.length === 0) return;
      const headers = await getAuthHeader();
      if (!headers.Authorization) return;
      await fetch('/api/auth/sync-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          credentials: list.map((c) => ({
            userId: c.userId,
            username: c.username,
            passwordHash: c.passwordHash,
            displayName: c.displayName,
            email: c.email || '',
            phone: c.phone || '',
            position: c.position || '',
            role: c.role,
            active: c.active,
          })),
        }),
      }).catch(() => undefined);
    },
    [getAuthHeader]
  );

  const loadAll = useCallback(
    async (u: UserProfile) => {
      if (!auth.currentUser) return;
      setLoadingData(true);
      const isAdmin = u.role === 'super_admin' || u.role === 'admin';
      try {
      const [
        cfg,
        acc,
        tx,
        prod,
        mv,
        cust,
        sup,
        sl,
        pr,
        srv,
        bk,
        pkg,
        emp,
        att,
        lv,
        wa,
      ] = await Promise.all([
        loadCompanySettings().catch(() => INITIAL_SETTINGS),
        listCollection<CashAccount>('cashAccounts', 50).catch(() => []),
        listCollection<FinancialTx>('transactions', 200).catch(() => []),
        listCollection<Product>('products', 200).catch(() => []),
        listCollection<StockMovement>('stockMovements', 120).catch(() => []),
        listCollection<Customer>('customers', 150).catch(() => []),
        listCollection<Supplier>('suppliers', 100).catch(() => []),
        listCollection<Sale>('sales', 150).catch(() => []),
        listCollection<PrintOrder>('printOrders', 150).catch(() => []),
        listCollection<ServiceOrder>('serviceOrders', 150).catch(() => []),
        listCollection<PhotoBooking>('photoBookings', 150).catch(() => []),
        listCollection<PhotoPackage>('photoPackages', 100).catch(() => []),
        listCollection<Employee>('employees', 100).catch(() => []),
        listCollection<AttendanceRecord>('attendance', 300).catch(() => []),
        isAdmin ? listCollection<LeaveRequest>('leaveRequests', 100).catch(() => []) : listMyLeaveRequests(u.uid).catch(() => []),
        listCollection<WaLog>('waLogs', 100).catch(() => []),
      ]);

      setSettings(cfg);
      setAccounts(acc);
      setTransactions(tx);
      setProducts(prod);
      setMovements(mv);
      setCustomers(cust);
      setSuppliers(sup);
      setSales(sl);
      setPrintOrders(pr);
      setServiceOrders(srv);
      setPhotoBookings(bk);
      setPhotoPackages(pkg);
      setEmployees(emp);
      setAttendance(att);
      setLeaves(lv);
      setWaLogs(wa);

        if (isAdmin) {
          const [uList, credList, fList, payList, audList] = await Promise.all([
            listCollection<UserProfile>('users', 100).catch(() => []),
            listCollection<UserCredential>('userCredentials', 100).catch(() => []),
            listCollection<FaceSample>('faceSamples', 100).catch(() => []),
            listCollection<PayrollRecord>('payroll', 120).catch(() => []),
            listCollection<AuditLog>('auditLogs', 150).catch(() => []),
          ]);
          setUsers(uList);
          setCredentials(credList);
          setFaceSamples(fList);
          setPayrolls(payList);
          setAuditLogs(audList);
          void syncCredentialsToServer(credList);
        }
      } finally {
        setLoadingData(false);
      }
    },
    [syncCredentialsToServer]
  );

  const syncFirebaseUser = useCallback(
    async (fbUser: FirebaseUser) => {
      setFirebaseLinked(true);
      setEmailVerified(Boolean(fbUser.emailVerified));

      // Always reflect identity directly from Firebase Auth
      const baseProfile: UserProfile = {
        id: fbUser.uid,
        uid: fbUser.uid,
        email: fbUser.email || '',
        displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Pengguna',
        photoUrl: fbUser.photoURL || '/src/assets/images/avatar_owner_default_1798735259755.jpg',
        phone: fbUser.phoneNumber || '',
        position: 'Staf',
        role: 'viewer',
        active: true,
      };

      const isBootstrap = isSuperAdminEmail(fbUser.email);
      const isRootEmailPass = fbUser.email?.trim().toLowerCase() === 'admin@admin.com';

      if (!fbUser.emailVerified && !isRootEmailPass) {
        // Keep user signed in with Firebase Auth info while awaiting email verification
        setProfile(baseProfile);
        setAuthReady(true);
        return;
      }

      if (isRootEmailPass) {
        setEmailVerified(true);
      }

      try {
        const userRef = doc(db, 'users', fbUser.uid);
        const snap = await getDoc(userRef);

        let fbProfile: UserProfile;
        if (snap.exists()) {
          const data = snap.data() as Omit<UserProfile, 'id'>;
          const shouldPromote = isBootstrap && (data.role !== 'super_admin' || data.active !== true);
          if (shouldPromote) {
            await updateDoc(userRef, {
              role: 'super_admin',
              active: true,
              position: data.position || 'Super Admin',
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
          }
          fbProfile = {
            id: snap.id,
            ...data,
            role: shouldPromote ? 'super_admin' : data.role,
            active: shouldPromote ? true : data.active,
            position: shouldPromote ? data.position || 'Super Admin' : data.position,
            email: fbUser.email || data.email || '',
            displayName: data.displayName || baseProfile.displayName,
            photoUrl: data.photoUrl || baseProfile.photoUrl,
          };
        } else {
          fbProfile = {
            ...baseProfile,
            position: isBootstrap ? 'Pemilik Usaha' : 'Staf',
            role: isBootstrap ? 'super_admin' : 'viewer',
          };
          await setDoc(userRef, {
            uid: fbProfile.uid,
            email: fbProfile.email,
            displayName: fbProfile.displayName,
            photoUrl: fbProfile.photoUrl,
            phone: fbProfile.phone || '',
            position: fbProfile.position,
            role: fbProfile.role,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await writeAuditLog(fbProfile, 'LOGIN_FIRST', 'auth', 'Pendaftaran akun pertama kali via Firebase Auth', fbProfile.uid);
        }

        setProfile(fbProfile);
        setAuthReady(true);
        await loadAll(fbProfile);
      } catch (err) {
        console.error('Auth sync error:', err);
        setProfile(baseProfile);
        setAuthReady(true);
      }
    },
    [loadAll]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setFirebaseLinked(false);
        setEmailVerified(true);
        setProfile(null);
        setAuthReady(true);
        return;
      }
      await syncFirebaseUser(fbUser);
    });
    return unsub;
  }, [syncFirebaseUser]);

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setResendingVerify(true);
    try {
      await sendEmailVerification(auth.currentUser);
      notify('success', 'Email verifikasi telah dikirim ulang. Silakan cek kotak masuk atau folder spam.');
    } catch {
      notify('error', 'Gagal mengirim ulang email verifikasi. Tunggu beberapa saat lalu coba lagi.');
    } finally {
      setResendingVerify(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!auth.currentUser) return;
    setCheckingVerify(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      if (auth.currentUser.emailVerified) {
        notify('success', 'Email berhasil diverifikasi. Memuat data usaha...');
        await syncFirebaseUser(auth.currentUser);
      } else {
        notify('error', 'Email masih belum diverifikasi. Klik tautan pada email Anda terlebih dahulu.');
      }
    } catch {
      notify('error', 'Gagal memeriksa status verifikasi.');
    } finally {
      setCheckingVerify(false);
    }
  };

  const handleLogout = async () => {
    if (profile && auth.currentUser && emailVerified) {
      await writeAuditLog(profile, 'LOGOUT', 'auth', 'Keluar dari sistem', profile.uid).catch(() => undefined);
    }
    authTokenRef.current = '';
    setAccounts([]);
    setTransactions([]);
    setProducts([]);
    setMovements([]);
    setCustomers([]);
    setSuppliers([]);
    setSales([]);
    setPrintOrders([]);
    setServiceOrders([]);
    setPhotoBookings([]);
    setPhotoPackages([]);
    setEmployees([]);
    setFaceSamples([]);
    setAttendance([]);
    setLeaves([]);
    setPayrolls([]);
    setWaLogs([]);
    setUsers([]);
    setCredentials([]);
    setAuditLogs([]);
    if (auth.currentUser) {
      await signOut(auth);
    }
    setProfile(null);
  };

  const handleSeedDemo = async () => {
    if (!profile || !auth.currentUser || !emailVerified) {
      notify('error', 'Verifikasi email terlebih dahulu untuk menyimpan data contoh.');
      return;
    }
    try {
      await seedSampleBusinessData(profile);
      await loadAll(profile);
      notify('success', 'Data contoh usaha berhasil dimuat ke database.');
    } catch {
      notify('error', 'Gagal memuat data contoh.');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Memuat sesi Firebase Auth...
      </div>
    );
  }

  if (!profile) {
    return <LoginPage />;
  }

  const refresh = () => loadAll(profile);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 no-print ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <span className="font-display font-bold text-base tracking-tight truncate">
              {settings.businessName || 'KaryaTerpadu'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1 text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveTab(item.key);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 mb-3">
            <img
              src={profile.photoUrl || '/src/assets/images/avatar_owner_default_1798735259755.jpg'}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">{profile.displayName}</p>
              <p className="text-[11px] text-slate-500 truncate">{ROLE_LABELS[profile.role]}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {dark ? 'Terang' : 'Gelap'}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Buka menu"
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-xs text-slate-500 whitespace-nowrap truncate">
              {settings.businessName} /{' '}
              <span className="text-slate-900 dark:text-slate-100 font-medium">
                {NAV_ITEMS.find((n) => n.key === activeTab)?.label}
              </span>
            </span>
          </div>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline">
            {new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {!emailVerified && (
            <div className="mb-5 p-3.5 rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <Mail className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" />
                <span>
                  Akun Firebase Auth <strong>{profile.email}</strong> belum terverifikasi.
                  Verifikasi email Anda agar akses baca/tulis database cloud diaktifkan.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleResendVerification()}
                  disabled={resendingVerify}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-100 border border-amber-300 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {resendingVerify ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Kirim Ulang Email
                </button>
                <button
                  type="button"
                  onClick={() => void handleCheckVerification()}
                  disabled={checkingVerify}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {checkingVerify ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Sudah Verifikasi
                </button>
              </div>
            </div>
          )}
          {activeTab === 'dashboard' && (
            <DashboardPage
              user={profile}
              settings={settings}
              accounts={accounts}
              transactions={transactions}
              sales={sales}
              printOrders={printOrders}
              serviceOrders={serviceOrders}
              photoBookings={photoBookings}
              customers={customers}
              suppliers={suppliers}
              employees={employees}
              attendance={attendance}
              loading={loadingData}
              onRefresh={refresh}
              onSeedDemo={handleSeedDemo}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'keuangan' && (
            <FinancePage user={profile} settings={settings} accounts={accounts} transactions={transactions} onReload={refresh} notify={notify} />
          )}
          {activeTab === 'penjualan' && (
            <SalesPosPage
              user={profile}
              settings={settings}
              products={products}
              customers={customers}
              accounts={accounts}
              sales={sales}
              onReload={refresh}
              notify={notify}
            />
          )}
          {activeTab === 'produk' && (
            <ProductsPage user={profile} products={products} suppliers={suppliers} movements={movements} onReload={refresh} notify={notify} />
          )}
          {activeTab === 'percetakan' && (
            <PrintOrdersPage
              user={profile}
              settings={settings}
              orders={printOrders}
              customers={customers}
              accounts={accounts}
              onReload={refresh}
              notify={notify}
            />
          )}
          {activeTab === 'servis' && (
            <ServiceOrdersPage
              user={profile}
              settings={settings}
              orders={serviceOrders}
              customers={customers}
              accounts={accounts}
              onReload={refresh}
              notify={notify}
            />
          )}
          {activeTab === 'booking' && (
            <PhotoBookingPage
              user={profile}
              settings={settings}
              bookings={photoBookings}
              photoPackages={photoPackages}
              customers={customers}
              accounts={accounts}
              onReload={refresh}
              notify={notify}
            />
          )}
          {activeTab === 'whatsapp' && (
            <WhatsappPage user={profile} settings={settings} customers={customers} waLogs={waLogs} onReload={refresh} notify={notify} />
          )}
          {activeTab === 'absensi' && (
            <AiAttendancePage
              user={profile}
              settings={settings}
              employees={employees}
              faceSamples={faceSamples}
              attendance={attendance}
              leaves={leaves}
              initialQrLink={pendingQrLink}
              onClearInitialQrLink={() => {
                clearPendingQrParams();
                setPendingQrLink(null);
              }}
              onReload={refresh}
              notify={notify}
            />
          )}
          {activeTab === 'karyawan' && (
            <EmployeesPage
              user={profile}
              settings={settings}
              employees={employees}
              faceSamples={faceSamples}
              attendance={attendance}
              payrolls={payrolls}
              accounts={accounts}
              onReload={refresh}
              notify={notify}
            />
          )}
          {activeTab === 'pelanggan' && (
            <CustomersPage user={profile} customers={customers} onReload={refresh} notify={notify} />
          )}
          {activeTab === 'supplier' && (
            <SuppliersPage user={profile} suppliers={suppliers} onReload={refresh} notify={notify} />
          )}
          {activeTab === 'laporan' && (
            <ReportsPage
              transactions={transactions}
              sales={sales}
              printOrders={printOrders}
              serviceOrders={serviceOrders}
              photoBookings={photoBookings}
              products={products}
              customers={customers}
              suppliers={suppliers}
              employees={employees}
              attendance={attendance}
              payrolls={payrolls}
            />
          )}
          {activeTab === 'pengguna' && (
            <UsersPage
              currentUser={profile}
              users={users}
              credentials={credentials}
              getAuthHeader={getAuthHeader}
              firebaseLinked={firebaseLinked}
              onReload={refresh}
              notify={notify}
            />
          )}
          {activeTab === 'pengaturan' && (
            <SettingsPage user={profile} settings={settings} auditLogs={auditLogs} onReload={refresh} notify={notify} />
          )}
        </main>
      </div>

      <ToastBanner toast={toast} onClear={() => setToast(null)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
