/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * MongoDB Atlas API Client
 * Berkomunikasi langsung dengan backend Express / MongoDB Atlas dengan token sesi 2 jam & HttpOnly cookie.
 */

export interface MongoStatus {
  connected: boolean;
  host: string;
  cluster: string;
  database: string;
  counts?: {
    locations: number;
    employees: number;
    attendances: number;
    overtimeRequests: number;
  };
  serverTime?: string;
  error?: string;
}

const AUTH_TOKEN_KEY = 'absensi_auth_session_token';

export class ApiClient {
  private static baseUrl = '/api';
  private static unauthorizedHandler: ((reason?: string) => void) | null = null;

  static setUnauthorizedHandler(handler: ((reason?: string) => void) | null): void {
    this.unauthorizedHandler = handler;
  }

  static getAuthToken(): string | null {
    if (typeof window === 'undefined') return null;
    try {
      return localStorage.getItem(AUTH_TOKEN_KEY);
    } catch {
      return null;
    }
  }

  static setAuthToken(token: string | null): void {
    if (typeof window === 'undefined') return;
    try {
      if (token) {
        localStorage.setItem(AUTH_TOKEN_KEY, token);
      } else {
        localStorage.removeItem(AUTH_TOKEN_KEY);
      }
    } catch {
      // Ignore storage quota issues
    }
  }

  private static async authFetch(
    url: string,
    options: RequestInit = {},
    skipUnauthorizedTrigger = false
  ): Promise<Response> {
    const token = this.getAuthToken();
    const headers = new Headers(options.headers || {});
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(url, {
      ...options,
      credentials: 'include',
      headers,
    });

    if (res.status === 401 && !skipUnauthorizedTrigger) {
      let msg = 'Sesi token login telah habis (maksimal 2 jam). Silakan masuk kembali.';
      try {
        const cloned = res.clone();
        const body = await cloned.json();
        if (body?.error) msg = body.error;
      } catch {
        // Use default message
      }
      this.setAuthToken(null);
      if (this.unauthorizedHandler) {
        this.unauthorizedHandler(msg);
      }
    }

    return res;
  }

  static async getStatus(): Promise<MongoStatus> {
    try {
      const res = await fetch(`${this.baseUrl}/status`, { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err: any) {
      return {
        connected: false,
        host: 'cluster0.8r1jdet.mongodb.net',
        cluster: 'cluster0.8r1jdet.mongodb.net',
        database: 'absensi_db',
        error: err.message,
      };
    }
  }

  static async bootstrap(): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/bootstrap`);
    if (!res.ok) throw new Error('Gagal memuat data dari MongoDB Atlas');
    return await res.json();
  }

  static async login(npp: string, password: string): Promise<any> {
    const res = await this.authFetch(
      `${this.baseUrl}/auth/login`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ npp, password }),
      },
      true
    );
    const data = await res.json();
    if (!res.ok) {
      const err: any = new Error(data.error || 'Login gagal');
      err.status = res.status;
      throw err;
    }
    if (data?.token) {
      this.setAuthToken(data.token);
    }
    return data;
  }

  static async getSession(): Promise<{
    authenticated: boolean;
    user?: any;
    expiresAt?: number;
    remainingSeconds?: number;
    ttlSeconds?: number;
  }> {
    const res = await this.authFetch(`${this.baseUrl}/auth/session`, {}, true);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data.error || 'Sesi login telah berakhir');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  static async logout(): Promise<void> {
    try {
      await this.authFetch(`${this.baseUrl}/auth/logout`, { method: 'POST' }, true);
    } catch {
      // Ignore network errors during logout
    } finally {
      this.setAuthToken(null);
    }
  }

  static async changePassword(payload: {
    employeeId?: string;
    npp?: string;
    currentPassword?: string;
    newPassword: string;
  }): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      const err: any = new Error(data.error || 'Gagal mengganti kata sandi');
      err.status = res.status;
      throw err;
    }
    if (data?.token) {
      this.setAuthToken(data.token);
    }
    return data;
  }

  static async clockIn(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/attendance/clock-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Absen masuk gagal');
    return data;
  }

  static async clockOut(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/attendance/clock-out`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Absen pulang gagal');
    return data;
  }

  static async getAttendancePhotos(
    attendanceId: string
  ): Promise<{ success: boolean; fotoIn: string | null; fotoOut: string | null }> {
    const res = await this.authFetch(
      `${this.baseUrl}/attendance/${encodeURIComponent(attendanceId)}/photos`
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memuat foto presensi');
    return data;
  }

  static async calibrateLocation(locationId: string, lat: number, lng: number, radiusMeter?: number): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/attendance/calibrate-location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locationId, lat, lng, radiusMeter }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Kalibrasi lokasi gagal');
    return data;
  }

