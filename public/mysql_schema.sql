-- KaryaTerpadu - Skema Database MySQL 8.x Referensi Lengkap
-- Mencakup seluruh 37+ tabel untuk Percetakan, POS Penjualan, Jasa Servis,
-- Booking Foto, Keuangan, Absensi AI Wajah, Karyawan, WhatsApp, dan Audit Log.

CREATE DATABASE IF NOT EXISTS karyaterpadu CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE karyaterpadu;

CREATE TABLE roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(64) NOT NULL,
  description VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE permissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role_id INT NOT NULL,
  module VARCHAR(48) NOT NULL,
  can_view TINYINT(1) DEFAULT 0,
  can_create TINYINT(1) DEFAULT 0,
  can_edit TINYINT(1) DEFAULT 0,
  can_delete TINYINT(1) DEFAULT 0,
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
);

CREATE TABLE users (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  role_id INT NOT NULL,
  username VARCHAR(64) NOT NULL UNIQUE,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  phone VARCHAR(32),
  position VARCHAR(80),
  photo_url VARCHAR(500),
  active TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE employees (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NULL,
  employee_no VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  id_number VARCHAR(40),
  phone VARCHAR(32) NOT NULL,
  address TEXT,
  position VARCHAR(80) NOT NULL,
  department VARCHAR(64) NOT NULL,
  join_date DATE,
  status ENUM('aktif','cuti','nonaktif') DEFAULT 'aktif',
  base_salary DECIMAL(14,2) DEFAULT 0,
  allowance DECIMAL(14,2) DEFAULT 0,
  deduction DECIMAL(14,2) DEFAULT 0,
  bonus DECIMAL(14,2) DEFAULT 0,
  overtime_pay DECIMAL(14,2) DEFAULT 0,
  face_consent TINYINT(1) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE employee_faces (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  employee_id BIGINT NOT NULL,
  sample_index TINYINT NOT NULL,
  encrypted_embedding LONGTEXT NOT NULL,
  photo_path VARCHAR(255),
  consent_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
);

CREATE TABLE shifts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(64) NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  break_minutes INT DEFAULT 60,
  late_tolerance_min INT DEFAULT 15
);

CREATE TABLE attendance_settings (
  id INT PRIMARY KEY DEFAULT 1,
  default_shift_id INT,
  work_days VARCHAR(40) DEFAULT '1,2,3,4,5,6',
  geofence_enabled TINYINT(1) DEFAULT 0,
  office_lat DECIMAL(10,7),
  office_lng DECIMAL(10,7),
  office_radius_meters INT DEFAULT 100,
  overtime_rate_per_hour DECIMAL(12,2) DEFAULT 25000,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (default_shift_id) REFERENCES shifts(id)
);

CREATE TABLE attendance (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  employee_id BIGINT NOT NULL,
  work_date DATE NOT NULL,
  clock_type ENUM('in','out') NOT NULL,
  clock_time TIME NOT NULL,
  method ENUM('ai_face','manual') NOT NULL,
  status ENUM('present','late','manual_pending','approved','rejected') NOT NULL,
  ai_confidence DECIMAL(5,2),
  liveness_ok TINYINT(1),
  gps_lat DECIMAL(10,7),
  gps_lng DECIMAL(10,7),
  photo_path VARCHAR(255),
  notes VARCHAR(300),
  recorded_by BIGINT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_att_date (work_date, employee_id),
  FOREIGN KEY (employee_id) REFERENCES employees(id)
);

CREATE TABLE leave_requests (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  employee_id BIGINT NOT NULL,
  leave_type ENUM('izin','sakit','cuti') NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT NOT NULL,
  status ENUM('pending','approved','rejected') DEFAULT 'pending',
  reviewed_by BIGINT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (employee_id) REFERENCES employees(id)
);

CREATE TABLE cash_accounts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  account_type ENUM('cash','petty_cash','bank') NOT NULL,
  account_number VARCHAR(64),
  balance DECIMAL(15,2) DEFAULT 0,
  active TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE financial_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tx_type ENUM('income','expense') NOT NULL,
  name VARCHAR(80) NOT NULL
);

