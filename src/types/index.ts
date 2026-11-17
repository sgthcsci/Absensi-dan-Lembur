/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'PEGAWAI' | 'KOORDINATOR' | 'KABID' | 'KAUP' | 'KABID_DUKBIS' | 'KACAB' | 'HC' | 'IT' | 'MANAJEMEN';

export type EmployeeCategory = 'PT' | 'PTT_REGULER' | 'PTT_PROJECT';

export type ScheduleCode = 'STEADY_DAY' | 'SHIFT_4_3' | 'SHIFT_5_5_5';

export type ShiftType = 'PAGI' | 'MALAM' | 'OFF' | 'NORMAL';

export type RosterSource = 'AUTO' | 'OVERRIDE';

export type DayType = 'KERJA_BIASA' | 'LIBUR_5_HARI' | 'LIBUR_6_HARI';

export type OvertimeType = 'RENCANA' | 'SUSULAN' | 'OTOMATIS_SHIFT';

export type OvertimeStatus =
  | 'DRAFT'
  | 'MENUNGGU_KOORDINATOR'
  | 'MENUNGGU_KABID'
  | 'MENUNGGU_KABID_DUKBIS'
  | 'MENUNGGU_KACAB'
  | 'DISETUJUI'
  | 'DITOLAK';

export type AttendanceMethod = 'GPS' | 'QR' | 'MANUAL';

export type AttendanceStatus = 'HADIR' | 'TERLAMBAT' | 'PULANG_CEPAT' | 'ALPHA' | 'SAKIT';

export interface Location {
  id: string;
  nama: string;
  alamat: string;
  lat: number;
  lng: number;
  radiusMeter: number;
  timezone: 'Asia/Jakarta' | 'Asia/Makassar';
  aktif: boolean;
  qrSecret?: string;
  klienDefault?: string; // Klien atau perusahaan rekanan default untuk lokasi ini
}

export type EmployeeWorkStatus = 'AKTIF' | 'RESIGN' | 'HABIS_KONTRAK' | 'PHK' | 'PENSIUN' | 'NON_AKTIF';

export interface Employee {
  id: string;
  npp: string;
  nama: string;
  email: string;
  passwordHash: string;
  kategori: EmployeeCategory;
  lokasiId: string;
  klien?: string; // Perusahaan / Klien (misal: PT Kaltim Prima Coal, PT Ganda Alam Makmur, PT Indexim Coalindo, PT Kobexindo)
  jabatan: string;
  golongan: string;
  berhakLembur: boolean;
  tipeJadwalId: string; // ScheduleCode or custom schedule ID
  teamId?: string;
  koordinatorId?: string;
  kabidId?: string;
  kabidDukbisId?: string;
  kacabId?: string;
  roles: UserRole[];
  aktif: boolean;
  statusKerja?: EmployeeWorkStatus;
  tanggalBerhenti?: string;
  alasanBerhenti?: string;
  mustChangePassword?: boolean;
}

export interface Salary {
  id: string;
  employeeId: string;
  upahPokok: number;
  tunjanganTetap: number;
  berlakuMulai: string; // ISO date string YYYY-MM-DD
  diubahOleh: string; // User ID
  createdAt: string;
}

export interface CyclePhase {
  id: string;
  namaFase: string; // misal "Kerja Pagi", "Off / Libur", "Kerja Malam", "Off Recovery"
  tipeShift: ShiftType; // 'PAGI' | 'MALAM' | 'OFF' | 'NORMAL'
  jumlahHari: number; // Jumlah hari berturut-turut pada fase ini (misal 5, 2, 5, 3)
  jamMulai?: string; // e.g. "06:30" atau "07:00"
  jamSelesai?: string; // e.g. "18:30" atau "19:00"
  lemburOtomatisJam?: number; // e.g. 2 jam
}

export interface Schedule {
  _id?: string;
  id: string;
  kode: string;
  nama: string;
  lokasiId?: string; // Optional site ID or 'ALL'
  kategori?: 'SHIFT' | 'STEADY_DAY';
  jamMulai: string; // "08:00" or "06:30"
  jamSelesai: string; // "17:00" or "18:30"
  jamIstirahat: number; // in hours, e.g., 1 or 2
  jamKerjaNormal: number; // e.g., 8
  lemburOtomatisJam: number; // e.g. 2 for 12-hour shifts
  hariKerjaPerMinggu: number; // 4, 5, or 6
  polaRotasi?: string; // e.g. "5 Pagi - 2 Off - 5 Malam - 3 Off (15 Hari)"
  panjangSiklusHari?: number; // Total hari 1 siklus rotasi
  cyclePhases?: CyclePhase[]; // Definisi fase siklus dinamis sistem
  aktif?: boolean;
}

