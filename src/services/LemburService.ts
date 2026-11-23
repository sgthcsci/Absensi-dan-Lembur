/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DayType,
  Employee,
  OvertimeHourlyItem,
  OvertimeRequest,
  OvertimeType,
  UserRole,
} from '../types';
import { db } from './db';
import { OvertimeCalculator } from './OvertimeCalculator';
import { RosterGenerator } from './RosterGenerator';
import { ApiClient } from './apiClient';
import { HierarchyService } from './HierarchyService';

export interface CreateSplInput {
  employeeId: string;
  tanggal: string; // YYYY-MM-DD
  jamMulai: string; // HH:mm
  jamSelesai: string; // HH:mm
  totalJam: number;
  tipe: OvertimeType;
  items: OvertimeHourlyItem[];
}

export class LemburService {
  /**
   * Menghitung total jam lembur yang sudah terakumulasi untuk pegawai pada hari, minggu, dan bulan tertentu
   */
  public static hitungAkumulasiJam(
    employeeId: string,
    targetTanggal: string
  ): { jamHariIni: number; jamMingguIni: number; jamBulanIni: number } {
    const allSpls = db.getOvertimeRequests().filter(
      (s) => s.employeeId === employeeId && s.status !== 'DITOLAK' && s.status !== 'DRAFT'
    );

    const targetDate = new Date(`${targetTanggal}T00:00:00`);
    const targetMonth = targetTanggal.substring(0, 7); // YYYY-MM

    // Hitung awal minggu (Senin)
    const dayOfWeek = targetDate.getDay(); // 0 is Sunday
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(targetDate);
    monday.setDate(targetDate.getDate() + diffToMonday);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    let jamHariIni = 0;
    let jamMingguIni = 0;
    let jamBulanIni = 0;

    for (const spl of allSpls) {
      const splDate = new Date(`${spl.tanggal}T00:00:00`);
      const jam = spl.hasil ? spl.hasil.jamDibayar : spl.totalJam;

      if (spl.tanggal === targetTanggal) {
        jamHariIni += jam;
      }

      if (splDate >= monday && splDate <= sunday) {
        jamMingguIni += jam;
      }

      if (spl.tanggal.startsWith(targetMonth)) {
        jamBulanIni += jam;
      }
    }

    return { jamHariIni, jamMingguIni, jamBulanIni };
  }

