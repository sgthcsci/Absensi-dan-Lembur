/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Roster, ShiftType, Team, CyclePhase, Schedule } from '../types';

export interface RosterDayResult {
  tanggal: string; // YYYY-MM-DD
  shift: ShiftType;
  jamMulai?: string;
  jamSelesai?: string;
  isLibur: boolean;
  lemburOtomatisJam: number;
}

export class RosterGenerator {
  /**
   * Mengubah daftar CyclePhase menjadi array flat ShiftType
   */
  public static buildPolaFromPhases(phases: CyclePhase[]): ShiftType[] {
    const pola: ShiftType[] = [];
    for (const p of phases) {
      for (let i = 0; i < p.jumlahHari; i++) {
        pola.push(p.tipeShift);
      }
    }
    return pola;
  }

  /**
   * Menghasilkan teks deskripsi pola siklus yang mudah dibaca
   */
  public static describePhases(phases: CyclePhase[]): string {
    if (!phases || phases.length === 0) return 'Tanpa Siklus';
    const totalHari = phases.reduce((acc, p) => acc + (p.jumlahHari || 0), 0);
    const ringkasan = phases
      .map((p) => {
        const jam = p.jamMulai && p.jamSelesai ? ` (${p.jamMulai}-${p.jamSelesai})` : '';
        return `${p.jumlahHari} Hari ${p.namaFase || p.tipeShift}${jam}`;
      })
      .join(' ➔ ');
    return `${ringkasan} (Total ${totalHari} Hari)`;
  }

  /**
   * Menghitung selisih hari antara dua tanggal string (YYYY-MM-DD)
   */
  public static selisihHari(tanggalA: string, tanggalB: string): number {
    const msPerHari = 24 * 60 * 60 * 1000;
    const a = new Date(`${tanggalA}T00:00:00Z`).getTime();
    const b = new Date(`${tanggalB}T00:00:00Z`).getTime();
    return Math.floor((a - b) / msPerHari);
  }

