/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import { OvertimeCalculator } from '../services/OvertimeCalculator';

describe('OvertimeCalculator (PP 36/2021 & Kepmenaker 102/2004)', () => {
  const upahPokok = 4_500_000;
  const tunjanganTetap = 1_500_000;
  // Total gaji tetap = 6.000.000
  // Upah 1 jam = 6.000.000 / 173 = 34682.0809... => 34682.08
  const upahPerJam = OvertimeCalculator.hitungUpahPerJam(upahPokok, tunjanganTetap);

  it('menghitung upah per jam dengan pembagi 173 secara akurat', () => {
    expect(upahPerJam).toBeCloseTo(34682.08, 1);
  });

  it('Contoh Uji Wajib: 2 jam lembur hari kerja biasa = 3,5 x upah/jam', () => {
    const hasil = OvertimeCalculator.hitungLembur({
      upahPokok,
      tunjanganTetap,
      jamDisetujui: 2,
      jamAktual: 2,
      jenisHari: 'KERJA_BIASA',
    });

    expect(hasil.jamDibayar).toBe(2);
    expect(hasil.rincian.length).toBe(2);
    expect(hasil.rincian[0].pengali).toBe(1.5);
    expect(hasil.rincian[1].pengali).toBe(2.0);

    // Total pengali = 1.5 + 2.0 = 3.5
    const totalPengali = hasil.rincian.reduce((acc, curr) => acc + curr.pengali, 0);
    expect(totalPengali).toBe(3.5);

    const expectedNominal = Math.round(3.5 * upahPerJam);
    expect(hasil.nominal).toBe(expectedNominal);
  });

  it('menghitung lembur hari libur 5 hari kerja (jam 1-8: 2x, jam 9: 3x, jam 10+: 4x)', () => {
    const hasil = OvertimeCalculator.hitungLembur({
      upahPokok,
      tunjanganTetap,
      jamDisetujui: 10,
      jamAktual: 10,
      jenisHari: 'LIBUR_5_HARI',
    });

    expect(hasil.jamDibayar).toBe(10);
    expect(hasil.rincian.length).toBe(10);

    // 8 jam pertama = 8 x 2 = 16
    for (let i = 0; i < 8; i++) {
      expect(hasil.rincian[i].pengali).toBe(2.0);
    }
    // Jam ke-9 = 3x
    expect(hasil.rincian[8].pengali).toBe(3.0);
    // Jam ke-10 = 4x
    expect(hasil.rincian[9].pengali).toBe(4.0);

    // Total pengali = 16 + 3 + 4 = 23x
    const totalPengali = hasil.rincian.reduce((acc, curr) => acc + curr.pengali, 0);
    expect(totalPengali).toBe(23.0);
  });

  it('menghitung lembur hari libur 6 hari kerja (jam 1-7: 2x, jam 8: 3x, jam 9+: 4x)', () => {
    const hasil = OvertimeCalculator.hitungLembur({
      upahPokok,
      tunjanganTetap,
      jamDisetujui: 9,
      jamAktual: 9,
      jenisHari: 'LIBUR_6_HARI',
    });

    expect(hasil.jamDibayar).toBe(9);
    // Jam 1-7 = 2x
    for (let i = 0; i < 7; i++) {
      expect(hasil.rincian[i].pengali).toBe(2.0);
    }
    // Jam ke-8 = 3x
    expect(hasil.rincian[7].pengali).toBe(3.0);
    // Jam ke-9 = 4x
    expect(hasil.rincian[8].pengali).toBe(4.0);

    // Total pengali = 7*2 + 3 + 4 = 21x
    const totalPengali = hasil.rincian.reduce((acc, curr) => acc + curr.pengali, 0);
    expect(totalPengali).toBe(21.0);
  });

  it('jamDibayar mematuhi nilai minimum dari jam disetujui vs jam aktual', () => {
    // Pegawai mengajukan 4 jam, tapi absen aktual hanya hadir 2.5 jam
    const hasil1 = OvertimeCalculator.hitungLembur({
      upahPokok,
      tunjanganTetap,
      jamDisetujui: 4,
      jamAktual: 2.5,
      jenisHari: 'KERJA_BIASA',
    });
    expect(hasil1.jamDibayar).toBe(2.5);

    // Pegawai aktual 5 jam, tapi disetujui hanya 3 jam
    const hasil2 = OvertimeCalculator.hitungLembur({
      upahPokok,
      tunjanganTetap,
      jamDisetujui: 3,
      jamAktual: 5,
      jenisHari: 'KERJA_BIASA',
    });
    expect(hasil2.jamDibayar).toBe(3);
  });

  it('evaluasi batas lembur regulasi dan internal', () => {
    // Normal
    const normal = OvertimeCalculator.evaluasiBatasLembur(3, 12, 40);
    expect(normal.warningRegulasiHarian).toBe(false);
    expect(normal.warningInternalKuning).toBe(false);
    expect(normal.warningInternalMerah).toBe(false);

    // Warning Regulasi Harian > 4 jam
    const lebihHarian = OvertimeCalculator.evaluasiBatasLembur(5, 15, 50);
    expect(lebihHarian.warningRegulasiHarian).toBe(true);

    // Warning Internal Kuning >= 72 jam
    const mendekatiBatas = OvertimeCalculator.evaluasiBatasLembur(3, 14, 75);
    expect(mendekatiBatas.warningInternalKuning).toBe(true);
    expect(mendekatiBatas.warningInternalMerah).toBe(false);

    // Warning Internal Merah >= 80 jam
    const batasMaks = OvertimeCalculator.evaluasiBatasLembur(3, 14, 82);
    expect(batasMaks.warningInternalMerah).toBe(true);
  });
});
