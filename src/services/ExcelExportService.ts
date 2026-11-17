/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import ExcelJS from 'exceljs';
import { Attendance, Employee, Location, OvertimeRequest, Roster, Salary, Schedule, Team, UserRole } from '../types';
import { RosterGenerator } from './RosterGenerator';
import { db } from './db';

export interface MonthlyEmployeePayrollRecap {
  employee: Employee;
  lokasiNama: string;
  totalHadir: number;
  totalTerlambat: number;
  totalJamLembur: number;
  totalNominalLembur: number;
  gajiTetap: number;
  totalEstimasiTakeHomePay: number;
}

export class ExcelExportService {
  /**
   * Menghasilkan file Excel (.xlsx) Rekap Absensi & Lembur Siap Payroll
   */
  public static async generatePayrollExcel(
    recapData: MonthlyEmployeePayrollRecap[],
    periodeBulan: string, // misal "Maret 2026"
    filterLokasiNama: string = 'Semua Lokasi'
  ): Promise<Uint8Array> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Sistem Absensi & Lembur Enterprise';
    workbook.created = new Date();

    // Sheet 1: Rekapitulasi Payroll & Lembur
    const sheet = workbook.addWorksheet('Rekap Payroll & Lembur', {
      views: [{ showGridLines: true }],
    });

    // Header Judul Laporan
    sheet.mergeCells('A1:H1');
    const titleCell = sheet.getCell('A1');
    titleCell.value = 'REKAPITULASI ABSENSI & LEMBUR PEGAWAI (SIAP PAYROLL)';
    titleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

    sheet.mergeCells('A2:H2');
    const subTitleCell = sheet.getCell('A2');
    subTitleCell.value = `Periode: ${periodeBulan} | Lokasi: ${filterLokasiNama} | Dasar Regulasi: PP 36/2021`;
    subTitleCell.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF475569' } };
    subTitleCell.alignment = { horizontal: 'center', vertical: 'middle' };

    sheet.addRow([]); // Blank row

    // Table Headers
    const headers = [
      'No',
      'NPP',
      'Nama Pegawai',
      'Kategori',
      'Lokasi Kerja',
      'Jabatan',
      'Hari Hadir',
      'Terlambat',
      'Total Jam Lembur',
      'Nominal Lembur (Rp)',
      'Gaji Tetap (Rp)',
      'Total Tunjangan + Lembur (Rp)',
    ];