  /**
   * Format Date to YYYY-MM-DD
   */
  public static formatDate(d: Date): string {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Helper memilih fase dari daftar CyclePhase berdasarkan indeks hari siklus
   */
  private static evaluateCyclePhases(
    tanggal: string,
    phases: CyclePhase[],
    tanggalAwalRotasi: string,
    offsetRotasi: number,
    fallbackAutoLembur: number = 2
  ): RosterDayResult | null {
    const totalHariSiklus = phases.reduce((acc, p) => acc + (p.jumlahHari || 0), 0);
    if (totalHariSiklus <= 0) return null;

    const selisih = this.selisihHari(tanggal, tanggalAwalRotasi);
    const hariSiklus = (((selisih + offsetRotasi) % totalHariSiklus) + totalHariSiklus) % totalHariSiklus;

    let akumulasi = 0;
    let activePhase: CyclePhase | undefined;
    for (const p of phases) {
      if (hariSiklus >= akumulasi && hariSiklus < akumulasi + p.jumlahHari) {
        activePhase = p;
        break;
      }
      akumulasi += p.jumlahHari;
    }

    if (!activePhase) return null;
    const isLibur = activePhase.tipeShift === 'OFF';
    return {
      tanggal,
      shift: activePhase.tipeShift,
      jamMulai: isLibur
        ? undefined
        : activePhase.jamMulai ||
          (activePhase.tipeShift === 'PAGI' ? '06:30' : activePhase.tipeShift === 'MALAM' ? '18:30' : '08:00'),
      jamSelesai: isLibur
        ? undefined
        : activePhase.jamSelesai ||
          (activePhase.tipeShift === 'PAGI' ? '18:30' : activePhase.tipeShift === 'MALAM' ? '06:30' : '17:00'),
      isLibur,
      lemburOtomatisJam: isLibur ? 0 : (activePhase.lemburOtomatisJam ?? fallbackAutoLembur),
    };
  }

  /**
   * Menghasilkan shift untuk satu hari berdasarkan Master Jadwal (Single Source of Truth) dan Offset Tim
   */
  public static hitungShiftHarian(
    tanggal: string,
    tipeJadwal: string,
    team?: Team,
    existingOverride?: Roster,
    schedule?: Schedule
  ): RosterDayResult {
    // 1. Cek jika terdapat manual override dari HC
    if (existingOverride && existingOverride.source === 'OVERRIDE') {
      const isLibur = existingOverride.shift === 'OFF';
      return {
        tanggal,
        shift: existingOverride.shift,
        jamMulai: existingOverride.jamMulai,
        jamSelesai: existingOverride.jamSelesai,
        isLibur,
        lemburOtomatisJam: 0,
      };
    }

    // 2. Logika jadwal STEADY_DAY (mengikuti jam & hari kerja dari Master Jadwal jika tersedia)
    const isSteadyDay = schedule ? schedule.kategori === 'STEADY_DAY' : tipeJadwal === 'STEADY_DAY';
    if (!team && isSteadyDay) {
      const dateObj = new Date(`${tanggal}T00:00:00`);
      const dayOfWeek = dateObj.getDay(); // 0: Minggu, 6: Sabtu
      const workDays = schedule?.hariKerjaPerMinggu ?? 5;
      const isOffDay =
        workDays >= 7 ? false : workDays === 6 ? dayOfWeek === 0 : dayOfWeek === 0 || dayOfWeek === 6;

      if (isOffDay) {
        return {
          tanggal,
          shift: 'OFF',
          isLibur: true,
          lemburOtomatisJam: 0,
        };
      }

      const normalPhase = schedule?.cyclePhases?.find((p) => p.tipeShift !== 'OFF');
      return {
        tanggal,
        shift: 'NORMAL',
        jamMulai: normalPhase?.jamMulai || schedule?.jamMulai || '08:00',
        jamSelesai: normalPhase?.jamSelesai || schedule?.jamSelesai || '17:00',
        isLibur: false,
        lemburOtomatisJam: normalPhase?.lemburOtomatisJam ?? schedule?.lemburOtomatisJam ?? 0,
      };
    }

    // 3. Logika Jadwal Shift berbasis Tim -> prioritaskan cyclePhases langsung dari Master Jadwal (Single Source of Truth)
    if (team) {
      const livePhases =
        schedule?.cyclePhases && schedule.cyclePhases.length > 0
          ? schedule.cyclePhases
          : team.cyclePhases && team.cyclePhases.length > 0
          ? team.cyclePhases
          : null;

      if (livePhases) {
        const res = this.evaluateCyclePhases(
          tanggal,
          livePhases,
          team.tanggalAwalRotasi,
          team.offsetRotasi,
          schedule?.lemburOtomatisJam ?? team.lemburOtomatisJam ?? 2
        );
        if (res) return res;
      }

      // Fallback: array pola langsung jika cyclePhases belum ada
      if (team.pola && team.pola.length > 0) {
        const selisih = this.selisihHari(tanggal, team.tanggalAwalRotasi);
        const panjangSiklus = team.pola.length;
        const indeks = (((selisih + team.offsetRotasi) % panjangSiklus) + panjangSiklus) % panjangSiklus;
        const shift = team.pola[indeks];

        const jamPagiStart = team.jamMulaiPagi || schedule?.jamMulai || '06:30';
        const jamPagiEnd = team.jamSelesaiPagi || schedule?.jamSelesai || '18:30';
        const jamMalamStart = team.jamMulaiMalam || '18:30';
        const jamMalamEnd = team.jamSelesaiMalam || '06:30';
        const autoSpl = schedule?.lemburOtomatisJam ?? team.lemburOtomatisJam ?? 2;

        if (shift === 'PAGI') {
          return {
            tanggal,
            shift: 'PAGI',
            jamMulai: jamPagiStart,
            jamSelesai: jamPagiEnd,
            isLibur: false,
            lemburOtomatisJam: autoSpl,
          };
        } else if (shift === 'MALAM') {
          return {
            tanggal,
            shift: 'MALAM',
            jamMulai: jamMalamStart,
            jamSelesai: jamMalamEnd,
            isLibur: false,
            lemburOtomatisJam: autoSpl,
          };
        } else {
          return {
            tanggal,
            shift: 'OFF',
            isLibur: true,
            lemburOtomatisJam: 0,
          };
        }
      }
    }

    // 4. Pegawai Shift Individual tanpa Tim: baca langsung Master Jadwal
    if (schedule?.cyclePhases && schedule.cyclePhases.length > 0) {
      const res = this.evaluateCyclePhases(
        tanggal,
        schedule.cyclePhases,
        '2026-01-01',
        0,
        schedule.lemburOtomatisJam ?? 0
      );
      if (res) return res;
    }

    // Default Fallback: Hari Kerja Normal (mengikuti Master Jadwal bila ada)
    const dateObj = new Date(`${tanggal}T00:00:00`);
    const dayOfWeek = dateObj.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) {
      return {
        tanggal,
        shift: 'OFF',
        isLibur: true,
        lemburOtomatisJam: 0,
      };
    }
    return {
      tanggal,
      shift: 'NORMAL',
      jamMulai: schedule?.jamMulai || '08:00',
      jamSelesai: schedule?.jamSelesai || '17:00',
      isLibur: false,
      lemburOtomatisJam: schedule?.lemburOtomatisJam ?? 0,
    };
  }

