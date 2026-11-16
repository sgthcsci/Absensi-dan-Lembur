/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Employee, OvertimeRequest, OvertimeStatus, UserRole } from '../types';

/**
 * Layanan Hirarki & Visibilitas Bawahan Berjenjang:
 * Urutan jenjang: KOORDINATOR (L1) -> KABID (L2) -> KABID_DUKBIS (L3) -> KACAB (L4)
 * - Setiap Koordinator, Kabid, Kabid Dukbis, dan Kacab dapat melihat semua pegawai di bawahnya (langsung maupun tidak langsung).
 * - Tidak satu pun dari role di atas (selain HC) yang dapat mengakses data gaji pokok / tunjangan pegawai.
 */
export class HierarchyService {
  /**
   * Mengambil seluruh ID pegawai yang berada di bawah pengawasan `viewer` (secara langsung atau berjenjang).
   */
  public static getSubordinateIdSet(
    viewer: Employee,
    allEmployees: Employee[],
    options: { includeSelf?: boolean } = {}
  ): Set<string> {
    const { includeSelf = false } = options;

    // HC, MANAJEMEN, IT, KABID_DUKBIS, dan KACAB memiliki visibilitas lintas cabang penuh
    if (
      viewer.roles.some((r) =>
        ['HC', 'MANAJEMEN', 'IT', 'KABID_DUKBIS', 'KACAB'].includes(r)
      )
    ) {
      return new Set(allEmployees.map((e) => e.id));
    }

    const isSupervisor = viewer.roles.some((r) =>
      ['KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB'].includes(r)
    );

    if (!isSupervisor) {
      return includeSelf ? new Set([viewer.id]) : new Set();
    }

    // Traversal BFS berjenjang dari supervisorId -> bawahan langsung -> bawahan di bawahnya lagi
    const supervisorIdsVisited = new Set<string>([viewer.id]);
    const subordinateIds = new Set<string>();
    const queue: string[] = [viewer.id];

    while (queue.length > 0) {
      const supId = queue.shift()!;
      for (const emp of allEmployees) {
        if (emp.id === viewer.id) continue;
        const isDirectSubordinate =
          emp.koordinatorId === supId ||
          emp.kabidId === supId ||
          emp.kabidDukbisId === supId ||
          emp.kacabId === supId;

        if (isDirectSubordinate) {
          subordinateIds.add(emp.id);
          if (!supervisorIdsVisited.has(emp.id)) {
            supervisorIdsVisited.add(emp.id);
            queue.push(emp.id);
          }
        }
      }
    }

    if (includeSelf) {
      subordinateIds.add(viewer.id);
    }

    return subordinateIds;
  }

  /**
   * Mengembalikan daftar lengkap objek pegawai di bawah pengawasan `viewer`.
   */
  public static getVisibleSubordinates(
    viewer: Employee,
    allEmployees: Employee[],
    options: { includeSelf?: boolean } = {}
  ): Employee[] {
    if (
      viewer.roles.some((r) =>
        ['HC', 'MANAJEMEN', 'IT', 'KABID_DUKBIS', 'KACAB'].includes(r)
      )
    ) {
      return allEmployees;
    }
    const idSet = this.getSubordinateIdSet(viewer, allEmployees, options);
    return allEmployees.filter((e) => idSet.has(e.id));
  }

  /**
   * Memeriksa apakah SPL telah melewati persetujuan Koordinator (Level 1) sehingga biaya lembur sudah terhitung
   * (tidak termasuk DRAFT, MENUNGGU_KOORDINATOR, dan DITOLAK).
   */
  public static isOvertimeCostCounted(spl: OvertimeRequest): boolean {
    if (!spl.hasil) return false;
    return (
      spl.status !== 'DITOLAK' &&
      spl.status !== 'DRAFT' &&
      spl.status !== 'MENUNGGU_KOORDINATOR'
    );
  }

  /**
   * Menentukan role approver aktif milik `user` yang sesuai dengan status SPL saat ini.
   */
  public static resolveApproverRoleForStatus(
    user: Employee,
    status: OvertimeStatus
  ): UserRole | null {
    const isHc = user.roles.includes('HC');
    if (status === 'MENUNGGU_KOORDINATOR') {
      if (user.roles.includes('KOORDINATOR')) return 'KOORDINATOR';
      if (isHc) return 'HC';
    } else if (status === 'MENUNGGU_KABID') {
      if (user.roles.includes('KABID')) return 'KABID';
      if (user.roles.includes('KAUP')) return 'KAUP';
      if (isHc) return 'HC';
    } else if (status === 'MENUNGGU_KABID_DUKBIS') {
      if (user.roles.includes('KABID_DUKBIS')) return 'KABID_DUKBIS';
      if (isHc) return 'HC';
    } else if (status === 'MENUNGGU_KACAB') {
      if (user.roles.includes('KACAB')) return 'KACAB';
      if (isHc) return 'HC';
    }
    return null;
  }

