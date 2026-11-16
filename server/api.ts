import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'express';
import {
  LocationModel,
  EmployeeModel,
  SalaryModel,
  ScheduleModel,
  TeamModel,
  RosterModel,
  OvertimeRateModel,
  AttendanceModel,
  OvertimeRequestModel,
  AuditLogModel,
} from './models';
import { isConnectedToMongo, mongoHost } from './db';
import ExcelJS from 'exceljs';
import {
  SESSION_TTL_SECONDS,
  checkLoginRateLimit,
  clearFailedLoginAttempts,
  clearSessionCookie,
  extractTokenFromRequest,
  getClientIp,
  recordFailedLoginAttempt,
  requireAuth,
  requireRoles,
  revokeAllUserSessions,
  revokeSessionJti,
  setSessionCookie,
  signSessionToken,
  verifySessionToken,
} from './auth';

export const apiRouter = Router();

const isValidObjectId = (val: unknown): val is string =>
  typeof val === 'string' && /^[0-9a-fA-F]{24}$/.test(val.trim());

async function findEmployeeFlexible(idOrNpp: unknown) {
  if (!idOrNpp || typeof idOrNpp !== 'string') return null;
  const trimmed = idOrNpp.trim();
  if (isValidObjectId(trimmed)) {
    const byId = await EmployeeModel.findById(trimmed);
    if (byId) return byId;
  }
  return await EmployeeModel.findOne({ npp: trimmed });
}