  /**
   * Mengajukan Surat Perintah Lembur (SPL)
   */
  public static async ajukanSpl(input: CreateSplInput): Promise<OvertimeRequest> {
    const employee = db.getEmployeeById(input.employeeId);
    if (!employee || !employee.aktif) {
      throw new Error('Pegawai tidak ditemukan atau berstatus non-aktif!');
    }

    if (!employee.berhakLembur) {
      throw new Error('Kebijakan Perusahaan: Pegawai kategori ini tidak memiliki hak lembur.');
    }

    if (input.totalJam <= 0) {
      throw new Error('Total jam lembur harus lebih besar dari 0.');
    }

    // WAJIB mengisi uraian kegiatan per jam
    const requiredItemsCount = Math.ceil(input.totalJam);
    if (!input.items || input.items.length < requiredItemsCount) {
      throw new Error(`Uraian kegiatan per jam WAJIB diisi lengkap untuk seluruh durasi (${requiredItemsCount} jam)!`);
    }

    for (let i = 0; i < requiredItemsCount; i++) {
      const item = input.items[i];
      if (!item || !item.kegiatan || item.kegiatan.trim().length < 5) {
        throw new Error(`Uraian kegiatan jam ke-${i + 1} wajib diisi minimal 5 karakter deskripsi pekerjaan!`);
      }
    }

    const now = new Date();

    return await db.withTransaction(async () => {
      const trimmedItems = input.items.slice(0, requiredItemsCount);
      const serverRes = await ApiClient.createOvertimeRequest({
        employeeId: employee.id,
        tanggal: input.tanggal,
        jamMulai: input.jamMulai,
        jamSelesai: input.jamSelesai,
        totalJam: input.totalJam,
        tipe: input.tipe,
        items: trimmedItems,
      });

      const serverSpl = serverRes?.overtimeRequest;
      const splId =
        serverSpl?._id ||
        serverSpl?.id ||
        `spl-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

      const initialStatus = serverSpl?.status || HierarchyService.resolveInitialSplStatus(employee);
      const newSpl: OvertimeRequest = {
        id: splId,
        employeeId: employee.id,
        tanggal: input.tanggal,
        jamMulai: input.jamMulai,
        jamSelesai: input.jamSelesai,
        totalJam: input.totalJam,
        tipe: input.tipe,
        status: initialStatus,
        items: trimmedItems,
        approvals: serverSpl?.approvals || [],
        hasil: serverSpl?.hasil?.nominal ? serverSpl.hasil : undefined,
        createdAt: serverSpl?.createdAt || now.toISOString(),
        updatedAt: serverSpl?.updatedAt || now.toISOString(),
      };
      if (!newSpl.hasil && initialStatus !== 'DRAFT' && initialStatus !== 'MENUNGGU_KOORDINATOR') {
        newSpl.hasil = this.hitungHasilLemburSpl(newSpl, employee);
      }

      db.saveOvertimeRequest(newSpl);

      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: now.toISOString(),
        userId: employee.id,
        userNama: employee.nama,
        userRole: 'PEGAWAI',
        aksi: 'AJUKAN_SPL',
        objek: 'overtimeRequests',
        objekId: newSpl.id,
        nilaiBaru: {
          tanggal: newSpl.tanggal,
          totalJam: newSpl.totalJam,
          tipe: newSpl.tipe,
        },
      });

      return newSpl;
    });
  }

  /**
   * Pegawai melengkapi / memperbarui uraian kegiatan per jam (khususnya SPL Otomatis Shift dari DRAFT -> MENUNGGU_KOORDINATOR)
   */
  public static async lengkapiKegiatanSpl(
    splId: string,
    items: OvertimeHourlyItem[]
  ): Promise<OvertimeRequest> {
    const existing = db.getOvertimeRequestById(splId);
    if (!existing) {
      throw new Error('Dokumen SPL tidak ditemukan.');
    }

    const isInitialPending =
      existing.status !== 'DISETUJUI' &&
      existing.status !== 'DITOLAK' &&
      (!existing.approvals || existing.approvals.length === 0);
    if (existing.status !== 'DRAFT' && !isInitialPending) {
      throw new Error('Rincian kegiatan tidak dapat diubah karena SPL sudah diproses approver.');
    }

    const requiredItemsCount = Math.max(1, Math.ceil(existing.totalJam));
    if (!items || items.length < requiredItemsCount) {
      throw new Error(`Uraian kegiatan per jam wajib diisi lengkap (${requiredItemsCount} jam)!`);
    }

    const normalizedItems: OvertimeHourlyItem[] = [];
    for (let i = 0; i < requiredItemsCount; i++) {
      const text = (items[i]?.kegiatan || '').trim();
      if (text.length < 5) {
        throw new Error(`Uraian kegiatan Jam ke-${i + 1} wajib diisi minimal 5 karakter!`);
      }
      normalizedItems.push({ jamKe: i + 1, kegiatan: text });
    }

    const empOwner = db.getEmployeeById(existing.employeeId);

    return await db.withTransaction(async () => {
      const serverRes = await ApiClient.submitOvertimeDetails({
        splId,
        items: normalizedItems,
      });

      const serverSpl = serverRes?.overtimeRequest;
      const nextStatus =
        serverSpl?.status ||
        (existing.status === 'DRAFT'
          ? HierarchyService.resolveInitialSplStatus(empOwner)
          : existing.status);
      const updatedSpl: OvertimeRequest = {
        ...existing,
        items: Array.isArray(serverSpl?.items) ? serverSpl.items : normalizedItems,
        status: nextStatus,
        hasil: serverSpl?.hasil?.nominal ? serverSpl.hasil : existing.hasil,
        updatedAt: serverSpl?.updatedAt || new Date().toISOString(),
      };
      if (!updatedSpl.hasil && empOwner && nextStatus !== 'DRAFT' && nextStatus !== 'MENUNGGU_KOORDINATOR') {
        updatedSpl.hasil = this.hitungHasilLemburSpl(updatedSpl, empOwner);
      }

      db.saveOvertimeRequest(updatedSpl);
      return updatedSpl;
    });
  }

  /**
   * Menghitung hasil lembur (jam terhitung & nominal biaya lembur) berdasarkan PP 36/2021
   */
  private static hitungHasilLemburSpl(spl: OvertimeRequest, employee: Employee) {
    const salary = db.getLatestSalary(employee.id);
    const upahPokok = salary ? salary.upahPokok : 0;
    const tunjanganTetap = salary ? salary.tunjanganTetap : 0;

    // Ambil absensi aktual & Master Jadwal (jamKerjaNormal)
    const team = employee.teamId ? db.getTeamById(employee.teamId) : undefined;
    const schedule = db.getScheduleById(team?.jadwalId || employee.tipeJadwalId);
    const normalHours = schedule && schedule.jamKerjaNormal > 0 ? schedule.jamKerjaNormal : 8;

    // Tentukan jenis hari (KERJA_BIASA / LIBUR_5_HARI / LIBUR_6_HARI)
    const existingOverride = db.getRoster(employee.id, spl.tanggal);
    const daySchedule = RosterGenerator.hitungShiftHarian(
      spl.tanggal,
      employee.tipeJadwalId,
      team,
      existingOverride,
      schedule
    );

    let jenisHari: DayType = 'KERJA_BIASA';
    const isHol = db.isHoliday(spl.tanggal, employee.lokasiId);
    const isLiburOrHoliday = daySchedule.isLibur || isHol;

    if (isLiburOrHoliday) {
      jenisHari = schedule && schedule.hariKerjaPerMinggu === 6 ? 'LIBUR_6_HARI' : 'LIBUR_5_HARI';
    }

    const attendance = db.getAttendanceByEmployeeAndDate(employee.id, spl.tanggal);
    let jamAktual = spl.totalJam;
    if (attendance && attendance.clockInAt && attendance.clockOutAt) {
      const inMs = new Date(attendance.clockInAt).getTime();
      const outMs = new Date(attendance.clockOutAt).getTime();
      const totalDurasiJam = Math.max(0, (outMs - inMs) / (1000 * 60 * 60));
      let breakHours = schedule && schedule.jamIstirahat >= 0 ? schedule.jamIstirahat : 1;
      if (existingOverride && existingOverride.source === 'OVERRIDE' && existingOverride.shift !== 'OFF') {
        const ovrSpan = RosterGenerator.resolveShiftSpanHours(daySchedule.jamMulai, daySchedule.jamSelesai);
        if (existingOverride.shift === 'NORMAL' || (ovrSpan > 0 && ovrSpan <= normalHours + 1.5)) {
          breakHours = 1;
        } else if ((existingOverride.shift === 'PAGI' || existingOverride.shift === 'MALAM') && ovrSpan >= 11.5) {
          breakHours = Math.max(2, schedule?.jamIstirahat ?? 2);
        }
      }
      const normalSpanHours = normalHours + breakHours;
      jamAktual = isLiburOrHoliday
        ? Math.round(totalDurasiJam * 10) / 10
        : Math.max(0, Math.round((totalDurasiJam - normalSpanHours) * 10) / 10);
    }

    const customRates = db.getOvertimeRates();
    return OvertimeCalculator.hitungLembur({
      upahPokok,
      tunjanganTetap,
      jamDisetujui: spl.totalJam,
      jamAktual,
      jenisHari,
      customRates,
    });
  }

  /**
   * Proses Approval Berjenjang 4 Level:
   * Level 1 (Koordinator) -> biaya lembur langsung terhitung!
   * Level 2 (Kabid)
   * Level 3 (Kabid Dukbis)
   * Level 4 (Kacab Final)
   */
  public static async prosesApproval(
    splId: string,
    keputusan: 'DISETUJUI' | 'DITOLAK',
    catatan: string,
    approver: { id: string; nama: string; role: UserRole }
  ): Promise<OvertimeRequest> {
    const spl = db.getOvertimeRequestById(splId);
    if (!spl) {
      throw new Error('Data SPL tidak ditemukan!');
    }

    if (keputusan === 'DITOLAK' && (!catatan || catatan.trim().length < 3)) {
      throw new Error('Catatan alasan penolakan wajib diisi!');
    }

    const employee = db.getEmployeeById(spl.employeeId);
    if (!employee) {
      throw new Error('Data pegawai pemilik SPL tidak ditemukan!');
    }

    return await db.withTransaction(async () => {
      const now = new Date().toISOString();

      if (keputusan === 'DITOLAK') {
        const rejectLevel: 1 | 2 | 3 | 4 =
          approver.role === 'KOORDINATOR'
            ? 1
            : approver.role === 'KABID' || approver.role === 'KAUP'
            ? 2
            : approver.role === 'KABID_DUKBIS'
            ? 3
            : approver.role === 'KACAB'
            ? 4
            : spl.status === 'MENUNGGU_KOORDINATOR'
            ? 1
            : spl.status === 'MENUNGGU_KABID'
            ? 2
            : spl.status === 'MENUNGGU_KABID_DUKBIS'
            ? 3
            : 4;

        const rejectRes = await ApiClient.rejectOvertime({
          splId: spl.id,
          approverId: approver.id,
          approverNama: approver.nama,
          approverRole: approver.role,
          alasanPenolakan: catatan,
        });

        spl.status = 'DITOLAK';
        spl.alasanPenolakan = catatan;
        spl.hasil = undefined; // Biaya lembur tidak dihitung jika ditolak
        spl.approvals = rejectRes?.overtimeRequest?.approvals || [
          ...spl.approvals,
          {
            level: rejectLevel,
            approverId: approver.id,
            approverNama: approver.nama,
            keputusan: 'DITOLAK',
            catatan,
            waktu: now,
          },
        ];
        spl.updatedAt = now;
        db.saveOvertimeRequest(spl);

        db.addAuditLog({
          id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          waktu: now,
          userId: approver.id,
          userNama: approver.nama,
          userRole: approver.role,
          aksi: 'REJECT_SPL',
          objek: 'overtimeRequests',
          objekId: spl.id,
          alasan: catatan,
        });

        return spl;
      }

      // Keputusan DISETUJUI berjenjang (dinamis mengikuti struktur Cabang / UP)
      if (spl.status === 'MENUNGGU_KOORDINATOR') {
        if (approver.role !== 'KOORDINATOR' && approver.role !== 'HC') {
          throw new Error('Hanya Koordinator atau HC yang berhak menyetujui level 1!');
        }
        spl.status = HierarchyService.resolveNextSplStatus('MENUNGGU_KOORDINATOR', employee);
        spl.approvals.push({
          level: 1,
          approverId: approver.id,
          approverNama: approver.nama,
          keputusan: 'DISETUJUI',
          catatan: catatan || 'Disetujui oleh Koordinator',
          waktu: now,
        });
        spl.hasil = this.hitungHasilLemburSpl(spl, employee);
      } else if (spl.status === 'MENUNGGU_KABID') {
        if (approver.role !== 'KABID' && approver.role !== 'KAUP' && approver.role !== 'HC') {
          throw new Error('Hanya Kabid / Kepala UP atau HC yang berhak menyetujui level 2!');
        }
        spl.status = HierarchyService.resolveNextSplStatus('MENUNGGU_KABID', employee);
        spl.approvals.push({
          level: 2,
          approverId: approver.id,
          approverNama: approver.nama,
          keputusan: 'DISETUJUI',
          catatan: catatan || (approver.role === 'KAUP' ? 'Disetujui oleh Kepala UP' : 'Disetujui oleh Kepala Bidang'),
          waktu: now,
        });
        if (!spl.hasil) {
          spl.hasil = this.hitungHasilLemburSpl(spl, employee);
        }
      } else if (spl.status === 'MENUNGGU_KABID_DUKBIS') {
        if (approver.role !== 'KABID_DUKBIS' && approver.role !== 'HC') {
          throw new Error('Hanya Kabid Dukbis atau HC yang berhak menyetujui level 3!');
        }
        spl.status = HierarchyService.resolveNextSplStatus('MENUNGGU_KABID_DUKBIS', employee);
        spl.approvals.push({
          level: 3,
          approverId: approver.id,
          approverNama: approver.nama,
          keputusan: 'DISETUJUI',
          catatan: catatan || 'Disetujui oleh Kabid Dukbis',
          waktu: now,
        });
        if (!spl.hasil) {
          spl.hasil = this.hitungHasilLemburSpl(spl, employee);
        }
      } else if (spl.status === 'MENUNGGU_KACAB') {
        if (approver.role !== 'KACAB' && approver.role !== 'HC') {
          throw new Error('Hanya Kepala Cabang (KACAB) atau HC yang berhak memberikan approval final level 4!');
        }
        spl.status = 'DISETUJUI';
        spl.approvals.push({
          level: 4,
          approverId: approver.id,
          approverNama: approver.nama,
          keputusan: 'DISETUJUI',
          catatan: catatan || 'Disetujui Final oleh Kepala Cabang',
          waktu: now,
        });
        if (!spl.hasil) {
          spl.hasil = this.hitungHasilLemburSpl(spl, employee);
        }
      }

      const approveRes = await ApiClient.approveOvertime({
        splId: spl.id,
        approverId: approver.id,
        approverNama: approver.nama,
        approverRole: approver.role,
        catatan,
      });

      if (approveRes?.overtimeRequest?.status) {
        spl.status = approveRes.overtimeRequest.status;
      }
      if (approveRes?.overtimeRequest?.hasil) {
        spl.hasil = approveRes.overtimeRequest.hasil;
      }
      spl.updatedAt = now;
      db.saveOvertimeRequest(spl);

      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: now,
        userId: approver.id,
        userNama: approver.nama,
        userRole: approver.role,
        aksi: `APPROVE_SPL_LEVEL_${spl.approvals.length}`,
        objek: 'overtimeRequests',
        objekId: spl.id,
        nilaiBaru: {
          status: spl.status,
          nominal: spl.hasil?.nominal,
        },
      });

      return spl;
    });
  }

  /**
   * Batch Approval untuk SPL Otomatis Shift (checklist batch approve oleh Koordinator)
   */
  public static async batchApproveShiftOtomatis(
    splIds: string[],
    approver: { id: string; nama: string; role: UserRole }
  ): Promise<number> {
    if (approver.role !== 'KOORDINATOR' && approver.role !== 'HC') {
      throw new Error('Hanya Koordinator atau HC yang berhak melakukan batch approve!');
    }

    let count = 0;
    for (const id of splIds) {
      const spl = db.getOvertimeRequestById(id);
      if (spl && spl.tipe === 'OTOMATIS_SHIFT' && spl.status === 'MENUNGGU_KOORDINATOR') {
        await this.prosesApproval(id, 'DISETUJUI', 'Batch approve lembur otomatis shift', approver);
        count++;
      }
    }
    return count;
  }
}