  /**
   * Memeriksa apakah `viewer` berhak menyetujui SPL tertentu pada tahap saat ini (sesuai role & hirarki).
   */
  public static canUserApproveSpl(
    viewer: Employee,
    spl: OvertimeRequest,
    subordinateIds: Set<string>
  ): boolean {
    const matchingRole = this.resolveApproverRoleForStatus(viewer, spl.status);
    if (!matchingRole) return false;
    if (viewer.roles.includes('HC')) return true;
    return subordinateIds.has(spl.employeeId);
  }

  /**
   * Menentukan status awal SPL berdasarkan hierarki atasan pegawai.
   * Mendukung unit/UP yang langsung melapor ke Kacab / Kepala UP tanpa level Kabid / Kabid Dukbis di tengah.
   */
  public static resolveInitialSplStatus(employee?: Partial<Employee> | null): OvertimeStatus {
    if (!employee) return 'MENUNGGU_KOORDINATOR';
    const hasAnyHierarchy = Boolean(
      employee.koordinatorId ||
        employee.kabidId ||
        employee.kabidDukbisId ||
        employee.kacabId
    );
    if (!hasAnyHierarchy) return 'MENUNGGU_KOORDINATOR';
    if (employee.koordinatorId) return 'MENUNGGU_KOORDINATOR';
    if (employee.kabidId) return 'MENUNGGU_KABID';
    if (employee.kabidDukbisId) return 'MENUNGGU_KABID_DUKBIS';
    return 'MENUNGGU_KACAB';
  }

  /**
   * Menentukan status tahap berikutnya setelah persetujuan pada level saat ini,
   * otomatis melewati level yang tidak dimiliki pegawai (misal UP dari Koordinator langsung ke Kepala UP).
   */
  public static resolveNextSplStatus(
    currentStatus: OvertimeStatus,
    employee?: Partial<Employee> | null
  ): OvertimeStatus {
    const hasAnyHierarchy = Boolean(
      employee &&
        (employee.koordinatorId ||
          employee.kabidId ||
          employee.kabidDukbisId ||
          employee.kacabId)
    );

    if (currentStatus === 'MENUNGGU_KOORDINATOR') {
      if (!hasAnyHierarchy) return 'MENUNGGU_KABID';
      if (employee?.kabidId) return 'MENUNGGU_KABID';
      if (employee?.kabidDukbisId) return 'MENUNGGU_KABID_DUKBIS';
      if (employee?.kacabId) return 'MENUNGGU_KACAB';
      return 'DISETUJUI';
    }

    if (currentStatus === 'MENUNGGU_KABID') {
      if (!hasAnyHierarchy) return 'MENUNGGU_KABID_DUKBIS';
      if (employee?.kabidDukbisId) return 'MENUNGGU_KABID_DUKBIS';
      if (employee?.kacabId) return 'MENUNGGU_KACAB';
      return 'DISETUJUI';
    }

    if (currentStatus === 'MENUNGGU_KABID_DUKBIS') {
      if (!hasAnyHierarchy) return 'MENUNGGU_KACAB';
      if (employee?.kacabId) return 'MENUNGGU_KACAB';
      return 'DISETUJUI';
    }

    return 'DISETUJUI';
  }

  /**
   * Label status SPL yang mudah dibaca pengguna.
   */
  public static formatSplStatusLabel(status: OvertimeStatus): string {
    const labels: Record<OvertimeStatus, string> = {
      DRAFT: 'Draft (Perlu Diisi)',
      MENUNGGU_KOORDINATOR: 'Menunggu Koordinator (L1)',
      MENUNGGU_KABID: 'Menunggu Kabid / Ka. UP (L2)',
      MENUNGGU_KABID_DUKBIS: 'Menunggu Kabid Dukbis (L3)',
      MENUNGGU_KACAB: 'Menunggu Kacab (L4 Final)',
      DISETUJUI: 'Disetujui Final',
      DITOLAK: 'Ditolak',
    };
    return labels[status] || status.replace(/_/g, ' ');
  }
}
