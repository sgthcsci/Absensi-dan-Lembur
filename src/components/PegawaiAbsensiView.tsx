/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Attendance,
  Employee,
  OvertimeHourlyItem,
  OvertimeRequest,
  OvertimeType,
  Roster,
  Schedule,
} from '../types';
import { db } from '../services/db';
import { AbsensiService } from '../services/AbsensiService';
import { LemburService } from '../services/LemburService';
import { HierarchyService } from '../services/HierarchyService';
import { GeofenceService } from '../services/GeofenceService';
import { ApiClient } from '../services/apiClient';
import { RosterGenerator } from '../services/RosterGenerator';
import { StorageService } from '../services/StorageService';
import { Pagination } from './Pagination';
import {
  MapPin,
  Camera,
  QrCode,
  Clock,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  FileText,
  Plus,
  Send,
  RefreshCw,
  Settings2,
  Edit3,
} from 'lucide-react';

interface PegawaiAbsensiViewProps {
  currentUser: Employee;
}

export const PegawaiAbsensiView: React.FC<PegawaiAbsensiViewProps> = ({
  currentUser,
}) => {
  const lokasi = db.getLocationById(currentUser.lokasiId) || db.getLocations()[0];
  const schedule = db.getScheduleById(currentUser.tipeJadwalId);

  // States
  const [currentGps, setCurrentGps] = useState<{ lat: number; lng: number; akurasi: number } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isFetchingGps, setIsFetchingGps] = useState<boolean>(false);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [qrTokenInput, setQrTokenInput] = useState<string>('');
  const [showQrInput, setShowQrInput] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Form SPL state
  const [showSplModal, setShowSplModal] = useState<boolean>(false);
  const [splTanggal, setSplTanggal] = useState<string>(RosterGenerator.formatDate(new Date()));
  const [splJamMulai, setSplJamMulai] = useState<string>('18:30');
  const [splJamSelesai, setSplJamSelesai] = useState<string>('20:30');
  const [splTipe, setSplTipe] = useState<OvertimeType>('RENCANA');
  const [splItems, setSplItems] = useState<OvertimeHourlyItem[]>([
    { jamKe: 1, kegiatan: 'Pengecekan operasional sistem & serah terima pekerjaan' },
    { jamKe: 2, kegiatan: 'Penyelesaian laporan kerja harian & monitoring berkala' },
  ]);

  // Modal Lengkapi Uraian Kegiatan SPL Otomatis Shift (DRAFT / MENUNGGU_KOORDINATOR)
  const [editingSplDetails, setEditingSplDetails] = useState<OvertimeRequest | null>(null);
  const [detailItems, setDetailItems] = useState<OvertimeHourlyItem[]>([]);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [isSavingDetails, setIsSavingDetails] = useState<boolean>(false);

  // Modal Konfirmasi Lembur Otomatis / Lembur Hari OFF saat Absen Pulang (Step ASK -> FILL_ITEMS)
  const [clockOutOvertimeModal, setClockOutOvertimeModal] = useState<{
    step: 'ASK' | 'FILL_ITEMS';
    mode: 'SHIFT_AUTO' | 'LIBUR_OFF';
    tanggal: string;
    jamMulai: string;
    jamSelesai: string;
    totalJam: number;
    existingDraftSpl?: OvertimeRequest;
    items: OvertimeHourlyItem[];
    error: string | null;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Calculate current shift & attendance
  const now = new Date();
  const todayStr = RosterGenerator.formatDate(now);
  const team = currentUser.teamId ? db.getTeamById(currentUser.teamId) : undefined;
  const effectiveSchedule = db.getScheduleById(team?.jadwalId || currentUser.tipeJadwalId) || schedule;
  const existingOverride = db.getRoster(currentUser.id, todayStr);
  const todayRoster = RosterGenerator.hitungShiftHarian(
    todayStr,
    currentUser.tipeJadwalId,
    team,
    existingOverride,
    effectiveSchedule
  );

  const shiftType = todayRoster.shift === 'OFF' ? 'NORMAL' : todayRoster.shift;
  const tanggalShift = GeofenceService.tentukanTanggalShift(now, shiftType);
  const shiftOverride =
    tanggalShift === todayStr ? existingOverride : db.getRoster(currentUser.id, tanggalShift);
  const activeShiftRoster =
    tanggalShift === todayStr
      ? todayRoster
      : RosterGenerator.hitungShiftHarian(
          tanggalShift,
          currentUser.tipeJadwalId,
          team,
          shiftOverride,
          effectiveSchedule
        );
  const isHolidayToday = db.isHoliday(tanggalShift, currentUser.lokasiId);
  const isOffOrHolidayShift = activeShiftRoster.isLibur || isHolidayToday;
  const isTodayOffOrHoliday = todayRoster.isLibur || db.isHoliday(todayStr, currentUser.lokasiId);
  const attendanceToday = db.getAttendanceByEmployeeAndDate(currentUser.id, tanggalShift);

  // Evaluasi jadwal & jenis tarif lembur untuk tanggal yang dipilih pada Form SPL Manual
  const splOverride = db.getRoster(currentUser.id, splTanggal);
  const splDayRoster = RosterGenerator.hitungShiftHarian(
    splTanggal,
    currentUser.tipeJadwalId,
    team,
    splOverride,
    effectiveSchedule
  );
  const splIsHoliday = db.isHoliday(splTanggal, currentUser.lokasiId);
  const splIsOffOrHoliday = splDayRoster.isLibur || splIsHoliday;
  const splPolaHari = effectiveSchedule?.hariKerjaPerMinggu === 6 ? '6 Hari Kerja' : '5 Hari Kerja';

  // 7-day schedule
  const next7Days = RosterGenerator.generateRosterRange(
    currentUser.id,
    currentUser.tipeJadwalId,
    todayStr,
    RosterGenerator.formatDate(new Date(Date.now() + 6 * 24 * 60 * 60 * 1000)),
    team,
    db.getRosters(),
    effectiveSchedule
  );

  // SPL List with Pagination (DRAFT diletakkan paling atas agar segera dilengkapi pegawai)
  const mySpls = db
    .getOvertimeRequests()
    .filter((s) => s.employeeId === currentUser.id)
    .sort((a, b) => {
      if (a.status === 'DRAFT' && b.status !== 'DRAFT') return -1;
      if (a.status !== 'DRAFT' && b.status === 'DRAFT') return 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  const draftAutoSpls = mySpls.filter((s) => s.status === 'DRAFT');
  const [splPage, setSplPage] = useState<number>(1);
  const splPageSize = 4;
  const paginatedSpls = mySpls.slice((splPage - 1) * splPageSize, splPage * splPageSize);

  // My Attendance History with Pagination
  const myAttendances = db
    .getAttendances()
    .filter((a) => a.employeeId === currentUser.id)
    .sort((a, b) => b.tanggalShift.localeCompare(a.tanggalShift));
  const [attPage, setAttPage] = useState<number>(1);
  const attPageSize = 5;
  const paginatedAttendances = myAttendances.slice((attPage - 1) * attPageSize, attPage * attPageSize);

  // Overtime accumulated
  const { jamHariIni, jamMingguIni, jamBulanIni } = LemburService.hitungAkumulasiJam(
    currentUser.id,
    todayStr
  );

  // Real GPS fetcher function
  const fetchRealGps = () => {
    if (!navigator.geolocation) {
      setGpsError('Browser tidak mendukung Geolocation GPS.');
      return;
    }

    setIsFetchingGps(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCurrentGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          akurasi: Math.round(pos.coords.accuracy),
        });
        setIsFetchingGps(false);
      },
      (err) => {
        setIsFetchingGps(false);
        if (err.code === 1) {
          setGpsError('Izin akses lokasi ditolak. Silakan izinkan akses lokasi pada browser Anda atau gunakan kode QR lokasi.');
        } else {
          setGpsError(`Gagal membaca GPS: ${err.message}. Pastikan GPS aktif atau gunakan QR lokasi.`);
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  };

  useEffect(() => {
    fetchRealGps();
  }, [currentUser.lokasiId]);

  // Handle Camera
  const startCamera = async () => {
    try {
      setCameraActive(true);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err: unknown) {
      console.warn('Gagal mengakses kamera webcam perangkat:', err);
      setMessage({
        type: 'error',
        text: 'Tidak dapat mengakses kamera perangkat. Pastikan izin kamera aktif pada browser.',
      });
      setCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const capturePhoto = async () => {
    if (videoRef.current) {
      try {
        const photoData = await StorageService.kompresFotoKlien(videoRef.current, 100);
        setCapturedPhoto(photoData);
        stopCamera();
      } catch (err) {
        console.error('Gagal kompres foto:', err);
      }
    }
  };

  // Distance calculation
  const distance =
    currentGps && lokasi
      ? GeofenceService.hitungJarakMeter(currentGps.lat, currentGps.lng, lokasi.lat, lokasi.lng)
      : null;
  const isInsideRadius = lokasi && distance !== null ? distance <= lokasi.radiusMeter : false;

  // Clock In Action - WAJIB FOTO & WAJIB LOKASI DALAM RADIUS
  const handleClockIn = async () => {
    setMessage(null);

    if (!lokasi) {
      setMessage({
        type: 'error',
        text: 'Lokasi kerja Anda belum dikonfigurasi oleh HC. Hubungi HC terlebih dahulu.',
      });
      return;
    }

    // 1. Validasi Wajib Foto Selfie
    if (!capturedPhoto) {
      setMessage({
        type: 'error',
        text: 'Presensi Masuk WAJIB mengambil foto selfie wajah menggunakan kamera depan terlebih dahulu!',
      });
      return;
    }

    // 2. Validasi Wajib Lokasi GPS
    if (!currentGps && !showQrInput) {
      setMessage({
        type: 'error',
        text: 'Presensi Masuk WAJIB mendeteksi lokasi GPS Anda di dalam radius kantor!',
      });
      return;
    }

    // 3. Validasi Radius Geofence atau Token QR Kantor
    if (showQrInput && !qrTokenInput.trim()) {
      setMessage({
        type: 'error',
        text: 'Masukkan atau pindai Token QR resmi yang tampil pada layar kios kantor terlebih dahulu!',
      });
      return;
    }

    if (!showQrInput && !isInsideRadius) {
      setMessage({
        type: 'error',
        text: 'Presensi Masuk DITOLAK: Posisi Anda berada di luar area kantor yang ditentukan. Pastikan GPS aktif atau pindai kode QR pada layar kios kantor.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      await AbsensiService.clockIn({
        employeeId: currentUser.id,
        lat: currentGps?.lat,
        lng: currentGps?.lng,
        fotoBase64: capturedPhoto,
        metode: showQrInput ? 'QR' : 'GPS',
        qrToken: showQrInput ? qrTokenInput.trim() : undefined,
        akurasiGps: currentGps?.akurasi,
        catatan: `Presensi Masuk ${todayRoster.shift}`,
      });
      if (todayRoster.lemburOtomatisJam > 0 && currentUser.berhakLembur) {
        setMessage({
          type: 'success',
          text: isTodayOffOrHoliday
            ? `Absen Masuk berhasil pada Hari Libur Nasional! Jadwal Anda memiliki Lembur Otomatis (+${todayRoster.lemburOtomatisJam} Jam) dengan tarif hari libur (2x–4x) yang dikonfirmasi saat Absen Pulang.`
            : `Absen Masuk berhasil! Jadwal Anda memiliki opsi Lembur Otomatis (+${todayRoster.lemburOtomatisJam} Jam) yang akan dikonfirmasi saat Absen Pulang.`,
        });
      } else if (isTodayOffOrHoliday && currentUser.berhakLembur) {
        setMessage({
          type: 'success',
          text: 'Absen Masuk berhasil pada jadwal OFF / Hari Libur! Saat Absen Pulang nanti, Anda akan diberikan opsi konfirmasi pengajuan lembur tarif hari libur (2x–4x PP 36/2021).',
        });
      } else {
        setMessage({ type: 'success', text: 'Absen Masuk Berhasil dicatat lengkap dengan verifikasi foto selfie dan verifikasi lokasi!' });
      }
      setCapturedPhoto(null);
      setQrTokenInput('');
      setShowQrInput(false);
      stopCamera();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Gagal melakukan Absen Masuk';
      setMessage({ type: 'error', text: errMsg });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Helper menghitung rentang jam lembur otomatis di akhir shift
  const computeAutoOvertimeWindow = (
    jamSelesaiShift: string | undefined,
    totalJam: number,
    shiftLabel: string
  ): { jamMulai: string; jamSelesai: string } => {
    const endStr =
      jamSelesaiShift ||
      (shiftLabel === 'MALAM' ? '06:30' : shiftLabel === 'PAGI' ? '18:30' : '17:00');
    const [endH, endM] = endStr.split(':').map((n) => parseInt(n, 10) || 0);
    const totalMinutesEnd = endH * 60 + endM;
    const durationMinutes = Math.round(totalJam * 60);
    let totalMinutesStart = (totalMinutesEnd - durationMinutes) % (24 * 60);
    if (totalMinutesStart < 0) totalMinutesStart += 24 * 60;
    const startH = String(Math.floor(totalMinutesStart / 60)).padStart(2, '0');
    const startM = String(totalMinutesStart % 60).padStart(2, '0');
    return {
      jamMulai: `${startH}:${startM}`,
      jamSelesai: endStr,
    };
  };

  // Eksekusi Absen Pulang setelah validasi & konfirmasi lembur otomatis (jika ada) selesai
  const executeClockOut = async (customSuccessMessage?: string) => {
    if (!capturedPhoto) {
      setMessage({
        type: 'error',
        text: 'Presensi Pulang WAJIB mengambil foto selfie wajah menggunakan kamera depan terlebih dahulu!',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      // Mengambil koordinat lokasi GPS perangkat saat ini jika belum terbaca
      let gpsToRecord = currentGps;
      if (!gpsToRecord && navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 6000,
              maximumAge: 30000,
            });
          });
          gpsToRecord = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            akurasi: Math.round(pos.coords.accuracy),
          };
          setCurrentGps(gpsToRecord);
        } catch (e) {
          console.warn('GPS reading error on clock out:', e);
        }
      }

      await AbsensiService.clockOut({
        employeeId: currentUser.id,
        lat: gpsToRecord?.lat,
        lng: gpsToRecord?.lng,
        fotoBase64: capturedPhoto,
        metode: showQrInput ? 'QR' : (gpsToRecord ? 'GPS' : 'MANUAL'),
        qrToken: showQrInput ? qrTokenInput : undefined,
        akurasiGps: gpsToRecord?.akurasi,
        catatan: gpsToRecord
          ? 'Presensi Pulang (Lokasi perangkat tercatat · Bebas area)'
          : 'Presensi Pulang (Verifikasi Foto Selfie)',
      });

      setMessage({
        type: 'success',
        text:
          customSuccessMessage ||
          'Absen Pulang Berhasil! Lokasi terkini perangkat Anda dan foto selfie kepulangan telah dicatat.',
      });
      setCapturedPhoto(null);
      stopCamera();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Gagal melakukan Absen Pulang';
      setMessage({ type: 'error', text: errMsg });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Clock Out Action - WAJIB FOTO SELFIE + Cek Konfirmasi Lembur Otomatis jika belum diisi
  const handleClockOut = async () => {
    setMessage(null);

    // 1. Validasi Wajib Foto Selfie Kepulangan
    if (!capturedPhoto) {
      setMessage({
        type: 'error',
        text: 'Presensi Pulang WAJIB mengambil foto selfie wajah menggunakan kamera depan terlebih dahulu!',
      });
      return;
    }

    // 2. Cek apakah shift memiliki lembur otomatis ATAU pegawai bekerja pada hari OFF/Libur, dan belum mengajukan lembur untuk tanggalShift ini
    const hasOpenAttendance = Boolean(attendanceToday && attendanceToday.clockInAt && !attendanceToday.clockOutAt);
    const shouldPromptClockOutOvertime =
      hasOpenAttendance &&
      currentUser.berhakLembur &&
      (activeShiftRoster.lemburOtomatisJam > 0 || isOffOrHolidayShift);

    if (shouldPromptClockOutOvertime) {
      const shiftSpls = db
        .getOvertimeRequests()
        .filter((s) => s.employeeId === currentUser.id && s.tanggal === tanggalShift);
      const activeSubmittedSpl = shiftSpls.find(
        (s) => s.status !== 'DRAFT' && s.status !== 'DITOLAK'
      );

      if (!activeSubmittedSpl) {
        const existingDraftSpl = shiftSpls.find((s) => s.status === 'DRAFT');
        const isPureOffOvertime = activeShiftRoster.lemburOtomatisJam <= 0 && isOffOrHolidayShift;

        let totalJam = existingDraftSpl ? existingDraftSpl.totalJam : activeShiftRoster.lemburOtomatisJam;
        let windowTimes: { jamMulai: string; jamSelesai: string };

        if (existingDraftSpl) {
          windowTimes = { jamMulai: existingDraftSpl.jamMulai, jamSelesai: existingDraftSpl.jamSelesai };
        } else if (isPureOffOvertime && attendanceToday?.clockInAt) {
          const clockInDt = new Date(attendanceToday.clockInAt);
          const clockOutNow = new Date();
          const formatHm = (d: Date) =>
            `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          windowTimes = {
            jamMulai: formatHm(clockInDt),
            jamSelesai: formatHm(clockOutNow),
          };
          const elapsedHours = Math.max(0, (clockOutNow.getTime() - clockInDt.getTime()) / (1000 * 60 * 60));
          const roundedHalf = Math.round(elapsedHours * 2) / 2;
          totalJam = roundedHalf >= 0.5 ? roundedHalf : 1;
        } else {
          windowTimes = computeAutoOvertimeWindow(
            activeShiftRoster.jamSelesai,
            totalJam,
            activeShiftRoster.shift
          );
        }

        const requiredCount = Math.max(1, Math.ceil(totalJam));
        const initialItems: OvertimeHourlyItem[] = Array.from({ length: requiredCount }, (_, idx) => {
          const existing = existingDraftSpl?.items?.find((it) => it.jamKe === idx + 1) || existingDraftSpl?.items?.[idx];
          return {
            jamKe: idx + 1,
            kegiatan: existing?.kegiatan || '',
          };
        });

        setClockOutOvertimeModal({
          step: 'ASK',
          mode: isPureOffOvertime ? 'LIBUR_OFF' : 'SHIFT_AUTO',
          tanggal: tanggalShift,
          jamMulai: windowTimes.jamMulai,
          jamSelesai: windowTimes.jamSelesai,
          totalJam,
          existingDraftSpl,
          items: initialItems,
          error: null,
        });
        return;
      }
    }

    await executeClockOut();
  };

  // Pegawai memilih TIDAK mengajukan lembur otomatis -> hapus draft jika ada & langsung absen pulang
  const handleDeclineClockOutOvertime = async () => {
    const modalData = clockOutOvertimeModal;
    setClockOutOvertimeModal(null);

    if (modalData?.existingDraftSpl) {
      try {
        await ApiClient.deleteDraftOvertime(modalData.existingDraftSpl.id);
        db.deleteOvertimeRequest(modalData.existingDraftSpl.id);
      } catch (err) {
        console.warn('Gagal menghapus draft SPL saat menolak lembur otomatis:', err);
      }
    }

    await executeClockOut(
      modalData?.mode === 'LIBUR_OFF'
        ? 'Absen Pulang Berhasil dicatat tanpa pengajuan lembur hari OFF/Libur.'
        : 'Absen Pulang Berhasil dicatat tanpa pengajuan lembur otomatis.'
    );
  };

  // Pegawai memilih YA dan mengisi kegiatan Jam ke-1..N -> Ajukan SPL ke Koordinator lalu langsung Absen Pulang
  const handleSubmitClockOutOvertimeAndClockOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clockOutOvertimeModal) return;

    const { existingDraftSpl, mode, tanggal, jamMulai, jamSelesai, totalJam, items } = clockOutOvertimeModal;
    const requiredCount = Math.max(1, Math.ceil(totalJam));

    for (let i = 0; i < requiredCount; i++) {
      if (!items[i]?.kegiatan || items[i].kegiatan.trim().length < 5) {
        setClockOutOvertimeModal((prev) =>
          prev
            ? {
                ...prev,
                error: `Uraian kegiatan Jam ke-${i + 1} wajib diisi minimal 5 karakter sebelum Absen Pulang.`,
              }
            : null
        );
        return;
      }
    }

    setClockOutOvertimeModal((prev) => (prev ? { ...prev, error: null } : null));
    setIsSubmitting(true);
    try {
      if (existingDraftSpl) {
        await LemburService.lengkapiKegiatanSpl(existingDraftSpl.id, items);
      } else {
        await LemburService.ajukanSpl({
          employeeId: currentUser.id,
          tanggal,
          jamMulai,
          jamSelesai,
          totalJam,
          tipe: mode === 'LIBUR_OFF' ? 'SUSULAN' : 'OTOMATIS_SHIFT',
          items,
        });
      }

      setClockOutOvertimeModal(null);
      await executeClockOut(
        mode === 'LIBUR_OFF'
          ? `Lembur Hari OFF/Libur (${totalJam} Jam · Tarif 2x–4x) berhasil diajukan & Absen Pulang Berhasil dicatat!`
          : `Lembur Otomatis (+${totalJam} Jam) berhasil diajukan ke Koordinator & Absen Pulang Berhasil dicatat!`
      );
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Gagal mengirim pengajuan lembur otomatis.';
      setClockOutOvertimeModal((prev) => (prev ? { ...prev, error: errMsg } : null));
      setIsSubmitting(false);
    }
  };

  // Submit SPL Action
  const handleSubmitSpl = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setMessage(null);

    const [startH, startM] = splJamMulai.split(':').map(Number);
    const [endH, endM] = splJamSelesai.split(':').map(Number);
    let durasiJam = (endH * 60 + endM - (startH * 60 + startM)) / 60;
    if (durasiJam <= 0) durasiJam += 24;

    try {
      await LemburService.ajukanSpl({
        employeeId: currentUser.id,
        tanggal: splTanggal,
        jamMulai: splJamMulai,
        jamSelesai: splJamSelesai,
        totalJam: Math.round(durasiJam * 10) / 10,
        tipe: splTipe,
        items: splItems,
      });

      setMessage({ type: 'success', text: 'Surat Perintah Lembur (SPL) berhasil diajukan ke Koordinator!' });
      setShowSplModal(false);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Gagal mengajukan SPL';
      setMessage({ type: 'error', text: errMsg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDurationChange = (startStr: string, endStr: string) => {
    const [startH, startM] = startStr.split(':').map(Number);
    const [endH, endM] = endStr.split(':').map(Number);
    let durasiJam = (endH * 60 + endM - (startH * 60 + startM)) / 60;
    if (durasiJam <= 0) durasiJam += 24;
    const count = Math.max(1, Math.ceil(durasiJam));

    setSplItems((prev) => {
      const items: OvertimeHourlyItem[] = [];
      for (let i = 1; i <= count; i++) {
        const existing = prev.find((p) => p.jamKe === i);
        items.push({
          jamKe: i,
          kegiatan: existing ? existing.kegiatan : `Pekerjaan jam ke-${i}`,
        });
      }
      return items;
    });
  };

  const handleOpenEditSplDetails = (spl: OvertimeRequest) => {
    const count = Math.max(1, Math.ceil(spl.totalJam));
    const prepared: OvertimeHourlyItem[] = Array.from({ length: count }, (_, idx) => {
      const existing = spl.items?.find((it) => it.jamKe === idx + 1) || spl.items?.[idx];
      return {
        jamKe: idx + 1,
        kegiatan: existing?.kegiatan || '',
      };
    });
    setDetailItems(prepared);
    setDetailError(null);
    setEditingSplDetails(spl);
  };

  const handleSubmitSplDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSplDetails) return;
    setDetailError(null);

    for (let i = 0; i < detailItems.length; i++) {
      if (!detailItems[i].kegiatan || detailItems[i].kegiatan.trim().length < 5) {
        setDetailError(`Uraian kegiatan Jam ke-${i + 1} wajib diisi minimal 5 karakter.`);
        return;
      }
    }

    setIsSavingDetails(true);
    try {
      const wasDraft = editingSplDetails.status === 'DRAFT';
      await LemburService.lengkapiKegiatanSpl(editingSplDetails.id, detailItems);
      setMessage({
        type: 'success',
        text: wasDraft
          ? `Uraian kegiatan lembur shift (${editingSplDetails.tanggal}) berhasil disimpan dan dikirim ke Koordinator (L1)!`
          : `Uraian kegiatan lembur (${editingSplDetails.tanggal}) berhasil diperbarui.`,
      });
      setEditingSplDetails(null);
    } catch (err: unknown) {
      setDetailError(err instanceof Error ? err.message : 'Gagal menyimpan uraian kegiatan lembur');
    } finally {
      setIsSavingDetails(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Alert Banner */}
      {message && (
        <div
          className={`p-4 rounded-2xl flex items-start gap-3 border text-sm ${
            message.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
              : 'bg-rose-50 text-rose-900 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
          }`}
        >
          {message.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 font-medium">{message.text}</div>
          <button
            onClick={() => setMessage(null)}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-bold"
          >
            ×
          </button>
        </div>
      )}

      {/* Profile & Shift Brief Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{lokasi ? `${lokasi.nama} (${lokasi.timezone})` : 'Lokasi belum ditentukan'}</span>
            <span>·</span>
            <span className="font-semibold text-sky-600 dark:text-sky-400">{currentUser.kategori}</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1">
            Selamat Datang, {currentUser.nama}
          </h2>
          <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-600 dark:text-slate-300">
            <span>Jadwal: <strong>{team ? team.nama : schedule?.nama}</strong></span>
            <span>·</span>
            <span>Shift Hari Ini: <strong>{todayRoster.shift}</strong> ({todayRoster.jamMulai || '-'} s.d. {todayRoster.jamSelesai || '-'})</span>
            {todayRoster.lemburOtomatisJam > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 font-semibold">
                + Lembur Otomatis {todayRoster.lemburOtomatisJam} Jam
              </span>
            )}
            {isTodayOffOrHoliday && (
              <span className="px-2 py-0.5 rounded-full text-[10px] bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300 font-semibold">
                Jadwal OFF / Libur · Tarif Lembur 2x–4x
              </span>
            )}
          </div>
        </div>

        {/* Overtime Monthly Gauge */}
        <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 flex items-center gap-4 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Akumulasi Lembur Bulan Ini</div>
            <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
              {jamBulanIni} <span className="text-xs font-normal text-slate-500">/ 80 Jam</span>
            </div>
            {jamBulanIni >= 80 ? (
              <span className="text-rose-600 font-semibold flex items-center gap-1 mt-0.5">
                <AlertTriangle className="w-3.5 h-3.5" /> Batas Maksimal 80h Tercapai
              </span>
            ) : jamBulanIni >= 72 ? (
              <span className="text-amber-600 font-semibold flex items-center gap-1 mt-0.5">
                <AlertTriangle className="w-3.5 h-3.5" /> Mendekati Batas 80h
              </span>
            ) : (
              <span className="text-emerald-600 font-medium">Dalam Batas Wajar</span>
            )}
          </div>

          {currentUser.berhakLembur ? (
            <button
              onClick={() => setShowSplModal(true)}
              className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-sm whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Ajukan SPL</span>
            </button>
          ) : (
            <div className="text-[11px] text-slate-400 max-w-[140px] leading-tight">
              Kategori {currentUser.kategori} tidak berhak lembur
            </div>
          )}
        </div>
      </div>

      {/* Main Grid: Left Attendance Action & Right Camera & SPL */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Clock In/Out & Geofence Status */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Presensi Kehadiran ({tanggalShift})
                </h3>
              </div>
              <div className="text-right">
                <div className="text-lg font-bold font-mono text-slate-900 dark:text-white">
                  {now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                </div>
                <div className="text-[11px] text-slate-500">Waktu Perangkat</div>
              </div>
            </div>

            {/* Attendance Status Card */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-4">
              <div>
                <span className="text-xs text-slate-500 block">Absen Masuk</span>
                {attendanceToday?.clockInAt ? (
                  <div className="mt-1">
                    <span className="text-base font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                      {new Date(attendanceToday.clockInAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      Status:{' '}
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {attendanceToday.status === 'TERLAMBAT' ? 'Sudah Hadir (Terlambat)' : 'Sudah Hadir'}
                      </strong>{' '}
                      · {attendanceToday.metode}
                    </span>
                  </div>
                ) : (
                  <span className="text-sm text-slate-400 italic mt-1 block">Belum Masuk</span>
                )}
              </div>

              <div>
                <span className="text-xs text-slate-500 block">Absen Pulang</span>
                {attendanceToday?.clockOutAt ? (
                  <div className="mt-1">
                    <span className="text-base font-bold text-sky-600 dark:text-sky-400 font-mono">
                      {new Date(attendanceToday.clockOutAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="text-[11px] text-slate-500 block">Selesai Bertugas</span>
                  </div>
                ) : (
                  <span className="text-sm text-slate-400 italic mt-1 block">Belum Pulang</span>
                )}
              </div>
            </div>

            {/* Real Geofence GPS Sensor Card (tanpa menampilkan koordinat & radius untuk mencegah fake GPS) */}
            <div className={`p-4 rounded-2xl border text-xs space-y-2 ${
              isInsideRadius || attendanceToday?.clockInAt
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950 dark:bg-emerald-950/20 dark:border-emerald-800/60 dark:text-emerald-300'
                : 'bg-amber-50/70 border-amber-200 text-amber-950 dark:bg-amber-950/20 dark:border-amber-800/60 dark:text-amber-300'
            }`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  <MapPin className={`w-4 h-4 shrink-0 ${isInsideRadius || attendanceToday?.clockInAt ? 'text-emerald-600' : 'text-amber-600'}`} />
                  <span>
                    {attendanceToday?.clockInAt && !attendanceToday?.clockOutAt
                      ? (currentGps
                          ? 'Lokasi perangkat siap dicatat untuk Absen Pulang'
                          : 'Mendeteksi lokasi perangkat...')
                      : isInsideRadius && lokasi
                      ? 'Lokasi terverifikasi di dalam area kantor'
                      : distance !== null && lokasi
                      ? 'Lokasi berada di luar area kantor'
                      : !lokasi
                      ? 'Lokasi kerja belum dikonfigurasi HC'
                      : 'Mendeteksi lokasi perangkat...'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={fetchRealGps}
                    disabled={isFetchingGps}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[11px] flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors shadow-xs"
                    title="Perbarui deteksi lokasi perangkat"
                  >
                    <RefreshCw className={`w-3 h-3 ${isFetchingGps ? 'animate-spin' : ''}`} />
                    <span>Segarkan GPS</span>
                  </button>
                </div>
              </div>

              {gpsError && (
                <div className="text-[11px] text-rose-600 dark:text-rose-400 font-sans">
                  {gpsError}
                </div>
              )}
            </div>

            {/* Dynamic QR Fallback Option — Khusus untuk scan layar kios resmi kantor saat Absen Masuk */}
            {!attendanceToday?.clockInAt && (
              <>
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-slate-500">Alternatif QR Kios Kantor</span>
                  <button
                    type="button"
                    onClick={() => setShowQrInput(!showQrInput)}
                    className="text-sky-600 dark:text-sky-400 font-semibold hover:underline flex items-center gap-1"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>{showQrInput ? 'Tutup Input QR' : 'Pindai / Input Kode QR'}</span>
                  </button>
                </div>

                {showQrInput && (
                  <div className="p-4 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs">
                      <span className="font-semibold text-sky-900 dark:text-sky-300">
                        Masukkan Token QR Display Kantor
                      </span>
                      <span className="text-[11px] text-sky-700/80 dark:text-sky-400/80">
                        Pindai dari layar kios kantor (dikelola HC/IT)
                      </span>
                    </div>
                    <input
                      type="text"
                      placeholder="Tempel hasil pindai kode QR dari layar kios kantor"
                      value={qrTokenInput}
                      onChange={(e) => setQrTokenInput(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    />
                  </div>
                )}
              </>
            )}

            {/* Front Camera Selfie Module - Ditempatkan di atas tombol absen agar nyaman di HP */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Camera className="w-4 h-4 text-sky-600" />
                  <span>Foto Selfie Kehadiran</span>
                </h4>
                {capturedPhoto && (
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Foto Siap
                  </span>
                )}
              </div>

              {/* Video Viewport or Captured Image */}
              <div className="relative aspect-video max-h-[320px] w-full rounded-2xl bg-slate-950 overflow-hidden border border-slate-800 flex items-center justify-center">
                {capturedPhoto ? (
                  <img
                    src={capturedPhoto}
                    alt="Selfie Presensi"
                    className="w-full h-full object-cover"
                  />
                ) : cameraActive ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center p-4 text-slate-500 text-xs space-y-2">
                    <Camera className="w-8 h-8 mx-auto text-slate-600" />
                    <p>Kamera belum aktif.</p>
                  </div>
                )}

                {capturedPhoto && (
                  <button
                    type="button"
                    onClick={() => setCapturedPhoto(null)}
                    className="absolute top-2 right-2 px-2.5 py-1 bg-black/70 hover:bg-black text-white text-[11px] rounded-lg font-medium"
                  >
                    Ambil Ulang
                  </button>
                )}
              </div>

              {/* Camera Controls */}
              {!capturedPhoto && (
                <div className="flex gap-2">
                  {!cameraActive ? (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="w-full py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Nyalakan Kamera Depan</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={capturePhoto}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                      >
                        <span>Ambil Foto</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="py-2.5 px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium"
                      >
                        Tutup
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Syarat Presensi */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className={`p-2.5 rounded-xl border flex items-center gap-2 ${
                capturedPhoto
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300'
              }`}>
                {capturedPhoto ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
                <div className="leading-tight">
                  <span className="font-semibold block">1. Foto Selfie</span>
                  <span className="text-[10px]">{capturedPhoto ? 'Siap' : 'Wajib diambil'}</span>
                </div>
              </div>

              <div className={`p-2.5 rounded-xl border flex items-center gap-2 ${
                isInsideRadius || (showQrInput && qrTokenInput.trim()) || attendanceToday?.clockInAt
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
              }`}>
                {isInsideRadius || (showQrInput && qrTokenInput.trim()) || attendanceToday?.clockInAt ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <div className="leading-tight">
                  <span className="font-semibold block">2. Lokasi GPS / QR</span>
                  <span className="text-[10px]">
                    {attendanceToday?.clockInAt
                      ? (currentGps
                          ? 'Siap dicatat (Bebas area)'
                          : 'Mencatat lokasi...')
                      : isInsideRadius
                      ? 'Dalam area kantor'
                      : showQrInput
                      ? (qrTokenInput.trim() ? 'Token QR siap diverifikasi' : 'Menunggu scan QR kios kantor')
                      : distance !== null
                      ? 'Di luar area kantor'
                      : 'Mendeteksi lokasi...'}
                  </span>
                </div>
              </div>
            </div>

            {/* Primary Action Buttons - Berada tepat di bawah foto selfie */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                disabled={isSubmitting || Boolean(attendanceToday?.clockInAt)}
                onClick={handleClockIn}
                className={`py-3.5 px-4 rounded-2xl font-semibold text-sm transition-all flex items-center justify-center gap-2 ${
                  attendanceToday?.clockInAt
                    ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed dark:bg-slate-800 dark:text-slate-600'
                    : (!capturedPhoto || (!isInsideRadius && !(showQrInput && qrTokenInput.trim())))
                    ? 'bg-emerald-700/60 hover:bg-emerald-700 text-white/90 shadow-sm'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/20 active:scale-[0.98]'
                }`}
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>Absen Masuk</span>
              </button>

              <button
                disabled={isSubmitting || !attendanceToday?.clockInAt || Boolean(attendanceToday?.clockOutAt)}
                onClick={handleClockOut}
                className={`py-3.5 px-4 rounded-2xl font-semibold text-sm transition-all flex items-center justify-center gap-2 ${
                  !attendanceToday?.clockInAt || attendanceToday?.clockOutAt
                    ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed dark:bg-slate-800 dark:text-slate-600'
                    : !capturedPhoto
                    ? 'bg-sky-600/70 hover:bg-sky-600 text-white/90 shadow-sm'
                    : 'bg-sky-600 hover:bg-sky-500 text-white shadow-lg shadow-sky-600/20 active:scale-[0.98]'
                }`}
              >
                <Clock className="w-5 h-5" />
                <span>Absen Pulang</span>
              </button>
            </div>
          </div>

          {/* 7-Day Schedule Horizon */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-sky-600" />
              <span>Jadwal Roster 7 Hari Kedepan</span>
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
              {next7Days.map((rst) => {
                const isToday = rst.tanggal === todayStr;
                return (
                  <div
                    key={rst.id}
                    className={`p-3 rounded-2xl border text-center transition-all ${
                      isToday
                        ? 'border-sky-500 bg-sky-50/50 dark:bg-sky-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'
                    }`}
                  >
                    <div className="text-[11px] font-medium text-slate-500">
                      {new Date(rst.tanggal).toLocaleDateString('id-ID', { weekday: 'short' })}
                    </div>
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                      {rst.tanggal.substring(8)}
                    </div>
                    <div className={`mt-1.5 text-[10px] font-semibold ${
                      rst.shift === 'OFF'
                        ? 'text-rose-500'
                        : rst.shift === 'MALAM'
                        ? 'text-indigo-600 dark:text-indigo-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}>
                      {rst.shift}
                    </div>
                    <div className="text-[9px] text-slate-400 font-mono mt-0.5">
                      {rst.shift === 'OFF' ? 'Libur' : `${rst.jamMulai || ''}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: SPL & Attendance History */}
        <div className="lg:col-span-5 space-y-6">
          {/* Overtime SPL History with Pagination */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-sky-600" />
                <span>Pengajuan Lembur (SPL) Saya</span>
              </h4>
              <span className="text-xs text-slate-500 tabular-nums">{mySpls.length} Dokumen</span>
            </div>

            {draftAutoSpls.length > 0 && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="text-amber-900 dark:text-amber-200 leading-snug">
                  <strong className="block">
                    {draftAutoSpls.length} Draf Lembur Otomatis Shift belum diisi
                  </strong>
                  <span className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                    Pegawai wajib mengisi uraian pekerjaan Jam ke-1 s.d. ke-{Math.max(1, Math.ceil(draftAutoSpls[0].totalJam))} sebelum dikirim ke Koordinator.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenEditSplDetails(draftAutoSpls[0])}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] whitespace-nowrap shrink-0 flex items-center gap-1 shadow-xs"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Isi Kegiatan Sekarang</span>
                </button>
              </div>
            )}

            <div className="space-y-2.5">
              {mySpls.length === 0 ? (
                <div className="text-center py-6 text-slate-400 text-xs">
                  Belum ada pengajuan lembur tercatat.
                </div>
              ) : (
                paginatedSpls.map((spl) => {
                  const isDraft = spl.status === 'DRAFT';
                  const canEditAutoItems =
                    isDraft || (spl.tipe === 'OTOMATIS_SHIFT' && spl.status === 'MENUNGGU_KOORDINATOR');
                  const filledItems = (spl.items || []).filter(
                    (it) => it.kegiatan && it.kegiatan.trim().length > 0
                  );

                  return (
                    <div
                      key={spl.id}
                      className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
                        isDraft
                          ? 'border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-200">
                          {spl.tanggal} · {spl.jamMulai} - {spl.jamSelesai} ({spl.totalJam} Jam)
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${
                            spl.status === 'DISETUJUI'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : spl.status === 'DITOLAK'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              : isDraft
                              ? 'bg-amber-200 text-amber-900 dark:bg-amber-900/70 dark:text-amber-200'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {HierarchyService.formatSplStatusLabel(spl.status)}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                        <span>Tipe: <strong>{spl.tipe}</strong></span>
                        {spl.hasil && (
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            · Terhitung: {spl.hasil.jamDibayar ?? spl.totalJam} Jam
                          </span>
                        )}
                        {(spl.hasil?.jenisHari === 'LIBUR_5_HARI' || spl.hasil?.jenisHari === 'LIBUR_6_HARI') && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 text-[10px] font-semibold">
                            Tarif Libur / OFF (2x–4x)
                          </span>
                        )}
                      </div>

                      {filledItems.length > 0 ? (
                        <div className="space-y-1 pt-1 border-t border-slate-200/70 dark:border-slate-700/60 text-[11px]">
                          {filledItems.map((it) => (
                            <div key={it.jamKe} className="text-slate-700 dark:text-slate-300">
                              <span className="font-semibold text-slate-500 dark:text-slate-400">
                                Jam ke-{it.jamKe}:
                              </span>{' '}
                              {it.kegiatan}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11px] text-amber-700 dark:text-amber-400 font-medium pt-1 border-t border-amber-200/70 dark:border-amber-800/50">
                          Uraian pekerjaan Jam ke-1 s.d. ke-{Math.max(1, Math.ceil(spl.totalJam))} belum diisi.
                        </div>
                      )}

                      {canEditAutoItems && (
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleOpenEditSplDetails(spl)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 transition-colors ${
                              isDraft
                                ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-xs'
                                : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                            }`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{isDraft ? 'Isi Kegiatan & Ajukan ke L1' : 'Ubah Kegiatan Lembur'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <Pagination
              currentPage={splPage}
              totalItems={mySpls.length}
              pageSize={splPageSize}
              onPageChange={setSplPage}
              itemLabel="SPL"
            />
          </div>

          {/* Attendance History with Pagination */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-600" />
                <span>Riwayat Presensi Saya</span>
              </h4>
              <span className="text-xs text-slate-500 tabular-nums">{myAttendances.length} Catatan</span>
            </div>

            <div className="space-y-2">
              {myAttendances.length === 0 ? (
                <div className="text-center py-6 text-slate-400 text-xs">
                  Belum ada catatan presensi.
                </div>
              ) : (
                paginatedAttendances.map((att) => (
                  <div
                    key={att.id}
                    className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 text-xs flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {(att.fotoIn || att.fotoOut) && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {att.fotoIn && (
                            <img
                              src={att.fotoIn}
                              alt="Foto Masuk"
                              title="Foto Absen Masuk"
                              className="w-10 h-10 rounded-lg object-cover border border-emerald-200 dark:border-emerald-800 bg-slate-100"
                            />
                          )}
                          {att.fotoOut && (
                            <img
                              src={att.fotoOut}
                              alt="Foto Pulang"
                              title="Foto Absen Pulang"
                              className="w-10 h-10 rounded-lg object-cover border border-sky-200 dark:border-sky-800 bg-slate-100"
                            />
                          )}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-200">
                          {att.tanggalShift}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Masuk: <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold">{att.clockInAt ? new Date(att.clockInAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'}</span>
                          {att.clockOutAt ? (
                            <span className="ml-2">
                              · Pulang: <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold">{new Date(att.clockOutAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>
                            </span>
                          ) : att.clockInAt ? (
                            <span className="ml-2 text-amber-600 dark:text-amber-400">· Belum pulang</span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                        att.status === 'HADIR' || (att.clockInAt && att.status !== 'TERLAMBAT' && att.status !== 'SAKIT' && att.status !== 'ALPHA')
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : att.status === 'TERLAMBAT'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                      }`}
                    >
                      {att.status === 'HADIR' || (att.clockInAt && att.status !== 'TERLAMBAT' && att.status !== 'SAKIT' && att.status !== 'ALPHA')
                        ? 'Hadir'
                        : att.status === 'TERLAMBAT'
                        ? 'Terlambat'
                        : att.status}
                    </span>
                  </div>
                ))
              )}
            </div>

            <Pagination
              currentPage={attPage}
              totalItems={myAttendances.length}
              pageSize={attPageSize}
              onPageChange={setAttPage}
              itemLabel="kehadiran"
            />
          </div>
        </div>
      </div>

      {/* SPL Submission Modal */}
      {showSplModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Pengajuan Surat Perintah Lembur (SPL)
                </h3>
              </div>
              <button
                onClick={() => setShowSplModal(false)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSubmitSpl} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Tanggal Lembur
                  </label>
                  <input
                    type="date"
                    required
                    value={splTanggal}
                    onChange={(e) => setSplTanggal(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Tipe Lembur
                  </label>
                  <select
                    value={splTipe}
                    onChange={(e) => setSplTipe(e.target.value as OvertimeType)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="RENCANA">Rencana (Sebelum Bekerja)</option>
                    <option value="SUSULAN">Susulan (Kondisi Darurat)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Jam Mulai
                  </label>
                  <input
                    type="time"
                    required
                    value={splJamMulai}
                    onChange={(e) => {
                      setSplJamMulai(e.target.value);
                      handleDurationChange(e.target.value, splJamSelesai);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Jam Selesai
                  </label>
                  <input
                    type="time"
                    required
                    value={splJamSelesai}
                    onChange={(e) => {
                      setSplJamSelesai(e.target.value);
                      handleDurationChange(splJamMulai, e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Indikator Tarif Hari Kerja vs Hari OFF / Libur Nasional */}
              <div
                className={`p-3 rounded-xl border text-[11px] leading-relaxed ${
                  splIsOffOrHoliday
                    ? 'bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="font-bold flex items-center justify-between gap-2">
                  <span>
                    {splIsOffOrHoliday
                      ? `Status Tanggal: ${splIsHoliday ? 'Hari Libur Nasional' : 'Jadwal OFF'}`
                      : `Status Tanggal: Hari Kerja (${splDayRoster.shift})`}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      splIsOffOrHoliday
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {splIsOffOrHoliday ? `Tarif Libur (${splPolaHari})` : 'Tarif Kerja Biasa'}
                  </span>
                </div>
                <p className="mt-1 opacity-90">
                  {splIsOffOrHoliday
                    ? 'Seluruh jam kerja di hari OFF / Libur dihitung penuh sebagai jam lembur (tanpa pemotongan jam normal) dengan pengali 2x, 3x, dan 4x per jam sesuai PP 36/2021.'
                    : 'Tarif lembur hari kerja biasa berlaku (1,5x untuk jam pertama dan 2x untuk jam berikutnya sesuai PP 36/2021).'}
                </p>
              </div>

              {/* Hourly Activity Breakdown */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Uraian Kegiatan Per Jam (Total: {splItems.length} Jam)
                  </span>
                  <span className="text-[11px] text-sky-600 dark:text-sky-400">
                    Wajib diisi detail
                  </span>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {splItems.map((item, index) => (
                    <div key={item.jamKe} className="flex items-center gap-2">
                      <span className="w-16 shrink-0 font-medium text-slate-600 dark:text-slate-400">
                        Jam ke-{item.jamKe}:
                      </span>
                      <input
                        type="text"
                        required
                        placeholder={`Deskripsi kegiatan jam ke-${item.jamKe}...`}
                        value={item.kegiatan}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSplItems((prev) =>
                            prev.map((p, i) => (i === index ? { ...p, kegiatan: val } : p))
                          );
                        }}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowSplModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 shadow-sm"
                >
                  <Send className="w-4 h-4" />
                  <span>Kirim Pengajuan SPL</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}


      {/* Modal Lengkapi Uraian Kegiatan Lembur Otomatis Shift */}
      {editingSplDetails && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Uraian Kegiatan Lembur Shift ({editingSplDetails.totalJam} Jam)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tanggal {editingSplDetails.tanggal} · {editingSplDetails.jamMulai} – {editingSplDetails.jamSelesai}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSplDetails(null)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            {detailError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
                {detailError}
              </div>
            )}

            <form onSubmit={handleSubmitSplDetails} className="space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px]">
                Jelaskan pekerjaan yang dilakukan pada setiap jam lembur (minimal 5 karakter per jam) sebelum SPL dikirim ke antrean persetujuan Koordinator.
              </div>

              <div className="space-y-2.5">
                {detailItems.map((item, idx) => (
                  <div key={item.jamKe} className="space-y-1">
                    <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                      Kegiatan Jam ke-{item.jamKe} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      minLength={5}
                      placeholder={`Apa yang dikerjakan pada lembur jam ke-${item.jamKe}?`}
                      value={item.kegiatan}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDetailItems((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, kegiatan: val } : p))
                        );
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingSplDetails(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingDetails}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {isSavingDetails
                      ? 'Menyimpan...'
                      : editingSplDetails.status === 'DRAFT'
                      ? 'Simpan & Ajukan ke Koordinator'
                      : 'Simpan Perubahan Kegiatan'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Lembur Otomatis / Hari OFF Sebelum Absen Pulang */}
      {clockOutOvertimeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Clock className={`w-4 h-4 ${clockOutOvertimeModal.mode === 'LIBUR_OFF' ? 'text-indigo-500' : 'text-amber-500'}`} />
                  <span>
                    {clockOutOvertimeModal.mode === 'LIBUR_OFF'
                      ? 'Konfirmasi Lembur Hari OFF / Libur'
                      : 'Konfirmasi Lembur Otomatis Shift'}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tanggal Shift {clockOutOvertimeModal.tanggal} · {clockOutOvertimeModal.jamMulai} – {clockOutOvertimeModal.jamSelesai} ({clockOutOvertimeModal.totalJam} Jam)
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setClockOutOvertimeModal(null)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 disabled:opacity-50"
              >
                ×
              </button>
            </div>

            {clockOutOvertimeModal.error && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
                {clockOutOvertimeModal.error}
              </div>
            )}

            {clockOutOvertimeModal.step === 'ASK' ? (
              <div className="space-y-4 text-xs">
                <div
                  className={`p-4 rounded-2xl border space-y-1.5 ${
                    clockOutOvertimeModal.mode === 'LIBUR_OFF'
                      ? 'bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-950 dark:text-indigo-200'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200'
                  }`}
                >
                  <p className="font-semibold text-sm">
                    {clockOutOvertimeModal.mode === 'LIBUR_OFF'
                      ? `Anda bekerja di jadwal OFF / Hari Libur (${clockOutOvertimeModal.totalJam} Jam). Ajukan sebagai Lembur?`
                      : `Apakah Anda mengajukan Lembur Otomatis (+${clockOutOvertimeModal.totalJam} Jam) hari ini?`}
                  </p>
                  <p
                    className={`leading-relaxed ${
                      clockOutOvertimeModal.mode === 'LIBUR_OFF'
                        ? 'text-indigo-800 dark:text-indigo-300'
                        : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {clockOutOvertimeModal.mode === 'LIBUR_OFF'
                      ? 'Jam kerja di hari OFF / Libur dihitung menggunakan tarif hari libur resmi (2x / 3x / 4x PP 36/2021) tanpa pemotongan jam kerja normal. Jika memilih Ya, lengkapi uraian pekerjaan per jam sebelum Absen Pulang diproses.'
                      : 'Anda belum mengisi pengajuan lembur untuk shift ini. Jika memilih Ya, Anda wajib mengisi uraian pekerjaan per jam sebelum Absen Pulang diproses dan dikirim ke antrean persetujuan.'}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleDeclineClockOutOvertime}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    Tidak, Langsung Absen Pulang
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() =>
                      setClockOutOvertimeModal((prev) =>
                        prev ? { ...prev, step: 'FILL_ITEMS', error: null } : null
                      )
                    }
                    className={`px-4 py-2.5 rounded-xl text-white font-semibold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 ${
                      clockOutOvertimeModal.mode === 'LIBUR_OFF'
                        ? 'bg-indigo-600 hover:bg-indigo-500'
                        : 'bg-amber-600 hover:bg-amber-500'
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                    <span>Ya, Ajukan Lembur ({clockOutOvertimeModal.totalJam} Jam)</span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitClockOutOvertimeAndClockOut} className="space-y-4 text-xs">
                <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200 text-[11px]">
                  Isi uraian pekerjaan yang dilakukan pada setiap jam lembur (minimal 5 karakter per jam), lalu kirim untuk menyelesaikan Absen Pulang.
                </div>

                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {clockOutOvertimeModal.items.map((item, idx) => (
                    <div key={item.jamKe} className="space-y-1">
                      <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                        Kegiatan Jam ke-{item.jamKe} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        minLength={5}
                        placeholder={`Apa yang dikerjakan pada lembur jam ke-${item.jamKe}?`}
                        value={item.kegiatan}
                        onChange={(e) => {
                          const val = e.target.value;
                          setClockOutOvertimeModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  items: prev.items.map((p, i) =>
                                    i === idx ? { ...p, kegiatan: val } : p
                                  ),
                                }
                              : null
                          );
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex justify-between items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() =>
                      setClockOutOvertimeModal((prev) =>
                        prev ? { ...prev, step: 'ASK', error: null } : null
                      )
                    }
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 disabled:opacity-50"
                  >
                    Kembali
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    <span>{isSubmitting ? 'Memproses...' : 'Kirim Lembur & Absen Pulang'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

    </div>
  );
};
