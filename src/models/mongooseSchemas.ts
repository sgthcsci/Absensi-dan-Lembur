/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Production Mongoose Schemas & Indexes
 * Untuk deployment produksi MongoDB dengan Next.js / Node.js
 */

export const MongooseSchemasCode = `
import mongoose, { Schema, Document } from 'mongoose';

// 1. Locations Schema
export const LocationSchema = new Schema({
  nama: { type: String, required: true },
  alamat: { type: String, required: true },
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  radiusMeter: { type: Number, required: true, default: 150 },
  timezone: { type: String, enum: ['Asia/Jakarta', 'Asia/Makassar'], default: 'Asia/Jakarta' },
  aktif: { type: Boolean, default: true, index: true },
  qrSecret: { type: String, default: '' },
}, { timestamps: true });

LocationSchema.index({ lat: 1, lng: 1 });

// 2. Employees Schema
export const EmployeeSchema = new Schema({
  npp: { type: String, required: true, unique: true, index: true },
  nama: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  kategori: { type: String, enum: ['PT', 'PTT_REGULER', 'PTT_PROJECT'], required: true, index: true },
  lokasiId: { type: Schema.Types.ObjectId, ref: 'Location', required: true, index: true },
  klien: { type: String, default: null, index: true },
  jabatan: { type: String, required: true },
  golongan: { type: String, required: true },
  berhakLembur: { type: Boolean, default: false, index: true },
  tipeJadwalId: { type: String, enum: ['STEADY_DAY', 'SHIFT_4_3', 'SHIFT_5_5_5'], required: true },
  teamId: { type: Schema.Types.ObjectId, ref: 'Team', default: null },
  koordinatorId: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
  kabidId: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
  kabidDukbisId: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
  kacabId: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
  roles: [{ type: String, enum: ['PEGAWAI', 'KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC', 'IT', 'MANAJEMEN'] }],
  aktif: { type: Boolean, default: true, index: true },
  statusKerja: { type: String, enum: ['AKTIF', 'RESIGN', 'HABIS_KONTRAK', 'PHK', 'PENSIUN', 'NON_AKTIF'], default: 'AKTIF' },
  tanggalBerhenti: { type: String, default: null },
  alasanBerhenti: { type: String, default: null },
}, { timestamps: true });

// 3. Salaries Schema (Koleksi Terpisah & Riwayat - Jangan Ditimpa! Akses Hanya HC)
export const SalarySchema = new Schema({
  employeeId: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
  upahPokok: { type: Number, required: true },
  tunjanganTetap: { type: Number, required: true },
  berlakuMulai: { type: Date, required: true, index: true },
  diubahOleh: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
}, { timestamps: true });

SalarySchema.index({ employeeId: 1, berlakuMulai: -1 });

// 4. Schedules Schema
export const ScheduleSchema = new Schema({
  kode: { type: String, required: true, unique: true, index: true },
  nama: { type: String, required: true },
  jamMulai: { type: String, required: true },
  jamSelesai: { type: String, required: true },
  jamIstirahat: { type: Number, required: true, default: 1 },
  jamKerjaNormal: { type: Number, required: true, default: 8 },
  lemburOtomatisJam: { type: Number, default: 0 },
  hariKerjaPerMinggu: { type: Number, enum: [5, 6], default: 5 },
});

// 5. Teams Schema
export const TeamSchema = new Schema({
  nama: { type: String, required: true },
  lokasiId: { type: Schema.Types.ObjectId, ref: 'Location', required: true },
  pola: [{ type: String, enum: ['PAGI', 'MALAM', 'OFF', 'NORMAL'] }],
  offsetRotasi: { type: Number, default: 0 },
  tanggalAwalRotasi: { type: String, required: true }, // YYYY-MM-DD
});

// 6. Rosters Schema (Unique Compound Index employeeId + tanggal)
export const RosterSchema = new Schema({
  employeeId: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
  tanggal: { type: String, required: true }, // YYYY-MM-DD
  shift: { type: String, enum: ['PAGI', 'MALAM', 'OFF', 'NORMAL'], required: true },
  source: { type: String, enum: ['AUTO', 'OVERRIDE'], default: 'AUTO' },
  jamMulai: { type: String },
  jamSelesai: { type: String },
}, { timestamps: true });

RosterSchema.index({ employeeId: 1, tanggal: 1 }, { unique: true });

// 7. Holidays Schema
export const HolidaySchema = new Schema({
  tanggal: { type: String, required: true, index: true },
  keterangan: { type: String, required: true },
  lokasiId: { type: Schema.Types.ObjectId, ref: 'Location', default: null },
});

// 8. OvertimeRates Schema
export const OvertimeRateSchema = new Schema({
  jenisHari: { type: String, enum: ['KERJA_BIASA', 'LIBUR_5_HARI', 'LIBUR_6_HARI'], required: true, index: true },
  jamDari: { type: Number, required: true },
  jamSampai: { type: Number, required: true },
  pengali: { type: Number, required: true },
});

// 9. Attendances Schema (Unique Compound Index employeeId + tanggalShift)
export const AttendanceSchema = new Schema({
  employeeId: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
  tanggalShift: { type: String, required: true }, // YYYY-MM-DD (tanggal mulai shift)
  clockInAt: { type: Date },
  clockOutAt: { type: Date },
  fotoIn: { type: String },
  fotoOut: { type: String },
  latIn: { type: Number },
  lngIn: { type: Number },
  jarakIn: { type: Number },
  latOut: { type: Number },
  lngOut: { type: Number },
  jarakOut: { type: Number },
  akurasiGps: { type: Number },
  metode: { type: String, enum: ['GPS', 'QR', 'MANUAL'], default: 'GPS' },
  status: { type: String, enum: ['HADIR', 'TERLAMBAT', 'PULANG_CEPAT', 'ALPHA', 'SAKIT'], default: 'HADIR' },
  catatan: { type: String },
  ipAddress: { type: String },
  userAgent: { type: String },
  dikoreksiOleh: { type: String },
  alasanKoreksi: { type: String },
}, { timestamps: true });

AttendanceSchema.index({ employeeId: 1, tanggalShift: 1 }, { unique: true });

// 10. OvertimeRequests Schema (SPL)
export const OvertimeRequestSchema = new Schema({
  employeeId: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
  tanggal: { type: String, required: true, index: true },
  jamMulai: { type: String, required: true },
  jamSelesai: { type: String, required: true },
  totalJam: { type: Number, required: true },
  tipe: { type: String, enum: ['RENCANA', 'SUSULAN', 'OTOMATIS_SHIFT'], required: true, index: true },
  status: {
    type: String,
    enum: ['DRAFT', 'MENUNGGU_KOORDINATOR', 'MENUNGGU_KABID', 'MENUNGGU_KABID_DUKBIS', 'MENUNGGU_KACAB', 'DISETUJUI', 'DITOLAK'],
    default: 'MENUNGGU_KOORDINATOR',
    index: true,
  },
  items: [{
    jamKe: { type: Number, required: true },
    kegiatan: { type: String, default: '' },
  }],
  approvals: [{
    level: { type: Number, enum: [1, 2, 3, 4] },
    approverId: { type: Schema.Types.ObjectId, ref: 'Employee' },
    approverNama: { type: String },
    keputusan: { type: String, enum: ['DISETUJUI', 'DITOLAK'] },
    catatan: { type: String },
    waktu: { type: Date },
  }],
  hasil: {
    jamDisetujui: Number,
    jamAktual: Number,
    jamDibayar: Number,
    jenisHari: String,
    upahPerJam: Number,
    rincian: [{
      jamKe: Number,
      pengali: Number,
      upahPerJam: Number,
      nominal: Number,
    }],
    nominal: Number,
  },
  alasanPenolakan: String,
}, { timestamps: true });

OvertimeRequestSchema.index({ employeeId: 1, tanggal: 1 });
OvertimeRequestSchema.index({ status: 1, createdAt: -1 });

// 11. AuditLogs Schema
export const AuditLogSchema = new Schema({
  waktu: { type: Date, default: Date.now, index: true },
  userId: { type: String, required: true, index: true },
  userNama: { type: String, required: true },
  userRole: { type: String, required: true },
  aksi: { type: String, required: true, index: true },
  objek: { type: String, required: true, index: true },
  objekId: { type: String, required: true },
  nilaiLama: { type: Schema.Types.Mixed },
  nilaiBaru: { type: Schema.Types.Mixed },
  alasan: { type: String },
  ipAddress: { type: String },
});
`;
