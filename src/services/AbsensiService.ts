/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Attendance, AttendanceMethod, Employee, Location, OvertimeRequest, Schedule, UserRole } from '../types';
import { db } from './db';
import { GeofenceService } from './GeofenceService';
import { RosterDayResult, RosterGenerator } from './RosterGenerator';
import { StorageService } from './StorageService';
import { ApiClient } from './apiClient';

export interface ClockInParams {
  employeeId: string;
  lat?: number;
  lng?: number;
  fotoBase64?: string;
  metode: AttendanceMethod;
  qrToken?: string;
  akurasiGps?: number;
  catatan?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface ClockOutParams {
  employeeId: string;
  lat?: number;
  lng?: number;
  fotoBase64?: string;
  metode: AttendanceMethod;
  qrToken?: string;
  akurasiGps?: number;
  catatan?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface ActiveShiftContext {
  todayStr: string;
  tanggalShift: string;
  todayRoster: RosterDayResult;
  activeShiftRoster: RosterDayResult;
  isHolidayToday: boolean;
  isOffOrHolidayShift: boolean;
  isTodayOffOrHoliday: boolean;
  attendanceActive: Attendance | undefined;
  isOpenOvernightFromYesterday: boolean;
}

export class AbsensiService {
  /**
   * Menentukan tanggal shift aktif pegawai secara deterministik, termasuk transisi shift malam ke OFF/PAGI/NORMAL
   * serta menghindari salah baca hari sebelumnya pada hari pertama shift malam (sebelum jam 12:00).
   */
  public static resolveActiveShiftContext(
    employee: Employee,
    now: Date = new Date(),
    fallbackSchedule?: Schedule
  ): ActiveShiftContext {
    const todayStr = RosterGenerator.formatDate(now);
    const yesterdayDate = new Date(now);
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterdayStr = RosterGenerator.formatDate(yesterdayDate);

    const team = employee.teamId ? db.getTeamById(employee.teamId) : undefined;
    const schedule = db.getScheduleById(team?.jadwalId || employee.tipeJadwalId) || fallbackSchedule;

    const todayOverride = db.getRoster(employee.id, todayStr);
    const todayRoster = RosterGenerator.hitungShiftHarian(
      todayStr,
      employee.tipeJadwalId,
      team,
      todayOverride,
      schedule
    );

    const yesterdayOverride = db.getRoster(employee.id, yesterdayStr);
    const yesterdayRoster = RosterGenerator.hitungShiftHarian(
      yesterdayStr,
      employee.tipeJadwalId,
      team,
      yesterdayOverride,
      schedule
    );

    const yesterdayAtt = db.getAttendanceByEmployeeAndDate(employee.id, yesterdayStr);
    const todayAtt = db.getAttendanceByEmployeeAndDate(employee.id, todayStr);

    let tanggalShift = todayStr;
    let activeShiftRoster = todayRoster;
    let isOpenOvernightFromYesterday = false;

    // 1. Prioritas tertinggi: Ada sesi presensi kemarin yang masih terbuka (belum Absen Pulang) dan < 22 jam lalu
    if (yesterdayAtt && yesterdayAtt.clockInAt && !yesterdayAtt.clockOutAt) {
      const elapsedHours = (now.getTime() - new Date(yesterdayAtt.clockInAt).getTime()) / (1000 * 60 * 60);
      if (elapsedHours >= -1 && elapsedHours < 22) {
        tanggalShift = yesterdayStr;
        activeShiftRoster = yesterdayRoster;
        isOpenOvernightFromYesterday = true;
      }
    } else if (now.getHours() < 12 && yesterdayRoster.shift === 'MALAM') {
      // 2. Sebelum jam 12 siang setelah shift MALAM kemarin (mis. telat absen masuk lewat tengah malam
      //    atau baru selesai absen pulang pagi ini). Jika hari ini ada shift PAGI/NORMAL dan kemarin sudah pulang, pakai hari ini.
      const finishedYesterdayAndWorkingToday =
        Boolean(yesterdayAtt?.clockOutAt) &&
        (todayRoster.shift === 'PAGI' || todayRoster.shift === 'NORMAL');
      if (!finishedYesterdayAndWorkingToday) {
        tanggalShift = yesterdayStr;
        activeShiftRoster = yesterdayRoster;
      }
    }

    const isHolidayToday = db.isHoliday(tanggalShift, employee.lokasiId);
    const isOffOrHolidayShift = activeShiftRoster.isLibur || isHolidayToday;
    const isTodayOffOrHoliday = todayRoster.isLibur || db.isHoliday(todayStr, employee.lokasiId);
    const attendanceActive = tanggalShift === yesterdayStr ? yesterdayAtt : todayAtt;

    return {
      todayStr,
      tanggalShift,
      todayRoster,
      activeShiftRoster,
      isHolidayToday,
      isOffOrHolidayShift,
      isTodayOffOrHoliday,
      attendanceActive,
      isOpenOvernightFromYesterday,
    };
  }

  /**
   * Menjalankan Absen Masuk (Clock In)
   */
  public static async clockIn(params: ClockInParams): Promise<Attendance> {
    const employee = db.getEmployeeById(params.employeeId);
    if (!employee || !employee.aktif) {
      throw new Error('Pegawai tidak ditemukan atau berstatus non-aktif!');
    }

    const lokasi = db.getLocationById(employee.lokasiId);
    if (!lokasi) {
      throw new Error('Data lokasi kerja pegawai tidak valid!');
    }

    const now = new Date();
    const shiftCtx = this.resolveActiveShiftContext(employee, now);
    const { tanggalShift, activeShiftRoster: daySchedule, isHolidayToday: isHolidayShift } = shiftCtx;

    // Cek apakah sudah absen pada tanggal shift aktif
    const existingAttendance = db.getAttendanceByEmployeeAndDate(employee.id, tanggalShift);
    if (existingAttendance && existingAttendance.clockInAt) {
      throw new Error(`Anda sudah melakukan Absen Masuk untuk tanggal shift ${tanggalShift}!`);
    }

    // Validasi Geofence / QR
    let jarakMeter = 0;
    if (params.metode === 'GPS') {
      if (params.lat === undefined || params.lng === undefined) {
        throw new Error('Koordinat GPS wajib tersedia untuk metode absensi GPS!');
      }
      const geofenceResult = GeofenceService.validasiLokasi(params.lat, params.lng, lokasi);
      jarakMeter = geofenceResult.distanceMeter;
      if (!geofenceResult.isWithinRadius) {
        throw new Error(geofenceResult.pesan);
      }
    } else if (params.metode === 'QR') {
      if (!params.qrToken || !params.qrToken.trim()) {
        throw new Error('Token QR wajib dipindai dari layar QR resmi di kantor!');
      }
      if (params.lat !== undefined && params.lng !== undefined) {
        const geofenceResult = GeofenceService.validasiLokasi(params.lat, params.lng, lokasi);
        jarakMeter = geofenceResult.distanceMeter;
      }
    }

    // WAJIB: Validasi Foto Selfie
    if (!params.fotoBase64 || params.fotoBase64.trim().length < 50) {
      throw new Error('Presensi Masuk WAJIB menyertakan foto selfie kamera wajah untuk verifikasi kehadiran!');
    }

    // WAJIB: Simpan foto selfie
    const saved = await StorageService.savePhoto(employee.id, 'in', params.fotoBase64);
    const fotoUrl = saved.path;

    // Tentukan status kehadiran (HADIR atau TERLAMBAT; tidak terlambat pada hari OFF/Libur)
    let statusKehadiran: 'HADIR' | 'TERLAMBAT' = 'HADIR';
    if (!daySchedule.isLibur && !isHolidayShift && daySchedule.jamMulai) {
      const [scheduleHour, scheduleMinute] = daySchedule.jamMulai.split(':').map(Number);
      const hh = String(scheduleHour || 0).padStart(2, '0');
      const mm = String(scheduleMinute || 0).padStart(2, '0');
      const shiftStartTime = new Date(`${tanggalShift}T${hh}:${mm}:00`);

      // Toleransi 5 menit keterlambatan
      const toleransiMs = 5 * 60 * 1000;
      if (
        !Number.isNaN(shiftStartTime.getTime()) &&
        now.getTime() > shiftStartTime.getTime() + toleransiMs
      ) {
        statusKehadiran = 'TERLAMBAT';
      }
    }

    return await db.withTransaction(async () => {
      const validPhotoIn = (params.fotoBase64 && params.fotoBase64.startsWith('data:')) ? params.fotoBase64 : (fotoUrl || params.fotoBase64 || '');

      // Simpan langsung ke MongoDB Atlas agar ID dan data tersinkron real-time
      const serverRes = await ApiClient.clockIn({
        employeeId: employee.id,
        tanggalShift,
        lat: params.lat,
        lng: params.lng,
        jarak: jarakMeter,
        akurasiGps: params.akurasiGps,
        fotoIn: validPhotoIn,
        metode: params.metode,
        qrToken: params.metode === 'QR' ? params.qrToken?.trim() : undefined,
        status: statusKehadiran,
        catatan: params.catatan,
      });

      const serverRec = serverRes?.record;
      const attendanceId =
        serverRec?._id ||
        serverRec?.id ||
        (existingAttendance ? existingAttendance.id : `att-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`);

      const newAttendance: Attendance = {
        id: attendanceId,
        employeeId: employee.id,
        tanggalShift,
        clockInAt: serverRec?.clockInAt || now.toISOString(),
        fotoIn: validPhotoIn,
        latIn: params.lat,
        lngIn: params.lng,
        jarakIn: serverRec?.jarakIn ?? jarakMeter,
        akurasiGps: params.akurasiGps,
        metode: params.metode,
        status: statusKehadiran,
        catatan: params.catatan,
        ipAddress: serverRec?.ipAddress || params.ipAddress || '127.0.0.1',
        userAgent: serverRec?.userAgent || params.userAgent || 'Applet Client',
      };

      db.saveAttendance(newAttendance);

      // Catatan: Lembur Otomatis Shift (lemburOtomatisJam > 0) dikonfirmasi dan diisi uraian per jamnya
      // oleh pegawai pada saat Absen Pulang (memilih Ya/Tidak mengajukan lembur) atau melalui form SPL.
      return newAttendance;
    });
  }

  /**
   * Menjalankan Absen Pulang (Clock Out)
   */
  public static async clockOut(params: ClockOutParams): Promise<Attendance> {
    const employee = db.getEmployeeById(params.employeeId);
    if (!employee || !employee.aktif) {
      throw new Error('Pegawai tidak ditemukan atau berstatus non-aktif!');
    }

    const lokasi = db.getLocationById(employee.lokasiId);
    if (!lokasi) {
      throw new Error('Lokasi kerja pegawai tidak valid!');
    }

    const now = new Date();
    const shiftCtx = this.resolveActiveShiftContext(employee, now);
    const tanggalShift = shiftCtx.tanggalShift;

    const attendance = db.getAttendanceByEmployeeAndDate(employee.id, tanggalShift);
    if (!attendance || !attendance.clockInAt) {
      throw new Error(`Belum ada data Absen Masuk untuk tanggal shift ${tanggalShift}! Silakan absen masuk terlebih dahulu.`);
    }

    if (attendance.clockOutAt) {
      throw new Error(`Anda sudah melakukan Absen Pulang untuk shift tanggal ${tanggalShift}!`);
    }

    // Absen Pulang: Lokasi GPS bersifat opsional (tidak memblokir jika di luar radius atau sinyal GPS mati)
    let jarakMeter = 0;
    if (params.lat !== undefined && params.lng !== undefined) {
      const geofenceResult = GeofenceService.validasiLokasi(params.lat, params.lng, lokasi);
      jarakMeter = geofenceResult.distanceMeter;
    }

    // WAJIB: Validasi Foto Selfie Pulang
    if (!params.fotoBase64 || params.fotoBase64.trim().length < 50) {
      throw new Error('Presensi Pulang WAJIB menyertakan foto selfie kamera wajah untuk verifikasi kepulangan!');
    }

    const saved = await StorageService.savePhoto(employee.id, 'out', params.fotoBase64);
    const fotoUrl = saved.path;

    const validPhotoOut = params.fotoBase64.startsWith('data:') ? params.fotoBase64 : (fotoUrl || params.fotoBase64);

    return await db.withTransaction(async () => {
      const serverRes = await ApiClient.clockOut({
        employeeId: attendance.employeeId,
        tanggalShift: attendance.tanggalShift,
        lat: params.lat,
        lng: params.lng,
        jarak: jarakMeter,
        fotoOut: validPhotoOut,
      });

      const serverRec = serverRes?.record;
      const updatedAttendance: Attendance = {
        ...attendance,
        id: serverRec?._id || serverRec?.id || attendance.id,
        clockOutAt: serverRec?.clockOutAt || now.toISOString(),
        fotoOut: validPhotoOut,
        latOut: params.lat,
        lngOut: params.lng,
        jarakOut: jarakMeter,
        catatan: params.catatan
          ? attendance.catatan
            ? `${attendance.catatan} | Pulang: ${params.catatan}`
            : params.catatan
          : attendance.catatan,
      };

      db.saveAttendance(updatedAttendance);
      if (Array.isArray(serverRes?.updatedOvertimes)) {
        for (const splDoc of serverRes.updatedOvertimes) {
          const splId = splDoc?._id || splDoc?.id;
          if (splId) {
            db.saveOvertimeRequest({ ...splDoc, id: splId } as OvertimeRequest);
          }
        }
      }
      return updatedAttendance;
    });
  }

  /**
   * Koreksi Manual Absensi oleh Koordinator atau HC (mendukung upsert bila pegawai belum absen)
   * Wajib mencantumkan alasan koreksi dan tersimpan ke MongoDB Atlas serta auditLogs.
   */
  public static async koreksiManual(
    attendanceIdOrPayload: string,
    koreksi: {
      employeeId?: string;
      tanggalShift?: string;
      clockInAt?: string;
      clockOutAt?: string;
      status?: 'HADIR' | 'TERLAMBAT' | 'PULANG_CEPAT' | 'ALPHA' | 'SAKIT';
      catatan?: string;
      alasan: string;
    },
    actor: { id: string; nama: string; role: UserRole }
  ): Promise<Attendance> {
    if (actor.role !== 'HC' && actor.role !== 'KOORDINATOR') {
      throw new Error('Akses ditolak: Hanya Koordinator dan HC yang berwenang melakukan koreksi absensi!');
    }

    if (!koreksi.alasan || koreksi.alasan.trim().length < 5) {
      throw new Error('Alasan koreksi manual wajib diisi secara jelas (minimal 5 karakter)!');
    }

    const existing =
      db.getAttendances().find((a) => a.id === attendanceIdOrPayload) ||
      (koreksi.employeeId && koreksi.tanggalShift
        ? db.getAttendanceByEmployeeAndDate(koreksi.employeeId, koreksi.tanggalShift)
        : undefined);

    if (!existing && (!koreksi.employeeId || !koreksi.tanggalShift)) {
      throw new Error('Data absensi tidak ditemukan!');
    }

    const targetEmployeeId = existing?.employeeId || koreksi.employeeId!;
    const targetTanggalShift = existing?.tanggalShift || koreksi.tanggalShift!;
    const oldData = existing ? { ...existing } : null;

    return await db.withTransaction(async () => {
      const serverRes = await ApiClient.manualCorrectAttendance({
        attendanceId: existing?.id,
        employeeId: targetEmployeeId,
        tanggalShift: targetTanggalShift,
        clockInAt: koreksi.clockInAt,
        clockOutAt: koreksi.clockOutAt,
        status: koreksi.status || existing?.status || 'HADIR',
        catatan: koreksi.catatan,
        alasan: koreksi.alasan.trim(),
        operatorNama: actor.nama,
        operatorRole: actor.role,
      });

      const srv = serverRes?.record;
      const updatedAttendance: Attendance = {
        ...(existing || {}),
        id: srv?._id || srv?.id || existing?.id || `att-${Date.now()}`,
        employeeId: targetEmployeeId,
        tanggalShift: targetTanggalShift,
        clockInAt: srv?.clockInAt || koreksi.clockInAt || existing?.clockInAt,
        clockOutAt: srv?.clockOutAt || koreksi.clockOutAt || existing?.clockOutAt,
        status: (srv?.status || koreksi.status || existing?.status || 'HADIR') as Attendance['status'],
        metode: 'MANUAL',
        catatan: srv?.catatan ?? koreksi.catatan ?? existing?.catatan,
        dikoreksiOleh: actor.nama,
        alasanKoreksi: koreksi.alasan.trim(),
      };

      db.saveAttendance(updatedAttendance);
      if (Array.isArray(serverRes?.updatedOvertimes)) {
        for (const splDoc of serverRes.updatedOvertimes) {
          const splId = splDoc?._id || splDoc?.id;
          if (splId) {
            db.saveOvertimeRequest({ ...splDoc, id: splId } as OvertimeRequest);
          }
        }
      }

      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: actor.id,
        userNama: actor.nama,
        userRole: actor.role,
        aksi: 'KOREKSI_ABSENSI',
        objek: 'attendances',
        objekId: updatedAttendance.id,
        nilaiLama: oldData,
        nilaiBaru: updatedAttendance,
        alasan: koreksi.alasan.trim(),
      });

      return updatedAttendance;
    });
  }
}
