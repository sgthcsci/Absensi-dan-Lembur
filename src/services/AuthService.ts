/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Employee } from '../types';
import { db } from './db';
import { ApiClient } from './apiClient';
import bcrypt from 'bcryptjs';

const AUTH_STORAGE_KEY = 'absensi_auth_session_user_id';
const AUTH_EXPIRES_KEY = 'absensi_auth_session_expires_at';
export const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // Ketat 2 jam (7.200.000 ms)

export class AuthService {
  private static saveSessionState(userId: string, expiresAt?: number, token?: string): void {
    if (typeof window === 'undefined') return;
    const validExpiresAt =
      typeof expiresAt === 'number' && expiresAt > Date.now()
        ? Math.min(expiresAt, Date.now() + SESSION_TTL_MS)
        : Date.now() + SESSION_TTL_MS;

    localStorage.setItem(AUTH_STORAGE_KEY, userId);
    localStorage.setItem(AUTH_EXPIRES_KEY, String(validExpiresAt));
    if (token) {
      ApiClient.setAuthToken(token);
    }
  }

  public static clearLocalSession(): void {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem(AUTH_EXPIRES_KEY);
    ApiClient.setAuthToken(null);
    db.clearSensitiveCache();
  }

  public static getSessionExpiresAt(): number | null {
    if (typeof window === 'undefined') return null;
    const raw = localStorage.getItem(AUTH_EXPIRES_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  public static getRemainingSessionSeconds(): number {
    const expiresAt = this.getSessionExpiresAt();
    if (!expiresAt) return 0;
    return Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  }

  /**
   * Login ketat dengan NPP dan Password (sesi token berlaku maksimal 2 jam)
   */
  public static async login(npp: string, passwordPlain: string): Promise<Employee> {
    const trimmedNpp = npp.trim();
    if (!trimmedNpp || !passwordPlain) {
      throw new Error('NPP dan kata sandi wajib diisi!');
    }

    try {
      const res = await ApiClient.login(trimmedNpp, passwordPlain);
      if (res?.success && res?.user) {
        const syncedUser = db.upsertSyncedEmployee(res.user);
        this.saveSessionState(syncedUser.id, res.expiresAt, res.token);
        return syncedUser;
      }
      throw new Error('Respon login server tidak valid.');
    } catch (err: any) {
      if (typeof err?.status === 'number' && err.status >= 400 && err.status < 500) {
        throw new Error(err.message || 'NPP atau kata sandi tidak valid.');
      }
      throw new Error(
        err?.message || 'Tidak dapat terhubung ke server database. Pastikan koneksi internet & server aktif.'
      );
    }
  }

  /**
   * Verifikasi sesi aktif ke server (memastikan token 2 jam masih berlaku & belum dicabut)
   */
  public static async verifySessionWithServer(): Promise<{
    valid: boolean;
    user: Employee | null;
    expiredReason?: string;
  }> {
    if (typeof window === 'undefined') return { valid: false, user: null };

    const userId = localStorage.getItem(AUTH_STORAGE_KEY);
    const expiresAt = this.getSessionExpiresAt();

    // Tidak ada sesi lokal sama sekali
    if (!userId) {
      this.clearLocalSession();
      return { valid: false, user: null };
    }

    // Sesi lokal sudah melewati batas 2 jam atau tidak punya timestamp kedaluwarsa
    if (!expiresAt || Date.now() >= expiresAt) {
      this.clearLocalSession();
      return {
        valid: false,
        user: null,
        expiredReason: 'Sesi login Anda telah berakhir (batas waktu 2 jam). Silakan masuk kembali.',
      };
    }

    // Jika token tersedia, verifikasi langsung ke server
    const token = ApiClient.getAuthToken();
    if (token) {
      try {
        const res = await ApiClient.getSession();
        if (res?.authenticated && res?.user) {
          const syncedUser = db.upsertSyncedEmployee(res.user);
          this.saveSessionState(syncedUser.id, res.expiresAt || expiresAt, token);
          return { valid: true, user: syncedUser };
        }
      } catch (err: any) {
        if (err?.status === 401 || err?.status === 403) {
          this.clearLocalSession();
          return {
            valid: false,
            user: null,
            expiredReason: err.message || 'Sesi token login telah habis (maksimal 2 jam). Silakan masuk kembali.',
          };
        }
        // Jika network error (offline), tetap valid selama belum melewati expiresAt lokal
      }
    }

    const localEmp = db.getEmployeeById(userId);
    if (!localEmp || !localEmp.aktif) {
      this.clearLocalSession();
      return { valid: false, user: null };
    }

    return { valid: true, user: localEmp };
  }

  /**
   * Ganti kata sandi pegawai (baik wajib saat login pertama maupun ubah mandiri)
   */
  public static async changePassword(
    employee: Employee,
    currentPassword: string,
    newPassword: string,
    isForced: boolean
  ): Promise<Employee> {
    if (!newPassword || newPassword.length < 6) {
      throw new Error('Kata sandi baru minimal harus 6 karakter!');
    }
    if (newPassword === 'password123') {
      throw new Error('Kata sandi baru tidak boleh menggunakan kata sandi bawaan (password123).');
    }

    const newHash = await bcrypt.hash(newPassword, 8);

    // Simpan perubahan wajib langsung ke server MongoDB Atlas (sekaligus perbarui token sesi 2 jam)
    const res = await ApiClient.changePassword({
      employeeId: employee.id,
      npp: employee.npp,
      currentPassword: isForced ? undefined : currentPassword,
      newPassword,
    });
    if (res?.success && res?.user) {
      const synced = db.upsertSyncedEmployee({
        ...res.user,
        passwordHash: newHash,
        mustChangePassword: false,
      });
      this.saveSessionState(synced.id, res.expiresAt, res.token);
      return synced;
    }

    throw new Error('Gagal menyimpan kata sandi baru ke database server.');
  }

  /**
   * Reset kata sandi pegawai ke default ('password123') oleh HC
   * Pegawai akan dipaksa mengganti password lagi saat login berikutnya.
   */
  public static async resetPasswordByHc(
    targetEmployee: Employee,
    hcActor: Employee
  ): Promise<Employee> {
    const isHcOrIt = hcActor.roles.includes('HC') || hcActor.roles.includes('IT');
    if (!isHcOrIt) {
      throw new Error('Akses ditolak: Hanya peran HC atau Fungsi IT yang dapat mereset kata sandi pegawai.');
    }
    const actorRole = hcActor.roles.includes('HC') ? 'HC' : 'IT';

    const defaultHash = await bcrypt.hash('password123', 8);

    // 1. Sinkronkan ke MongoDB Atlas terlebih dahulu (juga mencabut sesi aktif target)
    await ApiClient.resetEmployeePassword(
      {
        employeeId: targetEmployee.id,
        npp: targetEmployee.npp,
        actorId: hcActor.id,
        actorNama: hcActor.nama,
      },
      actorRole
    );

    // 2. Update cache lokal segera
    const updatedLocal = db.updateEmployeePassword(targetEmployee.id, defaultHash, true);

    db.addAuditLog({
      id: `audit-resetpw-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      waktu: new Date().toISOString(),
      userId: hcActor.id,
      userNama: hcActor.nama,
      userRole: actorRole,
      aksi: 'HC_RESET_PASSWORD',
      objek: 'employees',
      objekId: targetEmployee.id,
      nilaiBaru: { npp: targetEmployee.npp, nama: targetEmployee.nama, mustChangePassword: true },
      alasan: `${actorRole} ${hcActor.nama} mereset kata sandi ${targetEmployee.nama} (${targetEmployee.npp}) ke default password123`,
    });

    return updatedLocal || { ...targetEmployee, passwordHash: defaultHash, mustChangePassword: true };
  }

  /**
   * Dapatkan user yang sedang aktif dari session (otomatis tolak jika melewati 2 jam)
   */
  public static getCurrentUser(): Employee | null {
    if (typeof window === 'undefined') return null;
    const userId = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!userId) return null;

    const expiresAt = this.getSessionExpiresAt();
    if (!expiresAt || Date.now() >= expiresAt) {
      this.clearLocalSession();
      return null;
    }

    const employee = db.getEmployeeById(userId);
    if (!employee || !employee.aktif) {
      this.clearLocalSession();
      return null;
    }

    return employee;
  }

  /**
   * Logout user & cabut token di server
   */
  public static logout(): void {
    if (typeof window !== 'undefined') {
      const current = this.getCurrentUser();
      if (current) {
        db.addAuditLog({
          id: `audit-logout-${Date.now()}`,
          waktu: new Date().toISOString(),
          userId: current.id,
          userNama: current.nama,
          userRole: current.roles[0],
          aksi: 'USER_LOGOUT',
          objek: 'auth',
          objekId: current.id,
          alasan: 'Pegawai keluar dari sesi sistem',
        });
      }
      this.clearLocalSession();
      void ApiClient.logout();
    }
  }
}