  static async saveLocation(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/locations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Penyimpanan lokasi gagal');
    return data;
  }

  static async deleteLocation(
    locationId: string,
    nama?: string,
    replacementLocationId?: string
  ): Promise<any> {
    const params = new URLSearchParams();
    if (nama) params.set('nama', nama);
    if (replacementLocationId) params.set('replacementLocationId', replacementLocationId);
    const qs = params.toString();
    const query = qs ? `?${qs}` : '';
    const res = await this.authFetch(
      `${this.baseUrl}/locations/${encodeURIComponent(locationId)}${query}`,
      { method: 'DELETE' }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Penghapusan lokasi gagal');
    return data;
  }

  static async saveSchedule(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Penyimpanan jadwal kerja gagal');
    return data;
  }

  static async deleteSchedule(scheduleId: string, kode?: string): Promise<any> {
    const query = kode ? `?kode=${encodeURIComponent(kode)}` : '';
    const res = await this.authFetch(
      `${this.baseUrl}/schedules/${encodeURIComponent(scheduleId)}${query}`,
      { method: 'DELETE' }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Penghapusan jadwal kerja gagal');
    return data;
  }

  static async manualCorrectAttendance(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/attendance/manual-correct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Koreksi manual gagal');
    return data;
  }

  static async createOvertimeRequest(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/overtime/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Pengajuan SPL gagal');
    return data;
  }

  static async submitOvertimeDetails(payload: {
    splId: string;
    items: Array<{ jamKe: number; kegiatan: string }>;
  }): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/overtime/submit-details`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan uraian kegiatan lembur');
    return data;
  }

  static async deleteDraftOvertime(splId: string): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/overtime/draft/${encodeURIComponent(splId)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal membatalkan draf SPL');
    return data;
  }

  static async approveOvertime(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/overtime/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Approval lembur gagal');
    return data;
  }

  static async rejectOvertime(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/overtime/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Penolakan lembur gagal');
    return data;
  }

  static async batchApproveShift(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/overtime/batch-approve-shift`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Batch approve gagal');
    return data;
  }

  static async getSalaries(userRole: string): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/salaries`, {
      headers: { 'x-user-role': userRole },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memuat gaji');
    return data;
  }

  static async createSalary(payload: any, userRole: string): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/salaries`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan gaji');
    return data;
  }

