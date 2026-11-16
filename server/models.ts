import mongoose, { Schema, Document, Model } from 'mongoose';

// 1. Locations Schema
export interface ILocation extends Document {
  nama: string;
  alamat: string;
  klienDefault?: string;
  lat: number;
  lng: number;
  radiusMeter: number;
  timezone: 'Asia/Jakarta' | 'Asia/Makassar';
  aktif: boolean;
  qrSecret?: string;
  createdAt: Date;
  updatedAt: Date;
}

const LocationSchema = new Schema<ILocation>({
  nama: { type: String, required: true },
  alamat: { type: String, required: true },
  klienDefault: { type: String },
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  radiusMeter: { type: Number, required: true, default: 150 },
  timezone: { type: String, enum: ['Asia/Jakarta', 'Asia/Makassar'], default: 'Asia/Jakarta' },
  aktif: { type: Boolean, default: true, index: true },
  qrSecret: { type: String, default: '' },
}, { timestamps: true });

LocationSchema.index({ lat: 1, lng: 1 });

// 2. Employees Schema
export interface IEmployee extends Document {
  npp: string;
  nama: string;
  email: string;
  passwordHash: string;
  kategori: 'PT' | 'PTT_REGULER' | 'PTT_PROJECT';
  lokasiId: string;
  klien?: string;
  jabatan: string;
  golongan: string;
  berhakLembur: boolean;
  tipeJadwalId: string;
  teamId?: string | null;
  koordinatorId?: string | null;
  kabidId?: string | null;
  kabidDukbisId?: string | null;
  kacabId?: string | null;
  roles: Array<'PEGAWAI' | 'KOORDINATOR' | 'KABID' | 'KAUP' | 'KABID_DUKBIS' | 'KACAB' | 'HC' | 'IT' | 'MANAJEMEN'>;
  aktif: boolean;
  statusKerja?: 'AKTIF' | 'RESIGN' | 'HABIS_KONTRAK' | 'PHK' | 'PENSIUN' | 'NON_AKTIF';
  tanggalBerhenti?: string;
  alasanBerhenti?: string;
  mustChangePassword?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const EmployeeSchema = new Schema<IEmployee>({
  npp: { type: String, required: true, unique: true, index: true },
  nama: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  kategori: { type: String, enum: ['PT', 'PTT_REGULER', 'PTT_PROJECT'], required: true, index: true },
  lokasiId: { type: String, required: true, index: true },
  klien: { type: String },
  jabatan: { type: String, required: true },
  golongan: { type: String, required: true },
  berhakLembur: { type: Boolean, default: false, index: true },
  tipeJadwalId: { type: String, required: true, default: 'STEADY_DAY' },
  teamId: { type: String, default: null },
  koordinatorId: { type: String, default: null },
  kabidId: { type: String, default: null },
  kabidDukbisId: { type: String, default: null },
  kacabId: { type: String, default: null },
  roles: [{ type: String, enum: ['PEGAWAI', 'KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC', 'IT', 'MANAJEMEN'] }],
  aktif: { type: Boolean, default: true, index: true },
  statusKerja: {
    type: String,
    enum: ['AKTIF', 'RESIGN', 'HABIS_KONTRAK', 'PHK', 'PENSIUN', 'NON_AKTIF'],
    default: 'AKTIF',
  },
  tanggalBerhenti: { type: String, default: null },
  alasanBerhenti: { type: String, default: null },
  mustChangePassword: { type: Boolean, default: false },
}, { timestamps: true });

// 3. Salaries Schema (Riwayat terpisah, akses khusus HC)
export interface ISalary extends Document {
  employeeId: string;
  upahPokok: number;
  tunjanganTetap: number;
  berlakuMulai: string;
  diubahOleh: string;
  createdAt: Date;
  updatedAt: Date;
}

const SalarySchema = new Schema<ISalary>({
  employeeId: { type: String, required: true, index: true },
  upahPokok: { type: Number, required: true },
  tunjanganTetap: { type: Number, required: true },
  berlakuMulai: { type: String, required: true, index: true },
  diubahOleh: { type: String, required: true },
}, { timestamps: true });

SalarySchema.index({ employeeId: 1, berlakuMulai: -1 });

// 4. Schedules Schema
export interface ISchedule extends Document {
  kode: string;
  nama: string;
  lokasiId?: string;
  kategori?: 'SHIFT' | 'STEADY_DAY';
  jamMulai: string;
  jamSelesai: string;
  jamIstirahat: number;
  jamKerjaNormal: number;
  lemburOtomatisJam: number;
  hariKerjaPerMinggu: number;
  polaRotasi?: string;
  panjangSiklusHari?: number;
  cyclePhases?: any[];
  aktif?: boolean;
}

const ScheduleSchema = new Schema<ISchedule>({
  kode: { type: String, required: true, unique: true, index: true },
  nama: { type: String, required: true },
  lokasiId: { type: String, default: 'ALL' },
  kategori: { type: String, enum: ['SHIFT', 'STEADY_DAY'], default: 'SHIFT' },
  jamMulai: { type: String, required: true },
  jamSelesai: { type: String, required: true },
  jamIstirahat: { type: Number, required: true, default: 1 },
  jamKerjaNormal: { type: Number, required: true, default: 8 },
  lemburOtomatisJam: { type: Number, default: 0 },
  hariKerjaPerMinggu: { type: Number, min: 1, max: 7, default: 5 },
  polaRotasi: { type: String },
  panjangSiklusHari: { type: Number },
  cyclePhases: { type: [Schema.Types.Mixed], default: [] },
  aktif: { type: Boolean, default: true },
}, { timestamps: true });

// 5. Teams Schema
export interface ITeam extends Document {
  nama: string;
  lokasiId: string;
  jadwalId?: string;
  kategori?: string;
  pola: string[];
  cyclePhases?: any[];
  offsetRotasi: number;
  tanggalAwalRotasi: string;
  jamMulaiPagi?: string;
  jamSelesaiPagi?: string;
  jamMulaiMalam?: string;
  jamSelesaiMalam?: string;
  lemburOtomatisJam?: number;
  aktif?: boolean;
}

const TeamSchema = new Schema<ITeam>({
  nama: { type: String, required: true },
  lokasiId: { type: String, required: true, index: true },
  jadwalId: { type: String },
  kategori: { type: String, enum: ['SHIFT', 'STEADY_DAY'], default: 'SHIFT' },
  pola: [{ type: String }],
  cyclePhases: { type: [Schema.Types.Mixed], default: [] },
  offsetRotasi: { type: Number, default: 0 },
  tanggalAwalRotasi: { type: String, required: true },
  jamMulaiPagi: { type: String, default: '06:30' },
  jamSelesaiPagi: { type: String, default: '18:30' },
  jamMulaiMalam: { type: String, default: '18:30' },
  jamSelesaiMalam: { type: String, default: '06:30' },
  lemburOtomatisJam: { type: Number, default: 2 },
  aktif: { type: Boolean, default: true },
}, { timestamps: true });

// 6. Rosters Schema (employeeId + tanggal unique)
export interface IRoster extends Document {
  employeeId: string;
  tanggal: string;
  shift: 'PAGI' | 'MALAM' | 'OFF' | 'NORMAL';
  source: 'AUTO' | 'OVERRIDE';
  jamMulai?: string;
  jamSelesai?: string;
  createdAt: Date;
  updatedAt: Date;
}

const RosterSchema = new Schema<IRoster>({
  employeeId: { type: String, required: true, index: true },
  tanggal: { type: String, required: true, index: true },
  shift: { type: String, enum: ['PAGI', 'MALAM', 'OFF', 'NORMAL'], required: true },
  source: { type: String, enum: ['AUTO', 'OVERRIDE'], default: 'AUTO' },
  jamMulai: { type: String },
  jamSelesai: { type: String },
}, { timestamps: true });

RosterSchema.index({ employeeId: 1, tanggal: 1 }, { unique: true });

// 7. Holidays Schema
export interface IHoliday extends Document {
  tanggal: string;
  keterangan: string;
  lokasiId?: string | null;
}

const HolidaySchema = new Schema<IHoliday>({
  tanggal: { type: String, required: true, index: true },
  keterangan: { type: String, required: true },
  lokasiId: { type: String, default: null },
});

// 8. OvertimeRates Schema
export interface IOvertimeRate extends Document {
  jenisHari: 'KERJA_BIASA' | 'LIBUR_5_HARI' | 'LIBUR_6_HARI';
  jamDari: number;
  jamSampai: number;
  pengali: number;
}

const OvertimeRateSchema = new Schema<IOvertimeRate>({
  jenisHari: { type: String, enum: ['KERJA_BIASA', 'LIBUR_5_HARI', 'LIBUR_6_HARI'], required: true, index: true },
  jamDari: { type: Number, required: true },
  jamSampai: { type: Number, required: true },
  pengali: { type: Number, required: true },
});

// 9. Attendances Schema (employeeId + tanggalShift unique)
export interface IAttendance extends Document {
  employeeId: string;
  tanggalShift: string;
  clockInAt?: Date | null;
  clockOutAt?: Date | null;
  fotoIn?: string;
  fotoOut?: string;
  latIn?: number;
  lngIn?: number;
  jarakIn?: number;
  latOut?: number;
  lngOut?: number;
  jarakOut?: number;
  akurasiGps?: number;
  metode: 'GPS' | 'QR' | 'MANUAL';
  status: 'HADIR' | 'TERLAMBAT' | 'PULANG_CEPAT' | 'ALPHA' | 'IJIN' | 'SAKIT' | 'CUTI';
  catatan?: string;
  ipAddress?: string;
  userAgent?: string;
  dikoreksiOleh?: string;
  alasanKoreksi?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AttendanceSchema = new Schema<IAttendance>({
  employeeId: { type: String, required: true, index: true },
  tanggalShift: { type: String, required: true, index: true },
  clockInAt: { type: Date, default: null },
  clockOutAt: { type: Date, default: null },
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
  status: { type: String, enum: ['HADIR', 'TERLAMBAT', 'PULANG_CEPAT', 'ALPHA', 'IJIN', 'SAKIT', 'CUTI'], default: 'HADIR' },
  catatan: { type: String },
  ipAddress: { type: String },
  userAgent: { type: String },
  dikoreksiOleh: { type: String },
  alasanKoreksi: { type: String },
}, { timestamps: true });

AttendanceSchema.index({ employeeId: 1, tanggalShift: 1 }, { unique: true });

// 10. OvertimeRequests Schema (SPL)
export interface IOvertimeRequest extends Document {
  employeeId: string;
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  totalJam: number;
  tipe: 'RENCANA' | 'SUSULAN' | 'OTOMATIS_SHIFT';
  status: 'DRAFT' | 'MENUNGGU_KOORDINATOR' | 'MENUNGGU_KABID' | 'MENUNGGU_KABID_DUKBIS' | 'MENUNGGU_KACAB' | 'DISETUJUI' | 'DITOLAK';
  items: Array<{ jamKe: number; kegiatan: string }>;
  approvals: Array<{
    level: 1 | 2 | 3 | 4;
    approverId: string;
    approverNama: string;
    keputusan: 'DISETUJUI' | 'DITOLAK';
    catatan: string;
    waktu: Date;
  }>;
  hasil?: {
    jamDisetujui: number;
    jamAktual: number;
    jamDibayar: number;
    jenisHari: string;
    upahPerJam: number;
    rincian: Array<{
      jamKe: number;
      pengali: number;
      upahPerJam: number;
      nominal: number;
    }>;
    nominal: number;
  };
  alasanPenolakan?: string;
  createdAt: Date;
  updatedAt: Date;
}

const OvertimeRequestSchema = new Schema<IOvertimeRequest>({
  employeeId: { type: String, required: true, index: true },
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
    approverId: { type: String },
    approverNama: { type: String },
    keputusan: { type: String, enum: ['DISETUJUI', 'DITOLAK'] },
    catatan: { type: String },
    waktu: { type: Date, default: Date.now },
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
export interface IAuditLog extends Document {
  waktu: Date;
  userId: string;
  userNama: string;
  userRole: string;
  aksi: string;
  objek: string;
  objekId: string;
  nilaiLama?: any;
  nilaiBaru?: any;
  alasan?: string;
  ipAddress?: string;
}

const AuditLogSchema = new Schema<IAuditLog>({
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

export interface ISystemMeta extends Document {
  key: string;
  value: any;
}

const SystemMetaSchema = new Schema<ISystemMeta>({
  key: { type: String, required: true, unique: true, index: true },
  value: { type: Schema.Types.Mixed, required: true },
}, { timestamps: true });

export const LocationModel: Model<ILocation> = mongoose.models.Location || mongoose.model<ILocation>('Location', LocationSchema);
export const EmployeeModel: Model<IEmployee> = mongoose.models.Employee || mongoose.model<IEmployee>('Employee', EmployeeSchema);
export const SalaryModel: Model<ISalary> = mongoose.models.Salary || mongoose.model<ISalary>('Salary', SalarySchema);
export const ScheduleModel: Model<ISchedule> = mongoose.models.Schedule || mongoose.model<ISchedule>('Schedule', ScheduleSchema);
export const TeamModel: Model<ITeam> = mongoose.models.Team || mongoose.model<ITeam>('Team', TeamSchema);
export const RosterModel: Model<IRoster> = mongoose.models.Roster || mongoose.model<IRoster>('Roster', RosterSchema);
export const HolidayModel: Model<IHoliday> = mongoose.models.Holiday || mongoose.model<IHoliday>('Holiday', HolidaySchema);
export const OvertimeRateModel: Model<IOvertimeRate> = mongoose.models.OvertimeRate || mongoose.model<IOvertimeRate>('OvertimeRate', OvertimeRateSchema);
export const AttendanceModel: Model<IAttendance> = mongoose.models.Attendance || mongoose.model<IAttendance>('Attendance', AttendanceSchema);
export const OvertimeRequestModel: Model<IOvertimeRequest> = mongoose.models.OvertimeRequest || mongoose.model<IOvertimeRequest>('OvertimeRequest', OvertimeRequestSchema);
export const AuditLogModel: Model<IAuditLog> = mongoose.models.AuditLog || mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
export const SystemMetaModel: Model<ISystemMeta> = mongoose.models.SystemMeta || mongoose.model<ISystemMeta>('SystemMeta', SystemMetaSchema);