  /**
   * Membuat daftar roster otomatis untuk rentang tanggal tertentu (misal 7 hari, 1 bulan)
   */
  public static generateRosterRange(
    employeeId: string,
    tipeJadwal: string,
    startDate: string,
    endDate: string,
    team?: Team,
    existingOverrides: Roster[] = [],
    schedule?: Schedule
  ): Roster[] {
    const rosters: Roster[] = [];
    const overrideMap = new Map<string, Roster>();
    for (const ov of existingOverrides) {
      if (ov.employeeId === employeeId) {
        overrideMap.set(ov.tanggal, ov);
      }
    }

    let current = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);

    while (current <= end) {
      const tglStr = this.formatDate(current);
      const override = overrideMap.get(tglStr);
      const dayResult = this.hitungShiftHarian(tglStr, tipeJadwal, team, override, schedule);

      rosters.push({
        id: override ? override.id : `rst-${employeeId}-${tglStr}`,
        employeeId,
        tanggal: tglStr,
        shift: dayResult.shift,
        source: override ? 'OVERRIDE' : 'AUTO',
        jamMulai: dayResult.jamMulai,
        jamSelesai: dayResult.jamSelesai,
      });

      // Tambah 1 hari
      current.setDate(current.getDate() + 1);
    }

    return rosters;
  }

  /**
   * Menghasilkan pratinjau roster sebulan penuh untuk suatu tim (menggunakan Master Jadwal live bila diberikan)
   */
  public static previewTeamMonthly(
    team: Team,
    year: number,
    month: number, // 1-12
    schedule?: Schedule
  ): {
    tanggal: string;
    dayNumber: number;
    dayName: string;
    shift: ShiftType;
    jamMulai?: string;
    jamSelesai?: string;
    isLibur: boolean;
  }[] {
    const daysInMonth = new Date(year, month, 0).getDate();
    const results = [];
    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

    for (let day = 1; day <= daysInMonth; day++) {
      const dt = new Date(year, month - 1, day);
      const tglStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayResult = this.hitungShiftHarian(tglStr, team.jadwalId || 'SHIFT_4_3', team, undefined, schedule);

      results.push({
        tanggal: tglStr,
        dayNumber: day,
        dayName: dayNames[dt.getDay()],
        shift: dayResult.shift,
        jamMulai: dayResult.jamMulai,
        jamSelesai: dayResult.jamSelesai,
        isLibur: dayResult.isLibur,
      });
    }

    return results;
  }
}
