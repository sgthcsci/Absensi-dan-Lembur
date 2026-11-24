/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Attendance,
  AuditLog,
  Employee,
  Holiday,
  Location,
  OvertimeRate,
  OvertimeRequest,
  Roster,
  Salary,
  Schedule,
  Team,
  UserRole,
} from '../types';
import { DEFAULT_OVERTIME_RATES } from './OvertimeCalculator';
import { ApiClient } from './apiClient';
import { RosterGenerator } from './RosterGenerator';
import bcrypt from 'bcryptjs';

const DEFAULT_PASSWORD_HASH = bcrypt.hashSync('password123', 8);

function isLegacyPlaceholderHash(hash?: string): boolean {
  if (!hash) return true;
  if (
    hash === '$2a$10$wT2Hl9...demo' ||
    hash === '$2a$10$abcdefghijklmnopqrstuv' ||
    hash === '$2a$10$hashedDefaultPwd' ||
    hash.length < 50
  ) {
    return true;
  }
  return false;
}

/**
 * In-memory Reactive MongoDB/Mongoose Data Store
 * Supports transaction emulation (session.withTransaction), indexes, and reactive subscribers.
 */
class DatabaseStore {
  private locations: Map<string, Location> = new Map();
  private employees: Map<string, Employee> = new Map();
  private salaries: Map<string, Salary> = new Map();
  private schedules: Map<string, Schedule> = new Map();
  private teams: Map<string, Team> = new Map();
  private rosters: Map<string, Roster> = new Map();
  private holidays: Map<string, Holiday> = new Map();
  private overtimeRates: Map<string, OvertimeRate> = new Map();
  private attendances: Map<string, Attendance> = new Map();
  private overtimeRequests: Map<string, OvertimeRequest> = new Map();
  private auditLogs: Map<string, AuditLog> = new Map();

  private listeners: Set<() => void> = new Set();
  private storageKey = 'absensi_enterprise_db_v2';