CREATE TABLE income_transactions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tx_number VARCHAR(48) NOT NULL UNIQUE,
  account_id INT NOT NULL,
  category_id INT,
  unit ENUM('percetakan','penjualan','servis','fotografi','operasional') NOT NULL,
  party_name VARCHAR(120) NOT NULL,
  amount DECIMAL(15,2) NOT NULL,
  payment_method VARCHAR(40) NOT NULL,
  description TEXT,
  ref_number VARCHAR(64),
  proof_path VARCHAR(255),
  tx_date DATE NOT NULL,
  status ENUM('approved','void') DEFAULT 'approved',
  created_by BIGINT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (account_id) REFERENCES cash_accounts(id)
);

CREATE TABLE expense_transactions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tx_number VARCHAR(48) NOT NULL UNIQUE,
  account_id INT NOT NULL,
  category_id INT,
  recipient_name VARCHAR(120) NOT NULL,
  amount DECIMAL(15,2) NOT NULL,
  payment_method VARCHAR(40) NOT NULL,
  description TEXT,
  receipt_path VARCHAR(255),
  tx_date DATE NOT NULL,
  status ENUM('pending','approved','void') DEFAULT 'pending',
  created_by BIGINT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (account_id) REFERENCES cash_accounts(id)
);

CREATE TABLE expense_approvals (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  expense_id BIGINT NOT NULL,
  approved_by BIGINT NOT NULL,
  decision ENUM('approved','rejected') NOT NULL,
  note VARCHAR(255),
  decided_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (expense_id) REFERENCES expense_transactions(id)
);

CREATE TABLE suppliers (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  address TEXT,
  total_purchased DECIMAL(15,2) DEFAULT 0,
  payable DECIMAL(15,2) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE customers (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  address TEXT,
  total_spent DECIMAL(15,2) DEFAULT 0,
  receivable DECIMAL(15,2) DEFAULT 0,
  wa_consent TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_cust_phone (phone)
);

CREATE TABLE product_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(64) NOT NULL UNIQUE
);