  static async updateEmployee(payload: any, userRole: string): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/employees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mengubah pegawai');
    return data;
  }

  static async createEmployee(payload: any, userRole: string): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/employees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
      },
      body: JSON.stringify({ ...payload, isNew: true }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mendaftarkan pegawai baru');
    return data;
  }

  static async deleteEmployee(employeeId: string, npp?: string): Promise<any> {
    const query = npp ? `?npp=${encodeURIComponent(npp)}` : '';
    const res = await this.authFetch(
      `${this.baseUrl}/employees/${encodeURIComponent(employeeId)}${query}`,
      { method: 'DELETE' }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menghapus data pegawai');
    return data;
  }

  static async resetEmployeePassword(
    payload: { employeeId?: string; npp?: string; actorId?: string; actorNama?: string },
    userRole: string
  ): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/employees/reset-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mereset kata sandi pegawai');
    return data;
  }

  static async bulkImportEmployees(
    payload: { items: any[]; actorId?: string; actorNama?: string },
    userRole: string
  ): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/employees/bulk-import`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mengimpor data pegawai ke server');
    return data;
  }

  static async recordLeave(payload: any, userRole: string): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/attendance/leave`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mencatat ketidakhadiran');
    return data;
  }

  static async getAttendanceMonitoring(date?: string): Promise<any> {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await this.authFetch(`${this.baseUrl}/attendance/monitoring${query}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memuat monitoring presensi');
    return data;
  }

  static async overrideRoster(payload: any): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/roster/override`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mengubah roster');
    return data;
  }

  static async deleteRosterOverride(employeeId: string, tanggal: string, alasan?: string): Promise<any> {
    const params = new URLSearchParams({ employeeId, tanggal });
    if (alasan) params.set('alasan', alasan);
    const res = await this.authFetch(`${this.baseUrl}/roster/override?${params.toString()}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mereset override roster');
    return data;
  }

  static async saveHoliday(payload: {
    id?: string;
    tanggal: string;
    keterangan: string;
    lokasiId?: string | null;
  }): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/holidays`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan hari libur');
    return data;
  }

  static async deleteHoliday(holidayId: string): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/holidays/${encodeURIComponent(holidayId)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menghapus hari libur');
    return data;
  }

  static async getTeams(lokasiId?: string): Promise<any> {
    const query = lokasiId ? `?lokasiId=${encodeURIComponent(lokasiId)}` : '';
    const res = await this.authFetch(`${this.baseUrl}/teams${query}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memuat tim');
    return data;
  }

  static async saveTeam(payload: any, userRole: string = 'HC'): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/teams`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan konfigurasi tim');
    return data;
  }

  static async deleteTeam(teamId: string, nama?: string): Promise<any> {
    const query = nama ? `?nama=${encodeURIComponent(nama)}` : '';
    const res = await this.authFetch(
      `${this.baseUrl}/teams/${encodeURIComponent(teamId)}${query}`,
      { method: 'DELETE' }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menghapus konfigurasi tim');
    return data;
  }

  static async assignTeamMember(payload: any, userRole: string): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/teams/assign-employee`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menetapkan tim pegawai');
    return data;
  }

  static async getAuditLogs(userRole: string): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/audit-logs`, {
      headers: { 'x-user-role': userRole },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memuat audit log');
    return data;
  }

  static async createAuditLog(payload: {
    aksi: string;
    objek: string;
    objekId: string;
    nilaiLama?: unknown;
    nilaiBaru?: unknown;
    alasan?: string;
  }): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/audit-logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mencatat audit log ke server');
    return data;
  }

  static async getHcArchiveSummary(lokasiId: string = 'ALL'): Promise<any> {
    const query = lokasiId && lokasiId !== 'ALL' ? `?lokasiId=${encodeURIComponent(lokasiId)}` : '';
    const res = await this.authFetch(`${this.baseUrl}/hc/archive-summary${query}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memuat ringkasan arsip bulanan');
    return data;
  }

  static async downloadHcRekapExcel(month: string, lokasiId: string = 'ALL'): Promise<void> {
    const params = new URLSearchParams({ month });
    if (lokasiId && lokasiId !== 'ALL') params.set('lokasiId', lokasiId);
    const res = await this.authFetch(`${this.baseUrl}/hc/export-rekap-excel?${params.toString()}`);
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || 'Gagal mengunduh Rekap Excel HC');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Rekap_HC_Presensi_Lembur_${month}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  static async downloadHcArchiveZip(month: string, lokasiId: string = 'ALL'): Promise<void> {
    const params = new URLSearchParams({ month });
    if (lokasiId && lokasiId !== 'ALL') params.set('lokasiId', lokasiId);
    const res = await this.authFetch(`${this.baseUrl}/hc/export-archive-zip?${params.toString()}`);
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || 'Gagal mengunduh Paket Arsip ZIP');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Paket_Arsip_HC_${month}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  static async purgeHcMonthlyPhotos(payload: { month: string; lokasiId?: string }): Promise<any> {
    const res = await this.authFetch(`${this.baseUrl}/hc/purge-photos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal membersihkan foto periode bulanan');
    return data;
  }
}