  constructor() {
    for (const rate of DEFAULT_OVERTIME_RATES) {
      this.overtimeRates.set(rate.id, rate);
    }
    this.loadFromStorage();
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const dataStr = localStorage.getItem(this.storageKey);
      if (!dataStr) return;
      const data = JSON.parse(dataStr);

      const isObjectId = (id: string) => /^[0-9a-fA-F]{24}$/.test(id);

      if (data.locations) {
        this.locations = new Map(
          Object.entries<Location>(data.locations).filter(([k]) => isObjectId(k))
        );
      }
      if (data.employees) {
        this.employees = new Map(
          Object.entries<Employee>(data.employees).filter(
            ([k, emp]) => isObjectId(k) && !/^90\d{3}$/.test(String(emp?.npp || ''))
          )
        );
        for (const [, emp] of this.employees.entries()) {
          if (isLegacyPlaceholderHash(emp.passwordHash)) {
            emp.passwordHash = DEFAULT_PASSWORD_HASH;
          }
          if (!emp.statusKerja) {
            emp.statusKerja = emp.aktif ? 'AKTIF' : 'NON_AKTIF';
          }
        }
      }
      if (data.salaries) {
        this.salaries = new Map(
          Object.entries<Salary>(data.salaries).filter(([k]) => isObjectId(k))
        );
      }
      if (data.schedules) this.schedules = new Map(Object.entries(data.schedules));
      if (data.teams) {
        this.teams = new Map(
          Object.entries<Team>(data.teams).filter(([k]) => isObjectId(k))
        );
      }
      if (data.rosters) {
        this.rosters = new Map(
          Object.entries<Roster>(data.rosters).filter(([k]) => isObjectId(k))
        );
      }
      if (data.holidays) this.holidays = new Map(Object.entries(data.holidays));
      if (data.overtimeRates && Object.keys(data.overtimeRates).length > 0) {
        this.overtimeRates = new Map(Object.entries(data.overtimeRates));
      }
      if (data.attendances) {
        this.attendances = new Map(
          Object.entries<Attendance>(data.attendances).filter(([k]) => isObjectId(k))
        );
      }
      if (data.overtimeRequests) {
        this.overtimeRequests = new Map(
          Object.entries<OvertimeRequest>(data.overtimeRequests).filter(([k]) => isObjectId(k))
        );
      }
      if (data.auditLogs) {
        this.auditLogs = new Map(
          Object.entries<AuditLog>(data.auditLogs).filter(([k]) => isObjectId(k))
        );
      }
    } catch (err) {
      console.warn('Gagal memuat persistent storage:', err);
    }
  }

  private saveToStorage() {
    if (typeof window === 'undefined') return;
    try {
      const payload = {
        locations: Object.fromEntries(this.locations),
        employees: Object.fromEntries(this.employees),
        salaries: Object.fromEntries(this.salaries),
        schedules: Object.fromEntries(this.schedules),
        teams: Object.fromEntries(this.teams),
        rosters: Object.fromEntries(this.rosters),
        holidays: Object.fromEntries(this.holidays),
        overtimeRates: Object.fromEntries(this.overtimeRates),
        attendances: Object.fromEntries(this.attendances),
        overtimeRequests: Object.fromEntries(this.overtimeRequests),
        auditLogs: Object.fromEntries(this.auditLogs),
      };
      localStorage.setItem(this.storageKey, JSON.stringify(payload));
    } catch (err) {
      console.warn('Gagal menyimpan persistent storage:', err);
    }
  }

  public async syncWithAtlas(): Promise<boolean> {
    try {
      const data = await ApiClient.bootstrap();
      if (!data) return false;

      // Authoritative replacement from MongoDB Atlas (purges any stale/deleted local or seed records)
      if (Array.isArray(data.locations)) {
        const nextLocations = new Map<string, Location>();
        data.locations.forEach((loc: any) => {
          const id = loc._id || loc.id;
          nextLocations.set(id, { ...loc, id });
        });
        this.locations = nextLocations;
      }

      if (Array.isArray(data.employees)) {
        const prevEmployees = this.employees;
        const nextEmployees = new Map<string, Employee>();
        data.employees.forEach((emp: any) => {
          const id = emp._id || emp.id;
          let preservedHash = emp.passwordHash;
          if (!preservedHash) {
            const prevById = prevEmployees.get(id);
            if (prevById?.passwordHash && !isLegacyPlaceholderHash(prevById.passwordHash)) {
              preservedHash = prevById.passwordHash;
            } else {
              for (const existingEmp of prevEmployees.values()) {
                if (existingEmp.npp === emp.npp && existingEmp.passwordHash && !isLegacyPlaceholderHash(existingEmp.passwordHash)) {
                  preservedHash = existingEmp.passwordHash;
                  break;
                }
              }
            }
          }
          nextEmployees.set(id, {
            ...emp,
            id,
            statusKerja: emp.statusKerja || (emp.aktif ? 'AKTIF' : 'NON_AKTIF'),
            passwordHash: preservedHash || DEFAULT_PASSWORD_HASH,
          });
        });
        this.employees = nextEmployees;
      }

      if (Array.isArray(data.salaries)) {
        const nextSalaries = new Map<string, Salary>();
        data.salaries.forEach((sal: any) => {
          const id = sal._id || sal.id;
          nextSalaries.set(id, { ...sal, id });
        });
        this.salaries = nextSalaries;
      }

      if (Array.isArray(data.schedules)) {
        const nextSchedules = new Map<string, Schedule>();
        data.schedules.forEach((sch: any) => {
          const key = sch.kode || sch._id || sch.id;
          nextSchedules.set(key, {
            ...sch,
            id: key,
            _id: sch._id,
            aktif: sch.aktif !== false,
          });
        });
        this.schedules = nextSchedules;
      }

      if (Array.isArray(data.teams)) {
        const nextTeams = new Map<string, Team>();
        data.teams.forEach((tm: any) => {
          const id = tm._id || tm.id;
          nextTeams.set(id, { ...tm, id, aktif: tm.aktif !== false });
        });
        this.teams = nextTeams;
      }

      if (Array.isArray(data.overtimeRates) && data.overtimeRates.length > 0) {
        const nextRates = new Map<string, OvertimeRate>();
        data.overtimeRates.forEach((r: any) => {
          const id = r._id || r.id;
          nextRates.set(id, { ...r, id });
        });
        this.overtimeRates = nextRates;
      }

      if (Array.isArray(data.attendances)) {
        const nextAttendances = new Map<string, Attendance>();
        data.attendances.forEach((att: any) => {
          const id = att._id || att.id;
          nextAttendances.set(id, { ...att, id });
        });
        this.attendances = nextAttendances;
      }

      if (Array.isArray(data.overtimeRequests)) {
        const nextSpls = new Map<string, OvertimeRequest>();
        data.overtimeRequests.forEach((spl: any) => {
          const id = spl._id || spl.id;
          nextSpls.set(id, { ...spl, id });
        });
        this.overtimeRequests = nextSpls;
      }

      if (Array.isArray(data.rosters)) {
        const nextRosters = new Map<string, Roster>();
        data.rosters.forEach((ros: any) => {
          const id = ros._id || ros.id;
          nextRosters.set(id, { ...ros, id });
        });
        this.rosters = nextRosters;
      }

      if (Array.isArray(data.holidays)) {
        const nextHolidays = new Map<string, Holiday>();
        data.holidays.forEach((h: any) => {
          const id = h._id || h.id;
          nextHolidays.set(id, { ...h, id });
        });
        this.holidays = nextHolidays;
      }

      if (Array.isArray(data.auditLogs)) {
        const nextLogs = new Map<string, AuditLog>();
        data.auditLogs.forEach((log: any) => {
          const id = log._id || log.id;
          nextLogs.set(id, { ...log, id });
        });
        this.auditLogs = nextLogs;
      }

      this.saveToStorage();
      for (const listener of this.listeners) {
        try { listener(); } catch (_) {}
      }
      return true;
    } catch (err) {
      console.warn('[DB] Sync dari Atlas belum tersedia atau offline, menggunakan cache lokal:', err);
      return false;
    }
  }

  public async syncFromAtlas(date?: string): Promise<boolean> {
    const success = await this.syncWithAtlas();
    if (date) {
      try {
        const mon = await ApiClient.getAttendanceMonitoring(date);
        if (mon && Array.isArray(mon.attendances)) {
          mon.attendances.forEach((att: any) => {
            const id = att._id || att.id;
            this.attendances.set(id, { ...att, id });
          });
          this.notify();
        }
      } catch (err) {
        console.warn('[DB] Gagal memuat attendance per tanggal dari Atlas:', err);
      }
    }
    return success;
  }

  public clearSensitiveCache(): void {
    this.salaries = new Map();
    this.auditLogs = new Map();
    this.saveToStorage();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.saveToStorage();
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (err) {
        console.error('Database listener error:', err);
      }
    }
  }

  /**
   * Simulasi Transaksi Mongoose: session.withTransaction
   * Menjamin atomicity: jika callback error, semua perubahan di-rollback ke snapshot sebelumnya.
   */
  public async withTransaction<T>(callback: () => Promise<T>): Promise<T> {
    const snapshot = {
      locations: new Map(this.locations),
      employees: new Map(this.employees),
      salaries: new Map(this.salaries),
      schedules: new Map(this.schedules),
      teams: new Map(this.teams),
      rosters: new Map(this.rosters),
      holidays: new Map(this.holidays),
      overtimeRates: new Map(this.overtimeRates),
      attendances: new Map(this.attendances),
      overtimeRequests: new Map(this.overtimeRequests),
      auditLogs: new Map(this.auditLogs),
    };

    try {
      const result = await callback();
      this.notify();
      return result;
    } catch (error) {
      // Rollback
      this.locations = snapshot.locations;
      this.employees = snapshot.employees;
      this.salaries = snapshot.salaries;
      this.schedules = snapshot.schedules;
      this.teams = snapshot.teams;
      this.rosters = snapshot.rosters;
      this.holidays = snapshot.holidays;
      this.overtimeRates = snapshot.overtimeRates;
      this.attendances = snapshot.attendances;
      this.overtimeRequests = snapshot.overtimeRequests;
      this.auditLogs = snapshot.auditLogs;
      throw error;
    }
  }

  // --- LOCATIONS ---
  public getLocations(): Location[] {
    return Array.from(this.locations.values());
  }

  public getLocationById(id: string): Location | undefined {
    return this.locations.get(id);
  }

  public saveLocation(location: Location, previousId?: string): Location {
    if (previousId && previousId !== location.id) {
      this.locations.delete(previousId);
    }
    this.locations.set(location.id, location);
    this.notify();
    return location;
  }

  public deleteLocation(id: string): { success: boolean; message?: string } {
    const deleted = this.locations.delete(id);
    if (deleted) this.notify();
    return { success: true };
  }

  // --- EMPLOYEES ---
  public getEmployees(): Employee[] {
    return Array.from(this.employees.values());
  }

  public getEmployeeById(id: string): Employee | undefined {
    return this.employees.get(id);
  }

  public getEmployeeByNpp(npp: string): Employee | undefined {
    return Array.from(this.employees.values()).find((e) => e.npp === npp);
  }

  public validateNppUnique(npp: string, excludeId?: string): boolean {
    const trimmed = npp.trim();
    if (!trimmed) return false;
    for (const emp of this.employees.values()) {
      if (emp.npp === trimmed && emp.id !== excludeId) {
        return false;
      }
    }
    return true;
  }

  public getDuplicateNpps(): Set<string> {
    const counts = new Map<string, number>();
    for (const emp of this.employees.values()) {
      if (emp.npp) {
        const val = emp.npp.trim();
        counts.set(val, (counts.get(val) || 0) + 1);
      }
    }
    const duplicates = new Set<string>();
    for (const [npp, count] of counts.entries()) {
      if (count > 1) duplicates.add(npp);
    }
    return duplicates;
  }

  public saveEmployee(employee: Employee, actor?: { id: string; nama: string; role: UserRole }): Employee {
    const prev = this.employees.get(employee.id);
    const assignedTeam = employee.teamId ? this.getTeamById(employee.teamId) : undefined;
    const alignedEmployee: Employee =
      assignedTeam && assignedTeam.jadwalId
        ? { ...employee, tipeJadwalId: assignedTeam.jadwalId }
        : employee;

    const scheduleOrTeamChanged =
      prev && (prev.tipeJadwalId !== alignedEmployee.tipeJadwalId || prev.teamId !== alignedEmployee.teamId);

    this.employees.set(alignedEmployee.id, alignedEmployee);

    // Jika jadwal atau tim berubah, otomatis buat ulang roster ke depan (tanpa mengubah data masa lalu)
    if (scheduleOrTeamChanged) {
      this.regenerateFutureRosters(alignedEmployee.id);
      if (actor) {
        this.addAuditLog({
          id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          waktu: new Date().toISOString(),
          userId: actor.id,
          userNama: actor.nama,
          userRole: actor.role,
          aksi: 'UPDATE_EMPLOYEE_SCHEDULE_TEAM',
          objek: 'employees',
          objekId: employee.id,
          nilaiLama: { tipeJadwalId: prev.tipeJadwalId, teamId: prev.teamId },
          nilaiBaru: { tipeJadwalId: alignedEmployee.tipeJadwalId, teamId: alignedEmployee.teamId },
          alasan: `Perubahan jadwal/tim untuk pegawai ${alignedEmployee.nama}. Roster masa depan otomatis diperbarui.`,
        });
      }
    }

    this.notify();
    return alignedEmployee;
  }

  public upsertSyncedEmployee(empData: any): Employee {
    const id = empData._id || empData.id;
    let preservedHash = empData.passwordHash;
    for (const [existingId, existingEmp] of this.employees.entries()) {
      if (existingEmp.npp === empData.npp || existingId === id) {
        if (!preservedHash && existingEmp.passwordHash && !isLegacyPlaceholderHash(existingEmp.passwordHash)) {
          preservedHash = existingEmp.passwordHash;
        }
        if (existingId !== id) {
          this.employees.delete(existingId);
        }
      }
    }
    const merged: Employee = {
      ...empData,
      id,
      passwordHash: preservedHash || DEFAULT_PASSWORD_HASH,
    };
    this.employees.set(id, merged);
    this.notify();
    return merged;
  }

  public updateEmployeePassword(
    employeeId: string,
    newPasswordHash: string,
    mustChangePassword: boolean
  ): Employee | undefined {
    const emp = this.employees.get(employeeId);
    if (!emp) return undefined;
    const updated: Employee = {
      ...emp,
      passwordHash: newPasswordHash,
      mustChangePassword,
    };
    this.employees.set(employeeId, updated);
    this.notify();
    return updated;
  }

  public deleteEmployee(
    employeeId: string,
    actor?: { id: string; nama: string; role: UserRole }
  ): { success: boolean; deleted?: Employee } {
    const existing = this.employees.get(employeeId);
    if (!existing) {
      return { success: false };
    }

    this.employees.delete(employeeId);

    // Bersihkan jadwal roster AUTO untuk pegawai yang dihapus
    for (const [rosId, ros] of this.rosters.entries()) {
      if (ros.employeeId === employeeId && ros.source === 'AUTO') {
        this.rosters.delete(rosId);
      }
    }

    if (actor) {
      this.addAuditLog({
        id: `audit-delemp-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        waktu: new Date().toISOString(),
        userId: actor.id,
        userNama: actor.nama,
        userRole: actor.role,
        aksi: 'DELETE_EMPLOYEE',
        objek: 'employees',
        objekId: employeeId,
        nilaiLama: {
          npp: existing.npp,
          nama: existing.nama,
          jabatan: existing.jabatan,
          lokasiId: existing.lokasiId,
          kategori: existing.kategori,
          statusKerja: existing.statusKerja || (existing.aktif ? 'AKTIF' : 'NON_AKTIF'),
        },
        alasan: `Pegawai ${existing.nama} (${existing.npp}) dihapus permanen oleh ${actor.nama}`,
      });
    }

    this.notify();
    return { success: true, deleted: existing };
  }

  /**
   * Membuat ulang roster ke depan (mulai besok s/d 60 hari ke depan)
   * TIDAK menyentuh atau mengubah data roster & presensi yang sudah lewat
   */
  public regenerateFutureRosters(employeeId: string, daysAhead: number = 60): void {
    const emp = this.employees.get(employeeId);
    if (!emp) return;

    const team = emp.teamId ? this.getTeamById(emp.teamId) : undefined;
    const schedule = this.getScheduleById(team?.jadwalId || emp.tipeJadwalId);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);

    const endDate = new Date(tomorrow);
    endDate.setDate(endDate.getDate() + daysAhead);

    const startStr = RosterGenerator.formatDate(tomorrow);
    const endStr = RosterGenerator.formatDate(endDate);

    // Hapus hanya roster AUTO ke depan, pertahankan OVERRIDE manual
    for (const [id, r] of this.rosters.entries()) {
      if (r.employeeId === employeeId && r.tanggal >= startStr && r.source === 'AUTO') {
        this.rosters.delete(id);
      }
    }

    // Buat ulang roster ke depan
    const overrides = Array.from(this.rosters.values()).filter(
      (r) => r.employeeId === employeeId && r.source === 'OVERRIDE'
    );
    const newRosters = RosterGenerator.generateRosterRange(
      employeeId,
      emp.tipeJadwalId,
      startStr,
      endStr,
      team,
      overrides,
      schedule
    );

    for (const r of newRosters) {
      this.rosters.set(r.id, r);
    }
  }

  // --- SALARIES (Strict HC Only) ---
  public getLatestSalary(employeeId: string): Salary | undefined {
    const employeeSalaries = Array.from(this.salaries.values())
      .filter((s) => s.employeeId === employeeId)
      .sort((a, b) => {
        const diff = new Date(b.berlakuMulai).getTime() - new Date(a.berlakuMulai).getTime();
        if (diff !== 0) return diff;
        const cA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const cB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return cB - cA;
      });
    return employeeSalaries[0];
  }

  public getCurrentSalary(employeeId: string): Salary | undefined {
    return this.getLatestSalary(employeeId);
  }

  public getSalaryHistory(employeeId: string): Salary[] {
    return Array.from(this.salaries.values())
      .filter((s) => s.employeeId === employeeId)
      .sort((a, b) => new Date(b.berlakuMulai).getTime() - new Date(a.berlakuMulai).getTime());
  }

  public getAllSalariesForHC(): Salary[] {
    return Array.from(this.salaries.values());
  }

  public updateEmployeeSalary(
    employeeId: string,
    upahPokok: number,
    tunjanganTetap: number,
    actor: { id: string; nama: string; role: UserRole },
    berlakuMulai?: string,
    serverSalaryId?: string
  ): Salary {
    if (actor.role !== 'HC') {
      throw new Error('Akses ditolak: Hanya HC yang berhak mengubah atau menetapkan data gaji!');
    }
    const emp = this.employees.get(employeeId);
    if (!emp) throw new Error('Pegawai tidak ditemukan!');

    const prevSalary = this.getLatestSalary(employeeId);
    const effectiveDate = berlakuMulai || RosterGenerator.formatDate(new Date());

    const newSalary: Salary = {
      id: serverSalaryId || `sal-${employeeId}-${Date.now()}`,
      employeeId,
      upahPokok,
      tunjanganTetap,
      berlakuMulai: effectiveDate,
      diubahOleh: actor.id,
      createdAt: new Date().toISOString(),
    };

    this.salaries.set(newSalary.id, newSalary);

    this.addAuditLog({
      id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      waktu: new Date().toISOString(),
      userId: actor.id,
      userNama: actor.nama,
      userRole: actor.role,
      aksi: 'UPDATE_SALARY',
      objek: 'salaries',
      objekId: newSalary.id,
      nilaiLama: prevSalary ? { upahPokok: prevSalary.upahPokok, tunjanganTetap: prevSalary.tunjanganTetap } : null,
      nilaiBaru: { upahPokok, tunjanganTetap, berlakuMulai: effectiveDate },
      alasan: `Penetapan riwayat gaji pegawai ${emp.nama} (${emp.npp}) oleh ${actor.nama}`,
    });

    this.notify();
    return newSalary;
  }

  public addSalaryRecord(salary: Salary, actor: { id: string; nama: string; role: UserRole }): Salary {
    return this.updateEmployeeSalary(
      salary.employeeId,
      salary.upahPokok,
      salary.tunjanganTetap,
      actor,
      salary.berlakuMulai
    );
  }

  /**
   * Import Bulk Pegawai dari Excel
   */
  public bulkImportEmployees(
    items: Array<{
      id?: string;
      npp: string;
      nama: string;
      email: string;
      kategori: 'PT' | 'PTT_REGULER' | 'PTT_PROJECT';
      lokasiId: string;
      klien?: string;
      jabatan: string;
      golongan: string;
      berhakLembur: boolean;
      tipeJadwalId: string;
      teamId?: string;
      upahPokok?: number;
      tunjanganTetap?: number;
      mustChangePassword?: boolean;
    }>,
    actor: { id: string; nama: string; role: UserRole }
  ): { importedCount: number; errors: string[] } {
    if (actor.role !== 'HC' && actor.role !== 'IT') {
      throw new Error('Akses ditolak: Hanya HC atau Fungsi IT yang berhak mengimpor data pegawai!');
    }

    let count = 0;
    const errors: string[] = [];

    for (const item of items) {
      try {
        const trimmedNpp = String(item.npp || '').trim();
        const existing = this.getEmployeeByNpp(trimmedNpp);
        const empId = item.id || (existing ? existing.id : `emp-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`);

        if (existing && existing.id !== empId) {
          this.employees.delete(existing.id);
        }

        const employee: Employee = {
          id: empId,
          npp: trimmedNpp,
          nama: item.nama,
          email: item.email || `${trimmedNpp.toLowerCase()}@perusahaan.co.id`,
          passwordHash: existing && !isLegacyPlaceholderHash(existing.passwordHash)
            ? existing.passwordHash
            : DEFAULT_PASSWORD_HASH,
          kategori: item.kategori,
          lokasiId: item.lokasiId,
          klien: item.klien || existing?.klien,
          jabatan: item.jabatan,
          golongan: item.golongan,
          berhakLembur: item.berhakLembur,
          tipeJadwalId: item.tipeJadwalId,
          teamId: item.teamId,
          roles: existing ? existing.roles : ['PEGAWAI'],
          aktif: true,
          mustChangePassword: item.mustChangePassword !== undefined
            ? item.mustChangePassword
            : (existing ? existing.mustChangePassword : true),
        };

        this.employees.set(employee.id, employee);

        // Tambah riwayat gaji melekat hanya jika diimpor oleh HC dan nominal berubah
        if (actor.role === 'HC' && item.upahPokok !== undefined && item.upahPokok >= 0) {
          const prevSal = this.getLatestSalary(empId);
          const nextTunj = item.tunjanganTetap ?? prevSal?.tunjanganTetap ?? 0;
          if (!prevSal || prevSal.upahPokok !== item.upahPokok || prevSal.tunjanganTetap !== nextTunj) {
            const salId = `sal-${empId}-${Date.now()}`;
            this.salaries.set(salId, {
              id: salId,
              employeeId: empId,
              upahPokok: item.upahPokok,
              tunjanganTetap: nextTunj,
              berlakuMulai: RosterGenerator.formatDate(new Date()),
              diubahOleh: actor.id,
              createdAt: new Date().toISOString(),
            });
          }
        }

        // Buat roster ke depan
        this.regenerateFutureRosters(empId);
        count++;
      } catch (err: any) {
        errors.push(`Gagal mengimpor NPP ${item.npp}: ${err.message}`);
      }
    }

    this.addAuditLog({
      id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      waktu: new Date().toISOString(),
      userId: actor.id,
      userNama: actor.nama,
      userRole: actor.role,
      aksi: 'IMPORT_EMPLOYEES_EXCEL',
      objek: 'employees',
      objekId: 'BULK',
      nilaiBaru: { totalBerhasil: count, totalGagal: errors.length },
      alasan: `Import massal Excel sebanyak ${count} pegawai oleh ${actor.role} ${actor.nama}`,
    });

    this.notify();
    return { importedCount: count, errors };
  }

  // --- SCHEDULES & TEAMS ---
  public getSchedules(): Schedule[] {
    return Array.from(this.schedules.values());
  }

  public getScheduleById(id: string): Schedule | undefined {
    const direct = this.schedules.get(id);
    if (direct) return direct;
    return Array.from(this.schedules.values()).find(
      (s: any) => s.kode === id || s._id === id
    );
  }

  public saveSchedule(
    schedule: Schedule,
    actor?: { id: string; nama: string; role: UserRole },
    previousId?: string
  ): Schedule {
    const key = schedule.kode || schedule.id;
    if (previousId && previousId !== key) {
      this.schedules.delete(previousId);
    }
    const isNew = !this.schedules.has(key);
    this.schedules.set(key, { ...schedule, id: key, aktif: schedule.aktif !== false });

    if (actor) {
      this.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: actor.id,
        userNama: actor.nama,
        userRole: actor.role,
        aksi: isNew ? 'CREATE_SCHEDULE' : 'UPDATE_SCHEDULE',
        objek: 'schedules',
        objekId: schedule.id,
        nilaiBaru: schedule,
        alasan: `${isNew ? 'Tambah' : 'Ubah'} master jadwal ${schedule.nama} (${schedule.jamMulai}-${schedule.jamSelesai})`,
      });
    }

    this.notify();
    return schedule;
  }

  public deleteSchedule(scheduleId: string, actor?: { id: string; nama: string; role: UserRole }): boolean {
    let targetKey: string | undefined;
    let sch = this.schedules.get(scheduleId);
    if (sch) {
      targetKey = scheduleId;
    } else {
      for (const [k, v] of this.schedules.entries()) {
        if (v.kode === scheduleId || (v as any)._id === scheduleId) {
          targetKey = k;
          sch = v;
          break;
        }
      }
    }
    if (!sch || !targetKey) return false;

    this.schedules.delete(targetKey);

    if (actor) {
      this.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: actor.id,
        userNama: actor.nama,
        userRole: actor.role,
        aksi: 'DELETE_SCHEDULE',
        objek: 'schedules',
        objekId: scheduleId,
        alasan: `Menghapus master jadwal ${sch.nama}`,
      });
    }

    this.notify();
    return true;
  }

  public getTeams(): Team[] {
    return Array.from(this.teams.values());
  }

  public getTeamById(id: string): Team | undefined {
    return this.teams.get(id);
  }

  public getTeamsByLocation(lokasiId: string): Team[] {
    return Array.from(this.teams.values()).filter((t) => t.lokasiId === lokasiId);
  }

  public saveTeam(team: Team, actor?: { id: string; nama: string; role: UserRole }): Team {
    const isNew = !this.teams.has(team.id);
    this.teams.set(team.id, { ...team, aktif: team.aktif !== false });

    if (actor) {
      this.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: actor.id,
        userNama: actor.nama,
        userRole: actor.role,
        aksi: isNew ? 'CREATE_TEAM' : 'UPDATE_TEAM',
        objek: 'teams',
        objekId: team.id,
        nilaiBaru: team,
        alasan: `${isNew ? 'Tambah' : 'Ubah'} tim ${team.nama}`,
      });
    }

    this.notify();
    return team;
  }

  public deleteTeam(teamId: string): boolean {
    const deleted = this.teams.delete(teamId);
    if (deleted) this.notify();
    return deleted;
  }

  // --- ROSTERS ---
  public getRosters(): Roster[] {
    return Array.from(this.rosters.values());
  }

  public getRoster(employeeId: string, tanggal: string): Roster | undefined {
    return Array.from(this.rosters.values()).find(
      (r) => r.employeeId === employeeId && r.tanggal === tanggal
    );
  }

  public saveRoster(roster: Roster): Roster {
    for (const [existingId, existingRos] of this.rosters.entries()) {
      if (
        existingId !== roster.id &&
        existingRos.employeeId === roster.employeeId &&
        existingRos.tanggal === roster.tanggal
      ) {
        this.rosters.delete(existingId);
      }
    }
    this.rosters.set(roster.id, roster);
    this.notify();
    return roster;
  }

  public deleteRoster(employeeId: string, tanggal: string): boolean {
    let removed = false;
    for (const [existingId, existingRos] of this.rosters.entries()) {
      if (existingRos.employeeId === employeeId && existingRos.tanggal === tanggal) {
        this.rosters.delete(existingId);
        removed = true;
      }
    }
    if (removed) this.notify();
    return removed;
  }

  // --- HOLIDAYS ---
  public getHolidays(): Holiday[] {
    return Array.from(this.holidays.values());
  }

  public isHoliday(tanggal: string, lokasiId?: string): boolean {
    return Array.from(this.holidays.values()).some((h) => {
      if (h.tanggal !== tanggal) return false;
      if (!h.lokasiId) return true; // berlaku nasional
      return h.lokasiId === lokasiId;
    });
  }

  public saveHoliday(holiday: Holiday): Holiday {
    this.holidays.set(holiday.id, holiday);
    this.notify();
    return holiday;
  }

  public deleteHoliday(id: string): boolean {
    const removed = this.holidays.delete(id);
    if (removed) this.notify();
    return removed;
  }

  // --- OVERTIME RATES ---
  public getOvertimeRates(): OvertimeRate[] {
    return Array.from(this.overtimeRates.values());
  }

  public saveOvertimeRate(rate: OvertimeRate): OvertimeRate {
    this.overtimeRates.set(rate.id, rate);
    this.notify();
    return rate;
  }

  // --- ATTENDANCES ---
  public getAttendances(): Attendance[] {
    return Array.from(this.attendances.values());
  }

  public getAttendanceByEmployeeAndDate(employeeId: string, tanggalShift: string): Attendance | undefined {
    return Array.from(this.attendances.values()).find(
      (a) => a.employeeId === employeeId && a.tanggalShift === tanggalShift
    );
  }

  public saveAttendance(attendance: Attendance): Attendance {
    for (const [existingId, existingAtt] of this.attendances.entries()) {
      if (
        existingId !== attendance.id &&
        existingAtt.employeeId === attendance.employeeId &&
        existingAtt.tanggalShift === attendance.tanggalShift
      ) {
        this.attendances.delete(existingId);
      }
    }
    this.attendances.set(attendance.id, attendance);
    this.notify();
    return attendance;
  }

  // --- OVERTIME REQUESTS (SPL) ---
  public getOvertimeRequests(): OvertimeRequest[] {
    return Array.from(this.overtimeRequests.values());
  }

  public getOvertimeRequestById(id: string): OvertimeRequest | undefined {
    return this.overtimeRequests.get(id);
  }

  public saveOvertimeRequest(request: OvertimeRequest): OvertimeRequest {
    this.overtimeRequests.set(request.id, request);
    this.notify();
    return request;
  }

  public deleteOvertimeRequest(id: string): void {
    if (this.overtimeRequests.has(id)) {
      this.overtimeRequests.delete(id);
      this.notify();
    }
  }

  // --- AUDIT LOGS ---
  public getAuditLogs(): AuditLog[] {
    return Array.from(this.auditLogs.values()).sort(
      (a, b) => new Date(b.waktu).getTime() - new Date(a.waktu).getTime()
    );
  }

  public addAuditLog(log: AuditLog): void {
    this.auditLogs.set(log.id, log);
    this.notify();
  }
}

export const db = new DatabaseStore();
