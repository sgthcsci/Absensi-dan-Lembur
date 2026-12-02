import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import {
  LocationModel,
  EmployeeModel,
  SalaryModel,
  ScheduleModel,
  TeamModel,
  RosterModel,
  HolidayModel,
  OvertimeRateModel,
  AttendanceModel,
  OvertimeRequestModel,
  AuditLogModel,
} from './models.js';
import { connectMongo, isConnectedToMongo, mongoHost } from './db.js';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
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
} from './auth.js';

export const apiRouter = Router();

apiRouter.use(async (_req: Request, res: Response, next) => {
  try {
    await connectMongo();
    next();
  } catch (err: any) {
    res.status(503).json({
      connected: false,
      error: `Koneksi database sedang disiapkan, silakan coba kembali (${err?.message || 'timeout'}).`,
    });
  }
});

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

function hitungJarakMeter(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lng2 - lng1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function validasiDynamicQrToken(tokenInput: string, lokasiId: string, secret?: string): boolean {
  const effectiveSecret = secret && secret.trim() ? secret.trim() : 'absensi-secret';
  const stepDurationMs = 5 * 60 * 1000;
  const currentStep = Math.floor(Date.now() / stepDurationMs);
  const trimmed = tokenInput.trim();

  for (let step = currentStep - 1; step <= currentStep + 1; step++) {
    const raw = `${lokasiId}:${effectiveSecret}:${step}`;
    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
      hash = (hash << 5) - hash + raw.charCodeAt(i);
      hash |= 0;
    }
    const expectedToken = `QR-${lokasiId}-${Math.abs(hash).toString(36).toUpperCase()}-${step}`;
    if (trimmed === expectedToken) {
      return true;
    }
  }
  return false;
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

function resolveMasterActorRole(authUser?: { roles?: string[] }): string {
  const roles = authUser?.roles || [];
  if (roles.includes('HC')) return 'HC';
  if (roles.includes('IT')) return 'IT';
  return roles[0] || 'HC';
}

async function isApproverAuthorizedForSplServer(
  authUser: { id: string; roles: string[] },
  splOwner: any,
  claimedRole: string
): Promise<boolean> {
  if (!authUser.roles.includes(claimedRole)) {
    return false;
  }
  if (claimedRole === 'HC' || claimedRole === 'KABID_DUKBIS' || claimedRole === 'KACAB') {
    return true;
  }
  if (!splOwner) return false;
  const ownerId = splOwner._id ? splOwner._id.toString() : String(splOwner);

  const allEmps = await EmployeeModel.find({}, '_id koordinatorId kabidId kabidDukbisId kacabId').lean();
  const visited = new Set<string>([authUser.id]);
  const subordinates = new Set<string>();
  const queue: string[] = [authUser.id];

  while (queue.length > 0) {
    const supId = queue.shift()!;
    for (const emp of allEmps as any[]) {
      const empId = emp._id.toString();
      if (empId === authUser.id) continue;
      if (
        emp.koordinatorId === supId ||
        emp.kabidId === supId ||
        emp.kabidDukbisId === supId ||
        emp.kacabId === supId
      ) {
        subordinates.add(empId);
        if (!visited.has(empId)) {
          visited.add(empId);
          queue.push(empId);
        }
      }
    }
  }

  return subordinates.has(ownerId);
}

// 3. Bootstrap: Load Collections (Wajib Terautentikasi)
apiRouter.get('/bootstrap', requireAuth, async (req: Request, res: Response) => {
  try {
    const userRoles = req.authUser!.roles || [];
    const isHc = userRoles.includes('HC');
    const canManageQr = userRoles.some((r) => ['HC', 'IT'].includes(r));
    const canViewLogs = userRoles.some((r) =>
      ['HC', 'IT', 'KABID_DUKBIS', 'KACAB'].includes(r)
    );
    const canViewOvertimeNominal = userRoles.some((r) =>
      ['HC', 'MANAJEMEN', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB'].includes(r)
    );

    const [
      locationsRaw,
      employeesRaw,
      salaries,
      schedules,
      teams,
      rosters,
      holidays,
      overtimeRates,
      attendancesRaw,
      overtimeRequestsRaw,
      auditLogsRaw,
    ] = await Promise.all([
      LocationModel.find().lean(),
      EmployeeModel.find().lean(),
      isHc ? SalaryModel.find().sort({ berlakuMulai: -1, createdAt: -1 }).lean() : Promise.resolve([]),
      ScheduleModel.find().lean(),
      TeamModel.find().lean(),
      RosterModel.find().lean(),
      HolidayModel.find().lean(),
      OvertimeRateModel.find().lean(),
      AttendanceModel.find().sort({ createdAt: -1 }).limit(500).lean(),
      OvertimeRequestModel.find().sort({ createdAt: -1 }).limit(300).lean(),
      canViewLogs ? AuditLogModel.find().sort({ waktu: -1 }).limit(200).lean() : Promise.resolve([]),
    ]);

    // Batasi total base64 foto dalam payload /bootstrap <= 1.5 MB agar aman dari limit payload 4.5 MB Vercel Serverless.
    // Prioritaskan hingga 10 presensi terbaru milik user login, lalu presensi terbaru keseluruhan sesuai sisa anggaran byte.
    const BOOTSTRAP_PHOTO_BYTE_BUDGET = 1_500_000;
    let usedPhotoBytes = 0;
    const ownRecentAttIds = new Set(
      (attendancesRaw as any[])
        .filter((a) => String(a.employeeId) === req.authUser!.id)
        .slice(0, 10)
        .map((a) => a._id.toString())
    );
    for (const a of attendancesRaw as any[]) {
      if (!ownRecentAttIds.has(a._id.toString())) continue;
      const bytes = (a.fotoIn?.length || 0) + (a.fotoOut?.length || 0);
      if (usedPhotoBytes + bytes <= BOOTSTRAP_PHOTO_BYTE_BUDGET) {
        usedPhotoBytes += bytes;
      } else {
        ownRecentAttIds.delete(a._id.toString());
      }
    }
    const attendances = (attendancesRaw as any[]).map((a) => {
      const attId = a._id.toString();
      const hasFotoIn = Boolean(a.fotoIn && String(a.fotoIn).length > 32);
      const hasFotoOut = Boolean(a.fotoOut && String(a.fotoOut).length > 32);
      const bytes = (a.fotoIn?.length || 0) + (a.fotoOut?.length || 0);

      let includePhotos = ownRecentAttIds.has(attId);
      if (!includePhotos && bytes > 0 && usedPhotoBytes + bytes <= BOOTSTRAP_PHOTO_BYTE_BUDGET) {
        usedPhotoBytes += bytes;
        includePhotos = true;
      }

      if (includePhotos || bytes === 0) {
        return { ...a, hasFotoIn, hasFotoOut };
      }
      const { fotoIn: _fi, fotoOut: _fo, ...rest } = a;
      return { ...rest, hasFotoIn, hasFotoOut };
    });

    // Strip qrSecret dari data lokasi untuk akun selain HC/IT agar pegawai tidak dapat membangkitkan token QR sendiri
    const locations = canManageQr
      ? locationsRaw
      : locationsRaw.map(({ qrSecret: _qrSecret, ...rest }: any) => rest);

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
      holidays,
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

// 4. Attendance: Clock In (Validasi Geofence GPS atau Dynamic QR Kios Kantor di Server)
apiRouter.post('/attendance/clock-in', requireAuth, async (req: Request, res: Response) => {
  try {
    const {
      employeeId,
      tanggalShift,
      lat,
      lng,
      akurasiGps,
      fotoIn,
      metode = 'GPS',
      qrToken,
      status,
      catatan,
    } = req.body;

    if (!employeeId || !tanggalShift) {
      return res.status(400).json({ error: 'Data employeeId dan tanggalShift wajib diisi.' });
    }

    const employee = await findEmployeeFlexible(employeeId);
    if (!employee || !employee.aktif) {
      return res.status(403).json({ error: 'Pegawai tidak ditemukan atau berstatus non-aktif.' });
    }

    const canonicalEmpId = employee._id.toString();
    if (req.authUser!.id !== canonicalEmpId) {
      return res.status(403).json({ error: 'Anda hanya dapat melakukan presensi masuk untuk akun Anda sendiri.' });
    }

    // WAJIB: Foto selfie kamera
    if (!fotoIn || typeof fotoIn !== 'string' || fotoIn.trim().length < 50) {
      return res.status(400).json({ error: 'Presensi Masuk WAJIB menyertakan foto selfie kamera wajah!' });
    }

    const normalizedMetode = String(metode || 'GPS').toUpperCase();
    if (normalizedMetode !== 'GPS' && normalizedMetode !== 'QR') {
      return res.status(400).json({ error: 'Metode presensi masuk hanya mendukung GPS atau QR kios kantor.' });
    }

    let lokasi: any = null;
    if (isValidObjectId(employee.lokasiId)) {
      lokasi = await LocationModel.findById(employee.lokasiId).lean();
    }
    if (!lokasi && employee.lokasiId) {
      lokasi = await LocationModel.findOne({ nama: employee.lokasiId }).lean();
    }
    if (!lokasi || lokasi.aktif === false) {
      return res.status(400).json({ error: 'Lokasi kerja pegawai belum dikonfigurasi atau sedang non-aktif.' });
    }

    const hasCoords =
      lat !== undefined &&
      lat !== null &&
      lat !== '' &&
      lng !== undefined &&
      lng !== null &&
      lng !== '' &&
      Number.isFinite(Number(lat)) &&
      Number.isFinite(Number(lng));
    const parsedLat = hasCoords ? Number(lat) : undefined;
    const parsedLng = hasCoords ? Number(lng) : undefined;

    let serverJarak = 0;
    if (normalizedMetode === 'GPS') {
      if (parsedLat === undefined || parsedLng === undefined) {
        return res.status(400).json({ error: 'Presensi Masuk dengan metode GPS WAJIB menyertakan koordinat lokasi GPS!' });
      }
      serverJarak = hitungJarakMeter(parsedLat, parsedLng, lokasi.lat, lokasi.lng);
      if (serverJarak > lokasi.radiusMeter) {
        return res.status(403).json({
          error: `Presensi Masuk DITOLAK: Posisi GPS Anda berada di luar area ${lokasi.nama} (${Math.round(serverJarak)}m > ${lokasi.radiusMeter}m).`,
        });
      }
    } else {
      if (!qrToken || typeof qrToken !== 'string' || !qrToken.trim()) {
        return res.status(400).json({ error: 'Presensi Masuk dengan metode QR WAJIB menyertakan token QR resmi dari layar kios kantor!' });
      }
      const canonicalLokasiId = lokasi._id.toString();
      const isTokenValid = validasiDynamicQrToken(qrToken, canonicalLokasiId, lokasi.qrSecret);
      if (!isTokenValid) {
        return res.status(403).json({
          error: 'Kode QR tidak valid, bukan untuk lokasi kerja Anda, atau sudah kadaluarsa! Silakan pindai ulang QR terbaru di layar kios kantor.',
        });
      }
      if (parsedLat !== undefined && parsedLng !== undefined) {
        serverJarak = hitungJarakMeter(parsedLat, parsedLng, lokasi.lat, lokasi.lng);
      }
    }

    // Check existing attendance for this shift date
    const candidateEmpIds = Array.from(new Set([canonicalEmpId, String(employeeId).trim()]));
    const existing = await AttendanceModel.findOne({
      employeeId: { $in: candidateEmpIds },
      tanggalShift,
    });
    if (existing && existing.clockInAt) {
      return res.status(400).json({ error: 'Anda sudah melakukan absen masuk untuk shift ini.' });
    }

    const ipAddress = req.ip || (req.headers['x-forwarded-for'] as string) || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'Browser';
    const resolvedStatus = status === 'TERLAMBAT' ? 'TERLAMBAT' : 'HADIR';

    let record;
    if (existing) {
      existing.employeeId = canonicalEmpId;
      existing.clockInAt = new Date();
      existing.fotoIn = fotoIn;
      existing.latIn = parsedLat;
      existing.lngIn = parsedLng;
      existing.jarakIn = serverJarak;
      existing.akurasiGps = akurasiGps;
      existing.metode = normalizedMetode;
      existing.status = resolvedStatus;
      existing.catatan = catatan;
      existing.ipAddress = ipAddress;
      existing.userAgent = userAgent;
      record = await existing.save();
    } else {
      record = await AttendanceModel.create({
        employeeId: canonicalEmpId,
        tanggalShift,
        clockInAt: new Date(),
        fotoIn,
        latIn: parsedLat,
        lngIn: parsedLng,
        jarakIn: serverJarak,
        akurasiGps,
        metode: normalizedMetode,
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

    if (!employeeId || !tanggalShift) {
      return res.status(400).json({ error: 'Data employeeId dan tanggalShift wajib diisi.' });
    }

    const employee = await findEmployeeFlexible(employeeId);
    if (!employee || !employee.aktif) {
      return res.status(403).json({ error: 'Pegawai tidak ditemukan atau berstatus non-aktif.' });
    }
    const canonicalEmpId = employee._id.toString();
    if (req.authUser!.id !== canonicalEmpId) {
      return res.status(403).json({ error: 'Anda hanya dapat melakukan presensi pulang untuk akun Anda sendiri.' });
    }

    // WAJIB: Foto selfie kamera
    if (!fotoOut || typeof fotoOut !== 'string' || fotoOut.trim().length < 50) {
      return res.status(400).json({ error: 'Presensi Pulang WAJIB menyertakan foto selfie kamera wajah!' });
    }

    // Catatan: Lokasi GPS bersifat opsional untuk Absen Pulang (tidak memblokir jika GPS tidak aktif / di luar radius)
    const candidateEmpIds = Array.from(new Set([canonicalEmpId, String(employeeId).trim()]));
    const record = await AttendanceModel.findOne({
      employeeId: { $in: candidateEmpIds },
      tanggalShift,
    });
    if (!record) {
      return res.status(404).json({ error: 'Rekam absensi masuk tidak ditemukan untuk shift hari ini.' });
    }

    if (record.clockOutAt) {
      return res.status(400).json({ error: 'Anda sudah melakukan absen pulang untuk shift ini.' });
    }

    record.clockOutAt = new Date();
    record.fotoOut = fotoOut;
    if (lat !== undefined && Number.isFinite(Number(lat))) record.latOut = Number(lat);
    if (lng !== undefined && Number.isFinite(Number(lng))) record.lngOut = Number(lng);
    if (jarak !== undefined && Number.isFinite(Number(jarak))) record.jarakOut = Number(jarak);
    await record.save();

    const updatedOvertimes = await recalculateSplsForEmployeeDateServer(canonicalEmpId, tanggalShift);

    res.json({ success: true, record, updatedOvertimes });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 5b. Attendance: On-Demand Photo Fetch (untuk record yang tidak dimuat di payload bootstrap)
apiRouter.get('/attendance/:id/photos', requireAuth, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!isValidObjectId(id)) {
      return res.status(400).json({ error: 'ID presensi tidak valid.' });
    }
    const record = await AttendanceModel.findById(id, 'employeeId fotoIn fotoOut').lean();
    if (!record) {
      return res.status(404).json({ error: 'Data presensi tidak ditemukan.' });
    }

    const userRoles = req.authUser!.roles || [];
    const isOwn = String(record.employeeId) === req.authUser!.id;
    const hasGlobalAccess = userRoles.some((r) =>
      ['HC', 'IT', 'MANAJEMEN', 'KABID_DUKBIS', 'KACAB'].includes(r)
    );
    if (!isOwn && !hasGlobalAccess) {
      const empOwner = await findEmployeeFlexible(record.employeeId);
      const supervisorRoles = userRoles.filter((r) => ['KOORDINATOR', 'KABID', 'KAUP'].includes(r));
      let allowed = false;
      for (const role of supervisorRoles) {
        if (await isApproverAuthorizedForSplServer(req.authUser!, empOwner, role)) {
          allowed = true;
          break;
        }
      }
      if (!allowed) {
        return res.status(403).json({ error: 'Anda tidak memiliki akses ke foto presensi pegawai ini.' });
      }
    }

    res.json({
      success: true,
      id,
      fotoIn: record.fotoIn || null,
      fotoOut: record.fotoOut || null,
    });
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
    if (!loc && typeof locationId === 'string') {
      // Audit #10: cocokkan nama persis (tanpa regex, tanpa jatuh ke lokasi pertama)
      const escaped = locationId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      loc = await LocationModel.findOne({ nama: new RegExp(`^${escaped}$`, 'i') });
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
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: resolveMasterActorRole(req.authUser),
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

      const masterRole = resolveMasterActorRole(req.authUser);
      await AuditLogModel.create({
        waktu: new Date(),
        userId: req.authUser!.id,
        userNama: req.authUser!.nama,
        userRole: masterRole,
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
        alasan: `Konfigurasi titik lokasi ${loc.nama} diperbarui oleh ${masterRole} ${req.authUser!.nama}`,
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

      const masterRole = resolveMasterActorRole(req.authUser);
      await AuditLogModel.create({
        waktu: new Date(),
        userId: req.authUser!.id,
        userNama: req.authUser!.nama,
        userRole: masterRole,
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
        alasan: `Titik lokasi baru ${loc.nama} ditambahkan oleh ${masterRole} ${req.authUser!.nama}`,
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

    const masterRole = resolveMasterActorRole(req.authUser);
    await LocationModel.deleteOne({ _id: loc._id });
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: 'DELETE_LOCATION',
      objek: 'LOCATION',
      objekId: loc._id.toString(),
      nilaiLama: { nama: loc.nama, alamat: loc.alamat },
      nilaiBaru: replacementLocationId
        ? { migratedEmployees: migratedCount, replacementLocationId, replacementLocNama }
        : undefined,
      alasan: replacementLocationId
        ? `Lokasi ${loc.nama} dihapus oleh ${masterRole} ${req.authUser!.nama} (${migratedCount} pegawai dipindahkan ke ${replacementLocNama})`
        : `Lokasi ${loc.nama} dihapus oleh ${masterRole} ${req.authUser!.nama}`,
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

    const masterRole = resolveMasterActorRole(req.authUser);
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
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
      alasan: `Konfigurasi Master Jadwal ${sch.nama} (${sch.kode}) disimpan oleh ${masterRole} ${req.authUser!.nama}`,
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

    const masterRole = resolveMasterActorRole(req.authUser);
    await ScheduleModel.deleteOne({ _id: sch._id });
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: 'DELETE_SCHEDULE',
      objek: 'SCHEDULE',
      objekId: sch._id.toString(),
      nilaiLama: { kode: sch.kode, nama: sch.nama },
      alasan: `Master jadwal ${sch.nama} (${sch.kode}) dihapus oleh ${masterRole} ${req.authUser!.nama}`,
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

    const actorName = req.authUser!.nama || 'HC Officer';
    const actorRole =
      operatorRole && req.authUser!.roles.includes(String(operatorRole))
        ? String(operatorRole)
        : req.authUser!.roles?.[0] || 'HC';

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

      const updatedOvertimes = await recalculateSplsForEmployeeDateServer(record.employeeId, record.tanggalShift);
      return res.json({ success: true, record, updatedOvertimes });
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

    const updatedOvertimes = await recalculateSplsForEmployeeDateServer(record.employeeId, record.tanggalShift);

    res.json({ success: true, record, updatedOvertimes });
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

// Helper server-side menentukan selisih hari kalender (UTC, bebas bias timezone server)
function selisihHariUtcServer(tanggalA: string, tanggalB: string): number {
  const msPerHari = 24 * 60 * 60 * 1000;
  const a = new Date(`${tanggalA}T00:00:00Z`).getTime();
  const b = new Date(`${tanggalB}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((a - b) / msPerHari);
}

// Helper server-side menentukan apakah tanggal adalah jadwal OFF bagi pegawai
async function isEmployeeDayOffServer(
  empDoc: any,
  tanggal: string,
  teamDoc: any,
  schDoc: any,
  candidateEmpIds: string[]
): Promise<boolean> {
  if (!tanggal) return false;

  const overrideRoster = await RosterModel.findOne({
    employeeId: { $in: candidateEmpIds },
    tanggal,
    source: 'OVERRIDE',
  }).lean();
  if (overrideRoster) {
    return overrideRoster.shift === 'OFF';
  }

  const isSteadyDay = schDoc
    ? schDoc.kategori === 'STEADY_DAY'
    : empDoc?.tipeJadwalId === 'STEADY_DAY';

  if (!teamDoc && isSteadyDay) {
    const dayOfWeek = new Date(`${tanggal}T00:00:00Z`).getUTCDay();
    const workDays = Number(schDoc?.hariKerjaPerMinggu ?? 5);
    if (workDays >= 7) return false;
    if (workDays === 6) return dayOfWeek === 0;
    return dayOfWeek === 0 || dayOfWeek === 6;
  }

  if (teamDoc) {
    const livePhases =
      Array.isArray(schDoc?.cyclePhases) && schDoc.cyclePhases.length > 0
        ? schDoc.cyclePhases
        : Array.isArray(teamDoc.cyclePhases) && teamDoc.cyclePhases.length > 0
        ? teamDoc.cyclePhases
        : null;

    if (livePhases) {
      const totalHariSiklus = livePhases.reduce(
        (acc: number, p: any) => acc + (Number(p?.jumlahHari) || 0),
        0
      );
      if (totalHariSiklus > 0) {
        const selisih = selisihHariUtcServer(tanggal, teamDoc.tanggalAwalRotasi || '2026-01-01');
        const offset = Number(teamDoc.offsetRotasi || 0);
        const hariSiklus = (((selisih + offset) % totalHariSiklus) + totalHariSiklus) % totalHariSiklus;
        let akumulasi = 0;
        for (const p of livePhases) {
          const jml = Number(p?.jumlahHari) || 0;
          if (hariSiklus >= akumulasi && hariSiklus < akumulasi + jml) {
            return p?.tipeShift === 'OFF';
          }
          akumulasi += jml;
        }
      }
    }

    if (Array.isArray(teamDoc.pola) && teamDoc.pola.length > 0) {
      const selisih = selisihHariUtcServer(tanggal, teamDoc.tanggalAwalRotasi || '2026-01-01');
      const offset = Number(teamDoc.offsetRotasi || 0);
      const len = teamDoc.pola.length;
      const idx = (((selisih + offset) % len) + len) % len;
      return teamDoc.pola[idx] === 'OFF';
    }
  }

  if (Array.isArray(schDoc?.cyclePhases) && schDoc.cyclePhases.length > 0) {
    const totalHariSiklus = schDoc.cyclePhases.reduce(
      (acc: number, p: any) => acc + (Number(p?.jumlahHari) || 0),
      0
    );
    if (totalHariSiklus > 0) {
      const selisih = selisihHariUtcServer(tanggal, '2026-01-01');
      const hariSiklus = ((selisih % totalHariSiklus) + totalHariSiklus) % totalHariSiklus;
      let akumulasi = 0;
      for (const p of schDoc.cyclePhases) {
        const jml = Number(p?.jumlahHari) || 0;
        if (hariSiklus >= akumulasi && hariSiklus < akumulasi + jml) {
          return p?.tipeShift === 'OFF';
        }
        akumulasi += jml;
      }
    }
  }

  const dayOfWeek = new Date(`${tanggal}T00:00:00Z`).getUTCDay();
  return dayOfWeek === 0 || dayOfWeek === 6;
}

function resolvePengaliServer(
  jamKe: number,
  jenisHari: 'KERJA_BIASA' | 'LIBUR_5_HARI' | 'LIBUR_6_HARI',
  rates: Array<{ jamDari: number; jamSampai: number; pengali: number }>
): number {
  const jamStart = jamKe - 1;
  const matched = rates.find((r) => jamStart >= r.jamDari && jamStart < r.jamSampai);
  if (matched) return Number(matched.pengali);

  if (jenisHari === 'KERJA_BIASA') {
    return jamKe === 1 ? 1.5 : 2.0;
  }
  if (jenisHari === 'LIBUR_5_HARI') {
    if (jamKe <= 8) return 2.0;
    if (jamKe === 9) return 3.0;
    return 4.0;
  }
  // LIBUR_6_HARI
  if (jamKe <= 7) return 2.0;
  if (jamKe === 8) return 3.0;
  return 4.0;
}

function resolveShiftSpanHoursServer(jamMulai?: string, jamSelesai?: string): number {
  if (!jamMulai || !jamSelesai) return 0;
  const [sH, sM] = String(jamMulai).split(':').map(Number);
  const [eH, eM] = String(jamSelesai).split(':').map(Number);
  if (!Number.isFinite(sH) || !Number.isFinite(sM) || !Number.isFinite(eH) || !Number.isFinite(eM)) {
    return 0;
  }
  let diff = (eH * 60 + eM - (sH * 60 + sM)) / 60;
  if (diff <= 0) diff += 24;
  return Math.round(diff * 100) / 100;
}

function resolveDefaultShiftTimesServer(
  shift: string,
  schDoc: any,
  teamDoc: any
): { jamMulai?: string; jamSelesai?: string } {
  if (shift === 'OFF') return {};

  const phases =
    Array.isArray(schDoc?.cyclePhases) && schDoc.cyclePhases.length > 0
      ? schDoc.cyclePhases
      : Array.isArray(teamDoc?.cyclePhases) && teamDoc.cyclePhases.length > 0
      ? teamDoc.cyclePhases
      : [];
  const matchingPhase = phases.find((p: any) => p?.tipeShift === shift);
  if (matchingPhase?.jamMulai && matchingPhase?.jamSelesai) {
    return { jamMulai: matchingPhase.jamMulai, jamSelesai: matchingPhase.jamSelesai };
  }

  if (shift === 'PAGI') {
    return {
      jamMulai: teamDoc?.jamMulaiPagi || (schDoc?.kategori === 'SHIFT' ? schDoc.jamMulai : undefined) || '06:30',
      jamSelesai: teamDoc?.jamSelesaiPagi || (schDoc?.kategori === 'SHIFT' ? schDoc.jamSelesai : undefined) || '18:30',
    };
  }
  if (shift === 'MALAM') {
    return {
      jamMulai: teamDoc?.jamMulaiMalam || '18:30',
      jamSelesai: teamDoc?.jamSelesaiMalam || '06:30',
    };
  }
  return {
    jamMulai: (schDoc?.kategori === 'STEADY_DAY' ? schDoc.jamMulai : undefined) || '08:00',
    jamSelesai: (schDoc?.kategori === 'STEADY_DAY' ? schDoc.jamSelesai : undefined) || '17:00',
  };
}

// Helper server-side kalkulasi biaya lembur PP 36/2021 (mendukung Hari Kerja Biasa, Hari OFF, & Hari Libur Nasional)
async function calculateSplHasilServer(spl: any) {
  const empDoc = await findEmployeeFlexible(spl.employeeId);
  const canonicalEmpId = empDoc ? empDoc._id.toString() : String(spl.employeeId);
  const candidateEmpIds = Array.from(new Set([canonicalEmpId, String(spl.employeeId)]));

  // Audit #9: pakai gaji yang berlaku pada tanggal SPL, bukan gaji terbaru (bisa gaji masa depan).
  // Kalau semua gaji berlaku setelah tanggal SPL (mis. record awal dibuat hari ini), pakai gaji paling awal.
  const salaryDoc =
    (await SalaryModel.findOne({ employeeId: { $in: candidateEmpIds }, berlakuMulai: { $lte: String(spl.tanggal) } })
      .sort({ berlakuMulai: -1, createdAt: -1 })
      .lean()) ||
    (await SalaryModel.findOne({ employeeId: { $in: candidateEmpIds } })
      .sort({ berlakuMulai: 1, createdAt: 1 })
      .lean());
  const upahTetap = salaryDoc ? (Number(salaryDoc.upahPokok || 0) + Number(salaryDoc.tunjanganTetap || 0)) : 0;
  const upahPerJam = Math.round((upahTetap / 173) * 100) / 100;

  let normalHours = 8;
  let teamDoc: any = null;
  let schDoc: any = null;

  if (empDoc) {
    teamDoc = empDoc.teamId && isValidObjectId(empDoc.teamId)
      ? await TeamModel.findById(empDoc.teamId).lean()
      : null;
    const schRef = teamDoc?.jadwalId || empDoc.tipeJadwalId;
    if (schRef) {
      schDoc = await ScheduleModel.findOne({
        $or: [{ kode: schRef }, ...(isValidObjectId(schRef) ? [{ _id: schRef }] : [])],
      }).lean();
      if (schDoc && Number(schDoc.jamKerjaNormal) > 0) {
        normalHours = Number(schDoc.jamKerjaNormal);
      }
    }
  }

  const overrideRoster = await RosterModel.findOne({
    employeeId: { $in: candidateEmpIds },
    tanggal: spl.tanggal,
    source: 'OVERRIDE',
  }).lean();

  const dayIsOff = await isEmployeeDayOffServer(empDoc, spl.tanggal, teamDoc, schDoc, candidateEmpIds);
  const holidayDoc = await HolidayModel.findOne({
    tanggal: spl.tanggal,
    $or: [
      { lokasiId: null },
      { lokasiId: '' },
      { lokasiId: { $exists: false } },
      ...(empDoc?.lokasiId ? [{ lokasiId: empDoc.lokasiId }] : []),
    ],
  }).lean();

  const isLiburOrHoliday = dayIsOff || Boolean(holidayDoc);
  const jenisHari: 'KERJA_BIASA' | 'LIBUR_5_HARI' | 'LIBUR_6_HARI' = isLiburOrHoliday
    ? (schDoc && Number(schDoc.hariKerjaPerMinggu) === 6 ? 'LIBUR_6_HARI' : 'LIBUR_5_HARI')
    : 'KERJA_BIASA';

  let jamAktual = Number(spl.totalJam) || 0;
  const attendance = await AttendanceModel.findOne({
    employeeId: { $in: candidateEmpIds },
    tanggalShift: spl.tanggal,
  }).lean();
  if (attendance && attendance.clockInAt && attendance.clockOutAt) {
    const inMs = new Date(attendance.clockInAt).getTime();
    const outMs = new Date(attendance.clockOutAt).getTime();
    const totalDurasiJam = Math.max(0, (outMs - inMs) / (1000 * 60 * 60));

    let breakHours = schDoc && Number(schDoc.jamIstirahat) >= 0 ? Number(schDoc.jamIstirahat) : 1;
    if (overrideRoster && overrideRoster.shift !== 'OFF') {
      const ovrDefaults = resolveDefaultShiftTimesServer(overrideRoster.shift, schDoc, teamDoc);
      const ovrSpan = resolveShiftSpanHoursServer(
        overrideRoster.jamMulai || ovrDefaults.jamMulai,
        overrideRoster.jamSelesai || ovrDefaults.jamSelesai
      );
      if (overrideRoster.shift === 'NORMAL' || (ovrSpan > 0 && ovrSpan <= normalHours + 1.5)) {
        breakHours = 1;
      } else if ((overrideRoster.shift === 'PAGI' || overrideRoster.shift === 'MALAM') && ovrSpan >= 11.5) {
        breakHours = Math.max(2, Number(schDoc?.jamIstirahat ?? 2));
      }
    }
    const normalSpanHours = normalHours + breakHours;
    jamAktual = isLiburOrHoliday
      ? Math.round(totalDurasiJam * 10) / 10
      : Math.max(0, Math.round((totalDurasiJam - normalSpanHours) * 10) / 10);
  }

  const customRates = await OvertimeRateModel.find({ jenisHari }).lean();

  const jamDisetujui = Number(spl.totalJam) || 0;
  const jamTerhitung = Math.max(0, Math.min(jamDisetujui, jamAktual));
  const rincian: Array<{ jamKe: number; pengali: number; upahPerJam: number; nominal: number }> = [];
  let totalNominal = 0;

  const fullHours = Math.floor(jamTerhitung);
  const fractionalHour = jamTerhitung - fullHours;

  for (let j = 1; j <= fullHours; j++) {
    const pengali = resolvePengaliServer(j, jenisHari, customRates);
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
    const pengali = resolvePengaliServer(jamKe, jenisHari, customRates);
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
    jenisHari,
    upahPerJam,
    rincian,
    nominal: Math.round(totalNominal),
  };
}

// Hitung ulang SPL eksisting yang sudah memiliki hasil ketika jam pulang / koreksi absensi / override roster berubah
async function recalculateSplsForEmployeeDateServer(employeeId: string, tanggal: string) {
  if (!employeeId || !tanggal) return [];
  const empDoc = await findEmployeeFlexible(employeeId);
  const canonicalEmpId = empDoc ? empDoc._id.toString() : String(employeeId).trim();
  const candidateEmpIds = Array.from(new Set([canonicalEmpId, String(employeeId).trim()]));

  const splDocs = await OvertimeRequestModel.find({
    employeeId: { $in: candidateEmpIds },
    tanggal,
    status: { $nin: ['DRAFT', 'DITOLAK'] },
  });

  const updated: any[] = [];
  for (const spl of splDocs) {
    const hasComputedHasil = Boolean(
      spl.hasil && (spl.hasil.nominal !== undefined || (spl.hasil.jamDisetujui ?? 0) > 0)
    );
    if (!hasComputedHasil && spl.status === 'MENUNGGU_KOORDINATOR') {
      continue;
    }
    spl.hasil = await calculateSplHasilServer(spl);
    await spl.save();
    updated.push(spl.toObject());
  }
  return updated;
}

// 9. Overtime: Approve SPL (Tiered Approval Level 1 -> 2 Kabid/Ka.UP -> 3 Kabid Dukbis -> 4 Kacab)
apiRouter.post('/overtime/approve', requireAuth, requireRoles('KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC'), async (req: Request, res: Response) => {
  try {
    const { splId, approverRole, catatan = 'Disetujui' } = req.body;
    if (!splId || !approverRole) {
      return res.status(400).json({ error: 'splId dan approverRole wajib diisi.' });
    }

    const userRoles = req.authUser!.roles || [];
    if (!userRoles.includes(approverRole)) {
      return res.status(403).json({
        error: `Akses ditolak: Akun Anda tidak memiliki kewenangan peran ${approverRole}.`,
      });
    }

    const spl = await OvertimeRequestModel.findById(splId);
    if (!spl) {
      return res.status(404).json({ error: 'Pengajuan SPL tidak ditemukan.' });
    }

    const splOwner = await findEmployeeFlexible(spl.employeeId);
    const isAuthorized = await isApproverAuthorizedForSplServer(req.authUser!, splOwner, approverRole);
    if (!isAuthorized) {
      return res.status(403).json({
        error: 'Akses ditolak: Pegawai pemilik SPL ini tidak berada di bawah hirarki pengawasan Anda.',
      });
    }

    const canonicalApproverId = req.authUser!.id;
    const canonicalApproverNama = req.authUser!.nama;
    const isHc = approverRole === 'HC';

    if (spl.status === 'MENUNGGU_KOORDINATOR' && (approverRole === 'KOORDINATOR' || isHc)) {
      spl.status = resolveNextSplStatusServer('MENUNGGU_KOORDINATOR', splOwner) as any;
      spl.approvals.push({
        level: 1,
        approverId: canonicalApproverId,
        approverNama: canonicalApproverNama,
        keputusan: 'DISETUJUI',
        catatan,
        waktu: new Date(),
      });
      spl.hasil = await calculateSplHasilServer(spl);
    } else if (spl.status === 'MENUNGGU_KABID' && (approverRole === 'KABID' || approverRole === 'KAUP' || isHc)) {
      spl.status = resolveNextSplStatusServer('MENUNGGU_KABID', splOwner) as any;
      spl.approvals.push({
        level: 2,
        approverId: canonicalApproverId,
        approverNama: canonicalApproverNama,
        keputusan: 'DISETUJUI',
        catatan,
        waktu: new Date(),
      });
      spl.hasil = await calculateSplHasilServer(spl);
    } else if (spl.status === 'MENUNGGU_KABID_DUKBIS' && (approverRole === 'KABID_DUKBIS' || isHc)) {
      spl.status = resolveNextSplStatusServer('MENUNGGU_KABID_DUKBIS', splOwner) as any;
      spl.approvals.push({
        level: 3,
        approverId: canonicalApproverId,
        approverNama: canonicalApproverNama,
        keputusan: 'DISETUJUI',
        catatan,
        waktu: new Date(),
      });
      spl.hasil = await calculateSplHasilServer(spl);
    } else if (spl.status === 'MENUNGGU_KACAB' && (approverRole === 'KACAB' || isHc)) {
      spl.status = 'DISETUJUI';
      spl.approvals.push({
        level: 4,
        approverId: canonicalApproverId,
        approverNama: canonicalApproverNama,
        keputusan: 'DISETUJUI',
        catatan,
        waktu: new Date(),
      });
      spl.hasil = await calculateSplHasilServer(spl);
    } else {
      return res.status(400).json({ error: `Status SPL (${spl.status}) tidak sesuai untuk approval oleh ${approverRole}.` });
    }

    await spl.save();

    // Audit Log
    await AuditLogModel.create({
      waktu: new Date(),
      userId: canonicalApproverId,
      userNama: canonicalApproverNama,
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
    const { splId, approverRole, alasanPenolakan } = req.body;
    if (!splId || !alasanPenolakan) {
      return res.status(400).json({ error: 'splId dan alasanPenolakan wajib diisi.' });
    }

    const userRoles = req.authUser!.roles || [];
    const allowedRejectRoles = ['KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC'];
    const effectiveRole = approverRole
      ? String(approverRole)
      : userRoles.find((r) => allowedRejectRoles.includes(r)) || '';

    if (!effectiveRole || !userRoles.includes(effectiveRole)) {
      return res.status(403).json({
        error: `Akses ditolak: Akun Anda tidak memiliki kewenangan peran ${effectiveRole || 'approver'}.`,
      });
    }

    const spl = await OvertimeRequestModel.findById(splId);
    if (!spl) {
      return res.status(404).json({ error: 'Pengajuan SPL tidak ditemukan.' });
    }

    if (spl.status === 'DRAFT' || spl.status === 'DISETUJUI' || spl.status === 'DITOLAK') {
      return res.status(400).json({
        error: `SPL berstatus ${spl.status} tidak dapat ditolak lagi.`,
      });
    }

    const splOwner = await findEmployeeFlexible(spl.employeeId);
    const isAuthorized = await isApproverAuthorizedForSplServer(req.authUser!, splOwner, effectiveRole);
    if (!isAuthorized) {
      return res.status(403).json({
        error: 'Akses ditolak: Pegawai pemilik SPL ini tidak berada di bawah hirarki pengawasan Anda.',
      });
    }

    const canonicalApproverId = req.authUser!.id;
    const canonicalApproverNama = req.authUser!.nama;

    const rejectLevel: 1 | 2 | 3 | 4 =
      effectiveRole === 'KOORDINATOR'
        ? 1
        : effectiveRole === 'KABID' || effectiveRole === 'KAUP'
        ? 2
        : effectiveRole === 'KABID_DUKBIS'
        ? 3
        : effectiveRole === 'KACAB'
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
      approverId: canonicalApproverId,
      approverNama: canonicalApproverNama,
      keputusan: 'DITOLAK',
      catatan: alasanPenolakan,
      waktu: new Date(),
    });

    await spl.save();

    await AuditLogModel.create({
      waktu: new Date(),
      userId: canonicalApproverId,
      userNama: canonicalApproverNama,
      userRole: effectiveRole,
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
apiRouter.post('/overtime/batch-approve-shift', requireAuth, requireRoles('KOORDINATOR', 'HC'), async (req: Request, res: Response) => {
  try {
    const { splIds } = req.body;
    if (!Array.isArray(splIds) || splIds.length === 0) {
      return res.status(400).json({ error: 'Daftar ID SPL kosong.' });
    }

    const userRoles = req.authUser!.roles || [];
    const effectiveRole = userRoles.includes('KOORDINATOR') ? 'KOORDINATOR' : 'HC';
    const canonicalApproverId = req.authUser!.id;
    const canonicalApproverNama = req.authUser!.nama;

    const splList = await OvertimeRequestModel.find({
      _id: { $in: splIds },
      tipe: 'OTOMATIS_SHIFT',
      status: 'MENUNGGU_KOORDINATOR',
    });

    let modifiedCount = 0;
    for (const spl of splList) {
      const splOwner = await findEmployeeFlexible(spl.employeeId);
      const allowed = await isApproverAuthorizedForSplServer(req.authUser!, splOwner, effectiveRole);
      if (!allowed) continue;

      spl.status = resolveNextSplStatusServer('MENUNGGU_KOORDINATOR', splOwner) as any;
      spl.approvals.push({
        level: 1,
        approverId: canonicalApproverId,
        approverNama: canonicalApproverNama,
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
    // Audit #2: hanya HC yang boleh mengubah akun HC (IT tidak boleh melihat gaji)
    if (emp && !isNew && !isHcActor && emp.roles?.includes('HC')) {
      return res.status(403).json({ error: 'Akun HC hanya dapat diubah oleh HC.' });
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
        berhakLembur: berhakLembur !== undefined ? Boolean(berhakLembur) : true,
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
    if (!req.authUser!.roles.includes('HC') && emp.roles?.includes('HC')) {
      return res.status(403).json({ error: 'Akun HC hanya dapat dihapus oleh HC.' });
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
    if (!req.authUser!.roles.includes('HC') && emp.roles?.includes('HC')) {
      return res.status(403).json({ error: 'Kata sandi akun HC hanya dapat di-reset oleh HC.' });
    }

    emp.passwordHash = await bcrypt.hash('password123', 10);
    emp.mustChangePassword = true;
    await emp.save();

    // Cabut seluruh token sesi aktif pegawai tersebut setelah reset password
    revokeAllUserSessions(emp._id.toString());

    const masterRole = resolveMasterActorRole(req.authUser);
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: 'HC_RESET_PASSWORD',
      objek: 'EMPLOYEE',
      objekId: emp._id.toString(),
      nilaiBaru: { npp: emp.npp, nama: emp.nama, mustChangePassword: true },
      alasan: `Reset kata sandi pegawai ${emp.nama} (${emp.npp}) ke default password123 oleh ${masterRole}`,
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
        if (emp && !isHcActor && emp.roles?.includes('HC')) {
          errors.push(`NPP ${trimmedNpp} dilewati: akun HC hanya dapat diubah oleh HC.`);
          continue;
        }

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

    const masterRole = resolveMasterActorRole(req.authUser);
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: actorName,
      userRole: masterRole,
      aksi: `RECORD_${status}`,
      objek: 'ATTENDANCE',
      objekId: record._id.toString(),
      nilaiBaru: { employeeId: canonicalEmpId, tanggalShift, status, catatan },
      alasan: `Pencatatan status ${status} pegawai oleh ${masterRole} ${actorName}`,
    });

    res.json({ success: true, record });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 14c. Attendance: Monitoring & Live Pull Data
apiRouter.get('/attendance/monitoring', requireAuth, async (req: Request, res: Response) => {
  try {
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : new Date().toISOString().substring(0, 10);

    const [attendances, employees, locations, schedules, teams, rosters, holidays] = await Promise.all([
      AttendanceModel.find({ tanggalShift: date }).lean(),
      EmployeeModel.find({ aktif: true }).lean(),
      LocationModel.find().lean(),
      ScheduleModel.find().lean(),
      TeamModel.find().lean(),
      RosterModel.find({ tanggal: date, source: 'OVERRIDE' }).lean(),
      HolidayModel.find({ tanggal: date }).lean(),
    ]);

    const attMap = new Map();
    attendances.forEach((a) => {
      attMap.set(a.employeeId, a);
    });
    const locMap = new Map(locations.map((l) => [l._id.toString(), l.nama]));
    const schMap = new Map<string, any>();
    schedules.forEach((s) => {
      schMap.set(s.kode, s);
      schMap.set(s._id.toString(), s);
    });
    const teamMap = new Map(teams.map((t) => [t._id.toString(), t]));
    const overrideMap = new Map(rosters.map((r) => [r.employeeId, r]));

    const report = await Promise.all(
      employees.map(async (emp) => {
        const empIdStr = emp._id.toString();
        const att = attMap.get(empIdStr) || attMap.get(emp.npp) || ((emp as any).id && attMap.get((emp as any).id));
        const teamDoc = emp.teamId ? teamMap.get(emp.teamId) : null;
        const schedule = schMap.get(teamDoc?.jadwalId || emp.tipeJadwalId) || schMap.get(emp.tipeJadwalId);
        const lokasiNama = locMap.get(emp.lokasiId) || emp.lokasiId;
        const overrideDoc = overrideMap.get(empIdStr);
        const isHoliday = holidays.some((h) => !h.lokasiId || h.lokasiId === emp.lokasiId);
        const isDayOff = await isEmployeeDayOffServer(emp, date, teamDoc, schedule, [empIdStr]);

        let status = 'ALPHA';
        if (att) {
          status = att.status;
        } else if (isDayOff || isHoliday) {
          status = 'LIBUR';
        }

        const jamMasukJadwal =
          overrideDoc && overrideDoc.shift !== 'OFF'
            ? overrideDoc.jamMulai || resolveDefaultShiftTimesServer(overrideDoc.shift, schedule, teamDoc).jamMulai || '08:00'
            : schedule?.jamMulai || '08:00';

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
          jamMasukJadwal,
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
      })
    );

    res.json({ success: true, date, total: employees.length, report, attendances });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 15. Roster: Override Single Day Roster
apiRouter.post('/roster/override', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const { employeeId, tanggal, shift, jamMulai, jamSelesai, alasan } = req.body;
    const allowedShifts = ['PAGI', 'MALAM', 'NORMAL', 'OFF'];
    const trimmedDate = typeof tanggal === 'string' ? tanggal.trim() : '';
    const trimmedShift = typeof shift === 'string' ? shift.trim().toUpperCase() : '';

    if (!employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate) || !allowedShifts.includes(trimmedShift)) {
      return res.status(400).json({ error: 'employeeId, tanggal (YYYY-MM-DD), dan shift (PAGI/MALAM/NORMAL/OFF) wajib valid.' });
    }

    const emp = await findEmployeeFlexible(employeeId);
    const canonicalEmpId = emp ? emp._id.toString() : String(employeeId).trim();

    let teamDoc: any = null;
    let schDoc: any = null;
    if (emp) {
      teamDoc = emp.teamId && isValidObjectId(emp.teamId) ? await TeamModel.findById(emp.teamId).lean() : null;
      const schRef = teamDoc?.jadwalId || emp.tipeJadwalId;
      if (schRef) {
        schDoc = await ScheduleModel.findOne({
          $or: [{ kode: schRef }, ...(isValidObjectId(schRef) ? [{ _id: schRef }] : [])],
        }).lean();
      }
    }

    const defaultTimes = resolveDefaultShiftTimesServer(trimmedShift, schDoc, teamDoc);
    const resolvedJamMulai =
      trimmedShift === 'OFF' ? undefined : (typeof jamMulai === 'string' && jamMulai.trim()) || defaultTimes.jamMulai;
    const resolvedJamSelesai =
      trimmedShift === 'OFF' ? undefined : (typeof jamSelesai === 'string' && jamSelesai.trim()) || defaultTimes.jamSelesai;

    const roster = await RosterModel.findOneAndUpdate(
      { employeeId: canonicalEmpId, tanggal: trimmedDate },
      {
        employeeId: canonicalEmpId,
        tanggal: trimmedDate,
        shift: trimmedShift,
        source: 'OVERRIDE',
        jamMulai: resolvedJamMulai,
        jamSelesai: resolvedJamSelesai,
      },
      { upsert: true, new: true }
    );

    const updatedOvertimes = await recalculateSplsForEmployeeDateServer(canonicalEmpId, trimmedDate);

    const masterRole = resolveMasterActorRole(req.authUser);
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: 'OVERRIDE_ROSTER',
      objek: 'ROSTER',
      objekId: roster._id.toString(),
      nilaiBaru: {
        employeeId: canonicalEmpId,
        tanggal: trimmedDate,
        shift: trimmedShift,
        jamMulai: resolvedJamMulai,
        jamSelesai: resolvedJamSelesai,
      },
      alasan: alasan ? String(alasan).trim() : `Override shift tanggal ${trimmedDate} menjadi ${trimmedShift} oleh ${masterRole} ${req.authUser!.nama}`,
    });

    res.json({ success: true, roster, updatedOvertimes });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 15b. Roster: Reset / Hapus Override Single Day kembali ke Jadwal Otomatis
apiRouter.delete('/roster/override', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const rawEmpId = String(req.query.employeeId || req.body?.employeeId || '').trim();
    const trimmedDate = String(req.query.tanggal || req.body?.tanggal || '').trim();
    const alasan = String(req.query.alasan || req.body?.alasan || '').trim();

    if (!rawEmpId || !/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      return res.status(400).json({ error: 'employeeId dan tanggal (YYYY-MM-DD) wajib diisi.' });
    }

    const emp = await findEmployeeFlexible(rawEmpId);
    const canonicalEmpId = emp ? emp._id.toString() : rawEmpId;
    const candidateEmpIds = Array.from(new Set([canonicalEmpId, rawEmpId]));

    const existing = await RosterModel.findOne({
      employeeId: { $in: candidateEmpIds },
      tanggal: trimmedDate,
    }).lean();

    const delRes = await RosterModel.deleteMany({
      employeeId: { $in: candidateEmpIds },
      tanggal: trimmedDate,
    });

    const updatedOvertimes = await recalculateSplsForEmployeeDateServer(canonicalEmpId, trimmedDate);

    const masterRole = resolveMasterActorRole(req.authUser);
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: 'RESET_ROSTER_OVERRIDE',
      objek: 'ROSTER',
      objekId: existing?._id?.toString() || `${canonicalEmpId}-${trimmedDate}`,
      nilaiLama: existing
        ? {
            employeeId: canonicalEmpId,
            tanggal: trimmedDate,
            shift: existing.shift,
            jamMulai: existing.jamMulai,
            jamSelesai: existing.jamSelesai,
          }
        : undefined,
      alasan: alasan || `Reset override shift tanggal ${trimmedDate} kembali ke jadwal otomatis oleh ${masterRole} ${req.authUser!.nama}`,
    });

    res.json({ success: true, deletedCount: delRes.deletedCount || 0, updatedOvertimes });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Helper hitung ulang SPL untuk seluruh pegawai pada tanggal tertentu saat Hari Libur ditambah/diubah/dihapus
async function recalculateSplsForDateServer(tanggal: string, lokasiId?: string | null) {
  if (!tanggal || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) return [];
  const splDocs = await OvertimeRequestModel.find({
    tanggal,
    status: { $nin: ['DRAFT', 'DITOLAK'] },
  });
  const updated: any[] = [];
  for (const spl of splDocs) {
    const hasComputedHasil = Boolean(
      spl.hasil && (spl.hasil.nominal !== undefined || (spl.hasil.jamDisetujui ?? 0) > 0)
    );
    if (!hasComputedHasil && spl.status === 'MENUNGGU_KOORDINATOR') {
      continue;
    }
    if (lokasiId) {
      const empDoc = await findEmployeeFlexible(spl.employeeId);
      if (empDoc && empDoc.lokasiId !== lokasiId) continue;
    }
    spl.hasil = await calculateSplHasilServer(spl);
    await spl.save();
    updated.push(spl.toObject());
  }
  return updated;
}

// 15c. Holidays: List Semua Hari Libur / Tanggal Merah
apiRouter.get('/holidays', requireAuth, async (_req: Request, res: Response) => {
  try {
    const holidays = await HolidayModel.find().sort({ tanggal: 1 }).lean();
    res.json({ success: true, holidays });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 15d. Holidays: Tambah atau Edit Hari Libur / Tanggal Merah (HC & IT)
apiRouter.post('/holidays', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const { id, _id, tanggal, keterangan, lokasiId } = req.body || {};
    const trimmedDate = typeof tanggal === 'string' ? tanggal.trim() : '';
    const trimmedKet = typeof keterangan === 'string' ? keterangan.trim() : '';
    const normalizedLokasi =
      typeof lokasiId === 'string' && lokasiId.trim() && lokasiId.trim() !== 'ALL' && lokasiId.trim() !== 'NASIONAL'
        ? lokasiId.trim()
        : null;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      return res.status(400).json({ error: 'Format tanggal wajib YYYY-MM-DD yang valid.' });
    }
    if (!trimmedKet || trimmedKet.length < 3 || trimmedKet.length > 160) {
      return res.status(400).json({ error: 'Keterangan hari libur wajib diisi (3–160 karakter).' });
    }

    if (normalizedLokasi) {
      const locDoc = isValidObjectId(normalizedLokasi)
        ? await LocationModel.findById(normalizedLokasi).lean()
        : null;
      if (!locDoc) {
        return res.status(400).json({ error: 'Lokasi kerja yang dipilih tidak ditemukan.' });
      }
    }

    const targetId = String(id || _id || '').trim();
    let doc = targetId && isValidObjectId(targetId) ? await HolidayModel.findById(targetId) : null;
    const isNew = !doc;
    const prevDate = doc?.tanggal;
    const prevLokasi = doc?.lokasiId;

    // Cegah duplikasi tanggal + cakupan lokasi yang sama
    const duplicate = await HolidayModel.findOne({
      tanggal: trimmedDate,
      lokasiId: normalizedLokasi,
      ...(doc ? { _id: { $ne: doc._id } } : {}),
    }).lean();
    if (duplicate) {
      return res.status(409).json({
        error: `Tanggal merah ${trimmedDate} untuk cakupan lokasi tersebut sudah terdaftar (${duplicate.keterangan}).`,
      });
    }

    if (doc) {
      doc.tanggal = trimmedDate;
      doc.keterangan = trimmedKet;
      doc.lokasiId = normalizedLokasi;
      await doc.save();
    } else {
      doc = await HolidayModel.create({
        tanggal: trimmedDate,
        keterangan: trimmedKet,
        lokasiId: normalizedLokasi,
      });
    }

    const updatedOvertimes = await recalculateSplsForDateServer(trimmedDate, normalizedLokasi);
    if (prevDate && prevDate !== trimmedDate) {
      const prevRecalc = await recalculateSplsForDateServer(prevDate, prevLokasi);
      updatedOvertimes.push(...prevRecalc);
    }

    const masterRole = resolveMasterActorRole(req.authUser);
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: isNew ? 'CREATE_HOLIDAY' : 'UPDATE_HOLIDAY',
      objek: 'HOLIDAY',
      objekId: doc._id.toString(),
      nilaiBaru: {
        tanggal: doc.tanggal,
        keterangan: doc.keterangan,
        lokasiId: doc.lokasiId || 'NASIONAL',
      },
      alasan: `${isNew ? 'Penambahan' : 'Pembaruan'} Hari Libur ${doc.tanggal} (${doc.keterangan}) oleh ${masterRole} ${req.authUser!.nama}`,
    });

    res.json({ success: true, holiday: doc, isNew, updatedOvertimes });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 15f. Holidays: Hapus Hari Libur / Tanggal Merah (HC & IT)
apiRouter.delete('/holidays/:id', requireAuth, requireRoles('HC', 'IT'), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!isValidObjectId(id)) {
      return res.status(400).json({ error: 'ID hari libur tidak valid.' });
    }

    const existing = await HolidayModel.findById(id).lean();
    if (!existing) {
      return res.status(404).json({ error: 'Data hari libur tidak ditemukan.' });
    }

    await HolidayModel.deleteOne({ _id: id });
    const updatedOvertimes = await recalculateSplsForDateServer(existing.tanggal, existing.lokasiId);

    const masterRole = resolveMasterActorRole(req.authUser);
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: 'DELETE_HOLIDAY',
      objek: 'HOLIDAY',
      objekId: id,
      nilaiLama: {
        tanggal: existing.tanggal,
        keterangan: existing.keterangan,
        lokasiId: existing.lokasiId || 'NASIONAL',
      },
      alasan: `Penghapusan Hari Libur ${existing.tanggal} (${existing.keterangan}) oleh ${masterRole} ${req.authUser!.nama}`,
    });

    res.json({ success: true, deletedId: id, updatedOvertimes });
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

    const masterRole = resolveMasterActorRole(req.authUser);
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: isNew ? 'CREATE_TEAM' : 'UPDATE_TEAM',
      objek: 'TEAM',
      objekId: team._id.toString(),
      nilaiBaru: {
        nama: team.nama,
        lokasiId: team.lokasiId,
        jadwalId: team.jadwalId,
        offsetRotasi: team.offsetRotasi,
      },
      alasan: `Konfigurasi tim ${team.nama} disimpan oleh ${masterRole} ${req.authUser!.nama}`,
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

    const masterRole = resolveMasterActorRole(req.authUser);
    await TeamModel.deleteOne({ _id: team._id });
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: 'DELETE_TEAM',
      objek: 'TEAM',
      objekId: team._id.toString(),
      nilaiLama: { nama: team.nama, lokasiId: team.lokasiId },
      alasan: `Tim ${team.nama} dihapus oleh ${masterRole} ${req.authUser!.nama}`,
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
    if (!employeeId || typeof employeeId !== 'string') {
      return res.status(400).json({ error: 'employeeId wajib diisi.' });
    }

    const emp = await findEmployeeFlexible(employeeId);
    if (!emp) {
      return res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
    }

    const prevState = {
      teamId: emp.teamId || null,
      tipeJadwalId: emp.tipeJadwalId,
      lokasiId: emp.lokasiId,
    };

    if (teamId !== undefined) emp.teamId = teamId || null;
    if (tipeJadwalId) emp.tipeJadwalId = String(tipeJadwalId).trim();
    if (emp.teamId && isValidObjectId(emp.teamId)) {
      const assignedTeam = await TeamModel.findById(emp.teamId).lean();
      if (assignedTeam?.jadwalId) {
        emp.tipeJadwalId = assignedTeam.jadwalId;
      }
    }
    if (lokasiId) emp.lokasiId = String(lokasiId).trim();
    await emp.save();

    const masterRole = resolveMasterActorRole(req.authUser);
    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: masterRole,
      aksi: 'ASSIGN_EMPLOYEE_TEAM',
      objek: 'EMPLOYEE',
      objekId: emp._id.toString(),
      nilaiLama: prevState,
      nilaiBaru: {
        teamId: emp.teamId || null,
        tipeJadwalId: emp.tipeJadwalId,
        lokasiId: emp.lokasiId,
      },
      alasan: `Perpindahan tim/jadwal pegawai ${emp.nama} (${emp.npp}) oleh ${masterRole} ${req.authUser!.nama}`,
    });

    const empObj = emp.toObject();
    delete (empObj as any).passwordHash;
    res.json({ success: true, employee: empObj });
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

// ============================================================================
// 23. KHUSUS HC: Rekap Bulanan (Jam & Nominal Lembur), Paket Arsip ZIP + Foto, & Bersihkan Foto
// ============================================================================
function sanitizeFilenamePart(val: string): string {
  return String(val || 'pegawai')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'pegawai';
}

function decodeBase64DataUrlToBuffer(dataUrl: string): { buffer: Buffer; ext: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/s.exec(trimmed);
  if (match) {
    const rawExt = match[1].toLowerCase();
    const ext = rawExt === 'jpeg' ? 'jpg' : rawExt === 'png' ? 'png' : 'jpg';
    return { buffer: Buffer.from(match[2], 'base64'), ext };
  }
  if (trimmed.length > 100 && /^[A-Za-z0-9+/=]+$/.test(trimmed.slice(0, 64))) {
    return { buffer: Buffer.from(trimmed, 'base64'), ext: 'jpg' };
  }
  return null;
}

async function buildHcMonthlyArchiveBundle(month: string, lokasiIdFilter: string = 'ALL', includePhotos: boolean = false) {
  const monthPrefixRegex = new RegExp(`^${month}-`);
  const [locations, employees, salaries, attendancesRaw, splsRaw] = await Promise.all([
    LocationModel.find().lean(),
    EmployeeModel.find().sort({ npp: 1 }).lean(),
    SalaryModel.find().sort({ berlakuMulai: -1, createdAt: -1 }).lean(),
    AttendanceModel.find({ tanggalShift: monthPrefixRegex })
      .sort({ tanggalShift: 1, createdAt: 1 })
      .lean(),
    OvertimeRequestModel.find({ tanggal: monthPrefixRegex })
      .sort({ tanggal: 1, createdAt: 1 })
      .lean(),
  ]);

  const locMap = new Map(locations.map((l: any) => [l._id.toString(), l]));
  const latestSalaryMap = new Map<string, any>();
  for (const sal of salaries as any[]) {
    const key = String(sal.employeeId);
    if (!latestSalaryMap.has(key)) latestSalaryMap.set(key, sal);
  }

  const scopedEmployees =
    lokasiIdFilter && lokasiIdFilter !== 'ALL'
      ? (employees as any[]).filter((e) => String(e.lokasiId) === lokasiIdFilter)
      : (employees as any[]);

  const empById = new Map<string, any>();
  const empByNpp = new Map<string, any>();
  for (const e of employees as any[]) {
    empById.set(e._id.toString(), e);
    if (e.npp) empByNpp.set(String(e.npp).trim(), e);
  }
  const scopedEmpIdSet = new Set(scopedEmployees.map((e) => e._id.toString()));

  const resolveEmp = (ref: string) => empById.get(String(ref)) || empByNpp.get(String(ref));

  const attendances = (attendancesRaw as any[]).filter((a) => {
    const emp = resolveEmp(a.employeeId);
    if (!emp) return lokasiIdFilter === 'ALL';
    return scopedEmpIdSet.has(emp._id.toString());
  });

  const spls = (splsRaw as any[]).filter((s) => {
    const emp = resolveEmp(s.employeeId);
    if (!emp) return lokasiIdFilter === 'ALL';
    return scopedEmpIdSet.has(emp._id.toString());
  });

  const lokasiLabel =
    lokasiIdFilter && lokasiIdFilter !== 'ALL'
      ? (locMap.get(lokasiIdFilter) as any)?.nama || lokasiIdFilter
      : 'Semua Lokasi';

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portal Presensi & Lembur (HC Archive)';
  workbook.created = new Date();

  // ---- SHEET 1: REKAP KEHADIRAN, GAJI & LEMBUR PER PEGAWAI ----
  const sheet1 = workbook.addWorksheet('Rekap HC Gaji & Lembur', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  sheet1.mergeCells('A1:R1');
  const title1 = sheet1.getCell('A1');
  title1.value = `REKAPITULASI PRESENSI, JAM LEMBUR & NOMINAL UANG LEMBUR (HC)`;
  title1.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF0F172A' } };
  title1.alignment = { horizontal: 'center', vertical: 'middle' };

  sheet1.mergeCells('A2:R2');
  const sub1 = sheet1.getCell('A2');
  sub1.value = `Periode: ${month} | Lokasi: ${lokasiLabel} | Dihasilkan: ${new Date().toLocaleString('id-ID')}`;
  sub1.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF475569' } };
  sub1.alignment = { horizontal: 'center', vertical: 'middle' };

  sheet1.addRow([]);
  const headers1 = [
    'No',
    'NPP',
    'Nama Pegawai',
    'Kategori',
    'Lokasi Kerja',
    'Jabatan',
    'Golongan',
    'Hari Hadir',
    'Terlambat',
    'Sakit',
    'Alpha',
    'Total Jam SPL Diajukan',
    'Jam Lembur Terhitung',
    'Upah Pokok (Rp)',
    'Tunjangan Tetap (Rp)',
    'Upah Lembur / Jam (Rp)',
    'Nominal Uang Lembur (Rp)',
    'Estimasi Gaji Tetap + Lembur (Rp)',
  ];
  const headerRow1 = sheet1.addRow(headers1);
  headerRow1.height = 26;
  headerRow1.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });

  let sumHadir = 0;
  let sumTerlambat = 0;
  let sumSakit = 0;
  let sumAlpha = 0;
  let sumJamDiajukan = 0;
  let sumJamTerhitung = 0;
  let sumNominalLembur = 0;
  let sumTakeHome = 0;

  scopedEmployees.forEach((emp, idx) => {
    const empId = emp._id.toString();
    const empAtts = attendances.filter((a) => {
      const r = resolveEmp(a.employeeId);
      return r ? r._id.toString() === empId : a.employeeId === empId;
    });
    const empSpls = spls.filter((s) => {
      const r = resolveEmp(s.employeeId);
      return (r ? r._id.toString() === empId : s.employeeId === empId) && s.status === 'DISETUJUI';
    });

    const hadir = empAtts.filter((a) => a.status === 'HADIR' || a.status === 'TERLAMBAT' || a.status === 'PULANG_CEPAT').length;
    const terlambat = empAtts.filter((a) => a.status === 'TERLAMBAT').length;
    const sakit = empAtts.filter((a) => a.status === 'SAKIT').length;
    const alpha = empAtts.filter((a) => a.status === 'ALPHA').length;

    const jamDiajukan = Math.round(empSpls.reduce((acc, s) => acc + (Number(s.totalJam) || 0), 0) * 10) / 10;
    const jamTerhitung =
      Math.round(empSpls.reduce((acc, s) => acc + (Number(s.hasil?.jamDibayar ?? s.totalJam) || 0), 0) * 10) / 10;
    const nominalLembur = Math.round(empSpls.reduce((acc, s) => acc + (Number(s.hasil?.nominal) || 0), 0));

    const sal = latestSalaryMap.get(empId) || latestSalaryMap.get(emp.npp);
    const upahPokok = Number(sal?.upahPokok || 0);
    const tunjanganTetap = Number(sal?.tunjanganTetap || 0);
    const upahPerJam = Math.round(((upahPokok + tunjanganTetap) / 173) * 100) / 100;
    const estimasiTotal = upahPokok + tunjanganTetap + nominalLembur;

    sumHadir += hadir;
    sumTerlambat += terlambat;
    sumSakit += sakit;
    sumAlpha += alpha;
    sumJamDiajukan += jamDiajukan;
    sumJamTerhitung += jamTerhitung;
    sumNominalLembur += nominalLembur;
    sumTakeHome += estimasiTotal;

    const row = sheet1.addRow([
      idx + 1,
      emp.npp,
      emp.nama,
      emp.kategori,
      (locMap.get(String(emp.lokasiId)) as any)?.nama || '-',
      emp.jabatan || '-',
      emp.golongan || '-',
      hadir,
      terlambat,
      sakit,
      alpha,
      jamDiajukan,
      jamTerhitung,
      upahPokok,
      tunjanganTetap,
      upahPerJam,
      nominalLembur,
      estimasiTotal,
    ]);
    [14, 15, 16, 17, 18].forEach((colIdx) => {
      row.getCell(colIdx).numFmt = '#,##0';
    });
    [1, 2, 8, 9, 10, 11, 12, 13].forEach((colIdx) => {
      row.getCell(colIdx).alignment = { horizontal: 'center' };
    });
  });

  const totalRow1 = sheet1.addRow([
    '',
    'TOTAL',
    `${scopedEmployees.length} Pegawai`,
    '',
    '',
    '',
    '',
    sumHadir,
    sumTerlambat,
    sumSakit,
    sumAlpha,
    Math.round(sumJamDiajukan * 10) / 10,
    Math.round(sumJamTerhitung * 10) / 10,
    '',
    '',
    '',
    sumNominalLembur,
    sumTakeHome,
  ]);
  totalRow1.font = { name: 'Arial', size: 10, bold: true };
  totalRow1.getCell(17).numFmt = '#,##0';
  totalRow1.getCell(18).numFmt = '#,##0';
  totalRow1.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  });

  [6, 14, 26, 14, 22, 22, 10, 11, 11, 10, 10, 18, 18, 18, 18, 18, 22, 24].forEach((w, i) => {
    sheet1.getColumn(i + 1).width = w;
  });

  // ---- SHEET 2: RINCIAN SPL, JAM LEMBUR & NOMINAL ----
  const sheet2 = workbook.addWorksheet('Rincian SPL & Jam Lembur', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  sheet2.mergeCells('A1:O1');
  const title2 = sheet2.getCell('A1');
  title2.value = `RINCIAN SURAT PERINTAH LEMBUR (SPL) — PERIODE ${month} (${lokasiLabel})`;
  title2.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF0F172A' } };
  sheet2.addRow([]);

  const headerRow2 = sheet2.addRow([
    'Tanggal',
    'NPP',
    'Nama Pegawai',
    'Kategori',
    'Lokasi Kerja',
    'Tipe SPL',
    'Status SPL',
    'Jam Mulai',
    'Jam Selesai',
    'Jam Diajukan',
    'Jam Terhitung',
    'Jenis Hari / Tarif',
    'Upah 1 Jam (Rp)',
    'Nominal Lembur (Rp)',
    'Rincian Kegiatan Per Jam',
  ]);
  headerRow2.height = 24;
  headerRow2.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  let approvedSplHours = 0;
  let approvedSplNominal = 0;
  let approvedSplCount = 0;

  for (const spl of spls) {
    const emp = resolveEmp(spl.employeeId);
    const jamTerhitung = Number(spl.hasil?.jamDibayar ?? spl.totalJam ?? 0);
    const nominal = Number(spl.hasil?.nominal ?? 0);
    if (spl.status === 'DISETUJUI') {
      approvedSplCount++;
      approvedSplHours += jamTerhitung;
      approvedSplNominal += nominal;
    }

    const kegiatanText = Array.isArray(spl.items)
      ? spl.items.map((it: any) => `[Jam ${it.jamKe}] ${it.kegiatan || '-'}`).join(' | ')
      : '-';

    const row = sheet2.addRow([
      spl.tanggal,
      emp?.npp || '-',
      emp?.nama || spl.employeeId,
      emp?.kategori || '-',
      emp ? (locMap.get(String(emp.lokasiId)) as any)?.nama || '-' : '-',
      spl.tipe,
      spl.status,
      spl.jamMulai,
      spl.jamSelesai,
      Number(spl.totalJam || 0),
      jamTerhitung,
      spl.hasil?.jenisHari || 'KERJA_BIASA',
      Number(spl.hasil?.upahPerJam || 0),
      nominal,
      kegiatanText,
    ]);
    row.getCell(13).numFmt = '#,##0';
    row.getCell(14).numFmt = '#,##0';
  }
  [13, 14, 26, 14, 22, 16, 22, 11, 11, 13, 13, 18, 16, 20, 48].forEach((w, i) => {
    sheet2.getColumn(i + 1).width = w;
  });

  // ---- SHEET 3: LOG PRESENSI HARIAN & REFERENSI FOTO ----
  const sheet3 = workbook.addWorksheet('Log Presensi & Foto', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  sheet3.mergeCells('A1:N1');
  const title3 = sheet3.getCell('A1');
  title3.value = `LOG PRESENSI HARIAN & REFERENSI ARSIP FOTO — PERIODE ${month} (${lokasiLabel})`;
  title3.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF0F172A' } };
  sheet3.addRow([]);

  const headerRow3 = sheet3.addRow([
    'Tanggal Shift',
    'NPP',
    'Nama Pegawai',
    'Lokasi Kerja',
    'Jam Masuk',
    'Jam Pulang',
    'Status',
    'Metode',
    'Jarak Masuk (m)',
    'Status Foto Masuk',
    'Status Foto Pulang',
    'File Foto Masuk (ZIP)',
    'File Foto Pulang (ZIP)',
    'Catatan / Koreksi',
  ]);
  headerRow3.height = 24;
  headerRow3.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  const photoFiles: Array<{ zipPath: string; buffer: Buffer }> = [];
  let totalPhotos = 0;
  let totalPhotoBytes = 0;

  for (const att of attendances) {
    const emp = resolveEmp(att.employeeId);
    const nppClean = sanitizeFilenamePart(emp?.npp || att.employeeId);
    const namaClean = sanitizeFilenamePart(emp?.nama || 'pegawai');

    const decodedIn = att.fotoIn ? decodeBase64DataUrlToBuffer(att.fotoIn) : null;
    const decodedOut = att.fotoOut ? decodeBase64DataUrlToBuffer(att.fotoOut) : null;

    let fileInPath = '-';
    let fileOutPath = '-';

    if (decodedIn) {
      totalPhotos++;
      totalPhotoBytes += decodedIn.buffer.length;
      fileInPath = `foto_presensi/${nppClean}_${namaClean}_${att.tanggalShift}_masuk.${decodedIn.ext}`;
      if (includePhotos) {
        photoFiles.push({ zipPath: fileInPath, buffer: decodedIn.buffer });
      }
    }

    if (decodedOut) {
      totalPhotos++;
      totalPhotoBytes += decodedOut.buffer.length;
      fileOutPath = `foto_presensi/${nppClean}_${namaClean}_${att.tanggalShift}_pulang.${decodedOut.ext}`;
      if (includePhotos) {
        photoFiles.push({ zipPath: fileOutPath, buffer: decodedOut.buffer });
      }
    }

    sheet3.addRow([
      att.tanggalShift,
      emp?.npp || '-',
      emp?.nama || att.employeeId,
      emp ? (locMap.get(String(emp.lokasiId)) as any)?.nama || '-' : '-',
      att.clockInAt ? new Date(att.clockInAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-',
      att.clockOutAt ? new Date(att.clockOutAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-',
      att.status,
      att.metode,
      att.jarakIn ?? '-',
      decodedIn ? 'Tersimpan' : att.clockInAt ? 'Sudah Dibersihkan / Kosong' : '-',
      decodedOut ? 'Tersimpan' : att.clockOutAt ? 'Sudah Dibersihkan / Kosong' : '-',
      fileInPath,
      fileOutPath,
      att.alasanKoreksi || att.catatan || '-',
    ]);
  }
  [14, 14, 26, 22, 12, 12, 14, 10, 14, 22, 22, 42, 42, 34].forEach((w, i) => {
    sheet3.getColumn(i + 1).width = w;
  });

  const excelRaw = await workbook.xlsx.writeBuffer();
  const excelBuffer = Buffer.from(excelRaw as ArrayBuffer);

  return {
    excelBuffer,
    photoFiles,
    summary: {
      month,
      lokasiLabel,
      totalEmployees: scopedEmployees.length,
      totalAttendances: attendances.length,
      totalSpls: spls.length,
      approvedSplCount,
      approvedSplHours: Math.round(approvedSplHours * 10) / 10,
      approvedSplNominal: Math.round(approvedSplNominal),
      totalPhotos,
      totalPhotoBytes,
    },
  };
}

// 23a. HC: Ringkasan Kapasitas DB & Status Arsip Per Bulan (Khusus HC)
apiRouter.get('/hc/archive-summary', requireAuth, requireRoles('HC'), async (req: Request, res: Response) => {
  try {
    const lokasiIdFilter = typeof req.query.lokasiId === 'string' && req.query.lokasiId.trim()
      ? req.query.lokasiId.trim()
      : 'ALL';

    const employees = await EmployeeModel.find({}, '_id npp lokasiId').lean();
    const scopedIds = new Set<string>();
    const scopedAllRefs = new Set<string>();
    for (const e of employees as any[]) {
      if (lokasiIdFilter === 'ALL' || String(e.lokasiId) === lokasiIdFilter) {
        scopedIds.add(e._id.toString());
        scopedAllRefs.add(e._id.toString());
        if (e.npp) scopedAllRefs.add(String(e.npp));
      }
    }

    const attMatch: any = {};
    const splMatch: any = {};
    if (lokasiIdFilter !== 'ALL') {
      const refs = Array.from(scopedAllRefs);
      attMatch.employeeId = { $in: refs };
      splMatch.employeeId = { $in: refs };
    }

    const [attAgg, splAgg, dbStats] = await Promise.all([
      AttendanceModel.aggregate([
        ...(Object.keys(attMatch).length ? [{ $match: attMatch }] : []),
        {
          $project: {
            month: { $substrCP: ['$tanggalShift', 0, 7] },
            hasFotoIn: {
              $cond: [{ $gt: [{ $strLenBytes: { $ifNull: ['$fotoIn', ''] } }, 32] }, 1, 0],
            },
            hasFotoOut: {
              $cond: [{ $gt: [{ $strLenBytes: { $ifNull: ['$fotoOut', ''] } }, 32] }, 1, 0],
            },
            fotoInBytes: { $strLenBytes: { $ifNull: ['$fotoIn', ''] } },
            fotoOutBytes: { $strLenBytes: { $ifNull: ['$fotoOut', ''] } },
          },
        },
        {
          $group: {
            _id: '$month',
            totalAttendances: { $sum: 1 },
            photoCount: { $sum: { $add: ['$hasFotoIn', '$hasFotoOut'] } },
            photoBase64Bytes: { $sum: { $add: ['$fotoInBytes', '$fotoOutBytes'] } },
          },
        },
        { $sort: { _id: -1 } },
      ]),
      OvertimeRequestModel.aggregate([
        ...(Object.keys(splMatch).length ? [{ $match: splMatch }] : []),
        {
          $project: {
            month: { $substrCP: ['$tanggal', 0, 7] },
            isApproved: { $cond: [{ $eq: ['$status', 'DISETUJUI'] }, 1, 0] },
            jamDibayar: {
              $cond: [
                { $eq: ['$status', 'DISETUJUI'] },
                { $ifNull: ['$hasil.jamDibayar', '$totalJam'] },
                0,
              ],
            },
            nominal: {
              $cond: [
                { $eq: ['$status', 'DISETUJUI'] },
                { $ifNull: ['$hasil.nominal', 0] },
                0,
              ],
            },
          },
        },
        {
          $group: {
            _id: '$month',
            totalSpls: { $sum: 1 },
            approvedSpls: { $sum: '$isApproved' },
            approvedHours: { $sum: '$jamDibayar' },
            approvedNominal: { $sum: '$nominal' },
          },
        },
        { $sort: { _id: -1 } },
      ]),
      mongoose.connection.db ? mongoose.connection.db.stats() : Promise.resolve(null),
    ]);

    const monthMap = new Map<string, any>();
    for (const a of attAgg) {
      if (!a._id) continue;
      monthMap.set(a._id, {
        month: a._id,
        totalAttendances: a.totalAttendances || 0,
        photoCount: a.photoCount || 0,
        photoBytes: Math.round((a.photoBase64Bytes || 0) * 0.75),
        totalSpls: 0,
        approvedSpls: 0,
        approvedHours: 0,
        approvedNominal: 0,
      });
    }
    for (const s of splAgg) {
      if (!s._id) continue;
      const existing = monthMap.get(s._id) || {
        month: s._id,
        totalAttendances: 0,
        photoCount: 0,
        photoBytes: 0,
      };
      monthMap.set(s._id, {
        ...existing,
        totalSpls: s.totalSpls || 0,
        approvedSpls: s.approvedSpls || 0,
        approvedHours: Math.round((s.approvedHours || 0) * 10) / 10,
        approvedNominal: Math.round(s.approvedNominal || 0),
      });
    }

    const months = Array.from(monthMap.values()).sort((a, b) => b.month.localeCompare(a.month));
    const totalPhotosStored = months.reduce((acc, m) => acc + (m.photoCount || 0), 0);
    const totalPhotoBytesStored = months.reduce((acc, m) => acc + (m.photoBytes || 0), 0);

    res.json({
      success: true,
      months,
      storage: {
        dataSizeBytes: dbStats?.dataSize || 0,
        storageSizeBytes: dbStats?.storageSize || 0,
        indexSizeBytes: dbStats?.indexSize || 0,
        totalAllocatedBytes: (dbStats?.storageSize || 0) + (dbStats?.indexSize || 0),
        freeTierLimitBytes: 512 * 1024 * 1024,
        totalPhotosStored,
        totalPhotoBytesStored,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 23b. HC: Tarik Rekap Excel Lengkap (Kehadiran, Jam Lembur & Nominal Uang Lembur - Khusus HC)
apiRouter.get('/hc/export-rekap-excel', requireAuth, requireRoles('HC'), async (req: Request, res: Response) => {
  try {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month.trim())
      ? req.query.month.trim()
      : new Date().toISOString().substring(0, 7);
    const lokasiId = typeof req.query.lokasiId === 'string' && req.query.lokasiId.trim()
      ? req.query.lokasiId.trim()
      : 'ALL';

    const { excelBuffer, summary } = await buildHcMonthlyArchiveBundle(month, lokasiId, false);

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: 'EXPORT_HC_MONTHLY_REKAP',
      objek: 'HC_ARCHIVE',
      objekId: month,
      nilaiBaru: summary,
      alasan: `HC ${req.authUser!.nama} menarik Rekap Excel Presensi & Lembur (Nominal + Jam) periode ${month} (${summary.lokasiLabel})`,
      ipAddress: getClientIp(req),
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Rekap_HC_Presensi_Lembur_${month}.xlsx"`);
    res.send(excelBuffer);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 23c. HC: Unduh Paket Arsip Bulanan (.ZIP berisi Rekap Excel + Seluruh Foto Selfie)
apiRouter.get('/hc/export-archive-zip', requireAuth, requireRoles('HC'), async (req: Request, res: Response) => {
  try {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month.trim())
      ? req.query.month.trim()
      : new Date().toISOString().substring(0, 7);
    const lokasiId = typeof req.query.lokasiId === 'string' && req.query.lokasiId.trim()
      ? req.query.lokasiId.trim()
      : 'ALL';

    const { excelBuffer, photoFiles, summary } = await buildHcMonthlyArchiveBundle(month, lokasiId, true);

    const zip = new JSZip();
    zip.file(`Rekap_HC_Presensi_Lembur_${month}.xlsx`, excelBuffer);
    for (const pf of photoFiles) {
      zip.file(pf.zipPath, pf.buffer);
    }

    const manifestText = [
      'PAKET ARSIP PRESENSI, LEMBUR & FOTO SELFIE (KHUSUS HC)',
      '======================================================',
      `Periode         : ${summary.month}`,
      `Lokasi          : ${summary.lokasiLabel}`,
      `Diunduh Oleh    : ${req.authUser!.nama} (HC)`,
      `Waktu Unduh     : ${new Date().toLocaleString('id-ID')}`,
      `Total Pegawai   : ${summary.totalEmployees}`,
      `Total Presensi  : ${summary.totalAttendances}`,
      `SPL Disetujui   : ${summary.approvedSplCount} dari ${summary.totalSpls} dokumen`,
      `Total Jam Lembur: ${summary.approvedSplHours} Jam`,
      `Nominal Lembur  : Rp ${summary.approvedSplNominal.toLocaleString('id-ID')}`,
      `Total Foto ZIP  : ${summary.totalPhotos} file (${(summary.totalPhotoBytes / (1024 * 1024)).toFixed(2)} MB)`,
      '',
      'Catatan: Setelah paket arsip ini disimpan dengan aman, HC dapat menggunakan tombol',
      '"Bersihkan Foto Bulan Ini" untuk membebaskan kapasitas database tanpa menghapus data rekap angka.',
    ].join('\n');
    zip.file('RINGKASAN_ARSIP.txt', manifestText);

    const zipBuffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: 'DOWNLOAD_ARCHIVE_PACKAGE_HC',
      objek: 'HC_ARCHIVE',
      objekId: month,
      nilaiBaru: { ...summary, zipBytes: zipBuffer.length },
      alasan: `HC ${req.authUser!.nama} mengunduh Paket Arsip ZIP + Foto periode ${month} (${summary.totalPhotos} foto)`,
      ipAddress: getClientIp(req),
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="Paket_Arsip_HC_${month}.zip"`);
    res.send(zipBuffer);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 23d. HC: Bersihkan Foto Selfie Periode Bulanan (Menjaga data angka kehadiran & lembur tetap utuh)
apiRouter.post('/hc/purge-photos', requireAuth, requireRoles('HC'), async (req: Request, res: Response) => {
  try {
    const month = typeof req.body?.month === 'string' ? req.body.month.trim() : '';
    const lokasiId = typeof req.body?.lokasiId === 'string' && req.body.lokasiId.trim()
      ? req.body.lokasiId.trim()
      : 'ALL';

    if (!/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: 'Format bulan wajib YYYY-MM (contoh: 2026-11).' });
    }

    const matchFilter: any = {
      tanggalShift: new RegExp(`^${month}-`),
      $or: [
        { fotoIn: { $exists: true, $nin: [null, ''] } },
        { fotoOut: { $exists: true, $nin: [null, ''] } },
      ],
    };

    if (lokasiId !== 'ALL') {
      const emps = await EmployeeModel.find({ lokasiId }, '_id npp').lean();
      const refs: string[] = [];
      for (const e of emps as any[]) {
        refs.push(e._id.toString());
        if (e.npp) refs.push(String(e.npp));
      }
      matchFilter.employeeId = { $in: refs };
    }

    const aggStats = await AttendanceModel.aggregate([
      { $match: matchFilter },
      {
        $project: {
          hasFotoIn: { $cond: [{ $gt: [{ $strLenBytes: { $ifNull: ['$fotoIn', ''] } }, 32] }, 1, 0] },
          hasFotoOut: { $cond: [{ $gt: [{ $strLenBytes: { $ifNull: ['$fotoOut', ''] } }, 32] }, 1, 0] },
          bytes: {
            $add: [
              { $strLenBytes: { $ifNull: ['$fotoIn', ''] } },
              { $strLenBytes: { $ifNull: ['$fotoOut', ''] } },
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          totalDocs: { $sum: 1 },
          totalPhotos: { $sum: { $add: ['$hasFotoIn', '$hasFotoOut'] } },
          totalBytes: { $sum: '$bytes' },
        },
      },
    ]);

    const stats = aggStats[0] || { totalDocs: 0, totalPhotos: 0, totalBytes: 0 };
    if (stats.totalDocs === 0) {
      return res.json({
        success: true,
        month,
        modifiedCount: 0,
        photosRemovedCount: 0,
        freedBytes: 0,
        freedMb: 0,
        message: `Tidak ada foto selfie tersimpan pada periode ${month}.`,
      });
    }

    const updateRes = await AttendanceModel.updateMany(matchFilter, {
      $unset: { fotoIn: '', fotoOut: '' },
    });

    const freedBytes = Number(stats.totalBytes || 0);
    const freedMb = Math.round((freedBytes / (1024 * 1024)) * 100) / 100;

    await AuditLogModel.create({
      waktu: new Date(),
      userId: req.authUser!.id,
      userNama: req.authUser!.nama,
      userRole: 'HC',
      aksi: 'PURGE_MONTHLY_PHOTOS_HC',
      objek: 'ATTENDANCE_PHOTOS',
      objekId: month,
      nilaiLama: {
        month,
        lokasiId,
        photosRemovedCount: stats.totalPhotos,
        freedBytes,
        freedMb,
      },
      alasan: `HC ${req.authUser!.nama} membersihkan ${stats.totalPhotos} foto selfie periode ${month} (~${freedMb} MB dibebaskan; data absensi & lembur tetap utuh)`,
      ipAddress: getClientIp(req),
    });

    res.json({
      success: true,
      month,
      modifiedCount: updateRes.modifiedCount || stats.totalDocs,
      photosRemovedCount: stats.totalPhotos,
      freedBytes,
      freedMb,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});