// 1. Health & Connection Status
apiRouter.get('/status', async (_req: Request, res: Response) => {
  try {
    const locCount = await LocationModel.countDocuments();
    const empCount = await EmployeeModel.countDocuments();
    const attCount = await AttendanceModel.countDocuments();
    const splCount = await OvertimeRequestModel.countDocuments();

    res.json({
      connected: isConnectedToMongo,
      host: mongoHost,
      cluster: 'cluster0.8r1jdet.mongodb.net',
      database: 'absensi_db',
      counts: {
        locations: locCount,
        employees: empCount,
        attendances: attCount,
        overtimeRequests: splCount,
      },
      serverTime: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({
      connected: false,
      error: err.message,
      cluster: 'cluster0.8r1jdet.mongodb.net',
    });
  }
});

// 2. Auth: Login ketat dengan NPP & Password (Rate-limit + Sesi Token 2 Jam)
apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { npp, password } = req.body || {};
    const trimmedNpp = typeof npp === 'string' ? npp.trim() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!trimmedNpp || !rawPassword || trimmedNpp.length > 64 || rawPassword.length > 256) {
      return res.status(400).json({ error: 'NPP dan kata sandi wajib diisi dengan format yang valid.' });
    }

    // Proteksi brute-force per NPP + IP
    const rateCheck = checkLoginRateLimit(trimmedNpp, req);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        error: `Terlalu banyak percobaan login gagal. Akun dikunci sementara selama ${rateCheck.retryAfterMinutes} menit.`,
      });
    }

    const clientIp = getClientIp(req);
    const employee = await EmployeeModel.findOne({ npp: trimmedNpp });

    if (!employee) {
      const failState = recordFailedLoginAttempt(trimmedNpp, req);
      await AuditLogModel.create({
        waktu: new Date(),
        userId: 'UNKNOWN',
        userNama: trimmedNpp,
        userRole: 'GUEST',
        aksi: failState.locked ? 'USER_LOGIN_LOCKED' : 'USER_LOGIN_FAILED',
        objek: 'AUTH',
        objekId: trimmedNpp,
        alasan: `Percobaan login gagal (NPP tidak ditemukan) dari IP ${clientIp}`,
      }).catch(() => {});

      if (failState.locked) {
        return res.status(429).json({
          error: `Terlalu banyak percobaan login gagal. Silakan coba kembali dalam ${failState.lockMinutes} menit.`,
        });
      }
      return res.status(401).json({
        error: `NPP atau kata sandi salah. Sisa percobaan: ${failState.remainingAttempts}x.`,
      });
    }

    if (!employee.aktif) {
      return res.status(403).json({
        error: 'Akun pegawai berstatus non-aktif. Silakan hubungi Human Capital.',
      });
    }

    const isMatch = await bcrypt.compare(rawPassword, employee.passwordHash);
    if (!isMatch) {
      const failState = recordFailedLoginAttempt(trimmedNpp, req);
      await AuditLogModel.create({
        waktu: new Date(),
        userId: employee._id.toString(),
        userNama: employee.nama,
        userRole: employee.roles?.[0] || 'PEGAWAI',
        aksi: failState.locked ? 'USER_LOGIN_LOCKED' : 'USER_LOGIN_FAILED',
        objek: 'AUTH',
        objekId: employee._id.toString(),
        alasan: `Kata sandi salah saat login dari IP ${clientIp}`,
      }).catch(() => {});

      if (failState.locked) {
        return res.status(429).json({
          error: `Terlalu banyak percobaan login gagal (5x). Akun dikunci sementara selama ${failState.lockMinutes} menit.`,
        });
      }
      return res.status(401).json({
        error: `Kata sandi yang Anda masukkan salah. Sisa percobaan: ${failState.remainingAttempts}x.`,
      });
    }

    clearFailedLoginAttempts(trimmedNpp, req);

    // Terbitkan token sesi ketat berdurasi tepat 2 jam + cookie HttpOnly
    const issued = signSessionToken({
      id: employee._id.toString(),
      npp: employee.npp,
      nama: employee.nama,
      roles: Array.isArray(employee.roles) && employee.roles.length > 0 ? employee.roles : ['PEGAWAI'],
    });
    setSessionCookie(req, res, issued.token);

    // Omit passwordHash from response
    const empObj = employee.toObject();
    delete (empObj as any).passwordHash;

    await AuditLogModel.create({
      waktu: new Date(),
      userId: employee._id.toString(),
      userNama: employee.nama,
      userRole: employee.roles?.[0] || 'PEGAWAI',
      aksi: 'USER_LOGIN',
      objek: 'AUTH',
      objekId: employee._id.toString(),
      alasan: `Pegawai berhasil masuk (masa sesi aktif 2 jam, IP ${clientIp})`,
    });

    res.json({
      success: true,
      user: empObj,
      token: issued.token,
      expiresAt: issued.expiresAt,
      ttlSeconds: issued.ttlSeconds,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 2a. Auth: Verifikasi Sesi Aktif (Batas Ketat 2 Jam)
apiRouter.get('/auth/session', requireAuth, async (req: Request, res: Response) => {
  try {
    const employee = await EmployeeModel.findById(req.authUser!.id);
    if (!employee || !employee.aktif) {
      clearSessionCookie(req, res);
      return res.status(401).json({
        authenticated: false,
        code: 'ACCOUNT_INVALID',
        error: 'Akun tidak aktif atau tidak ditemukan.',
      });
    }

    const empObj = employee.toObject();
    delete (empObj as any).passwordHash;
    const expiresAt = req.authUser!.exp * 1000;
    const remainingSeconds = Math.max(0, req.authUser!.exp - Math.floor(Date.now() / 1000));

    res.json({
      authenticated: true,
      user: empObj,
      expiresAt,
      remainingSeconds,
      ttlSeconds: SESSION_TTL_SECONDS,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 2a-2. Auth: Logout & Revoke Token
apiRouter.post('/auth/logout', async (req: Request, res: Response) => {
  try {
    const token = extractTokenFromRequest(req);
    const payload = token ? verifySessionToken(token) : null;
    if (payload) {
      revokeSessionJti(payload.jti, payload.exp);
      await AuditLogModel.create({
        waktu: new Date(),
        userId: payload.sub,
        userNama: payload.nama,
        userRole: payload.roles?.[0] || 'PEGAWAI',
        aksi: 'USER_LOGOUT',
        objek: 'AUTH',
        objekId: payload.sub,
        alasan: 'Pegawai keluar dari sesi sistem',
      }).catch(() => {});
    }
    clearSessionCookie(req, res);
    res.json({ success: true });
  } catch (err: any) {
    clearSessionCookie(req, res);
    res.status(500).json({ error: err.message });
  }
});

// 2b. Auth: Change Password (Forced first-login or voluntary) — Wajib terautentikasi
apiRouter.post('/auth/change-password', requireAuth, async (req: Request, res: Response) => {
  try {
    const { employeeId, npp, currentPassword, newPassword } = req.body;
    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ error: 'Kata sandi baru minimal harus 6 karakter.' });
    }
    if (newPassword === 'password123') {
      return res.status(400).json({ error: 'Kata sandi baru tidak boleh sama dengan kata sandi bawaan (password123).' });
    }

    let employee = null;
    if (employeeId && typeof employeeId === 'string' && /^[0-9a-fA-F]{24}$/.test(employeeId)) {
      employee = await EmployeeModel.findById(employeeId);
    }
    if (!employee && npp) {
      employee = await EmployeeModel.findOne({ npp: String(npp).trim() });
    }
    if (!employee) {
      return res.status(404).json({ error: 'Akun pegawai tidak ditemukan di server.' });
    }
    if (!employee.aktif) {
      return res.status(403).json({ error: 'Akun pegawai berstatus non-aktif.' });
    }

    // Hanya pemilik akun sendiri yang boleh mengganti password melalui endpoint ini
    if (employee._id.toString() !== req.authUser!.id) {
      return res.status(403).json({ error: 'Akses ditolak: Anda hanya dapat mengubah kata sandi akun Anda sendiri.' });
    }

    // If not forced first-login password change, verify currentPassword
    if (!employee.mustChangePassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Kata sandi saat ini wajib diisi.' });
      }
      const isMatch = await bcrypt.compare(currentPassword, employee.passwordHash);
      if (!isMatch) {
        return res.status(401).json({ error: 'Kata sandi saat ini yang Anda masukkan salah.' });
      }
    } else if (currentPassword) {
      const isMatch = await bcrypt.compare(currentPassword, employee.passwordHash);
      if (!isMatch) {
        return res.status(401).json({ error: 'Kata sandi saat ini tidak sesuai.' });
      }
    }

    employee.passwordHash = await bcrypt.hash(newPassword, 10);
    employee.mustChangePassword = false;
    await employee.save();

    // Cabut sesi lama dan terbitkan token baru berdurasi 2 jam
    revokeSessionJti(req.authUser!.jti, req.authUser!.exp);
    const issued = signSessionToken({
      id: employee._id.toString(),
      npp: employee.npp,
      nama: employee.nama,
      roles: Array.isArray(employee.roles) && employee.roles.length > 0 ? employee.roles : ['PEGAWAI'],
    });
    setSessionCookie(req, res, issued.token);

    await AuditLogModel.create({
      waktu: new Date(),
      userId: employee._id.toString(),
      userNama: employee.nama,
      userRole: employee.roles?.[0] || 'PEGAWAI',
      aksi: 'USER_CHANGE_PASSWORD',
      objek: 'EMPLOYEE',
      objekId: employee._id.toString(),
      alasan: 'Pegawai mengganti kata sandi akun secara mandiri',
    });

    const empObj = employee.toObject();
    delete (empObj as any).passwordHash;

    res.json({
      success: true,
      user: empObj,
      token: issued.token,
      expiresAt: issued.expiresAt,
      ttlSeconds: issued.ttlSeconds,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Helper sanitasi audit log berdasarkan role (HC lihat penuh, IT murni sembunyikan seluruh nominal uang, Kabid Dukbis/Kacab sembunyikan komponen gaji)
const MONEY_FIELD_KEYS = new Set([
  'upahpokok',
  'tunjangantetap',
  'gajitetap',
  'nominal',
  'upah',
  'gaji',
  'upahperjam',
]);

function maskMoneyFields(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(maskMoneyFields);
  const copy: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (MONEY_FIELD_KEYS.has(k.toLowerCase())) {
      copy[k] = '[Disembunyikan]';
    } else if (v && typeof v === 'object') {
      copy[k] = maskMoneyFields(v);
    } else {
      copy[k] = v;
    }
  }
  return copy;
}

function sanitizeAuditLogsForUser(logs: any[], roles: string[]): any[] {
  const isHc = roles.includes('HC');
  if (isHc) return logs;

  const canSeeOvertimeMoney = roles.some((r) =>
    ['KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'MANAJEMEN'].includes(r)
  );
  const isPureIt = roles.includes('IT') && !canSeeOvertimeMoney;

  return logs.map((l: any) => {
    const act = String(l.aksi || '').toUpperCase();
    const obj = String(l.objek || '').toLowerCase();
    const isSalaryLog = obj === 'salaries' || act.includes('SALARY') || act.includes('GAJI');
    if (isPureIt || isSalaryLog) {
      return {
        ...l,
        nilaiLama: l.nilaiLama ? maskMoneyFields(l.nilaiLama) : l.nilaiLama,
        nilaiBaru: l.nilaiBaru ? maskMoneyFields(l.nilaiBaru) : l.nilaiBaru,
      };
    }
    return l;
  });
}

// 3. Bootstrap: Load Collections (Wajib Terautentikasi)
apiRouter.get('/bootstrap', requireAuth, async (req: Request, res: Response) => {
  try {
    const userRoles = req.authUser!.roles || [];
    const isHc = userRoles.includes('HC');
    const canViewLogs = userRoles.some((r) =>
      ['HC', 'IT', 'KABID_DUKBIS', 'KACAB'].includes(r)
    );
    const canViewOvertimeNominal = userRoles.some((r) =>
      ['HC', 'MANAJEMEN', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB'].includes(r)
    );

    const [
      locations,
      employeesRaw,
      salaries,
      schedules,
      teams,
      rosters,
      overtimeRates,
      attendances,
      overtimeRequestsRaw,
      auditLogsRaw,
    ] = await Promise.all([
      LocationModel.find().lean(),
      EmployeeModel.find().lean(),
      isHc ? SalaryModel.find().sort({ berlakuMulai: -1, createdAt: -1 }).lean() : Promise.resolve([]),
      ScheduleModel.find().lean(),
      TeamModel.find().lean(),
      RosterModel.find().lean(),
      OvertimeRateModel.find().lean(),
      AttendanceModel.find().sort({ createdAt: -1 }).limit(500).lean(),
      OvertimeRequestModel.find().sort({ createdAt: -1 }).limit(300).lean(),
      canViewLogs ? AuditLogModel.find().sort({ waktu: -1 }).limit(200).lean() : Promise.resolve([]),
    ]);

    // Strip passwordHash from employees
    const employees = employeesRaw.map((e: any) => {
      const { passwordHash, ...rest } = e;
      return rest;
    });

    // Strip nominal & upahPerJam lembur dari SPL bagi role yang tidak berhak melihat nominal uang (misal Pegawai, Koordinator, IT)
    const overtimeRequests = canViewOvertimeNominal
      ? overtimeRequestsRaw
      : overtimeRequestsRaw.map((spl: any) => {
          if (!spl.hasil) return spl;
          return {
            ...spl,
            hasil: {
              ...spl.hasil,
              upahPerJam: 0,
              nominal: 0,
              rincian: [],
            },
          };
        });

    const auditLogs = canViewLogs
      ? sanitizeAuditLogsForUser(auditLogsRaw, userRoles)
      : [];

    res.json({
      locations,
      employees,
      salaries,
      schedules,
      teams,
      rosters,
      overtimeRates,
      attendances,
      overtimeRequests,
      auditLogs,
      databaseInfo: {
        connected: isConnectedToMongo,
        cluster: 'cluster0.8r1jdet.mongodb.net',
        database: 'absensi_db',
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Attendance: Clock In
apiRouter.post('/attendance/clock-in', requireAuth, async (req: Request, res: Response) => {
  try {
    const {
      employeeId,
      tanggalShift,
      lat,
      lng,
      jarak,
      akurasiGps,
      fotoIn,
      metode = 'GPS',
      status,
      catatan,
    } = req.body;

    if (!employeeId || !tanggalShift) {
      return res.status(400).json({ error: 'Data employeeId dan tanggalShift wajib diisi.' });
    }

    // WAJIB: Foto selfie kamera
    if (!fotoIn || typeof fotoIn !== 'string' || fotoIn.trim().length < 50) {
      return res.status(400).json({ error: 'Presensi Masuk WAJIB menyertakan foto selfie kamera wajah!' });
    }

    // WAJIB: Koordinat GPS
    if (lat === undefined || lng === undefined) {
      return res.status(400).json({ error: 'Presensi Masuk WAJIB menyertakan koordinat lokasi GPS!' });
    }

    // Check existing attendance for this shift date
    const existing = await AttendanceModel.findOne({ employeeId, tanggalShift });
    if (existing && existing.clockInAt) {
      return res.status(400).json({ error: 'Anda sudah melakukan absen masuk untuk shift ini.' });
    }

    const ipAddress = req.ip || req.headers['x-forwarded-for'] as string || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'Browser';
    const resolvedStatus = status === 'TERLAMBAT' ? 'TERLAMBAT' : 'HADIR';

    let record;
    if (existing) {
      existing.clockInAt = new Date();
      existing.fotoIn = fotoIn;
      existing.latIn = lat;
      existing.lngIn = lng;
      existing.jarakIn = jarak;
      existing.akurasiGps = akurasiGps;
      existing.metode = metode;
      existing.status = resolvedStatus;
      existing.catatan = catatan;
      existing.ipAddress = ipAddress;
      existing.userAgent = userAgent;
      record = await existing.save();
    } else {
      record = await AttendanceModel.create({
        employeeId,
        tanggalShift,
        clockInAt: new Date(),
        fotoIn,
        latIn: lat,
        lngIn: lng,
        jarakIn: jarak,
        akurasiGps,
        metode,
        status: resolvedStatus,
        catatan,
        ipAddress,
        userAgent,
      });
    }

    res.json({ success: true, record });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Attendance: Clock Out (Wajib Foto Selfie, Lokasi GPS Fleksibel/Opsional)
apiRouter.post('/attendance/clock-out', requireAuth, async (req: Request, res: Response) => {
  try {
    const {
      employeeId,
      tanggalShift,
      lat,
      lng,
      jarak,
      fotoOut,
    } = req.body;

    // WAJIB: Foto selfie kamera
    if (!fotoOut || typeof fotoOut !== 'string' || fotoOut.trim().length < 50) {
      return res.status(400).json({ error: 'Presensi Pulang WAJIB menyertakan foto selfie kamera wajah!' });
    }

    // Catatan: Lokasi GPS bersifat opsional untuk Absen Pulang (tidak memblokir jika GPS tidak aktif / di luar radius)
    const record = await AttendanceModel.findOne({ employeeId, tanggalShift });
    if (!record) {
      return res.status(404).json({ error: 'Rekam absensi masuk tidak ditemukan untuk shift hari ini.' });
    }

    if (record.clockOutAt) {
      return res.status(400).json({ error: 'Anda sudah melakukan absen pulang untuk shift ini.' });
    }

    record.clockOutAt = new Date();
    record.fotoOut = fotoOut;
    if (lat !== undefined) record.latOut = Number(lat);
    if (lng !== undefined) record.lngOut = Number(lng);
    if (jarak !== undefined) record.jarakOut = Number(jarak);
    await record.save();

    res.json({ success: true, record });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Attendance: Calibrate Office Location & Radius
apiRouter.post('/attendance/calibrate-location', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const { locationId, lat, lng, radiusMeter, nama, alamat, timezone } = req.body;
    if (!locationId) {
      return res.status(400).json({ error: 'locationId wajib diisi.' });
    }

    let loc = null;
    const isValidId = locationId && typeof locationId === 'string' && /^[0-9a-fA-F]{24}$/.test(locationId);
    if (isValidId) {
      loc = await LocationModel.findById(locationId);
    }
    if (!loc) {
      loc = await LocationModel.findOne({ nama: new RegExp(locationId, 'i') }) || await LocationModel.findOne();
    }
    if (!loc) {
      return res.status(404).json({ error: 'Lokasi tidak ditemukan.' });
    }

    const oldState = { lat: loc.lat, lng: loc.lng, radiusMeter: loc.radiusMeter };
    if (lat !== undefined) loc.lat = Number(lat);
    if (lng !== undefined) loc.lng = Number(lng);
    if (radiusMeter !== undefined) loc.radiusMeter = Number(radiusMeter);
    if (nama) loc.nama = nama;
    if (alamat) loc.alamat = alamat;
    if (timezone) loc.timezone = timezone;
    await loc.save();

    // Log to Audit Log
    await AuditLogModel.create({
      waktu: new Date(),
      userId: 'CALIBRATION',
      userNama: 'Office Geofence Calibrator',
      userRole: 'HC',
      aksi: 'UPDATE_LOCATION_CONFIG',
      objek: 'LOCATION',
      objekId: locationId,
      nilaiLama: oldState,
      nilaiBaru: { lat: loc.lat, lng: loc.lng, radiusMeter: loc.radiusMeter },
      alasan: 'Pembaruan konfigurasi koordinat dan radius geofence lokasi kantor',
    });

    res.json({ success: true, location: loc });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 6b. Location: Create or Update Location Full Details & Radius
apiRouter.post('/locations', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const { id, _id, oldNama, nama, alamat, klienDefault, lat, lng, radiusMeter, timezone, aktif } = req.body;
    const locId = id || _id;
    let loc = null;
    if (isValidObjectId(locId)) {
      loc = await LocationModel.findById(locId);
    }
    if (!loc && oldNama) {
      loc = await LocationModel.findOne({
        nama: new RegExp(`^${String(oldNama).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
      });
    }
    if (!loc && nama) {
      loc = await LocationModel.findOne({
        nama: new RegExp(`^${String(nama).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
      });
    }

    const parsedLat = lat !== undefined && lat !== '' ? Number(lat) : undefined;
    const parsedLng = lng !== undefined && lng !== '' ? Number(lng) : undefined;
    const parsedRadius = radiusMeter !== undefined && radiusMeter !== '' ? Number(radiusMeter) : undefined;

    if (parsedLat !== undefined && !Number.isFinite(parsedLat)) {
      return res.status(400).json({ error: 'Koordinat Latitude tidak valid.' });
    }
    if (parsedLng !== undefined && !Number.isFinite(parsedLng)) {
      return res.status(400).json({ error: 'Koordinat Longitude tidak valid.' });
    }
    if (parsedRadius !== undefined && (!Number.isFinite(parsedRadius) || parsedRadius < 10)) {
      return res.status(400).json({ error: 'Radius geofence minimal 10 meter.' });
    }

    const isNew = !loc;
    if (loc) {
      const oldSnapshot = {
        nama: loc.nama,
        alamat: loc.alamat,
        klienDefault: loc.klienDefault,
        lat: loc.lat,
        lng: loc.lng,
        radiusMeter: loc.radiusMeter,
        aktif: loc.aktif,
      };
      if (nama !== undefined) {
        if (!String(nama).trim()) {
          return res.status(400).json({ error: 'Nama lokasi tidak boleh kosong.' });
        }
        loc.nama = String(nama).trim();
      }
      if (alamat !== undefined && String(alamat).trim()) loc.alamat = String(alamat).trim();
      if (klienDefault !== undefined) {
        loc.klienDefault = klienDefault ? String(klienDefault).trim() : undefined;
      }
      if (parsedLat !== undefined) loc.lat = parsedLat;
      if (parsedLng !== undefined) loc.lng = parsedLng;
      if (parsedRadius !== undefined) loc.radiusMeter = parsedRadius;
      if (timezone) loc.timezone = timezone;
      if (aktif !== undefined) loc.aktif = Boolean(aktif);
      await loc.save();

      await AuditLogModel.create({
        waktu: new Date(),
        userId: req.authUser!.id,
        userNama: req.authUser!.nama,
        userRole: 'HC',
        aksi: 'UPDATE_LOCATION',
        objek: 'LOCATION',
        objekId: loc._id.toString(),
        nilaiLama: oldSnapshot,
        nilaiBaru: {
          nama: loc.nama,
          alamat: loc.alamat,
          klienDefault: loc.klienDefault,
          lat: loc.lat,
          lng: loc.lng,
          radiusMeter: loc.radiusMeter,
          aktif: loc.aktif,
        },
        alasan: `Konfigurasi titik lokasi ${loc.nama} diperbarui oleh HC ${req.authUser!.nama}`,
      });
    } else {
      if (!nama || !String(nama).trim()) {
        return res.status(400).json({ error: 'Nama lokasi wajib diisi.' });
      }
      loc = await LocationModel.create({
        nama: String(nama).trim(),
        alamat: String(alamat || 'Alamat Kantor').trim(),
        klienDefault: klienDefault ? String(klienDefault).trim() : undefined,
        lat: parsedLat ?? -6.175392,
        lng: parsedLng ?? 106.827153,
        radiusMeter: parsedRadius ?? 150,
        timezone: timezone || 'Asia/Jakarta',
        aktif: aktif !== undefined ? Boolean(aktif) : true,
        qrSecret: `SEC-${Date.now()}`,
      });

      await AuditLogModel.create({
        waktu: new Date(),
        userId: req.authUser!.id,
        userNama: req.authUser!.nama,
        userRole: 'HC',
        aksi: 'CREATE_LOCATION',
        objek: 'LOCATION',
        objekId: loc._id.toString(),
        nilaiBaru: {
          nama: loc.nama,
          klienDefault: loc.klienDefault,
          lat: loc.lat,
          lng: loc.lng,
          radiusMeter: loc.radiusMeter,
          aktif: loc.aktif,
        },
        alasan: `Titik lokasi baru ${loc.nama} ditambahkan oleh HC ${req.authUser!.nama}`,
      });
    }

    res.json({ success: true, location: loc, isNew });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 6c. Location: Delete Location (HC Only, mendukung migrasi pegawai/tim ke lokasi pengganti)
apiRouter.delete('/locations/:id', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const namaParam = typeof req.query.nama === 'string' ? req.query.nama.trim() : '';
    const replacementLocationId =
      typeof req.query.replacementLocationId === 'string'
        ? req.query.replacementLocationId.trim()
        : typeof req.body?.replacementLocationId === 'string'
        ? req.body.replacementLocationId.trim()
        : '';

    let loc = null;
    if (isValidObjectId(targetId)) {
      loc = await LocationModel.findById(targetId);
    }
    if (!loc && namaParam) {
      loc = await LocationModel.findOne({
        nama: new RegExp(`^${namaParam.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
      });
    }

    if (!loc) {
      return res.status(404).json({ error: 'Lokasi tidak ditemukan di database.' });
    }

    const candidateIds = Array.from(new Set([targetId, loc._id.toString()].filter(Boolean)));
    const activeRefs = await EmployeeModel.countDocuments({
      lokasiId: { $in: candidateIds },
      aktif: true,
    });

    let migratedCount = 0;
    let replacementLocNama: string | undefined;

    if (replacementLocationId) {
      if (!isValidObjectId(replacementLocationId) || replacementLocationId === loc._id.toString()) {
        return res.status(400).json({ error: 'Lokasi pengganti tidak valid.' });
      }
      const repLoc = await LocationModel.findById(replacementLocationId);
      if (!repLoc) {
        return res.status(404).json({ error: 'Lokasi pengganti tidak ditemukan di database.' });
      }
      const empMoveRes = await EmployeeModel.updateMany(
        { lokasiId: { $in: candidateIds } },
        { $set: { lokasiId: repLoc._id.toString() } }
      );
      await TeamModel.updateMany(
        { lokasiId: { $in: candidateIds } },
        { $set: { lokasiId: repLoc._id.toString() } }
      );
      migratedCount = empMoveRes.modifiedCount || 0;
      replacementLocNama = repLoc.nama;
    } else if (activeRefs > 0) {
      return res.status(400).json({
        error: `Lokasi masih digunakan oleh ${activeRefs} pegawai aktif. Pilih lokasi pengganti terlebih dahulu untuk memindahkan pegawai sebelum menghapus lokasi ini.`,
      });
    }

    await LocationModel.deleteOne({ _id: loc._id });
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: 'DELETE_LOCATION',
      objek: 'LOCATION',
      objekId: loc._id.toString(),
      nilaiLama: { nama: loc.nama, alamat: loc.alamat },
      nilaiBaru: replacementLocationId
        ? { migratedEmployees: migratedCount, replacementLocationId, replacementLocNama }
        : undefined,
      alasan: replacementLocationId
        ? `Lokasi ${loc.nama} dihapus oleh HC ${req.authUser!.nama} (${migratedCount} pegawai dipindahkan ke ${replacementLocNama})`
        : `Lokasi ${loc.nama} dihapus oleh HC ${req.authUser!.nama}`,
    });

    res.json({
      success: true,
      deletedId: loc._id.toString(),
      migratedEmployees: migratedCount,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 6d. Schedules: Create or Update Master Jadwal Kerja (HC Only)
apiRouter.post('/schedules', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const {
      id,
      _id,
      kode,
      nama,
      lokasiId,
      kategori,
      jamMulai,
      jamSelesai,
      jamIstirahat,
      jamKerjaNormal,
      lemburOtomatisJam,
      hariKerjaPerMinggu,
      polaRotasi,
      panjangSiklusHari,
      cyclePhases,
      aktif,
    } = req.body;

    const trimmedKode = String(kode || id || '').trim();
    if (!trimmedKode || !nama) {
      return res.status(400).json({ error: 'Kode dan nama jadwal wajib diisi.' });
    }

    const schId = _id || id;
    let sch = null;
    if (isValidObjectId(schId)) {
      sch = await ScheduleModel.findById(schId);
    }
    if (!sch) {
      sch = await ScheduleModel.findOne({ kode: trimmedKode });
    }

    const oldKode = sch?.kode;
    const isNew = !sch;
    if (sch) {
      sch.kode = trimmedKode;
      sch.nama = String(nama).trim();
      if (lokasiId !== undefined) sch.lokasiId = lokasiId || 'ALL';
      if (kategori !== undefined) sch.kategori = kategori;
      if (jamMulai) sch.jamMulai = jamMulai;
      if (jamSelesai) sch.jamSelesai = jamSelesai;
      if (jamIstirahat !== undefined) sch.jamIstirahat = Number(jamIstirahat);
      if (jamKerjaNormal !== undefined) sch.jamKerjaNormal = Number(jamKerjaNormal);
      if (lemburOtomatisJam !== undefined) sch.lemburOtomatisJam = Number(lemburOtomatisJam);
      if (hariKerjaPerMinggu !== undefined) sch.hariKerjaPerMinggu = Number(hariKerjaPerMinggu);
      if (polaRotasi !== undefined) sch.polaRotasi = polaRotasi;
      if (panjangSiklusHari !== undefined) sch.panjangSiklusHari = Number(panjangSiklusHari);
      if (Array.isArray(cyclePhases)) sch.cyclePhases = cyclePhases;
      if (aktif !== undefined) sch.aktif = Boolean(aktif);
      await sch.save();
    } else {
      sch = await ScheduleModel.create({
        kode: trimmedKode,
        nama: String(nama).trim(),
        lokasiId: lokasiId || 'ALL',
        kategori: kategori || 'SHIFT',
        jamMulai: jamMulai || '06:30',
        jamSelesai: jamSelesai || '18:30',
        jamIstirahat: jamIstirahat !== undefined ? Number(jamIstirahat) : 2,
        jamKerjaNormal: jamKerjaNormal !== undefined ? Number(jamKerjaNormal) : 8,
        lemburOtomatisJam: lemburOtomatisJam !== undefined ? Number(lemburOtomatisJam) : 0,
        hariKerjaPerMinggu: hariKerjaPerMinggu !== undefined ? Number(hariKerjaPerMinggu) : 5,
        polaRotasi: polaRotasi || '',
        panjangSiklusHari: panjangSiklusHari !== undefined ? Number(panjangSiklusHari) : 7,
        cyclePhases: Array.isArray(cyclePhases) ? cyclePhases : [],
        aktif: aktif !== undefined ? Boolean(aktif) : true,
      });
    }

    // Sinkronisasi otomatis ke seluruh Tim & Pegawai yang menggunakan Master Jadwal ini (Single Source of Truth)
    const phasesList = Array.isArray(sch.cyclePhases) ? sch.cyclePhases : [];
    const derivedPola: string[] = [];
    for (const p of phasesList) {
      const days = Math.max(0, Number(p?.jumlahHari) || 0);
      for (let i = 0; i < days; i++) {
        derivedPola.push(p.tipeShift);
      }
    }
    const pagiPhase = phasesList.find((p: any) => p?.tipeShift === 'PAGI');
    const malamPhase = phasesList.find((p: any) => p?.tipeShift === 'MALAM');
    const candidateSchRefs = Array.from(
      new Set([sch._id.toString(), sch.kode, oldKode].filter((x): x is string => Boolean(x)))
    );

    const teamUpdateFields: Record<string, any> = {
      jadwalId: sch.kode,
      kategori: sch.kategori || 'SHIFT',
      lemburOtomatisJam: sch.lemburOtomatisJam ?? 0,
    };
    if (derivedPola.length > 0) {
      teamUpdateFields.pola = derivedPola;
      teamUpdateFields.cyclePhases = phasesList;
    }
    if (pagiPhase?.jamMulai || sch.jamMulai) teamUpdateFields.jamMulaiPagi = pagiPhase?.jamMulai || sch.jamMulai;
    if (pagiPhase?.jamSelesai || sch.jamSelesai) teamUpdateFields.jamSelesaiPagi = pagiPhase?.jamSelesai || sch.jamSelesai;
    if (malamPhase?.jamMulai) teamUpdateFields.jamMulaiMalam = malamPhase.jamMulai;
    if (malamPhase?.jamSelesai) teamUpdateFields.jamSelesaiMalam = malamPhase.jamSelesai;

    const syncedTeamsRes = await TeamModel.updateMany(
      { jadwalId: { $in: candidateSchRefs } },
      { $set: teamUpdateFields }
    );

    if (oldKode && oldKode !== sch.kode) {
      await EmployeeModel.updateMany(
        { tipeJadwalId: oldKode },
        { $set: { tipeJadwalId: sch.kode } }
      );
    }

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: isNew ? 'CREATE_SCHEDULE' : 'UPDATE_SCHEDULE',
      objek: 'SCHEDULE',
      objekId: sch._id.toString(),
      nilaiBaru: {
        kode: sch.kode,
        nama: sch.nama,
        lokasiId: sch.lokasiId,
        panjangSiklusHari: sch.panjangSiklusHari,
        aktif: sch.aktif,
        syncedTeamsCount: syncedTeamsRes.modifiedCount || 0,
      },
      alasan: `Konfigurasi Master Jadwal ${sch.nama} (${sch.kode}) disimpan oleh HC ${req.authUser!.nama}`,
    });

    res.json({ success: true, schedule: sch, isNew, syncedTeamsCount: syncedTeamsRes.modifiedCount || 0 });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 6e. Schedules: Delete Master Jadwal Kerja (HC Only)
apiRouter.delete('/schedules/:id', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const kodeParam = typeof req.query.kode === 'string' ? req.query.kode.trim() : '';

    let sch = null;
    if (isValidObjectId(targetId)) {
      sch = await ScheduleModel.findById(targetId);
    }
    if (!sch) {
      sch = await ScheduleModel.findOne({ kode: kodeParam || targetId });
    }

    const candidateCodes = [targetId];
    if (kodeParam) candidateCodes.push(kodeParam);
    if (sch) {
      candidateCodes.push(sch._id.toString(), sch.kode);
    }

    const activeRefs = await EmployeeModel.countDocuments({
      tipeJadwalId: { $in: candidateCodes },
      aktif: true,
    });
    if (activeRefs > 0) {
      return res.status(400).json({
        error: 'Jadwal tidak dapat dihapus karena masih digunakan oleh pegawai aktif. Anda dapat menonaktifkan status jadwal ini.',
      });
    }

    if (!sch) {
      return res.status(404).json({ error: 'Jadwal tidak ditemukan di database.' });
    }

    await ScheduleModel.deleteOne({ _id: sch._id });
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: 'DELETE_SCHEDULE',
      objek: 'SCHEDULE',
      objekId: sch._id.toString(),
      nilaiLama: { kode: sch.kode, nama: sch.nama },
      alasan: `Master jadwal ${sch.nama} (${sch.kode}) dihapus oleh HC ${req.authUser!.nama}`,
    });

    res.json({ success: true, deletedId: sch._id.toString() });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Attendance: Manual Correction (Upsert support) by HC / Koordinator
apiRouter.post('/attendance/manual-correct', requireAuth, requireRoles('HC', 'IT', 'KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB'), async (req: Request, res: Response) => {
  try {
    const {
      attendanceId,
      employeeId,
      tanggalShift,
      clockInAt,
      clockOutAt,
      status,
      catatan,
      alasan,
      operatorNama,
      operatorRole,
    } = req.body;

    if (!alasan || String(alasan).trim().length < 5) {
      return res.status(400).json({ error: 'Alasan koreksi wajib diisi secara jelas (minimal 5 karakter).' });
    }

    let record = null;
    if (isValidObjectId(attendanceId)) {
      record = await AttendanceModel.findById(attendanceId);
    }

    let resolvedEmpId = typeof employeeId === 'string' ? employeeId.trim() : '';
    if (!record && resolvedEmpId && tanggalShift) {
      const emp = await findEmployeeFlexible(resolvedEmpId);
      if (emp) resolvedEmpId = emp._id.toString();
      record = await AttendanceModel.findOne({ employeeId: resolvedEmpId, tanggalShift });
    }

    const actorName = req.authUser!.nama || operatorNama || 'HC Officer';
    const actorRole = operatorRole || req.authUser!.roles?.[0] || 'HC';

    if (!record) {
      if (!resolvedEmpId || !tanggalShift) {
        return res.status(404).json({ error: 'Rekam absensi tidak ditemukan dan employeeId/tanggalShift tidak disertakan.' });
      }
      record = await AttendanceModel.create({
        employeeId: resolvedEmpId,
        tanggalShift,
        clockInAt: clockInAt ? new Date(clockInAt) : null,
        clockOutAt: clockOutAt ? new Date(clockOutAt) : null,
        status: status || 'HADIR',
        metode: 'MANUAL',
        catatan: catatan || `Input koreksi manual oleh ${actorName}`,
        dikoreksiOleh: actorName,
        alasanKoreksi: String(alasan).trim(),
      });

      await AuditLogModel.create({
        waktu: new Date(),
        userId: req.authUser!.id,
        userNama: actorName,
        userRole: actorRole,
        aksi: 'MANUAL_ATTENDANCE_CORRECTION',
        objek: 'ATTENDANCE',
        objekId: record._id.toString(),
        nilaiBaru: record.toObject(),
        alasan: String(alasan).trim(),
      });

      return res.json({ success: true, record });
    }

    const oldRecord = record.toObject();

    if (clockInAt !== undefined) {
      record.clockInAt = clockInAt ? new Date(clockInAt) : null;
    }
    if (clockOutAt !== undefined) {
      record.clockOutAt = clockOutAt ? new Date(clockOutAt) : null;
    }
    if (status) record.status = status;
    if (catatan !== undefined) record.catatan = catatan;
    record.metode = 'MANUAL';
    record.dikoreksiOleh = actorName;
    record.alasanKoreksi = String(alasan).trim();
    await record.save();

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: actorName,
      userRole: actorRole,
      aksi: 'MANUAL_ATTENDANCE_CORRECTION',
      objek: 'ATTENDANCE',
      objekId: record._id.toString(),
      nilaiLama: oldRecord,
      nilaiBaru: record.toObject(),
      alasan: String(alasan).trim(),
    });

    res.json({ success: true, record });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

type ServerOvertimeStatus =
  | 'DRAFT'
  | 'MENUNGGU_KOORDINATOR'
  | 'MENUNGGU_KABID'
  | 'MENUNGGU_KABID_DUKBIS'
  | 'MENUNGGU_KACAB'
  | 'DISETUJUI'
  | 'DITOLAK';

function resolveInitialSplStatusServer(emp: any): ServerOvertimeStatus {
  if (!emp) return 'MENUNGGU_KOORDINATOR';
  const hasAny = Boolean(emp.koordinatorId || emp.kabidId || emp.kabidDukbisId || emp.kacabId);
  if (!hasAny) return 'MENUNGGU_KOORDINATOR';
  if (emp.koordinatorId) return 'MENUNGGU_KOORDINATOR';
  if (emp.kabidId) return 'MENUNGGU_KABID';
  if (emp.kabidDukbisId) return 'MENUNGGU_KABID_DUKBIS';
  return 'MENUNGGU_KACAB';
}

function resolveNextSplStatusServer(currentStatus: string, emp: any): ServerOvertimeStatus {
  const hasAny = Boolean(emp && (emp.koordinatorId || emp.kabidId || emp.kabidDukbisId || emp.kacabId));

  if (currentStatus === 'MENUNGGU_KOORDINATOR') {
    if (!hasAny) return 'MENUNGGU_KABID';
    if (emp?.kabidId) return 'MENUNGGU_KABID';
    if (emp?.kabidDukbisId) return 'MENUNGGU_KABID_DUKBIS';
    if (emp?.kacabId) return 'MENUNGGU_KACAB';
    return 'DISETUJUI';
  }
  if (currentStatus === 'MENUNGGU_KABID') {
    if (!hasAny) return 'MENUNGGU_KABID_DUKBIS';
    if (emp?.kabidDukbisId) return 'MENUNGGU_KABID_DUKBIS';
    if (emp?.kacabId) return 'MENUNGGU_KACAB';
    return 'DISETUJUI';
  }
  if (currentStatus === 'MENUNGGU_KABID_DUKBIS') {
    if (!hasAny) return 'MENUNGGU_KACAB';
    if (emp?.kacabId) return 'MENUNGGU_KACAB';
    return 'DISETUJUI';
  }
  return 'DISETUJUI';
}

// 8. Overtime: Create SPL
apiRouter.post('/overtime/create', requireAuth, async (req: Request, res: Response) => {
  try {
    const {
      employeeId,
      tanggal,
      jamMulai,
      jamSelesai,
      totalJam,
      tipe = 'RENCANA',
      status: requestedStatus,
      items,
    } = req.body;

    if (!employeeId || !tanggal || !jamMulai || !jamSelesai || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Formulir SPL belum lengkap atau rincian kegiatan kosong.' });
    }

    // Verify employee eligibility
    const emp = await findEmployeeFlexible(employeeId);
    if (!emp || !emp.berhakLembur) {
      return res.status(403).json({ error: 'Pegawai tidak memiliki hak lembur sesuai ketentuan HC.' });
    }

    // Izinkan DRAFT hanya untuk OTOMATIS_SHIFT saat absen masuk; selain itu ikuti hierarki awal (Cabang / UP)
    const targetStatus =
      tipe === 'OTOMATIS_SHIFT' && requestedStatus === 'DRAFT'
        ? 'DRAFT'
        : resolveInitialSplStatusServer(emp);

    const requiredCount = Math.max(1, Math.ceil(Number(totalJam) || items.length));
    const normalizedItems = items.slice(0, requiredCount).map((it: any, idx: number) => ({
      jamKe: Number(it?.jamKe) || idx + 1,
      kegiatan: typeof it?.kegiatan === 'string' ? it.kegiatan.trim() : '',
    }));

    if (targetStatus !== 'DRAFT') {
      if (normalizedItems.length < requiredCount) {
        return res.status(400).json({
          error: `Uraian kegiatan per jam wajib diisi lengkap untuk ${requiredCount} jam.`,
        });
      }
      for (let i = 0; i < requiredCount; i++) {
        if (!normalizedItems[i] || normalizedItems[i].kegiatan.length < 5) {
          return res.status(400).json({
            error: `Uraian kegiatan Jam ke-${i + 1} wajib diisi minimal 5 karakter.`,
          });
        }
      }
    }

    const canonicalEmpId = emp._id.toString();
    const spl = await OvertimeRequestModel.create({
      employeeId: canonicalEmpId,
      tanggal,
      jamMulai,
      jamSelesai,
      totalJam,
      tipe,
      status: targetStatus,
      items: normalizedItems,
      approvals: [],
    });

    // Jika hierarki melewati L1 (misal langsung ke L2 Kabid/Ka.UP atau lebih tinggi), hitung estimasi biaya agar L2+ dapat melihat total biaya saat approval
    if (targetStatus !== 'DRAFT' && targetStatus !== 'MENUNGGU_KOORDINATOR') {
      spl.hasil = await calculateSplHasilServer(spl);
      await spl.save();
    }

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: req.authUser!.roles?.[0] || 'PEGAWAI',
      aksi: targetStatus === 'DRAFT' ? 'DRAFT_SPL_OTOMATIS' : 'AJUKAN_SPL',
      objek: 'OVERTIME_REQUEST',
      objekId: spl._id.toString(),
      nilaiBaru: { tanggal, totalJam, tipe, status: targetStatus },
      alasan:
        targetStatus === 'DRAFT'
          ? `Draf SPL Otomatis Shift tanggal ${tanggal} (${totalJam} jam) dibuat saat absen masuk, menunggu rincian kegiatan pegawai`
          : `Pengajuan SPL ${tipe} untuk tanggal ${tanggal} (${totalJam} jam)`,
    });

    res.json({ success: true, overtimeRequest: spl });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 8b. Overtime: Pegawai Melengkapi / Memperbarui Uraian Kegiatan Per Jam (Draft -> Tahap Persetujuan Awal)
apiRouter.post('/overtime/submit-details', requireAuth, async (req: Request, res: Response) => {
  try {
    const { splId, items } = req.body;
    if (!splId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'splId dan uraian kegiatan per jam wajib diisi.' });
    }

    const spl = await OvertimeRequestModel.findById(splId);
    if (!spl) {
      return res.status(404).json({ error: 'Dokumen SPL tidak ditemukan.' });
    }

    const isHc = req.authUser!.roles?.includes('HC');
    if (spl.employeeId !== req.authUser!.id && !isHc) {
      return res.status(403).json({ error: 'Anda hanya dapat mengisi rincian kegiatan SPL milik sendiri.' });
    }

    const isInitialWaiting =
      spl.status !== 'DISETUJUI' &&
      spl.status !== 'DITOLAK' &&
      (!spl.approvals || spl.approvals.length === 0);
    if (spl.status !== 'DRAFT' && !isInitialWaiting) {
      return res.status(400).json({
        error: 'Uraian kegiatan tidak dapat diubah karena SPL sudah diproses pada tahap persetujuan.',
      });
    }

    const requiredCount = Math.max(1, Math.ceil(Number(spl.totalJam) || items.length));
    if (items.length < requiredCount) {
      return res.status(400).json({
        error: `Uraian kegiatan wajib diisi lengkap untuk ${requiredCount} jam.`,
      });
    }

    const normalizedItems = [];
    for (let i = 0; i < requiredCount; i++) {
      const raw = items[i];
      const text = typeof raw?.kegiatan === 'string' ? raw.kegiatan.trim() : '';
      if (text.length < 5) {
        return res.status(400).json({
          error: `Uraian kegiatan Jam ke-${i + 1} wajib diisi minimal 5 karakter.`,
        });
      }
      normalizedItems.push({ jamKe: i + 1, kegiatan: text });
    }

    const previousStatus = spl.status;
    spl.items = normalizedItems;
    if (spl.status === 'DRAFT') {
      const empOwner = await findEmployeeFlexible(spl.employeeId);
      spl.status = resolveInitialSplStatusServer(empOwner) as any;
    }
    if (
      spl.status !== 'DRAFT' &&
      spl.status !== 'MENUNGGU_KOORDINATOR' &&
      (!spl.hasil || !Array.isArray(spl.hasil.rincian) || spl.hasil.rincian.length === 0)
    ) {
      spl.hasil = await calculateSplHasilServer(spl);
    }
    await spl.save();

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: req.authUser!.roles?.[0] || 'PEGAWAI',
      aksi: previousStatus === 'DRAFT' ? 'AJUKAN_SPL_OTOMATIS' : 'UPDATE_KEGIATAN_SPL',
      objek: 'OVERTIME_REQUEST',
      objekId: spl._id.toString(),
      nilaiBaru: { tanggal: spl.tanggal, status: spl.status, items: normalizedItems },
      alasan: `Pegawai mengisi uraian kegiatan lembur (${requiredCount} jam) untuk tanggal ${spl.tanggal}`,
    });

    res.json({ success: true, overtimeRequest: spl });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Delete/Discard DRAFT Overtime Request (ketika pegawai memilih Tidak mengajukan lembur otomatis saat Absen Pulang)
apiRouter.delete('/overtime/draft/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '');
    if (!isValidObjectId(id)) {
      return res.status(400).json({ error: 'ID SPL tidak valid.' });
    }

    const spl = await OvertimeRequestModel.findById(id);
    if (!spl) {
      return res.status(404).json({ error: 'Data draf SPL tidak ditemukan.' });
    }

    const isOwner = spl.employeeId === req.authUser!.id;
    const isHc = req.authUser!.roles?.includes('HC');
    if (!isOwner && !isHc) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses untuk menghapus draf SPL ini.' });
    }

    if (spl.status !== 'DRAFT') {
      return res.status(400).json({ error: 'Hanya draf SPL berstatus DRAFT yang dapat dibatalkan.' });
    }

    await OvertimeRequestModel.deleteOne({ _id: spl._id });

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: req.authUser!.roles?.[0] || 'PEGAWAI',
      aksi: 'BATAL_DRAFT_SPL',
      objek: 'OVERTIME_REQUEST',
      objekId: spl._id.toString(),
      nilaiLama: { tanggal: spl.tanggal, status: spl.status, totalJam: spl.totalJam },
      alasan: `Pegawai memilih tidak mengajukan lembur otomatis saat absen pulang (${spl.tanggal})`,
    });

    res.json({ success: true, deleted: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Helper server-side kalkulasi biaya lembur PP 36/2021
async function calculateSplHasilServer(spl: any) {
  const salaryDoc = await SalaryModel.findOne({ employeeId: spl.employeeId }).sort({ berlakuMulai: -1, createdAt: -1 });
  const upahTetap = salaryDoc ? (salaryDoc.upahPokok + salaryDoc.tunjanganTetap) : 0;
  const upahPerJam = Math.round((upahTetap / 173) * 100) / 100;

  let normalHours = 8;
  const empDoc = isValidObjectId(spl.employeeId) ? await EmployeeModel.findById(spl.employeeId).lean() : null;
  if (empDoc) {
    const teamDoc = empDoc.teamId && isValidObjectId(empDoc.teamId) ? await TeamModel.findById(empDoc.teamId).lean() : null;
    const schRef = teamDoc?.jadwalId || empDoc.tipeJadwalId;
    if (schRef) {
      const schDoc = await ScheduleModel.findOne({
        $or: [{ kode: schRef }, ...(isValidObjectId(schRef) ? [{ _id: schRef }] : [])],
      }).lean();
      if (schDoc && Number(schDoc.jamKerjaNormal) > 0) {
        normalHours = Number(schDoc.jamKerjaNormal);
      }
    }
  }

  let jamAktual = spl.totalJam;
  const attendance = await AttendanceModel.findOne({ employeeId: spl.employeeId, tanggalShift: spl.tanggal });
  if (attendance && attendance.clockInAt && attendance.clockOutAt) {
    const inMs = new Date(attendance.clockInAt).getTime();
    const outMs = new Date(attendance.clockOutAt).getTime();
    const totalDurasiJam = (outMs - inMs) / (1000 * 60 * 60);
    const calcAktual = Math.max(0, Math.round((totalDurasiJam - normalHours) * 10) / 10);
    if (calcAktual > 0) jamAktual = calcAktual;
  }

  const jamDisetujui = spl.totalJam;
  const jamTerhitung = Math.max(0, Math.min(jamDisetujui, jamAktual));
  const rincian: Array<{ jamKe: number; pengali: number; upahPerJam: number; nominal: number }> = [];
  let totalNominal = 0;

  const fullHours = Math.floor(jamTerhitung);
  const fractionalHour = jamTerhitung - fullHours;

  for (let j = 1; j <= fullHours; j++) {
    const pengali = j === 1 ? 1.5 : 2.0;
    const subtotal = Math.round(pengali * upahPerJam);
    totalNominal += subtotal;
    rincian.push({
      jamKe: j,
      pengali,
      upahPerJam,
      nominal: subtotal,
    });
  }

  if (fractionalHour > 0) {
    const jamKe = fullHours + 1;
    const pengali = jamKe === 1 ? 1.5 : 2.0;
    const subtotal = Math.round(fractionalHour * pengali * upahPerJam);
    totalNominal += subtotal;
    rincian.push({
      jamKe,
      pengali,
      upahPerJam,
      nominal: subtotal,
    });
  }

  return {
    jamDisetujui,
    jamAktual,
    jamDibayar: jamTerhitung,
    jenisHari: 'KERJA_BIASA',
    upahPerJam,
    rincian,
    nominal: Math.round(totalNominal),
  };
}

// 9. Overtime: Approve SPL (Tiered Approval Level 1 -> 2 Kabid/Ka.UP -> 3 Kabid Dukbis -> 4 Kacab)
apiRouter.post('/overtime/approve', requireAuth, requireRoles('KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC'), async (req: Request, res: Response) => {
  try {
    const { splId, approverId, approverNama, approverRole, catatan = 'Disetujui' } = req.body;
    if (!splId || !approverRole) {
      return res.status(400).json({ error: 'splId dan approverRole wajib diisi.' });
    }

    const spl = await OvertimeRequestModel.findById(splId);
    if (!spl) {
      return res.status(404).json({ error: 'Pengajuan SPL tidak ditemukan.' });
    }

    const isHc = approverRole === 'HC';
    const splOwner = await findEmployeeFlexible(spl.employeeId);

    if (spl.status === 'MENUNGGU_KOORDINATOR' && (approverRole === 'KOORDINATOR' || isHc)) {
      spl.status = resolveNextSplStatusServer('MENUNGGU_KOORDINATOR', splOwner) as any;
      spl.approvals.push({
        level: 1,
        approverId,
        approverNama,
        keputusan: 'DISETUJUI',
        catatan,
        waktu: new Date(),
      });
      spl.hasil = await calculateSplHasilServer(spl);
    } else if (spl.status === 'MENUNGGU_KABID' && (approverRole === 'KABID' || approverRole === 'KAUP' || isHc)) {
      spl.status = resolveNextSplStatusServer('MENUNGGU_KABID', splOwner) as any;
      spl.approvals.push({
        level: 2,
        approverId,
        approverNama,
        keputusan: 'DISETUJUI',
        catatan,
        waktu: new Date(),
      });
      if (!spl.hasil || !Array.isArray(spl.hasil.rincian) || spl.hasil.rincian.length === 0) {
        spl.hasil = await calculateSplHasilServer(spl);
      }
    } else if (spl.status === 'MENUNGGU_KABID_DUKBIS' && (approverRole === 'KABID_DUKBIS' || isHc)) {
      spl.status = resolveNextSplStatusServer('MENUNGGU_KABID_DUKBIS', splOwner) as any;
      spl.approvals.push({
        level: 3,
        approverId,
        approverNama,
        keputusan: 'DISETUJUI',
        catatan,
        waktu: new Date(),
      });
      if (!spl.hasil || !Array.isArray(spl.hasil.rincian) || spl.hasil.rincian.length === 0) {
        spl.hasil = await calculateSplHasilServer(spl);
      }
    } else if (spl.status === 'MENUNGGU_KACAB' && (approverRole === 'KACAB' || isHc)) {
      spl.status = 'DISETUJUI';
      spl.approvals.push({
        level: 4,
        approverId,
        approverNama,
        keputusan: 'DISETUJUI',
        catatan,
        waktu: new Date(),
      });
      if (!spl.hasil || !Array.isArray(spl.hasil.rincian) || spl.hasil.rincian.length === 0) {
        spl.hasil = await calculateSplHasilServer(spl);
      }
    } else {
      return res.status(400).json({ error: `Status SPL (${spl.status}) tidak sesuai untuk approval oleh ${approverRole}.` });
    }

    await spl.save();

    // Audit Log
    await AuditLogModel.create({
      waktu: new Date(),
      userId: approverId || 'SYS',
      userNama: approverNama,
      userRole: approverRole,
      aksi: `APPROVE_OVERTIME_${approverRole}`,
      objek: 'OVERTIME_REQUEST',
      objekId: splId,
      nilaiBaru: { status: spl.status, nominal: spl.hasil?.nominal },
      alasan: catatan,
    });

    res.json({ success: true, overtimeRequest: spl });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 10. Overtime: Reject SPL
apiRouter.post('/overtime/reject', requireAuth, requireRoles('KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC'), async (req: Request, res: Response) => {
  try {
    const { splId, approverId, approverNama, approverRole, alasanPenolakan } = req.body;
    if (!splId || !alasanPenolakan) {
      return res.status(400).json({ error: 'splId dan alasanPenolakan wajib diisi.' });
    }

    const spl = await OvertimeRequestModel.findById(splId);
    if (!spl) {
      return res.status(404).json({ error: 'Pengajuan SPL tidak ditemukan.' });
    }

    const rejectLevel: 1 | 2 | 3 | 4 =
      approverRole === 'KOORDINATOR'
        ? 1
        : approverRole === 'KABID' || approverRole === 'KAUP'
        ? 2
        : approverRole === 'KABID_DUKBIS'
        ? 3
        : approverRole === 'KACAB'
        ? 4
        : spl.status === 'MENUNGGU_KOORDINATOR'
        ? 1
        : spl.status === 'MENUNGGU_KABID'
        ? 2
        : spl.status === 'MENUNGGU_KABID_DUKBIS'
        ? 3
        : 4;

    spl.status = 'DITOLAK';
    spl.alasanPenolakan = alasanPenolakan;
    spl.hasil = undefined;
    spl.approvals.push({
      level: rejectLevel,
      approverId,
      approverNama,
      keputusan: 'DITOLAK',
      catatan: alasanPenolakan,
      waktu: new Date(),
    });

    await spl.save();

    await AuditLogModel.create({
      waktu: new Date(),
      userId: approverId,
      userNama: approverNama,
      userRole: approverRole,
      aksi: 'REJECT_OVERTIME',
      objek: 'OVERTIME_REQUEST',
      objekId: splId,
      alasan: alasanPenolakan,
    });

    res.json({ success: true, overtimeRequest: spl });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 11. Overtime: Batch Approve Shift Auto Overtime (Langsung hitung biaya lembur saat disetujui Koordinator)
apiRouter.post('/overtime/batch-approve-shift', requireAuth, requireRoles('KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC'), async (req: Request, res: Response) => {
  try {
    const { splIds, approverId, approverNama } = req.body;
    if (!Array.isArray(splIds) || splIds.length === 0) {
      return res.status(400).json({ error: 'Daftar ID SPL kosong.' });
    }

    const splList = await OvertimeRequestModel.find({
      _id: { $in: splIds },
      tipe: 'OTOMATIS_SHIFT',
      status: 'MENUNGGU_KOORDINATOR',
    });

    let modifiedCount = 0;
    for (const spl of splList) {
      const splOwner = await findEmployeeFlexible(spl.employeeId);
      spl.status = resolveNextSplStatusServer('MENUNGGU_KOORDINATOR', splOwner) as any;
      spl.approvals.push({
        level: 1,
        approverId,
        approverNama,
        keputusan: 'DISETUJUI',
        catatan: 'Batch approve lembur shift otomatis oleh Koordinator',
        waktu: new Date(),
      });
      spl.hasil = await calculateSplHasilServer(spl);
      await spl.save();
      modifiedCount++;
    }

    res.json({ success: true, modifiedCount });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 12. Salaries: Get Salary History (HC Only)
apiRouter.get('/salaries', requireAuth, requireRoles('HC'), async (_req: Request, res: Response) => {
  try {
    const salaries = await SalaryModel.find().sort({ berlakuMulai: -1, createdAt: -1 }).lean();
    res.json({ salaries });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 13. Salaries: Create New Salary Record (HC Only)
apiRouter.post('/salaries', requireAuth, requireRoles('HC'), async (req: Request, res: Response) => {
  try {
    const { employeeId, upahPokok, tunjanganTetap, berlakuMulai, diubahOleh } = req.body;
    if (
      !employeeId ||
      upahPokok === undefined ||
      upahPokok === null ||
      tunjanganTetap === undefined ||
      tunjanganTetap === null ||
      !berlakuMulai
    ) {
      return res.status(400).json({ error: 'Data gaji tidak lengkap.' });
    }

    const emp = await findEmployeeFlexible(employeeId);
    const canonicalEmpId = emp ? emp._id.toString() : String(employeeId).trim();

    const newSalary = await SalaryModel.create({
      employeeId: canonicalEmpId,
      upahPokok: Number(upahPokok),
      tunjanganTetap: Number(tunjanganTetap),
      berlakuMulai,
      diubahOleh: req.authUser!.id || diubahOleh || 'HC',
    });

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: 'CREATE_SALARY_RECORD',
      objek: 'SALARY',
      objekId: canonicalEmpId,
      nilaiBaru: {
        upahPokok: Number(upahPokok),
        tunjanganTetap: Number(tunjanganTetap),
        berlakuMulai,
      },
      alasan: `Pembaruan data gaji pokok dan tunjangan tetap pegawai${emp ? ` ${emp.nama} (${emp.npp})` : ''} oleh HC ${req.authUser!.nama}`,
    });

    res.json({ success: true, salary: newSalary });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 14. Employees: Create or Update Employee (HC & IT, dengan penulisan gaji khusus HC)
apiRouter.post('/employees', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const isHcActor = req.authUser!.roles.includes('HC');
    const actorRoleLabel = isHcActor ? 'HC' : 'IT';

    const {
      isNew,
      employeeId,
      _id,
      npp,
      nama,
      email,
      password,
      kategori,
      lokasiId,
      klien,
      jabatan,
      golongan,
      berhakLembur,
      tipeJadwalId,
      teamId,
      koordinatorId,
      kabidId,
      kabidDukbisId,
      kacabId,
      roles,
      aktif,
      statusKerja,
      tanggalBerhenti,
      alasanBerhenti,
      upahPokok,
      tunjanganTetap,
      mustChangePassword,
    } = req.body;

    const targetId = employeeId || _id;
    let emp = null;

    if (targetId && !isNew) {
      const isValidId = typeof targetId === 'string' && /^[0-9a-fA-F]{24}$/.test(targetId);
      if (isValidId) {
        emp = await EmployeeModel.findById(targetId);
      }
      if (!emp && npp) {
        emp = await EmployeeModel.findOne({ npp: String(npp).trim() });
      }
    }

    // Creating NEW employee
    if (!emp || isNew) {
      const trimmedNpp = String(npp || '').trim();
      if (!trimmedNpp || !nama) {
        return res.status(400).json({ error: 'NPP dan Nama wajib diisi untuk pegawai baru.' });
      }

      // Check NPP uniqueness
      const existingNpp = await EmployeeModel.findOne({ npp: trimmedNpp });
      if (existingNpp) {
        return res.status(400).json({ error: `NPP ${trimmedNpp} sudah terdaftar untuk pegawai ${existingNpp.nama}.` });
      }

      const defaultLocId = lokasiId || (await LocationModel.findOne().lean())?._id?.toString() || '';
      let resolvedTipeJadwalId = tipeJadwalId || 'STEADY_DAY';
      if (teamId && isValidObjectId(teamId)) {
        const assignedTeam = await TeamModel.findById(teamId).lean();
        if (assignedTeam?.jadwalId) {
          resolvedTipeJadwalId = assignedTeam.jadwalId;
        }
      }
      // Hanya HC yang berhak menetapkan peran sistem selain PEGAWAI
      const requestedRoles: string[] = Array.isArray(roles) && roles.length > 0
        ? roles.map((r: any) => String(r).trim().toUpperCase()).filter(Boolean)
        : ['PEGAWAI'];
      if (!isHcActor && requestedRoles.some((r) => r !== 'PEGAWAI')) {
        return res.status(403).json({
          error: 'Akses ditolak: Hanya HC yang berhak menetapkan peran & kewenangan sistem (Jabatan Sistem).',
        });
      }
      const rolesToPersist = isHcActor ? Array.from(new Set(requestedRoles)) : ['PEGAWAI'];

      const passwordHash = await bcrypt.hash(password || 'password123', 10);
      emp = await EmployeeModel.create({
        npp: trimmedNpp,
        nama: String(nama).trim(),
        email: email ? String(email).trim() : `${trimmedNpp.toLowerCase()}@perusahaan.co.id`,
        passwordHash,
        kategori: kategori || 'PTT_PROJECT',
        lokasiId: defaultLocId,
        klien: klien || undefined,
        jabatan: jabatan || 'Staff Operasional',
        golongan: golongan || 'II/A',
        berhakLembur: berhakLembur !== undefined ? berhakLembur : (kategori === 'PTT_PROJECT'),
        tipeJadwalId: resolvedTipeJadwalId,
        teamId: teamId || null,
        koordinatorId: koordinatorId || null,
        kabidId: kabidId || null,
        kabidDukbisId: kabidDukbisId || null,
        kacabId: kacabId || null,
        roles: rolesToPersist as any,
        aktif: aktif !== undefined ? aktif : true,
        statusKerja: statusKerja || (aktif === false ? 'NON_AKTIF' : 'AKTIF'),
        tanggalBerhenti: tanggalBerhenti || undefined,
        alasanBerhenti: alasanBerhenti || undefined,
        mustChangePassword: mustChangePassword !== undefined ? Boolean(mustChangePassword) : true,
      });

      // Save initial salary strictly only when actor has HC role and salary fields are provided
      if (isHcActor && (upahPokok !== undefined && upahPokok !== null && upahPokok !== '')) {
        await SalaryModel.create({
          employeeId: emp._id.toString(),
          upahPokok: Number(upahPokok) || 0,
          tunjanganTetap: Number(tunjanganTetap ?? 0) || 0,
          berlakuMulai: new Date().toISOString().substring(0, 10),
          diubahOleh: req.authUser!.id,
        });
      }

      await AuditLogModel.create({
        waktu: new Date(),
        userId: req.authUser!.id,
        userNama: req.authUser!.nama,
        userRole: actorRoleLabel,
        aksi: 'CREATE_EMPLOYEE',
        objek: 'EMPLOYEE',
        objekId: emp._id.toString(),
        nilaiBaru: { npp: emp.npp, nama: emp.nama, jabatan: emp.jabatan, kategori: emp.kategori, roles: emp.roles },
        alasan: `Pendaftaran pegawai baru ke database MongoDB Atlas oleh ${actorRoleLabel} ${req.authUser!.nama} (Password default: password123)`,
      });

      const empObj = emp.toObject();
      delete (empObj as any).passwordHash;
      return res.json({ success: true, employee: empObj, isNew: true });
    }

    // Updating EXISTING employee
    if (npp) emp.npp = String(npp).trim();
    if (nama) emp.nama = String(nama).trim();
    if (email) emp.email = String(email).trim();
    if (berhakLembur !== undefined) emp.berhakLembur = berhakLembur;
    if (kategori) emp.kategori = kategori;
    if (klien !== undefined) emp.klien = klien;
    if (jabatan) emp.jabatan = jabatan;
    if (golongan) emp.golongan = golongan;
    if (tipeJadwalId) emp.tipeJadwalId = tipeJadwalId;
    if (lokasiId) emp.lokasiId = lokasiId;
    if (teamId !== undefined) emp.teamId = teamId || null;
    if (emp.teamId && isValidObjectId(emp.teamId)) {
      const assignedTeam = await TeamModel.findById(emp.teamId).lean();
      if (assignedTeam?.jadwalId) {
        emp.tipeJadwalId = assignedTeam.jadwalId;
      }
    }
    if (koordinatorId !== undefined) emp.koordinatorId = koordinatorId || null;
    if (kabidId !== undefined) emp.kabidId = kabidId || null;
    if (kabidDukbisId !== undefined) emp.kabidDukbisId = kabidDukbisId || null;
    if (kacabId !== undefined) emp.kacabId = kacabId || null;
    if (aktif !== undefined) emp.aktif = aktif;
    if (statusKerja !== undefined) emp.statusKerja = statusKerja;
    if (tanggalBerhenti !== undefined) emp.tanggalBerhenti = tanggalBerhenti || undefined;
    if (alasanBerhenti !== undefined) emp.alasanBerhenti = alasanBerhenti || undefined;
    if (emp.aktif && !statusKerja) {
      emp.statusKerja = 'AKTIF';
      emp.tanggalBerhenti = undefined;
      emp.alasanBerhenti = undefined;
    } else if (!emp.aktif && (!emp.statusKerja || emp.statusKerja === 'AKTIF')) {
      emp.statusKerja = 'NON_AKTIF';
    }
    // Hanya HC yang berhak mengubah Setting Peran & Kewenangan Approval (Jabatan Sistem)
    if (Array.isArray(roles) && roles.length > 0) {
      const normalizedIncoming = Array.from(
        new Set(roles.map((r: any) => String(r).trim().toUpperCase()).filter(Boolean))
      ).sort();
      const normalizedCurrent = Array.from(
        new Set((emp.roles || ['PEGAWAI']).map((r: any) => String(r).trim().toUpperCase()).filter(Boolean))
      ).sort();
      const rolesChanged =
        normalizedIncoming.length !== normalizedCurrent.length ||
        normalizedIncoming.some((r, idx) => r !== normalizedCurrent[idx]);

      if (!isHcActor) {
        if (rolesChanged) {
          return res.status(403).json({
            error: 'Akses ditolak: Hanya HC yang berhak mengubah Setting Peran & Kewenangan Approval (Jabatan Sistem).',
          });
        }
      } else {
        emp.roles = normalizedIncoming as any;
      }
    }

    await emp.save();

    if (!emp.aktif) {
      revokeAllUserSessions(emp._id.toString());
    }

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: actorRoleLabel,
      aksi: 'UPDATE_EMPLOYEE',
      objek: 'EMPLOYEE',
      objekId: emp._id.toString(),
      nilaiBaru: {
        npp: emp.npp,
        nama: emp.nama,
        berhakLembur: emp.berhakLembur,
        kategori: emp.kategori,
        aktif: emp.aktif,
        statusKerja: emp.statusKerja,
        tanggalBerhenti: emp.tanggalBerhenti,
      },
      alasan: alasanBerhenti
        ? `Pembaruan data/status pegawai (${emp.statusKerja}): ${alasanBerhenti}`
        : `Pembaruan data dan status kepegawaian oleh ${actorRoleLabel}`,
    });

    const empObj = emp.toObject();
    delete (empObj as any).passwordHash;
    res.json({ success: true, employee: empObj, isNew: false });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 14a-0. Employees: Delete Employee Permanently (HC & IT)
apiRouter.delete('/employees/:id', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const nppParam = typeof req.query.npp === 'string' ? req.query.npp.trim() : '';

    if (!targetId && !nppParam) {
      return res.status(400).json({ error: 'ID atau NPP pegawai wajib disertakan.' });
    }

    if (targetId === req.authUser!.id) {
      return res.status(400).json({ error: 'Akun HC yang sedang aktif digunakan tidak dapat dihapus.' });
    }

    let emp = null;
    if (/^[0-9a-fA-F]{24}$/.test(targetId)) {
      emp = await EmployeeModel.findById(targetId);
    }
    if (!emp && nppParam) {
      emp = await EmployeeModel.findOne({ npp: nppParam });
    }

    if (!emp) {
      return res.status(404).json({ error: 'Pegawai tidak ditemukan di database.' });
    }

    if (emp._id.toString() === req.authUser!.id) {
      return res.status(400).json({ error: 'Akun HC yang sedang aktif digunakan tidak dapat dihapus.' });
    }

    const empIdStr = emp._id.toString();
    const snapshot = {
      npp: emp.npp,
      nama: emp.nama,
      jabatan: emp.jabatan,
      lokasiId: emp.lokasiId,
      kategori: emp.kategori,
      statusKerja: emp.statusKerja || (emp.aktif ? 'AKTIF' : 'NON_AKTIF'),
    };

    revokeAllUserSessions(empIdStr);
    await EmployeeModel.deleteOne({ _id: emp._id });
    await RosterModel.deleteMany({ employeeId: empIdStr }).catch(() => {});
    await SalaryModel.deleteMany({ employeeId: empIdStr }).catch(() => {});

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: 'DELETE_EMPLOYEE',
      objek: 'EMPLOYEE',
      objekId: empIdStr,
      nilaiLama: snapshot,
      alasan: `Pegawai ${snapshot.nama} (${snapshot.npp}) dihapus permanen oleh HC ${req.authUser!.nama}`,
    });

    res.json({ success: true, deletedId: empIdStr });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 14a-1. Employees: Reset Password to Default ('password123') & Force Change on Next Login (HC & IT)
apiRouter.post('/employees/reset-password', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const { employeeId, npp, actorId, actorNama } = req.body;
    let emp = null;
    if (employeeId && typeof employeeId === 'string' && /^[0-9a-fA-F]{24}$/.test(employeeId)) {
      emp = await EmployeeModel.findById(employeeId);
    }
    if (!emp && npp) {
      emp = await EmployeeModel.findOne({ npp: String(npp).trim() });
    }
    if (!emp) {
      return res.status(404).json({ error: 'Pegawai tidak ditemukan di database.' });
    }

    emp.passwordHash = await bcrypt.hash('password123', 10);
    emp.mustChangePassword = true;
    await emp.save();

    // Cabut seluruh token sesi aktif pegawai tersebut setelah reset password
    revokeAllUserSessions(emp._id.toString());

    await AuditLogModel.create({
      waktu: new Date(),
      userId: actorId || req.authUser!.id,
      userNama: actorNama || req.authUser!.nama,
      userRole: 'HC',
      aksi: 'HC_RESET_PASSWORD',
      objek: 'EMPLOYEE',
      objekId: emp._id.toString(),
      nilaiBaru: { npp: emp.npp, nama: emp.nama, mustChangePassword: true },
      alasan: `Reset kata sandi pegawai ${emp.nama} (${emp.npp}) ke default password123 oleh HC`,
    });

    const empObj = emp.toObject();
    delete (empObj as any).passwordHash;
    res.json({ success: true, employee: empObj });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 14a-2. Employees: Bulk Import from Excel (HC & IT - gaji awal hanya diproses bila actor HC)
apiRouter.post('/employees/bulk-import', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const isHcActor = req.authUser!.roles.includes('HC');
    const { items, actorId, actorNama } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Daftar pegawai yang diimpor kosong.' });
    }

    const defaultHash = await bcrypt.hash('password123', 10);
    const savedPairs: Array<{ emp: any; item: any }> = [];
    const errors: string[] = [];

    const allLocations = await LocationModel.find().lean();
    const allTeams = await TeamModel.find().lean();
    const allSchedules = await ScheduleModel.find().lean();
    const validRoles = new Set(['PEGAWAI', 'KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC', 'IT', 'MANAJEMEN']);

    const normalizeRolesInput = (rawRoles: any): string[] | undefined => {
      if (!rawRoles) return undefined;
      const arr = Array.isArray(rawRoles)
        ? rawRoles
        : String(rawRoles)
            .split(/[,;|]+/)
            .map((s) => s.trim());
      const mapped = arr
        .map((r) => String(r).trim().toUpperCase().replace(/\s+/g, '_'))
        .map((r) => {
          if (r === 'KEPALA_UP' || r === 'KA_UP' || r === 'KAUP') return 'KAUP';
          if (r === 'KEPALA_CABANG') return 'KACAB';
          return r;
        })
        .filter((r) => validRoles.has(r));
      if (mapped.length === 0) return ['PEGAWAI'];
      if (!mapped.includes('PEGAWAI')) mapped.push('PEGAWAI');
      return Array.from(new Set(mapped));
    };

    // TAHAP 1: Simpan / perbarui seluruh data pegawai dan gaji awal
    for (const item of items) {
      try {
        const trimmedNpp = String(item.npp || '').trim();
        if (!trimmedNpp || !item.nama) {
          errors.push(`Data dilewati karena NPP atau Nama kosong.`);
          continue;
        }

        let resolvedTeamId: string | null = item.teamId ? String(item.teamId).trim() : null;
        let resolvedLokasiId: string = item.lokasiId ? String(item.lokasiId).trim() : '';
        let resolvedJadwalId: string = item.tipeJadwalId ? String(item.tipeJadwalId).trim() : '';
        let resolvedKlien: string | undefined = item.klien ? String(item.klien).trim() : undefined;

        // Resolve lokasi berdasarkan ID atau Nama Lokasi (case-insensitive)
        if (resolvedLokasiId) {
          const matchedLoc = allLocations.find(
            (l: any) =>
              l._id.toString() === resolvedLokasiId ||
              l.nama.trim().toLowerCase() === resolvedLokasiId.toLowerCase()
          );
          if (matchedLoc) {
            resolvedLokasiId = matchedLoc._id.toString();
            if (!resolvedKlien && matchedLoc.klienDefault) {
              resolvedKlien = matchedLoc.klienDefault;
            }
          }
        }

        // Resolve tim berdasarkan ID atau Nama Tim (filter per lokasi bila tersedia)
        if (resolvedTeamId) {
          const assignedTeam =
            allTeams.find(
              (t: any) =>
                t._id.toString() === resolvedTeamId ||
                (t.nama.trim().toLowerCase() === resolvedTeamId!.toLowerCase() &&
                  (!resolvedLokasiId || t.lokasiId === resolvedLokasiId))
            ) ||
            allTeams.find(
              (t: any) => t.nama.trim().toLowerCase() === resolvedTeamId!.toLowerCase()
            );

          if (assignedTeam) {
            resolvedTeamId = assignedTeam._id.toString();
            if (!resolvedLokasiId && assignedTeam.lokasiId) {
              resolvedLokasiId = assignedTeam.lokasiId;
            }
            if (assignedTeam.jadwalId) {
              resolvedJadwalId = assignedTeam.jadwalId;
            }
          }
        }

        // Resolve jadwal berdasarkan Kode, ID, atau Nama Jadwal
        if (resolvedJadwalId) {
          const matchedSch = allSchedules.find(
            (s: any) =>
              s._id.toString() === resolvedJadwalId ||
              s.kode.trim().toLowerCase() === resolvedJadwalId.toLowerCase() ||
              s.nama.trim().toLowerCase() === resolvedJadwalId.toLowerCase()
          );
          if (matchedSch) {
            resolvedJadwalId = matchedSch.kode;
          }
        }

        let emp = await EmployeeModel.findOne({ npp: trimmedNpp });

        if (!resolvedLokasiId && !emp) {
          resolvedLokasiId = allLocations[0]?._id?.toString() || '';
        }

        if (!resolvedKlien && resolvedLokasiId && /^[0-9a-fA-F]{24}$/.test(resolvedLokasiId)) {
          const locDoc = allLocations.find((l: any) => l._id.toString() === resolvedLokasiId);
          if (locDoc?.klienDefault) {
            resolvedKlien = locDoc.klienDefault;
          }
        }

        const parsedRoles = isHcActor ? normalizeRolesInput(item.roles) : undefined;

        if (emp) {
          emp.nama = String(item.nama).trim();
          emp.email = item.email ? String(item.email).trim() : emp.email;
          emp.kategori = item.kategori || emp.kategori;
          emp.lokasiId = resolvedLokasiId || emp.lokasiId;
          if (resolvedKlien !== undefined) emp.klien = resolvedKlien;
          emp.jabatan = item.jabatan || emp.jabatan;
          emp.golongan = item.golongan || emp.golongan;
          if (item.berhakLembur !== undefined) emp.berhakLembur = Boolean(item.berhakLembur);
          if (item.teamId !== undefined) {
            emp.teamId = resolvedTeamId || null;
          }
          if (resolvedJadwalId) {
            emp.tipeJadwalId = resolvedJadwalId;
          } else if (emp.teamId) {
            const currentTeam = allTeams.find((t: any) => t._id.toString() === emp!.teamId);
            if (currentTeam?.jadwalId) emp.tipeJadwalId = currentTeam.jadwalId;
          }
          if (isHcActor && parsedRoles) {
            emp.roles = parsedRoles as any;
          }
          emp.aktif = true;
          emp.statusKerja = 'AKTIF';
          await emp.save();
        } else {
          emp = await EmployeeModel.create({
            npp: trimmedNpp,
            nama: String(item.nama).trim(),
            email: item.email ? String(item.email).trim() : `${trimmedNpp.toLowerCase()}@perusahaan.co.id`,
            passwordHash: defaultHash,
            kategori: item.kategori || 'PTT_PROJECT',
            lokasiId: resolvedLokasiId,
            klien: resolvedKlien || undefined,
            jabatan: item.jabatan || 'Staff Operasional',
            golongan: item.golongan || 'II/A',
            berhakLembur: item.berhakLembur !== undefined ? Boolean(item.berhakLembur) : true,
            tipeJadwalId: resolvedJadwalId || 'STEADY_DAY',
            teamId: resolvedTeamId || null,
            roles: (isHcActor && parsedRoles ? parsedRoles : ['PEGAWAI']) as any,
            aktif: true,
            statusKerja: 'AKTIF',
            mustChangePassword: true,
          });
        }

        if (isHcActor && (item.upahPokok !== undefined && item.upahPokok !== null && item.upahPokok !== '')) {
          const nextUpah = Number(item.upahPokok);
          if (Number.isFinite(nextUpah) && nextUpah >= 0) {
            const latestSalary = await SalaryModel.findOne({ employeeId: emp._id.toString() })
              .sort({ berlakuMulai: -1, createdAt: -1 })
              .lean();
            const hasIncomingTunj =
              item.tunjanganTetap !== undefined && item.tunjanganTetap !== null && item.tunjanganTetap !== '';
            const nextTunj = hasIncomingTunj && Number.isFinite(Number(item.tunjanganTetap))
              ? Number(item.tunjanganTetap)
              : (latestSalary?.tunjanganTetap ?? 0);

            const salaryChanged =
              !latestSalary ||
              latestSalary.upahPokok !== nextUpah ||
              latestSalary.tunjanganTetap !== nextTunj;

            if (salaryChanged) {
              await SalaryModel.create({
                employeeId: emp._id.toString(),
                upahPokok: nextUpah,
                tunjanganTetap: nextTunj,
                berlakuMulai: new Date().toISOString().substring(0, 10),
                diubahOleh: actorId || req.authUser!.id,
              });
            }
          }
        }

        savedPairs.push({ emp, item });
      } catch (itemErr: any) {
        errors.push(`Gagal impor NPP ${item.npp}: ${itemErr.message}`);
      }
    }

    // TAHAP 2: Sambungkan hirarki atasan (Koordinator, Kabid, Kabid Dukbis, Kacab / Kepala UP) via NPP
    const allEmpRefs = await EmployeeModel.find({}, '_id npp').lean();
    const nppToIdMap = new Map<string, string>();
    for (const ref of allEmpRefs) {
      if (ref.npp) {
        nppToIdMap.set(String(ref.npp).trim().toUpperCase(), ref._id.toString());
      }
    }

    const resolveSupervisorRef = (
      rawRef: string | undefined,
      roleLabel: string,
      subordinateNpp: string,
      subordinateId: string
    ): string | null => {
      const cleaned = rawRef ? String(rawRef).trim() : '';
      if (!cleaned) return null;
      if (/^[0-9a-fA-F]{24}$/.test(cleaned)) {
        return cleaned === subordinateId ? null : cleaned;
      }
      const resolvedId = nppToIdMap.get(cleaned.toUpperCase());
      if (!resolvedId) {
        errors.push(`NPP ${subordinateNpp}: ${roleLabel} dengan NPP "${cleaned}" tidak ditemukan.`);
        return null;
      }
      if (resolvedId === subordinateId) {
        errors.push(`NPP ${subordinateNpp}: tidak dapat menunjuk diri sendiri sebagai ${roleLabel}.`);
        return null;
      }
      return resolvedId;
    };

    const savedEmployees: any[] = [];
    for (const { emp, item } of savedPairs) {
      const empId = emp._id.toString();
      let hierarchyDirty = false;

      if (item.hasHierarchyColumns || item.koordinatorNpp !== undefined || item.koordinatorId !== undefined) {
        const refVal = item.koordinatorNpp !== undefined ? item.koordinatorNpp : item.koordinatorId;
        if (refVal !== undefined) {
          emp.koordinatorId = resolveSupervisorRef(refVal, 'Koordinator', emp.npp, empId);
          hierarchyDirty = true;
        }
      }
      if (item.hasHierarchyColumns || item.kabidNpp !== undefined || item.kabidId !== undefined) {
        const refVal = item.kabidNpp !== undefined ? item.kabidNpp : item.kabidId;
        if (refVal !== undefined) {
          emp.kabidId = resolveSupervisorRef(refVal, 'Kabid / Ka. UP', emp.npp, empId);
          hierarchyDirty = true;
        }
      }
      if (item.hasHierarchyColumns || item.kabidDukbisNpp !== undefined || item.kabidDukbisId !== undefined) {
        const refVal = item.kabidDukbisNpp !== undefined ? item.kabidDukbisNpp : item.kabidDukbisId;
        if (refVal !== undefined) {
          emp.kabidDukbisId = resolveSupervisorRef(refVal, 'Kabid Dukbis', emp.npp, empId);
          hierarchyDirty = true;
        }
      }
      if (item.hasHierarchyColumns || item.kacabNpp !== undefined || item.kacabId !== undefined) {
        const refVal = item.kacabNpp !== undefined ? item.kacabNpp : item.kacabId;
        if (refVal !== undefined) {
          emp.kacabId = resolveSupervisorRef(refVal, 'Kacab', emp.npp, empId);
          hierarchyDirty = true;
        }
      }

      if (hierarchyDirty) {
        await emp.save();
      }

      const empObj = emp.toObject();
      delete (empObj as any).passwordHash;
      savedEmployees.push(empObj);
    }

    const actorRoleLabel = isHcActor ? 'HC' : 'IT';
    await AuditLogModel.create({
      waktu: new Date(),
      userId: actorId || req.authUser!.id,
      userNama: actorNama || req.authUser!.nama,
      userRole: actorRoleLabel,
      aksi: 'IMPORT_EMPLOYEES_EXCEL',
      objek: 'EMPLOYEE',
      objekId: 'BULK',
      nilaiBaru: { totalBerhasil: savedEmployees.length, totalPeringatan: errors.length },
      alasan: `Import massal Excel sebanyak ${savedEmployees.length} pegawai oleh ${actorRoleLabel} (Password default: password123)`,
    });

    res.json({
      success: true,
      importedCount: savedEmployees.length,
      employees: savedEmployees,
      errors,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 14b. Attendance: Record Sakit (HC & IT)
apiRouter.post('/attendance/leave', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const { employeeId, tanggalShift, status, catatan, operatorNama } = req.body;
    if (!employeeId || !tanggalShift || !status) {
      return res.status(400).json({ error: 'employeeId, tanggalShift, dan status wajib diisi.' });
    }

    const emp = await findEmployeeFlexible(employeeId);
    const canonicalEmpId = emp ? emp._id.toString() : String(employeeId).trim();
    const actorName = req.authUser!.nama || operatorNama || 'HC Officer';

    let record = await AttendanceModel.findOne({ employeeId: canonicalEmpId, tanggalShift });
    if (record) {
      record.status = status;
      record.catatan = catatan;
      record.metode = 'MANUAL';
      record.dikoreksiOleh = actorName;
      record.alasanKoreksi = `Input ${status} oleh HC: ${catatan || '-'}`;
      await record.save();
    } else {
      record = await AttendanceModel.create({
        employeeId: canonicalEmpId,
        tanggalShift,
        status,
        catatan: catatan || `Status ${status} dicatat oleh HC`,
        metode: 'MANUAL',
        dikoreksiOleh: actorName,
        alasanKoreksi: `Pencatatan ketidakhadiran (${status}) oleh HC`,
      });
    }

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: actorName,
      userRole: 'HC',
      aksi: `RECORD_${status}`,
      objek: 'ATTENDANCE',
      objekId: record._id.toString(),
      nilaiBaru: { employeeId: canonicalEmpId, tanggalShift, status, catatan },
      alasan: `Pencatatan status ${status} pegawai oleh HC ${actorName}`,
    });

    res.json({ success: true, record });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 14c. Attendance: Monitoring & Live Pull Data
apiRouter.get('/attendance/monitoring', requireAuth, async (req: Request, res: Response) => {
  try {
    const date = (req.query.date as string) || new Date().toISOString().substring(0, 10);
    const [attendances, employees, locations, schedules] = await Promise.all([
      AttendanceModel.find({ tanggalShift: date }).lean(),
      EmployeeModel.find({ aktif: true }).lean(),
      LocationModel.find().lean(),
      ScheduleModel.find().lean(),
    ]);

    const attMap = new Map();
    attendances.forEach((a) => {
      attMap.set(a.employeeId, a);
    });
    const locMap = new Map(locations.map((l) => [l._id.toString(), l.nama]));
    const schMap = new Map(schedules.map((s) => [s.kode, s]));

    const report = employees.map((emp) => {
      const empIdStr = emp._id.toString();
      const att = attMap.get(empIdStr) || attMap.get(emp.npp) || (emp as any).id && attMap.get((emp as any).id);
      const schedule = schMap.get(emp.tipeJadwalId);
      const lokasiNama = locMap.get(emp.lokasiId) || emp.lokasiId;

      let status = 'ALPHA';
      if (att) {
        status = att.status;
      }

      return {
        id: att?._id?.toString() || att?.id || `att-${empIdStr}-${date}`,
        employeeId: empIdStr,
        npp: emp.npp,
        nama: emp.nama,
        jabatan: emp.jabatan,
        kategori: emp.kategori,
        lokasiNama,
        berhakLembur: emp.berhakLembur,
        scheduleNama: schedule?.nama || emp.tipeJadwalId,
        jamMasukJadwal: schedule?.jamMulai || '08:00',
        clockInAt: att?.clockInAt || null,
        clockOutAt: att?.clockOutAt || null,
        fotoIn: att?.fotoIn || null,
        fotoOut: att?.fotoOut || null,
        latIn: att?.latIn || null,
        lngIn: att?.lngIn || null,
        jarakIn: att?.jarakIn || null,
        metode: att?.metode || null,
        status,
        catatan: att?.catatan || null,
      };
    });

    res.json({ success: true, date, total: employees.length, report, attendances });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 15. Roster: Override Single Day Roster
apiRouter.post('/roster/override', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const { employeeId, tanggal, shift, jamMulai, jamSelesai, alasan } = req.body;
    if (!employeeId || !tanggal || !shift) {
      return res.status(400).json({ error: 'employeeId, tanggal, dan shift wajib diisi.' });
    }

    const emp = await findEmployeeFlexible(employeeId);
    const canonicalEmpId = emp ? emp._id.toString() : String(employeeId).trim();

    const resolvedJamMulai =
      shift === 'OFF'
        ? undefined
        : jamMulai || (shift === 'PAGI' ? '06:30' : shift === 'MALAM' ? '18:30' : '08:00');
    const resolvedJamSelesai =
      shift === 'OFF'
        ? undefined
        : jamSelesai || (shift === 'PAGI' ? '18:30' : shift === 'MALAM' ? '06:30' : '17:00');

    const roster = await RosterModel.findOneAndUpdate(
      { employeeId: canonicalEmpId, tanggal },
      {
        employeeId: canonicalEmpId,
        tanggal,
        shift,
        source: 'OVERRIDE',
        jamMulai: resolvedJamMulai,
        jamSelesai: resolvedJamSelesai,
      },
      { upsert: true, new: true }
    );

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: 'OVERRIDE_ROSTER',
      objek: 'ROSTER',
      objekId: roster._id.toString(),
      nilaiBaru: {
        employeeId: canonicalEmpId,
        tanggal,
        shift,
        jamMulai: resolvedJamMulai,
        jamSelesai: resolvedJamSelesai,
      },
      alasan: alasan ? String(alasan).trim() : `Override shift tanggal ${tanggal} menjadi ${shift} oleh HC ${req.authUser!.nama}`,
    });

    res.json({ success: true, roster });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 16. Export: Excel Payroll Overtime Report
apiRouter.get('/export/excel', requireAuth, requireRoles('HC'), async (_req: Request, res: Response) => {
  try {

    const splList = await OvertimeRequestModel.find({ status: 'DISETUJUI' }).lean();
    const employees = await EmployeeModel.find().lean();
    const empMap = new Map(employees.map(e => [e._id.toString(), e]));

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Sistem Absensi & Lembur Multi-Lokasi';
    const worksheet = workbook.addWorksheet('Rekapitulasi Lembur');

    worksheet.columns = [
      { header: 'NPP', key: 'npp', width: 14 },
      { header: 'Nama Pegawai', key: 'nama', width: 26 },
      { header: 'Jabatan', key: 'jabatan', width: 22 },
      { header: 'Tanggal', key: 'tanggal', width: 14 },
      { header: 'Jam Mulai', key: 'jamMulai', width: 12 },
      { header: 'Jam Selesai', key: 'jamSelesai', width: 12 },
      { header: 'Total Jam', key: 'totalJam', width: 12 },
      { header: 'Jam Terhitung', key: 'jamTerhitung', width: 14 },
      { header: 'Upah 1 Jam (Rp)', key: 'upahPerJam', width: 16 },
      { header: 'Biaya Lembur (Rp)', key: 'nominal', width: 20 },
    ];

    for (const spl of splList) {
      const emp = empMap.get(spl.employeeId);
      worksheet.addRow({
        npp: emp?.npp || '-',
        nama: emp?.nama || '-',
        jabatan: emp?.jabatan || '-',
        tanggal: spl.tanggal,
        jamMulai: spl.jamMulai,
        jamSelesai: spl.jamSelesai,
        totalJam: spl.totalJam,
        jamTerhitung: spl.hasil?.jamDibayar || spl.totalJam,
        upahPerJam: spl.hasil?.upahPerJam || 0,
        nominal: spl.hasil?.nominal || 0,
      });
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Rekap_Lembur_Payroll.xlsx"');

    await workbook.xlsx.write(res);
    res.end();
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 17. Teams: List Teams
apiRouter.get('/teams', requireAuth, async (req: Request, res: Response) => {
  try {
    const lokasiId = req.query.lokasiId as string | undefined;
    const filter = lokasiId ? { lokasiId } : {};
    const teams = await TeamModel.find(filter as any).lean();
    res.json({ success: true, teams });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 18. Teams: Create or Update Team Configuration per Location
apiRouter.post('/teams', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const {
      id,
      _id,
      nama,
      lokasiId,
      jadwalId,
      kategori,
      pola,
      cyclePhases,
      offsetRotasi,
      tanggalAwalRotasi,
      jamMulaiPagi,
      jamSelesaiPagi,
      jamMulaiMalam,
      jamSelesaiMalam,
      lemburOtomatisJam,
      aktif,
    } = req.body;

    const teamId = id || _id;
    let team = null;
    if (isValidObjectId(teamId)) {
      team = await TeamModel.findById(teamId);
    }
    if (!team && nama && lokasiId) {
      team = await TeamModel.findOne({ nama, lokasiId });
    }

    const resolvedLokasiId = lokasiId || (team?.lokasiId) || (await LocationModel.findOne().lean())?._id?.toString() || '';

    let targetSchedule = null;
    if (jadwalId) {
      if (isValidObjectId(jadwalId)) {
        targetSchedule = await ScheduleModel.findById(jadwalId).lean();
      }
      if (!targetSchedule) {
        targetSchedule = await ScheduleModel.findOne({ kode: String(jadwalId).trim() }).lean();
      }
    }

    if (targetSchedule) {
      if (targetSchedule.kategori === 'STEADY_DAY') {
        return res.status(400).json({
          error: 'Tim / Crew hanya dapat menggunakan Master Jadwal bertipe Shift Rotasi, bukan Non-Shift / Steady Day.',
        });
      }
      if (targetSchedule.lokasiId && targetSchedule.lokasiId !== 'ALL' && targetSchedule.lokasiId !== resolvedLokasiId) {
        return res.status(400).json({
          error: `Jadwal "${targetSchedule.nama}" berlaku untuk site tertentu dan tidak cocok dengan site tim yang dipilih.`,
        });
      }
    }

    const schPhases =
      targetSchedule && Array.isArray(targetSchedule.cyclePhases) && targetSchedule.cyclePhases.length > 0
        ? targetSchedule.cyclePhases
        : Array.isArray(cyclePhases)
        ? cyclePhases
        : [];
    const schPola: string[] = [];
    for (const p of schPhases) {
      const days = Math.max(0, Number(p?.jumlahHari) || 0);
      for (let i = 0; i < days; i++) {
        schPola.push(p.tipeShift);
      }
    }
    const pagiPhase = schPhases.find((p: any) => p?.tipeShift === 'PAGI');
    const malamPhase = schPhases.find((p: any) => p?.tipeShift === 'MALAM');

    const resolvedJadwalCode = targetSchedule?.kode || jadwalId || undefined;
    const resolvedPola =
      schPola.length > 0
        ? schPola
        : Array.isArray(pola) && pola.length > 0
        ? pola
        : ['PAGI', 'PAGI', 'PAGI', 'PAGI', 'PAGI', 'OFF', 'OFF', 'MALAM', 'MALAM', 'MALAM', 'MALAM', 'OFF', 'OFF', 'OFF'];
    const resolvedJamMulaiPagi = pagiPhase?.jamMulai || targetSchedule?.jamMulai || jamMulaiPagi || '06:30';
    const resolvedJamSelesaiPagi = pagiPhase?.jamSelesai || targetSchedule?.jamSelesai || jamSelesaiPagi || '18:30';
    const resolvedJamMulaiMalam = malamPhase?.jamMulai || jamMulaiMalam || '18:30';
    const resolvedJamSelesaiMalam = malamPhase?.jamSelesai || jamSelesaiMalam || '06:30';
    const resolvedLemburAuto =
      targetSchedule?.lemburOtomatisJam !== undefined
        ? Number(targetSchedule.lemburOtomatisJam)
        : lemburOtomatisJam !== undefined
        ? Number(lemburOtomatisJam)
        : 2;

    const isNew = !team;
    if (team) {
      if (nama) team.nama = String(nama).trim();
      if (lokasiId) team.lokasiId = resolvedLokasiId;
      if (resolvedJadwalCode !== undefined) team.jadwalId = resolvedJadwalCode;
      team.kategori = targetSchedule?.kategori || kategori || 'SHIFT';
      team.pola = resolvedPola;
      team.cyclePhases = schPhases;
      if (offsetRotasi !== undefined) team.offsetRotasi = Number(offsetRotasi);
      if (tanggalAwalRotasi) team.tanggalAwalRotasi = tanggalAwalRotasi;
      team.jamMulaiPagi = resolvedJamMulaiPagi;
      team.jamSelesaiPagi = resolvedJamSelesaiPagi;
      team.jamMulaiMalam = resolvedJamMulaiMalam;
      team.jamSelesaiMalam = resolvedJamSelesaiMalam;
      team.lemburOtomatisJam = resolvedLemburAuto;
      if (aktif !== undefined) team.aktif = Boolean(aktif);
      await team.save();
    } else {
      team = await TeamModel.create({
        nama: String(nama || 'Tim Baru').trim(),
        lokasiId: resolvedLokasiId,
        jadwalId: resolvedJadwalCode,
        kategori: targetSchedule?.kategori || kategori || 'SHIFT',
        pola: resolvedPola,
        cyclePhases: schPhases,
        offsetRotasi: Number(offsetRotasi) || 0,
        tanggalAwalRotasi: tanggalAwalRotasi || '2026-03-01',
        jamMulaiPagi: resolvedJamMulaiPagi,
        jamSelesaiPagi: resolvedJamSelesaiPagi,
        jamMulaiMalam: resolvedJamMulaiMalam,
        jamSelesaiMalam: resolvedJamSelesaiMalam,
        lemburOtomatisJam: resolvedLemburAuto,
        aktif: aktif !== undefined ? Boolean(aktif) : true,
      });
    }

    // Pastikan seluruh pegawai di Tim ini ikut selaras jadwal kerjanya
    if (team.jadwalId) {
      await EmployeeModel.updateMany(
        { teamId: team._id.toString() },
        { $set: { tipeJadwalId: team.jadwalId } }
      );
    }

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: isNew ? 'CREATE_TEAM' : 'UPDATE_TEAM',
      objek: 'TEAM',
      objekId: team._id.toString(),
      nilaiBaru: {
        nama: team.nama,
        lokasiId: team.lokasiId,
        jadwalId: team.jadwalId,
        offsetRotasi: team.offsetRotasi,
      },
      alasan: `Konfigurasi tim ${team.nama} disimpan oleh HC ${req.authUser!.nama}`,
    });

    res.json({ success: true, team, isNew });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 18b. Teams: Delete Team (HC & IT)
apiRouter.delete('/teams/:id', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const namaParam = typeof req.query.nama === 'string' ? req.query.nama.trim() : '';

    let team = null;
    if (isValidObjectId(targetId)) {
      team = await TeamModel.findById(targetId);
    }
    if (!team && namaParam) {
      team = await TeamModel.findOne({ nama: namaParam });
    }

    const candidateIds = [targetId];
    if (team) candidateIds.push(team._id.toString());

    const activeMembers = await EmployeeModel.countDocuments({
      teamId: { $in: candidateIds },
      aktif: true,
    });
    if (activeMembers > 0) {
      return res.status(400).json({
        error: 'Tim tidak dapat dihapus karena masih memiliki anggota pegawai aktif. Pindahkan pegawai ke tim lain terlebih dahulu.',
      });
    }

    if (!team) {
      return res.status(404).json({ error: 'Tim tidak ditemukan di database.' });
    }

    await TeamModel.deleteOne({ _id: team._id });
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: 'DELETE_TEAM',
      objek: 'TEAM',
      objekId: team._id.toString(),
      nilaiLama: { nama: team.nama, lokasiId: team.lokasiId },
      alasan: `Tim ${team.nama} dihapus oleh HC ${req.authUser!.nama}`,
    });

    res.json({ success: true, deletedId: team._id.toString() });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 19. Teams: Assign Employee to Team or Steady Day
apiRouter.post('/teams/assign-employee', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {

    const { employeeId, teamId, tipeJadwalId, lokasiId } = req.body;
    if (!employeeId) {
      return res.status(400).json({ error: 'employeeId wajib diisi.' });
    }

    const emp = await EmployeeModel.findById(employeeId);
    if (!emp) {
      return res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
    }

    if (teamId !== undefined) emp.teamId = teamId || null;
    if (tipeJadwalId) emp.tipeJadwalId = tipeJadwalId;
    if (emp.teamId && isValidObjectId(emp.teamId)) {
      const assignedTeam = await TeamModel.findById(emp.teamId).lean();
      if (assignedTeam?.jadwalId) {
        emp.tipeJadwalId = assignedTeam.jadwalId;
      }
    }
    if (lokasiId) emp.lokasiId = lokasiId;
    await emp.save();

    res.json({ success: true, employee: emp });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 21. Audit Logs: Untuk HC, IT (seluruh nominal uang dimasking), Kabid Dukbis & Kacab (komponen gaji dimasking)
apiRouter.get('/audit-logs', requireAuth, requireRoles('HC', 'IT', 'KABID_DUKBIS', 'KACAB'), async (req: Request, res: Response) => {
  try {
    const logs = await AuditLogModel.find().sort({ waktu: -1 }).limit(300).lean();
    const sanitizedLogs = sanitizeAuditLogsForUser(logs, req.authUser!.roles || []);
    res.json({ success: true, auditLogs: sanitizedLogs });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 22. Audit Logs: Catat Aksi Klien (mis. Download Rekap Excel) ke MongoDB Atlas
apiRouter.post('/audit-logs', requireAuth, async (req: Request, res: Response) => {
  try {
    const { aksi, objek, objekId, nilaiLama, nilaiBaru, alasan } = req.body || {};
    if (!aksi || !objek || !objekId) {
      return res.status(400).json({ error: 'aksi, objek, dan objekId wajib diisi.' });
    }

    const log = await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: req.authUser!.roles?.[0] || 'PEGAWAI',
      aksi: String(aksi),
      objek: String(objek),
      objekId: String(objekId),
      nilaiLama,
      nilaiBaru,
      alasan: alasan ? String(alasan) : undefined,
      ipAddress: getClientIp(req),
    });

    res.json({ success: true, auditLog: log });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