export interface Team {
  id: string;
  nama: string;
  lokasiId: string;
  jadwalId?: string; // Target schedule ID
  kategori?: 'SHIFT' | 'STEADY_DAY';
  pola: ShiftType[]; // Array pola siklus: ['PAGI','PAGI',...,'OFF']
  cyclePhases?: CyclePhase[]; // Fase siklus yang dipakai tim
  offsetRotasi: number; // Offset hari dalam siklus
  tanggalAwalRotasi: string; // YYYY-MM-DD
  jamMulaiPagi?: string; // e.g. '06:30'
  jamSelesaiPagi?: string; // e.g. '18:30'
  jamMulaiMalam?: string; // e.g. '18:30'
  jamSelesaiMalam?: string; // e.g. '06:30'
  lemburOtomatisJam?: number; // e.g. 2
  aktif?: boolean;
}

export interface Roster {
  id: string;
  employeeId: string;
  tanggal: string; // YYYY-MM-DD
  shift: ShiftType;
  source: RosterSource;
  jamMulai?: string;
  jamSelesai?: string;
}

export interface Holiday {
  id: string;
  tanggal: string; // YYYY-MM-DD
  keterangan: string;
  lokasiId?: string; // optional specific location, if empty applies to all
}

export interface OvertimeRate {
  id: string;
  jenisHari: DayType;
  jamDari: number; // 0, 1, 8, etc.
  jamSampai: number; // 1, 8, 24, etc.
  pengali: number; // 1.5, 2.0, 3.0, 4.0
}

export interface Attendance {
  id: string;
  employeeId: string;
  tanggalShift: string; // YYYY-MM-DD (tanggal mulai shift)
  clockInAt?: string; // ISO string
  clockOutAt?: string; // ISO string
  fotoIn?: string; // Data URL or Storage URL
  fotoOut?: string;
  hasFotoIn?: boolean;
  hasFotoOut?: boolean;
  latIn?: number;
  lngIn?: number;
  jarakIn?: number; // meter
  latOut?: number;
  lngOut?: number;
  jarakOut?: number; // meter
  akurasiGps?: number;
  metode: AttendanceMethod;
  status: AttendanceStatus;
  catatan?: string;
  ipAddress?: string;
  userAgent?: string;
  dikoreksiOleh?: string;
  alasanKoreksi?: string;
}

export interface OvertimeHourlyItem {
  jamKe: number;
  kegiatan: string;
}

export interface OvertimeApproval {
  level: 1 | 2 | 3 | 4; // 1: Koordinator, 2: Kabid, 3: Kabid Dukbis, 4: Kacab
  approverId: string;
  approverNama: string;
  keputusan: 'DISETUJUI' | 'DITOLAK';
  catatan: string;
  waktu: string; // ISO string
}

export interface OvertimeDetailTier {
  jamKe: number;
  pengali: number;
  upahPerJam: number;
  nominal: number;
}

export interface OvertimeResult {
  jamDisetujui: number;
  jamAktual: number;
  jamDibayar: number;
  jenisHari: DayType;
  upahPerJam: number;
  rincian: OvertimeDetailTier[];
  nominal: number;
}

export interface OvertimeRequest {
  id: string;
  employeeId: string;
  tanggal: string; // YYYY-MM-DD
  jamMulai: string; // HH:mm
  jamSelesai: string; // HH:mm
  totalJam: number;
  tipe: OvertimeType;
  status: OvertimeStatus;
  items: OvertimeHourlyItem[];
  approvals: OvertimeApproval[];
  hasil?: OvertimeResult;
  alasanPenolakan?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  waktu: string; // ISO string
  userId: string;
  userNama: string;
  userRole: UserRole;
  aksi: string; // e.g. "UPDATE_SALARY", "KOREKSI_ABSENSI", "APPROVE_SPL_LEVEL_1", "OVERRIDE_ROSTER"
  objek: string; // e.g. "salaries", "attendances", "overtimeRequests", "overtimeRates"
  objekId: string;
  nilaiLama?: unknown;
  nilaiBaru?: unknown;
  alasan?: string;
  ipAddress?: string;
}
