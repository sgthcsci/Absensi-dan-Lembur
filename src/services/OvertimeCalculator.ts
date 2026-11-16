/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DayType, OvertimeRate, OvertimeResult, OvertimeDetailTier } from '../types';

/**
 * Default Overtime Rates according to PP 36/2021 & Kepmenaker 102/MEN/VI/2004
 */
export const DEFAULT_OVERTIME_RATES: OvertimeRate[] = [
  // Hari Kerja Biasa: jam 1 = 1.5x, jam 2 dst = 2.0x
  { id: 'rate-kb-1', jenisHari: 'KERJA_BIASA', jamDari: 0, jamSampai: 1, pengali: 1.5 },
  { id: 'rate-kb-2', jenisHari: 'KERJA_BIASA', jamDari: 1, jamSampai: 24, pengali: 2.0 },

  // Hari Libur 5 Hari Kerja (Sabtu/Minggu/Libur Nasional): jam 1-8 = 2x, jam 9 = 3x, jam 10+ = 4x
  { id: 'rate-l5-1', jenisHari: 'LIBUR_5_HARI', jamDari: 0, jamSampai: 8, pengali: 2.0 },
  { id: 'rate-l5-2', jenisHari: 'LIBUR_5_HARI', jamDari: 8, jamSampai: 9, pengali: 3.0 },
  { id: 'rate-l5-3', jenisHari: 'LIBUR_5_HARI', jamDari: 9, jamSampai: 24, pengali: 4.0 },

  // Hari Libur 6 Hari Kerja (Minggu/Libur Nasional): jam 1-7 = 2x, jam 8 = 3x, jam 9+ = 4x
  { id: 'rate-l6-1', jenisHari: 'LIBUR_6_HARI', jamDari: 0, jamSampai: 7, pengali: 2.0 },
  { id: 'rate-l6-2', jenisHari: 'LIBUR_6_HARI', jamDari: 7, jamSampai: 8, pengali: 3.0 },
  { id: 'rate-l6-3', jenisHari: 'LIBUR_6_HARI', jamDari: 8, jamSampai: 24, pengali: 4.0 },
];

export interface CalculateOvertimeParams {
  upahPokok: number;
  tunjanganTetap: number;
  jamDisetujui: number;
  jamAktual: number;
  jenisHari: DayType;
  customRates?: OvertimeRate[];
}

export class OvertimeCalculator {
  /**
   * Menghitung upah per jam sesuai ketentuan regulasi:
   * Upah 1 jam = 1/173 x (upahPokok + tunjanganTetap)
   * Hanya komponen upah tetap yang diperhitungkan.
   */
  public static hitungUpahPerJam(upahPokok: number, tunjanganTetap: number): number {
    const totalGajiTetap = Math.max(0, upahPokok) + Math.max(0, tunjanganTetap);
    return Math.round((totalGajiTetap / 173) * 100) / 100;
  }

  /**
   * Menghitung pengali untuk jam tertentu (1-indexed atau jam ke-N)
   * berdasarkan tabel overtimeRates yang dikonfigurasi HC.
   */
  public static dapatkanPengali(
    jamKe: number, // 1, 2, 3...
    jenisHari: DayType,
    rates: OvertimeRate[] = DEFAULT_OVERTIME_RATES
  ): number {
    const relevantRates = rates.filter((r) => r.jenisHari === jenisHari);
    // Jam ke-N berarti interval waktu [jamKe - 1, jamKe]
    const jamStart = jamKe - 1;
    const matched = relevantRates.find((r) => jamStart >= r.jamDari && jamStart < r.jamSampai);

    if (matched) {
      return matched.pengali;
    }

    // Fallback regulasi jika tidak ditemukan di rates
    if (jenisHari === 'KERJA_BIASA') {
      return jamKe === 1 ? 1.5 : 2.0;
    } else if (jenisHari === 'LIBUR_5_HARI') {
      if (jamKe <= 8) return 2.0;
      if (jamKe === 9) return 3.0;
      return 4.0;
    } else {
      // LIBUR_6_HARI
      if (jamKe <= 7) return 2.0;
      if (jamKe === 8) return 3.0;
      return 4.0;
    }
  }