    const headerRow = sheet.addRow(headers);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E293B' },
      };
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    // Populate Data
    recapData.forEach((item, index) => {
      const row = sheet.addRow([
        index + 1,
        item.employee.npp,
        item.employee.nama,
        item.employee.kategori,
        item.lokasiNama,
        item.employee.jabatan,
        item.totalHadir,
        item.totalTerlambat,
        item.totalJamLembur,
        item.totalNominalLembur,
        item.gajiTetap,
        item.totalEstimasiTakeHomePay,
      ]);

      row.height = 20;

      // Alignments & Number formats
      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(2).alignment = { horizontal: 'center' };
      row.getCell(7).alignment = { horizontal: 'center' };
      row.getCell(8).alignment = { horizontal: 'center' };
      row.getCell(9).alignment = { horizontal: 'center' };

      // Currency formatting for amounts
      row.getCell(10).numFmt = '#,##0';
      row.getCell(11).numFmt = '#,##0';
      row.getCell(12).numFmt = '#,##0';

      row.eachCell((cell) => {
        cell.font = { name: 'Arial', size: 9 };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    // Set Column Widths
    sheet.columns = [
      { width: 6 },  // No
      { width: 12 }, // NPP
      { width: 28 }, // Nama
      { width: 15 }, // Kategori
      { width: 20 }, // Lokasi
      { width: 22 }, // Jabatan
      { width: 12 }, // Hadir
      { width: 12 }, // Terlambat
      { width: 18 }, // Jam Lembur
      { width: 20 }, // Nominal Lembur
      { width: 20 }, // Gaji Tetap
      { width: 26 }, // Total
    ];

    // Total Row
    const totalRowIndex = recapData.length + 5;
    const totalRow = sheet.addRow([
      'TOTAL',
      '',
      '',
      '',
      '',
      '',
      { formula: `SUM(G5:G${totalRowIndex - 1})` },
      { formula: `SUM(H5:H${totalRowIndex - 1})` },
      { formula: `SUM(I5:I${totalRowIndex - 1})` },
      { formula: `SUM(J5:J${totalRowIndex - 1})` },
      { formula: `SUM(K5:K${totalRowIndex - 1})` },
      { formula: `SUM(L5:L${totalRowIndex - 1})` },
    ]);
    totalRow.height = 22;
    sheet.mergeCells(`A${totalRowIndex}:F${totalRowIndex}`);
    totalRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    totalRow.eachCell((cell) => {
      cell.font = { name: 'Arial', size: 10, bold: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      cell.border = {
        top: { style: 'double', color: { argb: 'FF0F172A' } },
        bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      };
    });

    totalRow.getCell(10).numFmt = '#,##0';
    totalRow.getCell(11).numFmt = '#,##0';
    totalRow.getCell(12).numFmt = '#,##0';

    const buffer = await workbook.xlsx.writeBuffer();
    return new Uint8Array(buffer);
  }

  /**
   * Helper untuk mendownload file Excel di browser
   */
  public static triggerBrowserDownload(uint8Array: Uint8Array, fileName: string) {
    const blob = new Blob([uint8Array as unknown as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  /**
   * Membuat Template Excel untuk Import / Migrasi Massal Pegawai (mendukung Cabang & UP)
   * Kolom Golongan selalu disertakan. Kolom Peran/Role Sistem dan Gaji hanya disertakan untuk HC.
   * Baris contoh dibangun dari 4 data pegawai/lokasi yang ada saat ini dengan nominal gaji dummy.
   */
  public static async generateEmployeeTemplate(
    isHc: boolean = true,
    context?: {
      employees?: Employee[];
      locations?: Location[];
      teams?: Team[];
      schedules?: Schedule[];
    }
  ): Promise<Uint8Array> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Sistem HC Enterprise';
    const sheet = workbook.addWorksheet('Template Pegawai');

    const lastColLetter = isHc ? 'R' : 'O';

    // Title
    sheet.mergeCells(`A1:${lastColLetter}1`);
    const t = sheet.getCell('A1');
    t.value = isHc
      ? 'TEMPLATE IMPORT & MIGRASI DATA PEGAWAI, HIRARKI ATASAN, PERAN & GAJI'
      : 'TEMPLATE IMPORT & MIGRASI DATA PEGAWAI & HIRARKI ATASAN';
    t.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF0F172A' } };
    t.alignment = { horizontal: 'center' };

    sheet.mergeCells(`A2:${lastColLetter}2`);
    const sub = sheet.getCell('A2');
    sub.value = isHc
      ? 'Petunjuk: Jangan ubah header baris 4. Kategori: PT | PTT_REGULER | PTT_PROJECT. Golongan: mis. II/A, IV/A, atau - jika non-golongan. Role: PEGAWAI, KOORDINATOR, KABID, KAUP, KABID_DUKBIS, KACAB. Baris 5-8 adalah 4 contoh dari data sistem saat ini dengan gaji dummy.'
      : 'Petunjuk: Jangan ubah header baris 4. Kategori: PT | PTT_REGULER | PTT_PROJECT. Golongan: mis. II/A, IV/A, atau - jika non-golongan. Kolom Atasan diisi NPP atasan (L1 Koordinator, L2 Kabid/Ka. UP, L3 Kabid Dukbis, L4 Kacab). Penetapan Role Sistem & Gaji hanya dilakukan oleh HC.';
    sub.font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF475569' } };
    sub.alignment = { horizontal: 'center', wrapText: true };
    sheet.getRow(2).height = 30;

    const headers = isHc
      ? [
          'NPP',
          'Nama Lengkap',
          'Email Perusahaan',
          'Kategori',
          'Lokasi / Site',
          'Klien / Perusahaan',
          'Jabatan',
          'Golongan',
          'Berhak Lembur (YA/TIDAK)',
          'Jadwal Kerja',
          'Tim / Crew',
          'Peran / Role Sistem',
          'NPP Koordinator',
          'NPP Kabid / Ka. UP',
          'NPP Kabid Dukbis',
          'NPP Kacab',
          'Upah Pokok (Rp)',
          'Tunjangan Tetap (Rp)',
        ]
      : [
          'NPP',
          'Nama Lengkap',
          'Email Perusahaan',
          'Kategori',
          'Lokasi / Site',
          'Klien / Perusahaan',
          'Jabatan',
          'Golongan',
          'Berhak Lembur (YA/TIDAK)',
          'Jadwal Kerja',
          'Tim / Crew',
          'NPP Koordinator',
          'NPP Kabid / Ka. UP',
          'NPP Kabid Dukbis',
          'NPP Kacab',
        ];

    sheet.addRow([]); // Baris 3 spasi agar header tepat di baris 4
    const hRow = sheet.addRow(headers);
    hRow.height = 26;
    hRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0369A1' },
      };
      cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });

    const liveEmployees = context?.employees || [];
    const liveLocations = context?.locations || [];
    const liveTeams = context?.teams || [];
    const liveSchedules = context?.schedules || [];

    const empById = new Map<string, Employee>(liveEmployees.map((e) => [e.id, e]));

    const resolveLocationForEmployee = (empLokasiId: string): Location | undefined => {
      if (!empLokasiId) return undefined;
      const direct = liveLocations.find(
        (l) => l.id === empLokasiId || l.nama.trim().toLowerCase() === empLokasiId.trim().toLowerCase()
      );
      if (direct) return direct;
      const lower = empLokasiId.toLowerCase();
      return liveLocations.find((l) => {
        const lname = l.nama.toLowerCase();
        if ((lower.includes('r9') || lower.includes('sangatta') || lower.includes('road 9')) && (lname.includes('road 9') || lname.includes('r9'))) return true;
        if (lower.includes('bengalon') && lname.includes('bengalon')) return true;
        if (lower.includes('sangkulirang') && lname.includes('sangkulirang')) return true;
        if ((lower.includes('tanjung bara') || lower.includes('lubuk tutung')) && lname.includes('tanjung bara')) return true;
        return false;
      });
    };

    // Pilih maksimal 4 pegawai representatif dari data yang ada saat ini (mewakili lokasi, kategori, golongan, jadwal & tim)
    const selectedEmployees: Employee[] = [];
    const selectedIds = new Set<string>();

    const scoreCandidate = (emp: Employee, preferredKat?: string): number => {
      let score = 0;
      if (emp.teamId) score += 5;
      if (emp.golongan && emp.golongan !== 'II/A') score += 3;
      if (emp.roles?.some((r) => ['KAUP', 'KABID', 'KOORDINATOR'].includes(r))) score += 4;
      if (preferredKat && emp.kategori === preferredKat) score += 6;
      if (emp.kabidId || emp.koordinatorId) score += 2;
      if (emp.kabidDukbisId && emp.kacabId) score += 1;
      return score;
    };

    const preferredCategories = ['PTT_REGULER', 'PT', 'PT', 'PTT_PROJECT'];
    liveLocations.slice(0, 4).forEach((loc, idx) => {
      const candidates = liveEmployees.filter((emp) => {
        if (selectedIds.has(emp.id)) return false;
        const resolved = resolveLocationForEmployee(emp.lokasiId);
        return resolved?.id === loc.id;
      });
      if (candidates.length > 0) {
        candidates.sort((a, b) => scoreCandidate(b, preferredCategories[idx]) - scoreCandidate(a, preferredCategories[idx]));
        selectedEmployees.push(candidates[0]);
        selectedIds.add(candidates[0].id);
      }
    });

    // Jika masih kurang dari 4, lengkapi dengan pegawai lain yang ada saat ini
    if (selectedEmployees.length < 4) {
      for (const emp of liveEmployees) {
        if (selectedEmployees.length >= 4) break;
        if (!selectedIds.has(emp.id)) {
          selectedEmployees.push(emp);
          selectedIds.add(emp.id);
        }
      }
    }

    const dummySalaries: Array<[number, number]> = [
      [5500000, 500000],
      [7500000, 750000],
      [6200000, 400000],
      [4800000, 300000],
    ];

    type TemplateSampleRow = {
      base: [string, string, string, string, string, string, string, string, string, string, string];
      role: string;
      hierarchy: [string, string, string, string];
      salary: [number, number];
    };

    const sampleRows: TemplateSampleRow[] =
      selectedEmployees.length > 0
        ? selectedEmployees.slice(0, 4).map((emp, idx) => {
            const matchedLoc = resolveLocationForEmployee(emp.lokasiId);
            const matchedTeam = emp.teamId
              ? liveTeams.find((t) => t.id === emp.teamId || t.nama === emp.teamId)
              : undefined;
            const matchedSchedule = liveSchedules.find(
              (s) => s.id === emp.tipeJadwalId || s.kode === emp.tipeJadwalId
            );

            const koorNpp = emp.koordinatorId ? empById.get(emp.koordinatorId)?.npp || '' : '';
            const kabidNpp = emp.kabidId ? empById.get(emp.kabidId)?.npp || '' : '';
            const dukbisNpp = emp.kabidDukbisId ? empById.get(emp.kabidDukbisId)?.npp || '' : '';
            const kacabNpp = emp.kacabId ? empById.get(emp.kacabId)?.npp || '' : '';

            return {
              base: [
                String(emp.npp || ''),
                emp.nama || '',
                emp.email || `${String(emp.npp || '').toLowerCase()}@perusahaan.co.id`,
                emp.kategori || 'PT',
                matchedLoc?.nama || emp.lokasiId || '',
                emp.klien || matchedLoc?.klienDefault || '',
                emp.jabatan || 'Staff Operasional',
                emp.golongan || 'II/A',
                emp.berhakLembur ? 'YA' : 'TIDAK',
                matchedSchedule?.kode || emp.tipeJadwalId || 'STEADY_DAY',
                matchedTeam?.nama || '',
              ],
              role: (emp.roles && emp.roles.length > 0 ? emp.roles : ['PEGAWAI']).join(', '),
              hierarchy: [koorNpp, kabidNpp, dukbisNpp, kacabNpp],
              salary: dummySalaries[idx % dummySalaries.length],
            };
          })
        : liveLocations.slice(0, 4).map((loc, idx) => {
            const locTeam = liveTeams.find((t) => t.lokasiId === loc.id);
            const defaultSch = liveSchedules[idx % Math.max(liveSchedules.length, 1)]?.kode || 'STEADY_DAY';
            return {
              base: [
                `CONTOH-0${idx + 1}`,
                `Contoh Pegawai ${idx + 1}`,
                `contoh0${idx + 1}@perusahaan.co.id`,
                idx === 0 ? 'PT' : idx === 1 ? 'PTT_REGULER' : 'PTT_PROJECT',
                loc.nama,
                loc.klienDefault || '',
                idx === 0 ? 'Kepala Unit Pelayanan' : 'Staff Operasional',
                idx === 0 ? 'IV/A' : 'II/A',
                idx === 0 ? 'TIDAK' : 'YA',
                locTeam?.jadwalId || defaultSch,
                locTeam?.nama || '',
              ],
              role: idx === 0 ? 'KAUP, PEGAWAI' : 'PEGAWAI',
              hierarchy: ['', '', '', ''],
              salary: dummySalaries[idx % dummySalaries.length],
            };
          });

    sampleRows.forEach((r) => {
      const rowData = isHc
        ? [...r.base, r.role, ...r.hierarchy, ...r.salary]
        : [...r.base, ...r.hierarchy];
      const row = sheet.addRow(rowData);
      row.height = 20;
      row.getCell(1).numFmt = '@';
      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(4).alignment = { horizontal: 'center' };
      row.getCell(8).alignment = { horizontal: 'center' };
      row.getCell(9).alignment = { horizontal: 'center' };
      if (isHc) {
        row.getCell(12).alignment = { horizontal: 'center' };
        [13, 14, 15, 16].forEach((cIdx) => {
          row.getCell(cIdx).numFmt = '@';
          row.getCell(cIdx).alignment = { horizontal: 'center' };
        });
        row.getCell(17).numFmt = '#,##0';
        row.getCell(18).numFmt = '#,##0';
      } else {
        [12, 13, 14, 15].forEach((cIdx) => {
          row.getCell(cIdx).numFmt = '@';
          row.getCell(cIdx).alignment = { horizontal: 'center' };
        });
      }
    });

    const baseColWidths = [
      { width: 12 },
      { width: 26 },
      { width: 30 },
      { width: 16 },
      { width: 24 },
      { width: 26 },
      { width: 32 },
      { width: 12 },
      { width: 20 },
      { width: 18 },
      { width: 24 },
    ];
    const hierarchyWidths = [
      { width: 16 },
      { width: 16 },
      { width: 17 },
      { width: 20 },
    ];
    sheet.columns = isHc
      ? [...baseColWidths, { width: 22 }, ...hierarchyWidths, { width: 18 }, { width: 20 }]
      : [...baseColWidths, ...hierarchyWidths];

    const buf = await workbook.xlsx.writeBuffer();
    return new Uint8Array(buf);
  }

  /**
   * Helper mengekstrak teks murni dari sel ExcelJS (mendukung string, angka, hyperlink, formula)
   */
  private static readExcelCellText(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      if (obj.text !== undefined) return String(obj.text).trim();
      if (obj.result !== undefined) return String(obj.result).trim();
      if (Array.isArray(obj.richText)) {
        return obj.richText.map((rt: any) => rt?.text || '').join('').trim();
      }
    }
    return String(value).trim();
  }

  private static readExcelCellNumber(value: unknown, fallback: number): number {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const rawText = this.readExcelCellText(value);
    if (!rawText) return fallback;
    const text = rawText.replace(/[^\d.-]/g, '');
    if (!text) return fallback;
    const parsed = Number(text);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  }

  private static parseRolesText(rawRoles: string): UserRole[] {
    if (!rawRoles) return ['PEGAWAI'];
    const validSet = new Set<UserRole>([
      'PEGAWAI',
      'KOORDINATOR',
      'KABID',
      'KAUP',
      'KABID_DUKBIS',
      'KACAB',
      'HC',
      'IT',
      'MANAJEMEN',
    ]);
    const tokens = rawRoles
      .split(/[,;|]+/)
      .map((t) => t.trim().toUpperCase().replace(/\s+/g, '_'))
      .filter(Boolean)
      .map((t) => {
        if (t === 'KEPALA_UP' || t === 'KA_UP' || t === 'KAUP' || t === 'KAUP_L2') {
          return 'KAUP';
        }
        if (t === 'KEPALA_CABANG') return 'KACAB';
        if (t === 'KOOR' || t === 'KOORDINATOR_L1') return 'KOORDINATOR';
        if (t === 'KABID_L2') return 'KABID';
        if (t === 'KABID_DUKBIS_L3' || t === 'DUKBIS') return 'KABID_DUKBIS';
        return t;
      })
      .filter((t): t is UserRole => validSet.has(t as UserRole));

    if (tokens.length === 0) return ['PEGAWAI'];
    if (!tokens.includes('PEGAWAI')) {
      tokens.push('PEGAWAI');
    }
    return Array.from(new Set(tokens));
  }

  /**
   * Membaca dan mem-parsing file Excel Import / Migrasi Pegawai
   */
  public static async parseEmployeeImportExcel(
    arrayBuffer: ArrayBuffer,
    defaults?: { lokasiId?: string; tipeJadwalId?: string }
  ): Promise<{
    success: boolean;
    data: Array<{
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
      roles?: UserRole[];
      koordinatorNpp?: string;
      kabidNpp?: string;
      kabidDukbisNpp?: string;
      kacabNpp?: string;
      hasHierarchyColumns?: boolean;
      upahPokok?: number;
      tunjanganTetap?: number;
    }>;
    errors: string[];
  }> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(arrayBuffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) {
      return { success: false, data: [], errors: ['Worksheet Excel tidak ditemukan.'] };
    }

    const rows: Array<{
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
      roles?: UserRole[];
      koordinatorNpp?: string;
      kabidNpp?: string;
      kabidDukbisNpp?: string;
      kacabNpp?: string;
      hasHierarchyColumns?: boolean;
      upahPokok?: number;
      tunjanganTetap?: number;
    }> = [];
    const errors: string[] = [];

    // Scan baris header yang tepat (kolom 1 = NPP dan kolom 2 mengandung Nama, bukan baris petunjuk)
    let headerRowIdx = 4;
    for (let r = 1; r <= 12; r++) {
      const c1 = this.readExcelCellText(sheet.getRow(r).getCell(1).value).toUpperCase();
      const c2 = this.readExcelCellText(sheet.getRow(r).getCell(2).value).toUpperCase();
      if (c1 === 'NPP' && c2.includes('NAMA')) {
        headerRowIdx = r;
        break;
      }
    }

    const hRow = sheet.getRow(headerRowIdx);
    const colList: Array<{ idx: number; label: string }> = [];
    hRow.eachCell((cell, colNumber) => {
      const headerLabel = this.readExcelCellText(cell.value).toLowerCase();
      if (headerLabel) colList.push({ idx: colNumber, label: headerLabel });
    });

    const findCol = (predicate: (label: string) => boolean): number | undefined => {
      return colList.find((c) => predicate(c.label))?.idx;
    };

    const nppCol = findCol((l) => l === 'npp' || l.startsWith('npp ')) || 1;
    const namaCol = findCol((l) => l.includes('nama')) || 2;
    const emailCol = findCol((l) => l.includes('email')) || 3;
    const katCol = findCol((l) => l.includes('kategori')) || 4;
    const lokCol = findCol((l) => l.includes('lokasi') || l.includes('site')) || 5;
    const klienCol = findCol((l) => l.includes('klien'));
    const jabCol = findCol((l) => l.includes('jabatan')) || (klienCol ? 7 : 6);
    const golCol = findCol((l) => l.includes('golongan')) || (klienCol ? 8 : 7);
    const lemburCol = findCol((l) => l.includes('lembur')) || (klienCol ? 9 : 8);
    const jadwalCol = findCol((l) => l.includes('jadwal')) || (klienCol ? 10 : 9);
    const teamCol = findCol((l) => l.includes('tim') || l.includes('crew')) || (klienCol ? 11 : 10);

    const roleColIdx = findCol((l) => l.includes('role') || l.includes('peran'));
    const koorColIdx = findCol((l) => l.includes('koordinator'));
    const kabidDukbisColIdx = findCol((l) => l.includes('dukbis'));
    const kabidColIdx = findCol((l) => (l.includes('kabid') && !l.includes('dukbis')) || l.includes('ka. up') || l.includes('kaup'));
    const kacabColIdx = findCol((l) => l.includes('kacab') || l.includes('kepala cabang'));
    const hasHierarchyColumns = Boolean(
      roleColIdx || koorColIdx || kabidColIdx || kabidDukbisColIdx || kacabColIdx
    );

    const upahCol = findCol((l) => l.includes('upah') || l.includes('gaji pokok'));
    const tunjCol = findCol((l) => l.includes('tunjangan'));

    const fallbackLokasiId = defaults?.lokasiId || '';
    const fallbackJadwalId = defaults?.tipeJadwalId || 'STEADY_DAY';

    const totalRows = sheet.rowCount;
    for (let i = headerRowIdx + 1; i <= totalRows; i++) {
      const row = sheet.getRow(i);
      const npp = this.readExcelCellText(row.getCell(nppCol).value);
      const nama = this.readExcelCellText(row.getCell(namaCol).value);
      if (!npp && !nama) continue;

      if (!npp) {
        errors.push(`Baris ${i}: NPP wajib diisi.`);
        continue;
      }
      if (!nama) {
        errors.push(`Baris ${i}: Nama Lengkap wajib diisi.`);
        continue;
      }

      const email =
        this.readExcelCellText(row.getCell(emailCol).value) || `${npp.toLowerCase()}@perusahaan.co.id`;
      const rawKat = (this.readExcelCellText(row.getCell(katCol).value) || 'PTT_PROJECT').toUpperCase();
      let kategori: 'PT' | 'PTT_REGULER' | 'PTT_PROJECT' = 'PTT_PROJECT';
      if (rawKat === 'PT') kategori = 'PT';
      else if (rawKat.includes('REG')) kategori = 'PTT_REGULER';

      const lokasiId = this.readExcelCellText(row.getCell(lokCol).value) || fallbackLokasiId;
      const klien = klienCol ? this.readExcelCellText(row.getCell(klienCol).value) || undefined : undefined;
      const jabatan = this.readExcelCellText(row.getCell(jabCol).value) || 'Staff Operasional';
      const golongan = this.readExcelCellText(row.getCell(golCol).value) || 'II/A';
      const rawLembur = (this.readExcelCellText(row.getCell(lemburCol).value) || 'YA').toUpperCase();
      const tipeJadwalId = this.readExcelCellText(row.getCell(jadwalCol).value) || fallbackJadwalId;
      const teamId = this.readExcelCellText(row.getCell(teamCol).value) || undefined;

      const rawRoles = roleColIdx ? this.readExcelCellText(row.getCell(roleColIdx).value) : '';
      const roles = roleColIdx && rawRoles !== '' ? this.parseRolesText(rawRoles) : undefined;
      const koordinatorNpp = koorColIdx ? this.readExcelCellText(row.getCell(koorColIdx).value) : undefined;
      const kabidNpp = kabidColIdx ? this.readExcelCellText(row.getCell(kabidColIdx).value) : undefined;
      const kabidDukbisNpp = kabidDukbisColIdx
        ? this.readExcelCellText(row.getCell(kabidDukbisColIdx).value)
        : undefined;
      const kacabNpp = kacabColIdx ? this.readExcelCellText(row.getCell(kacabColIdx).value) : undefined;

      const rawUpahVal = upahCol ? row.getCell(upahCol).value : undefined;
      const rawUpahText = upahCol ? this.readExcelCellText(rawUpahVal) : '';
      const upahPokok =
        upahCol && rawUpahText !== '' ? this.readExcelCellNumber(rawUpahVal, 0) : undefined;

      const rawTunjVal = tunjCol ? row.getCell(tunjCol).value : undefined;
      const rawTunjText = tunjCol ? this.readExcelCellText(rawTunjVal) : '';
      const tunjanganTetap =
        tunjCol && rawTunjText !== '' ? this.readExcelCellNumber(rawTunjVal, 0) : undefined;

      const berhakLembur = rawLembur === 'YA' || rawLembur === 'TRUE' || rawLembur === '1';

      rows.push({
        npp,
        nama,
        email,
        kategori,
        lokasiId,
        klien,
        jabatan,
        golongan,
        berhakLembur,
        tipeJadwalId,
        teamId,
        roles,
        koordinatorNpp,
        kabidNpp,
        kabidDukbisNpp,
        kacabNpp,
        hasHierarchyColumns,
        upahPokok,
        tunjanganTetap,
      });
    }

    return {
      success: errors.length === 0 || rows.length > 0,
      data: rows,
      errors,
    };
  }

  /**
   * Export Laporan Rekapitulasi Eksekutif (Harian / Bulanan / Tahunan)
   */
  public static async generateExecutiveRecapExcel(
    title: string,
    periodLabel: string,
    filterInfo: string,
    rowsData: Array<{
      npp: string;
      nama: string;
      site: string;
      kategori: string;
      jadwal: string;
      hadir: number;
      terlambat: number;
      alpha: number;
      totalJamLembur: number;
      nominalLembur: number;
      warningStatus?: string;
    }>,
    includeNominal: boolean = true
  ): Promise<Uint8Array> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Sistem Eksekutif Monitoring';
    const sheet = workbook.addWorksheet('Rekap Monitoring');

    // Title
    sheet.mergeCells('A1:K1');
    const t = sheet.getCell('A1');
    t.value = title.toUpperCase();
    t.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    t.alignment = { horizontal: 'center' };

    sheet.mergeCells('A2:K2');
    const sub = sheet.getCell('A2');
    sub.value = `Periode: ${periodLabel} | ${filterInfo}`;
    sub.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF475569' } };
    sub.alignment = { horizontal: 'center' };

    sheet.addRow([]); // Blank

    const headers = [
      'No',
      'NPP',
      'Nama Pegawai',
      'Site / Lokasi',
      'Kategori',
      'Jadwal',
      'Hari Hadir',
      'Terlambat',
      'Tidak Hadir (Alpha)',
      'Total Jam Lembur',
      ...(includeNominal ? ['Nominal Lembur (Rp)'] : []),
      'Status Regulasi',
    ];

    const hRow = sheet.addRow(headers);
    hRow.height = 24;
    hRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F172A' },
      };
      cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    rowsData.forEach((item, idx) => {
      const rowArr = [
        idx + 1,
        item.npp,
        item.nama,
        item.site,
        item.kategori,
        item.jadwal,
        item.hadir,
        item.terlambat,
        item.alpha,
        item.totalJamLembur,
        ...(includeNominal ? [item.nominalLembur] : []),
        item.warningStatus || 'Normal',
      ];
      const r = sheet.addRow(rowArr);
      r.height = 20;
      r.getCell(1).alignment = { horizontal: 'center' };
      r.getCell(2).alignment = { horizontal: 'center' };
      r.getCell(7).alignment = { horizontal: 'center' };
      r.getCell(8).alignment = { horizontal: 'center' };
      r.getCell(9).alignment = { horizontal: 'center' };
      r.getCell(10).alignment = { horizontal: 'center' };

      if (includeNominal) {
        r.getCell(11).numFmt = '#,##0';
      }

      // Warning color highlighting
      if (item.totalJamLembur >= 80) {
        r.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        r.getCell(10).font = { color: { argb: 'FFDC2626' }, bold: true };
      } else if (item.totalJamLembur >= 72) {
        r.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        r.getCell(10).font = { color: { argb: 'FFD97706' }, bold: true };
      }
    });

    sheet.columns = [
      { width: 6 },
      { width: 14 },
      { width: 28 },
      { width: 22 },
      { width: 16 },
      { width: 22 },
      { width: 12 },
      { width: 12 },
      { width: 18 },
      { width: 18 },
      ...(includeNominal ? [{ width: 22 }] : []),
      { width: 20 },
    ];

    const buf = await workbook.xlsx.writeBuffer();
    return new Uint8Array(buf);
  }

  /**
   * Helper untuk konversi nomor kolom (1-based) menjadi huruf kolom Excel (e.g. 1 -> A, 27 -> AA)
   */
  public static getColumnLetter(colIndex: number): string {
    let temp: number;
    let letter = '';
    while (colIndex > 0) {
      temp = (colIndex - 1) % 26;
      letter = String.fromCharCode(temp + 65) + letter;
      colIndex = Math.floor((colIndex - temp - 1) / 26);
    }
    return letter;
  }

  /**
   * Menghasilkan file Excel (.xlsx) Rekap Bulanan Resmi
   * Mengikuti format presisi "Daftar Absensi Pegawai PTT Proyek - PT SUCOFINDO (PERSERO) CABANG SANGATTA"
   */
  public static async generatePttProyekMonthlyRecapExcel(params: {
    month: number;
    year: number;
    cabangNama?: string;
    filterLokasiId?: string;
    filterKlien?: string;
    filterTeamId?: string;
    employees: Employee[];
    locations: Location[];
    teams: Team[];
    schedules: Schedule[];
    attendances: Attendance[];
    rosters: Roster[];
  }): Promise<{ uint8Array: Uint8Array; fileName: string }> {
    const {
      month,
      year,
      cabangNama = 'CABANG SANGATTA',
      filterLokasiId = 'ALL',
      filterKlien = 'ALL',
      filterTeamId = 'ALL',
      employees,
      locations,
      teams,
      schedules,
      attendances,
      rosters,
    } = params;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'PT SUCOFINDO (PERSERO) - Sistem Presensi';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Rekap Absensi PTT Proyek', {
      views: [
        {
          state: 'frozen',
          xSplit: 6, // Freeze cols A to F (Col G adalah kolom scrolling pertama)
          ySplit: 5, // Freeze rows 1 to 5 (Row 6 adalah baris data scrolling pertama)
          topLeftCell: 'G6',
          activeCell: 'G6',
          showGridLines: true,
        },
      ],
      pageSetup: {
        orientation: 'landscape',
        paperSize: 9, // A4
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: '4:5',
      },
    });

    const daysInMonth = new Date(year, month, 0).getDate();
    const todayStr = RosterGenerator.formatDate(new Date());

    // 1. Baris 1: Judul Laporan (Font 14 Bold Merged A1:AP1)
    sheet.mergeCells('A1:AP1');
    const titleCell = sheet.getCell('A1');
    titleCell.value = `DAFTAR ABSENSI PEGAWAI PTT PROYEK - PT SUCOFINDO (PERSERO) ${cabangNama.toUpperCase()}`;
    titleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(1).height = 28;

    // 2. Baris 2: Label Bulan & Legenda
    const firstDayDateStr = `${year}-${String(month).padStart(2, '0')}-01`;
    sheet.getCell('A2').value = 'Bulan (isi tanggal 1 bulan...):';
    sheet.getCell('A2').font = { name: 'Arial', size: 9, bold: true };
    sheet.getCell('A2').alignment = { vertical: 'middle' };

    const dateCell = sheet.getCell('B2');
    dateCell.value = firstDayDateStr;
    dateCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF0284C7' } };
    dateCell.alignment = { vertical: 'middle', horizontal: 'center' };

    sheet.mergeCells('D2:AP2');
    const legendCell = sheet.getCell('D2');
    legendCell.value = 'Kode: H=Hadir   S=Sakit   A=Alpa   L=Libur/Off';
    legendCell.font = { name: 'Arial', size: 9, bold: true, italic: true, color: { argb: 'FF334155' } };
    legendCell.alignment = { vertical: 'middle', horizontal: 'right' };
    sheet.getRow(2).height = 22;

    // Baris 3: Spacing
    sheet.getRow(3).height = 10;

    // 3. Baris 4-5: Header 2 Baris (#1F3864 Navy Latar, Teks Putih Tebal Font 9)
    const row4 = sheet.getRow(4);
    const row5 = sheet.getRow(5);
    row4.height = 21.75;
    row5.height = 20;

    // Merge vertikal kolom identitas dan total
    sheet.mergeCells('A4:A5');
    sheet.getCell('A4').value = 'NO';

    sheet.mergeCells('B4:B5');
    sheet.getCell('B4').value = 'NPP';

    sheet.mergeCells('C4:C5');
    sheet.getCell('C4').value = 'NAMA';

    sheet.mergeCells('D4:D5');
    sheet.getCell('D4').value = 'JABATAN';

    sheet.mergeCells('E4:E5');
    sheet.getCell('E4').value = 'LOKASI';

    sheet.mergeCells('F4:F5');
    sheet.getCell('F4').value = 'KLIEN / PERUSAHAAN';

    sheet.mergeCells('AL4:AL5');
    sheet.getCell('AL4').value = 'HADIR';

    sheet.mergeCells('AM4:AM5');
    sheet.getCell('AM4').value = 'SAKIT';

    sheet.mergeCells('AN4:AN5');
    sheet.getCell('AN4').value = 'ALPA';

    sheet.mergeCells('AO4:AO5');
    sheet.getCell('AO4').value = 'LIBUR';

    sheet.mergeCells('AP4:AP5');
    sheet.getCell('AP4').value = 'CATATAN DATA';

    const shortDayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const weekendDaysSet = new Set<number>();

    // Setup 31 Kolom Tanggal (Cols 7 to 37: Col G sampai Col AK)
    for (let day = 1; day <= 31; day++) {
      const colIdx = 6 + day;
      const c4 = sheet.getCell(4, colIdx);
      const c5 = sheet.getCell(5, colIdx);

      if (day <= daysInMonth) {
        const dObj = new Date(year, month - 1, day);
        const dayOfWeek = dObj.getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
        if (isWeekend) weekendDaysSet.add(day);

        c4.value = shortDayNames[dayOfWeek];
        c5.value = day;

        if (isWeekend) {
          c4.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4B084' } };
          c4.font = { name: 'Arial', size: 8, bold: true, color: { argb: 'FF000000' } };
          c5.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4B084' } };
          c5.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF000000' } };
        } else {
          c4.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
          c4.font = { name: 'Arial', size: 8, bold: true, color: { argb: 'FFFFFFFF' } };
          c5.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
          c5.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
        }
      } else {
        // Tanggal di luar bulan bersangkutan (e.g. tgl 29-31 di Feb)
        c4.value = '';
        c5.value = day;
        c4.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF808080' } };
        c4.font = { name: 'Arial', size: 8, color: { argb: 'FFFFFFFF' } };
        c5.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF808080' } };
        c5.font = { name: 'Arial', size: 8, color: { argb: 'FFFFFFFF' } };
      }
    }

    // Apply header style to identity & total columns
    const staticHeaderCols = [1, 2, 3, 4, 5, 6, 38, 39, 40, 41, 42];
    for (const cIdx of staticHeaderCols) {
      const c4 = sheet.getCell(4, cIdx);
      const c5 = sheet.getCell(5, cIdx);
      const style = {
        fill: { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF1F3864' } },
        font: { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } },
        alignment: { vertical: 'middle' as const, horizontal: 'center' as const, wrapText: true },
        border: {
          top: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
        },
      };
      Object.assign(c4, style);
      Object.assign(c5, style);
    }

    for (let c = 7; c <= 37; c++) {
      const c4 = sheet.getCell(4, c);
      const c5 = sheet.getCell(5, c);
      c4.alignment = { vertical: 'middle', horizontal: 'center' };
      c5.alignment = { vertical: 'middle', horizontal: 'center' };
      const border = {
        top: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
      };
      c4.border = border;
      c5.border = border;
    }

    // Lebar kolom sesuai spesifikasi
    sheet.columns = [
      { width: 5 },  // 1: NO
      { width: 11 }, // 2: NPP (teks)
      { width: 30 }, // 3: NAMA
      { width: 34 }, // 4: JABATAN
      { width: 15 }, // 5: LOKASI
      { width: 22 }, // 6: KLIEN / PERUSAHAAN
      ...Array.from({ length: 31 }, () => ({ width: 3.6 })), // 7-37: Tgl 1-31 (lebar sempit 3.6)
      { width: 7 },  // 38: HADIR
      { width: 7 },  // 39: SAKIT
      { width: 7 },  // 40: ALPA
      { width: 7 },  // 41: LIBUR
      { width: 45 }, // 42: CATATAN DATA
    ];

    // 4. Filter & Urutkan Pegawai
    // Hanya pegawai AKTIF pada periode bersangkutan
    const activeEmployees = employees.filter((emp) => {
      if (!emp.aktif) return false;
      if (filterLokasiId !== 'ALL' && emp.lokasiId !== filterLokasiId) return false;
      if (filterKlien !== 'ALL' && emp.klien !== filterKlien) return false;
      if (filterTeamId !== 'ALL' && emp.teamId !== filterTeamId) return false;
      return true;
    });

    // Urutkan berdasarkan Lokasi lalu Nama
    const locMap = new Map<string, string>();
    locations.forEach((l) => locMap.set(l.id, l.nama));

    activeEmployees.sort((a, b) => {
      const locA = locMap.get(a.lokasiId) || '';
      const locB = locMap.get(b.lokasiId) || '';
      const locComp = locA.localeCompare(locB);
      if (locComp !== 0) return locComp;
      return a.nama.localeCompare(b.nama);
    });

    // Deteksi NPP ganda untuk audit integritas
    const nppCounts = new Map<string, number>();
    employees.forEach((e) => {
      if (e.npp) {
        const val = e.npp.trim();
        nppCounts.set(val, (nppCounts.get(val) || 0) + 1);
      }
    });

    // Populate Data Baris 6 dan seterusnya
    let currentRowIdx = 6;
    const borderDataCell = {
      top: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
    };

    activeEmployees.forEach((emp, empIdx) => {
      const r = sheet.getRow(currentRowIdx);
      r.height = 19;

      const locNama = locMap.get(emp.lokasiId) || emp.lokasiId;
      const warnings: string[] = [];
      if (emp.npp && (nppCounts.get(emp.npp.trim()) || 0) > 1) {
        warnings.push('NPP ganda');
      }
      if (!emp.jabatan || emp.jabatan.trim() === '') {
        warnings.push('Jabatan belum terisi');
      }
      if (!emp.lokasiId) {
        warnings.push('Lokasi belum ditentukan');
      }
      if (!emp.klien) {
        warnings.push('Klien belum terisi');
      }
      if (emp.statusKerja && emp.statusKerja !== 'AKTIF') {
        warnings.push(`Status ${emp.statusKerja} masih tercatat aktif`);
      }
      const hasWarning = warnings.length > 0;

      // Col A: NO
      const cellNo = r.getCell(1);
      cellNo.value = empIdx + 1;
      cellNo.alignment = { horizontal: 'center', vertical: 'middle' };

      // Col B: NPP (Disimpan sebagai TEKS agar angka 0 di depan tidak hilang)
      const cellNpp = r.getCell(2);
      cellNpp.value = String(emp.npp);
      cellNpp.numFmt = '@';
      cellNpp.alignment = { horizontal: 'center', vertical: 'middle' };

      // Col C: NAMA
      const cellNama = r.getCell(3);
      cellNama.value = emp.nama;
      cellNama.alignment = { horizontal: 'left', vertical: 'middle' };
      if (hasWarning) {
        cellNama.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFF2CC' }, // Kuning muda indikator warning
        };
      }

      // Col D: JABATAN
      const cellJab = r.getCell(4);
      cellJab.value = emp.jabatan || '-';
      cellJab.alignment = { horizontal: 'left', vertical: 'middle' };

      // Col E: LOKASI
      const cellLoc = r.getCell(5);
      cellLoc.value = locNama;
      cellLoc.alignment = { horizontal: 'left', vertical: 'middle' };

      // Col F: KLIEN
      const cellKlien = r.getCell(6);
      cellKlien.value = emp.klien || '-';
      cellKlien.alignment = { horizontal: 'left', vertical: 'middle' };

      // Team & Schedule for roster calculation
      const team = emp.teamId ? teams.find((t) => t.id === emp.teamId) : undefined;

      // Cols 7 to 37: 31 Daily Attendance Codes
      for (let day = 1; day <= 31; day++) {
        const colIdx = 6 + day;
        const cell = r.getCell(colIdx);
        cell.alignment = { horizontal: 'center', vertical: 'middle' };

        if (day > daysInMonth) {
          // Tanggal di luar bulan bersangkutan: abu-abu
          cell.value = '';
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF808080' },
          };
        } else {
          const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const isWeekend = weekendDaysSet.has(day);

          // Data Validation dropdown H, S, A, L
          cell.dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: ['"H,S,A,L"'],
            showErrorMessage: true,
            errorTitle: 'Kode Tidak Valid',
            error: 'Gunakan kode presensi: H (Hadir), S (Sakit), A (Alpa), atau L (Libur/Off).',
          };

          const isFuture = dateStr > todayStr;
          if (isFuture) {
            cell.value = '';
            if (isWeekend) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4B084' } };
            }
          } else {
            // Hitung kode status harian
            let code = '';
            const att = attendances.find((a) => a.employeeId === emp.id && a.tanggalShift === dateStr);

            if (att && att.clockInAt) {
              code = 'H';
            } else if (att && att.status === 'SAKIT') {
              code = 'S';
            } else if (att && att.status === 'ALPHA') {
              code = 'A';
            } else {
              // Roster check
              const ros = rosters.find((ro) => ro.employeeId === emp.id && ro.tanggal === dateStr);
              const schKey = team?.jadwalId || emp.tipeJadwalId;
              const schedule = schedules.find(
                (s) => s.id === schKey || s.kode === schKey || (s as any)._id === schKey
              );
              const shiftRes = RosterGenerator.hitungShiftHarian(dateStr, emp.tipeJadwalId, team, ros, schedule);
              const isHolidayDay = db.isHoliday(dateStr, emp.lokasiId);
              if (isHolidayDay || shiftRes.isLibur || shiftRes.shift === 'OFF') {
                code = 'L';
              } else {
                code = 'A'; // Hari kerja roster tanpa presensi/sakit -> ALPA
              }
            }

            cell.value = code;

            // Pewarnaan kode status
            if (code === 'A') {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
              cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF9C0006' } };
            } else if (code === 'S') {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } };
              cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF9C6500' } };
            } else if (isWeekend) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4B084' } };
            }
          }
        }
      }

      // Cols 38 to 41: TOTAL via Rumus Excel COUNTIF
      // HADIR
      r.getCell(38).value = { formula: `COUNTIF(G${currentRowIdx}:AK${currentRowIdx},"H")` };
      r.getCell(38).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(38).font = { name: 'Arial', size: 9, bold: true };

      // SAKIT
      r.getCell(39).value = { formula: `COUNTIF(G${currentRowIdx}:AK${currentRowIdx},"S")` };
      r.getCell(39).alignment = { horizontal: 'center', vertical: 'middle' };

      // ALPA
      r.getCell(40).value = { formula: `COUNTIF(G${currentRowIdx}:AK${currentRowIdx},"A")` };
      r.getCell(40).alignment = { horizontal: 'center', vertical: 'middle' };

      // LIBUR
      r.getCell(41).value = { formula: `COUNTIF(G${currentRowIdx}:AK${currentRowIdx},"L")` };
      r.getCell(41).alignment = { horizontal: 'center', vertical: 'middle' };

      // Col 42: CATATAN DATA
      const cellWarn = r.getCell(42);
      cellWarn.value = warnings.join('; ');
      cellWarn.font = { name: 'Arial', size: 8, italic: true, color: { argb: 'FFDC2626' } };
      cellWarn.alignment = { horizontal: 'left', vertical: 'middle' };

      // Apply borders and base font
      r.eachCell((c) => {
        if (!c.font) c.font = { name: 'Arial', size: 9 };
        c.border = borderDataCell;
      });

      currentRowIdx++;
    });

    const lastDataRowIdx = currentRowIdx - 1;

    // 5. Baris TOTAL (Jumlah Per Kolom)
    const totalRow = sheet.getRow(currentRowIdx);
    totalRow.height = 22;
    sheet.mergeCells(`A${currentRowIdx}:F${currentRowIdx}`);
    const totLabel = totalRow.getCell(1);
    totLabel.value = 'TOTAL';
    totLabel.font = { name: 'Arial', size: 9, bold: true };
    totLabel.alignment = { horizontal: 'center', vertical: 'middle' };

    // Total Hadir per tanggal (Cols G to AK)
    for (let day = 1; day <= 31; day++) {
      const colIdx = 6 + day;
      const colLetter = ExcelExportService.getColumnLetter(colIdx);
      const c = totalRow.getCell(colIdx);
      if (day <= daysInMonth && lastDataRowIdx >= 6) {
        c.value = { formula: `COUNTIF(${colLetter}6:${colLetter}${lastDataRowIdx},"H")` };
      } else {
        c.value = '';
      }
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      c.font = { name: 'Arial', size: 8, bold: true };
    }

    if (lastDataRowIdx >= 6) {
      totalRow.getCell(38).value = { formula: `SUM(AL6:AL${lastDataRowIdx})` };
      totalRow.getCell(39).value = { formula: `SUM(AM6:AM${lastDataRowIdx})` };
      totalRow.getCell(40).value = { formula: `SUM(AN6:AN${lastDataRowIdx})` };
      totalRow.getCell(41).value = { formula: `SUM(AO6:AO${lastDataRowIdx})` };
    } else {
      totalRow.getCell(38).value = 0;
      totalRow.getCell(39).value = 0;
      totalRow.getCell(40).value = 0;
      totalRow.getCell(41).value = 0;
    }

    for (let col = 38; col <= 41; col++) {
      const c = totalRow.getCell(col);
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      c.font = { name: 'Arial', size: 9, bold: true };
    }

    totalRow.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      c.border = {
        top: { style: 'double', color: { argb: 'FF1F3864' } },
        bottom: { style: 'double', color: { argb: 'FF1F3864' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    currentRowIdx++;

    // 6. Baris Ringkasan Per Lokasi
    const uniqueLocations = Array.from(
      new Set(activeEmployees.map((e) => locMap.get(e.lokasiId) || e.lokasiId))
    );

    for (const locName of uniqueLocations) {
      const locRow = sheet.getRow(currentRowIdx);
      locRow.height = 20;
      sheet.mergeCells(`A${currentRowIdx}:F${currentRowIdx}`);
      const cLabel = locRow.getCell(1);
      cLabel.value = `RINGKASAN LOKASI: ${locName.toUpperCase()}`;
      cLabel.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF1E293B' } };
      cLabel.alignment = { horizontal: 'left', vertical: 'middle' };

      if (lastDataRowIdx >= 6) {
        locRow.getCell(38).value = { formula: `SUMIF(E6:E${lastDataRowIdx},"${locName}",AL6:AL${lastDataRowIdx})` };
        locRow.getCell(39).value = { formula: `SUMIF(E6:E${lastDataRowIdx},"${locName}",AM6:AM${lastDataRowIdx})` };
        locRow.getCell(40).value = { formula: `SUMIF(E6:E${lastDataRowIdx},"${locName}",AN6:AN${lastDataRowIdx})` };
        locRow.getCell(41).value = { formula: `SUMIF(E6:E${lastDataRowIdx},"${locName}",AO6:AO${lastDataRowIdx})` };
      } else {
        locRow.getCell(38).value = 0;
        locRow.getCell(39).value = 0;
        locRow.getCell(40).value = 0;
        locRow.getCell(41).value = 0;
      }

      for (let col = 38; col <= 41; col++) {
        const c = locRow.getCell(col);
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        c.font = { name: 'Arial', size: 8.5, bold: true };
      }

      locRow.eachCell((c) => {
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        c.border = borderDataCell;
      });

      currentRowIdx++;
    }

    // 7. Baris Catatan Kaki
    const noteRow = sheet.getRow(currentRowIdx);
    noteRow.height = 20;
    sheet.mergeCells(`A${currentRowIdx}:AP${currentRowIdx}`);
    const cellNote = noteRow.getCell(1);
    cellNote.value = 'Catatan: hanya pegawai AKTIF pada bulan bersangkutan. Sel kuning di kolom NAMA = data perlu dicek / diverifikasi oleh HC.';
    cellNote.font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF475569' } };
    cellNote.alignment = { horizontal: 'left', vertical: 'middle' };

    // 8. Conditional Formatting native di Excel untuk kode A (Merah) dan S (Kuning)
    if (lastDataRowIdx >= 6) {
      sheet.addConditionalFormatting({
        ref: `G6:AK${lastDataRowIdx}`,
        rules: [
          {
            priority: 1,
            type: 'cellIs',
            operator: 'equal',
            formulae: ['"A"'],
            style: {
              fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFC7CE' } },
              font: { color: { argb: 'FF9C0006' }, bold: true },
            },
          },
          {
            priority: 2,
            type: 'cellIs',
            operator: 'equal',
            formulae: ['"S"'],
            style: {
              fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFEB9C' } },
              font: { color: { argb: 'FF9C6500' }, bold: true },
            },
          },
        ],
      });
    }

    const cleanCabang = cabangNama.replace(/[^a-zA-Z0-9]/g, '_');
    const periodStr = `${year}-${String(month).padStart(2, '0')}`;
    const fileName = `Rekap_Absensi_PTT_Proyek_${cleanCabang}_${periodStr}.xlsx`;

    const buf = await workbook.xlsx.writeBuffer();
    return {
      uint8Array: new Uint8Array(buf),
      fileName,
    };
  }
}