CREATE TABLE products (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  sku VARCHAR(48) NOT NULL UNIQUE,
  barcode VARCHAR(64),
  name VARCHAR(140) NOT NULL,
  category_id INT,
  supplier_id BIGINT NULL,
  unit VARCHAR(24) DEFAULT 'pcs',
  cost_price DECIMAL(14,2) DEFAULT 0,
  sell_price DECIMAL(14,2) DEFAULT 0,
  stock INT DEFAULT 0,
  min_stock INT DEFAULT 5,
  image_url VARCHAR(400),
  active TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES product_categories(id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
);

CREATE TABLE stock_movements (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  product_id BIGINT NOT NULL,
  move_type ENUM('in','out','adjust') NOT NULL,
  qty INT NOT NULL,
  stock_after INT NOT NULL,
  ref_number VARCHAR(64),
  note VARCHAR(240),
  created_by BIGINT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE sales (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  invoice_no VARCHAR(48) NOT NULL UNIQUE,
  customer_id BIGINT NULL,
  customer_name VARCHAR(120) NOT NULL,
  subtotal DECIMAL(15,2) NOT NULL,
  discount DECIMAL(15,2) DEFAULT 0,
  tax DECIMAL(15,2) DEFAULT 0,
  total DECIMAL(15,2) NOT NULL,
  paid_amount DECIMAL(15,2) NOT NULL,
  remaining DECIMAL(15,2) DEFAULT 0,
  payment_method VARCHAR(40) NOT NULL,
  payment_status ENUM('paid','partial','unpaid','void') DEFAULT 'paid',
  cashier_id BIGINT NOT NULL,
  sale_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE TABLE sale_items (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  sale_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  product_name VARCHAR(140) NOT NULL,
  qty INT NOT NULL,
  unit_price DECIMAL(14,2) NOT NULL,
  subtotal DECIMAL(15,2) NOT NULL,
  FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE print_orders (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  order_no VARCHAR(48) NOT NULL UNIQUE,
  customer_id BIGINT NULL,
  customer_name VARCHAR(120) NOT NULL,
  customer_phone VARCHAR(32),
  service_type VARCHAR(80) NOT NULL,
  print_size VARCHAR(64),
  qty INT NOT NULL,
  unit_price DECIMAL(14,2) NOT NULL,
  total DECIMAL(15,2) NOT NULL,
  dp DECIMAL(15,2) DEFAULT 0,
  remaining DECIMAL(15,2) DEFAULT 0,
  deadline DATE,
  status VARCHAR(48) NOT NULL,
  notes TEXT,
  operator_id BIGINT NULL,
  order_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE TABLE print_order_files (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  print_order_id BIGINT NOT NULL,
  stage VARCHAR(40) NOT NULL,
  file_path VARCHAR(255) NOT NULL,
  uploaded_by BIGINT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (print_order_id) REFERENCES print_orders(id) ON DELETE CASCADE
);

CREATE TABLE print_order_status (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  print_order_id BIGINT NOT NULL,
  status VARCHAR(48) NOT NULL,
  note VARCHAR(255),
  changed_by BIGINT,
  changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (print_order_id) REFERENCES print_orders(id) ON DELETE CASCADE
);

CREATE TABLE service_orders (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  service_no VARCHAR(48) NOT NULL UNIQUE,
  customer_id BIGINT NULL,
  customer_name VARCHAR(120) NOT NULL,
  customer_phone VARCHAR(32),
  device_type VARCHAR(48) NOT NULL,
  brand VARCHAR(64) NOT NULL,
  model VARCHAR(80),
  serial_no VARCHAR(80),
  complaint TEXT NOT NULL,
  device_condition VARCHAR(240),
  accessories VARCHAR(240),
  technician_id BIGINT NULL,
  parts_cost DECIMAL(14,2) DEFAULT 0,
  labor_cost DECIMAL(14,2) DEFAULT 0,
  total_cost DECIMAL(15,2) DEFAULT 0,
  dp DECIMAL(15,2) DEFAULT 0,
  remaining DECIMAL(15,2) DEFAULT 0,
  estimate_done DATE,
  status VARCHAR(48) NOT NULL,
  received_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE TABLE service_diagnostics (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  service_order_id BIGINT NOT NULL,
  diagnosis TEXT NOT NULL,
  damage VARCHAR(300),
  customer_approved TINYINT(1) DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (service_order_id) REFERENCES service_orders(id) ON DELETE CASCADE
);

CREATE TABLE service_parts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  service_order_id BIGINT NOT NULL,
  part_name VARCHAR(120) NOT NULL,
  qty INT DEFAULT 1,
  unit_cost DECIMAL(14,2) NOT NULL,
  FOREIGN KEY (service_order_id) REFERENCES service_orders(id) ON DELETE CASCADE
);

CREATE TABLE service_order_files (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  service_order_id BIGINT NOT NULL,
  stage VARCHAR(40) NOT NULL,
  file_path VARCHAR(255) NOT NULL,
  uploaded_by BIGINT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (service_order_id) REFERENCES service_orders(id) ON DELETE CASCADE
);

CREATE TABLE photo_packages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  session_type VARCHAR(64) NOT NULL,
  duration_min INT DEFAULT 60,
  price DECIMAL(14,2) NOT NULL
);

CREATE TABLE photo_bookings (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  booking_no VARCHAR(48) NOT NULL UNIQUE,
  customer_id BIGINT NULL,
  package_id INT NULL,
  customer_name VARCHAR(120) NOT NULL,
  customer_phone VARCHAR(32),
  session_type VARCHAR(64) NOT NULL,
  shoot_date DATE NOT NULL,
  shoot_time TIME NOT NULL,
  duration_min INT DEFAULT 60,
  studio VARCHAR(64) NOT NULL,
  location VARCHAR(200),
  people_count INT DEFAULT 1,
  price DECIMAL(15,2) NOT NULL,
  dp DECIMAL(15,2) DEFAULT 0,
  remaining DECIMAL(15,2) DEFAULT 0,
  photographer_id BIGINT NULL,
  status VARCHAR(32) DEFAULT 'booked',
  editing_status VARCHAR(48),
  gallery_link VARCHAR(400),
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_booking_slot (shoot_date, studio),
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE TABLE photo_sessions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  booking_id BIGINT NOT NULL,
  started_at DATETIME,
  completed_at DATETIME,
  editor_notes TEXT,
  FOREIGN KEY (booking_id) REFERENCES photo_bookings(id) ON DELETE CASCADE
);

CREATE TABLE photo_files (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  booking_id BIGINT NOT NULL,
  stage ENUM('raw','edited','delivered') DEFAULT 'raw',
  file_path VARCHAR(255) NOT NULL,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES photo_bookings(id) ON DELETE CASCADE
);

CREATE TABLE invoices (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  invoice_no VARCHAR(48) NOT NULL UNIQUE,
  module ENUM('penjualan','percetakan','servis','fotografi') NOT NULL,
  ref_id BIGINT NOT NULL,
  total_amount DECIMAL(15,2) NOT NULL,
  paid_amount DECIMAL(15,2) NOT NULL,
  status ENUM('paid','partial','unpaid','void') NOT NULL,
  issued_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE payments (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  invoice_id BIGINT NOT NULL,
  amount DECIMAL(15,2) NOT NULL,
  payment_method VARCHAR(40) NOT NULL,
  account_id INT,
  proof_path VARCHAR(255),
  paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);

CREATE TABLE whatsapp_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  customer_name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  module VARCHAR(40) NOT NULL,
  ref_number VARCHAR(64),
  template_name VARCHAR(80),
  message TEXT NOT NULL,
  status ENUM('queued','opened','sent') DEFAULT 'queued',
  sent_by BIGINT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE notifications (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NULL,
  title VARCHAR(140) NOT NULL,
  body VARCHAR(300),
  is_read TINYINT(1) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  actor_uid VARCHAR(128) NOT NULL,
  actor_email VARCHAR(160) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  action VARCHAR(64) NOT NULL,
  module VARCHAR(48) NOT NULL,
  target_id VARCHAR(128),
  summary VARCHAR(400) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE company_settings (
  id INT PRIMARY KEY DEFAULT 1,
  business_name VARCHAR(120) NOT NULL,
  tagline VARCHAR(160),
  address TEXT,
  whatsapp VARCHAR(32),
  email VARCHAR(160),
  bank_info TEXT,
  tax_percent DECIMAL(5,2) DEFAULT 0,
  invoice_prefix VARCHAR(16) DEFAULT 'INV',
  print_prefix VARCHAR(16) DEFAULT 'CTK',
  service_prefix VARCHAR(16) DEFAULT 'SRV',
  booking_prefix VARCHAR(16) DEFAULT 'FTO',
  receipt_footer TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT INTO roles (slug, name, description) VALUES
  ('super_admin', 'Super Admin', 'Akses penuh seluruh modul dan audit log'),
  ('admin', 'Admin', 'Operasional usaha, keuangan, dan karyawan'),
  ('kasir', 'Kasir', 'POS penjualan, pembayaran, dan struk'),
  ('operator', 'Operator Percetakan', 'Produksi dan status pesanan cetak'),
  ('teknisi', 'Teknisi', 'Diagnosa dan perbaikan servis'),
  ('fotografer', 'Fotografer', 'Jadwal booking dan hasil foto'),
  ('karyawan', 'Karyawan', 'Absensi AI dan pengajuan izin/cuti'),
  ('viewer', 'Viewer', 'Akses baca laporan sesuai izin');