  /**
   * Menghitung total jam lembur yang dibayar dan nominal rupiah:
   * jamDibayar = MIN(jamDisetujui, jamAktual)
   * Dilengkapi rincian per jam.
   */
  public static hitungLembur(params: CalculateOvertimeParams): OvertimeResult {
    const { upahPokok, tunjanganTetap, jamDisetujui, jamAktual, jenisHari, customRates } = params;

    const upahPerJam = this.hitungUpahPerJam(upahPokok, tunjanganTetap);
    // Batasi jam dibayar tidak melebihi persetujuan maupun kehadiran aktual
    const jamDibayar = Math.max(0, Math.min(jamDisetujui, jamAktual));

    const rincian: OvertimeDetailTier[] = [];
    let totalNominal = 0;
    const rates = customRates && customRates.length > 0 ? customRates : DEFAULT_OVERTIME_RATES;

    // Hitung per jam penuh dan pecahan desimal jika ada
    const fullHours = Math.floor(jamDibayar);
    const fractionalHour = jamDibayar - fullHours;

    for (let i = 1; i <= fullHours; i++) {
      const pengali = this.dapatkanPengali(i, jenisHari, rates);
      const nominalJam = Math.round(pengali * upahPerJam);
      rincian.push({
        jamKe: i,
        pengali,
        upahPerJam,
        nominal: nominalJam,
      });
      totalNominal += nominalJam;
    }

    // Pecahan jam terakhir (misal 2.5 jam)
    if (fractionalHour > 0) {
      const jamKe = fullHours + 1;
      const pengali = this.dapatkanPengali(jamKe, jenisHari, rates);
      const nominalPecahan = Math.round(fractionalHour * pengali * upahPerJam);
      rincian.push({
        jamKe,
        pengali,
        upahPerJam,
        nominal: nominalPecahan,
      });
      totalNominal += nominalPecahan;
    }

    return {
      jamDisetujui,
      jamAktual,
      jamDibayar,
      jenisHari,
      upahPerJam,
      rincian,
      nominal: Math.round(totalNominal),
    };
  }

  /**
   * Menghitung status batas jam lembur:
   * Batas regulasi: maks 4 jam/hari, 18 jam/minggu
   * Batas internal: warning kuning di 72 jam/bulan, merah di 80 jam/bulan
   */
  public static evaluasiBatasLembur(
    jamHariIni: number,
    totalJamMinggu: number,
    totalJamBulan: number
  ): {
    warningRegulasiHarian: boolean;
    warningRegulasiMingguan: boolean;
    warningInternalKuning: boolean;
    warningInternalMerah: boolean;
    pesan: string[];
  } {
    const pesan: string[] = [];

    const warningRegulasiHarian = jamHariIni > 4;
    const warningRegulasiMingguan = totalJamMinggu > 18;
    const warningInternalMerah = totalJamBulan >= 80;
    const warningInternalKuning = totalJamBulan >= 72 && totalJamBulan < 80;

    if (warningRegulasiHarian) {
      pesan.push(`Lembur hari ini (${jamHariIni} jam) melampaui batas regulasi 4 jam/hari.`);
    }
    if (warningRegulasiMingguan) {
      pesan.push(`Akumulasi lembur minggu ini (${totalJamMinggu} jam) melampaui batas 18 jam/minggu.`);
    }
    if (warningInternalMerah) {
      pesan.push(`PERINGATAN KRITIS: Akumulasi lembur bulan ini telah mencapai/melebihi batas internal 80 jam (${totalJamBulan} jam).`);
    } else if (warningInternalKuning) {
      pesan.push(`PERHATIAN: Akumulasi lembur bulan ini mendekati batas (${totalJamBulan}/80 jam).`);
    }

    return {
      warningRegulasiHarian,
      warningRegulasiMingguan,
      warningInternalKuning,
      warningInternalMerah,
      pesan,
    };
  }
}
