/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Location } from '../types';

export interface GeofenceValidationResult {
  isWithinRadius: boolean;
  distanceMeter: number;
  maxRadiusMeter: number;
  pesan?: string;
}

export class GeofenceService {
  /**
   * Menghitung jarak antara 2 koordinat (lat, lng) menggunakan Formula Haversine dalam satuan METER.
   */
  public static hitungJarakMeter(
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number
  ): number {
    const R = 6371e3; // Radius bumi dalam meter
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lng2 - lng1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const jarak = R * c;

    return Math.round(jarak * 10) / 10;
  }

  /**
   * Validasi apakah koordinat pegawai berada di dalam radius lokasi kantor.
   */
  public static validasiLokasi(
    userLat: number,
    userLng: number,
    lokasi: Location
  ): GeofenceValidationResult {
    const distanceMeter = this.hitungJarakMeter(userLat, userLng, lokasi.lat, lokasi.lng);
    const isWithinRadius = distanceMeter <= lokasi.radiusMeter;

    return {
      isWithinRadius,
      distanceMeter,
      maxRadiusMeter: lokasi.radiusMeter,
      pesan: isWithinRadius
        ? 'Presensi berada dalam area lokasi kantor.'
        : 'Presensi di luar area lokasi kantor yang ditentukan!',
    };
  }

  /**
   * Menentukan `tanggalShift` yang tepat:
   * Tanggal shift adalah tanggal MULAI shift.
   * Untuk shift malam (misal mulai 18:30 atau 19:00 dan selesai esok paginya 06:30 atau 07:00),
   * jika pegawai melakukan clock out pada jam 00:00 - 09:00 pagi,
   * maka tanggalShift adalah tanggal KEMARIN (hari dimulainya shift).
   */
  public static tentukanTanggalShift(
    jamSekarang: Date,
    tipeShift: 'PAGI' | 'MALAM' | 'NORMAL' = 'NORMAL'
  ): string {
    const d = new Date(jamSekarang);
    const jam = d.getHours();

    // Jika shift malam dan saat ini adalah jam dini hari (00:00 s.d 09:00), tanggal shift adalah H-1
    if (tipeShift === 'MALAM' && jam < 12) {
      d.setDate(d.getDate() - 1);
    }

    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Menghasilkan token QR Dinamis per lokasi yang berganti setiap 5 menit
   */
  public static generateDynamicQrToken(lokasiId: string, secret: string = 'absensi-secret'): {
    token: string;
    expiresAt: number;
    intervalStep: number;
  } {
    const effectiveSecret = secret && secret.trim() ? secret.trim() : 'absensi-secret';
    const stepDurationMs = 5 * 60 * 1000; // 5 menit
    const now = Date.now();
    const intervalStep = Math.floor(now / stepDurationMs);
    const expiresAt = (intervalStep + 1) * stepDurationMs;

    // Token sederhana deterministic berbasis location, secret, dan intervalStep
    const raw = `${lokasiId}:${effectiveSecret}:${intervalStep}`;
    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
      hash = (hash << 5) - hash + raw.charCodeAt(i);
      hash |= 0;
    }
    const token = `QR-${lokasiId}-${Math.abs(hash).toString(36).toUpperCase()}-${intervalStep}`;

    return { token, expiresAt, intervalStep };
  }

  /**
   * Validasi token QR Dinamis (memperbolehkan window toleransi 1 interval sebelumnya untuk latensi jaringan)
   */
  public static validasiDynamicQrToken(
    tokenInput: string,
    lokasiId: string,
    secret: string = 'absensi-secret'
  ): boolean {
    const effectiveSecret = secret && secret.trim() ? secret.trim() : 'absensi-secret';
    const stepDurationMs = 5 * 60 * 1000;
    const now = Date.now();
    const currentStep = Math.floor(now / stepDurationMs);

    // Cek step sekarang dan step sebelumnya (-1)
    for (let step = currentStep - 1; step <= currentStep + 1; step++) {
      const raw = `${lokasiId}:${effectiveSecret}:${step}`;
      let hash = 0;
      for (let i = 0; i < raw.length; i++) {
        hash = (hash << 5) - hash + raw.charCodeAt(i);
        hash |= 0;
      }
      const expectedToken = `QR-${lokasiId}-${Math.abs(hash).toString(36).toUpperCase()}-${step}`;
      if (tokenInput.trim() === expectedToken) {
        return true;
      }
    }

    return false;
  }
}
