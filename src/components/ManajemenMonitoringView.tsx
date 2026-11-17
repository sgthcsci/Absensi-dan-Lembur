/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { Attendance, Employee, OvertimeRequest, OvertimeStatus } from '../types';
import { db } from '../services/db';
import { RosterGenerator } from '../services/RosterGenerator';
import { ExcelExportService } from '../services/ExcelExportService';
import { HierarchyService } from '../services/HierarchyService';
import { ApiClient } from '../services/apiClient';
import { Pagination } from './Pagination';
import {
  TrendingUp,
  Clock,
  DollarSign,
  Users,
  Eye,
  EyeOff,
  Building,
  Filter,
  Search,
  ShieldAlert,
  Calendar,
  CalendarDays,
  CalendarRange,
  Download,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  X,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  BarChart3,
  Layers,
  ArrowUpDown,
  UserX,
  FileCheck2,
  FileSpreadsheet,
  Check,
  MapPin,
  UserCheck,
  ListChecks,
} from 'lucide-react';

interface ManajemenMonitoringViewProps {
  currentUser: Employee;
}

type MonitorSection = 'ringkasan' | 'kehadiran' | 'lembur';
type PeriodTab = 'HARIAN' | 'BULANAN' | 'TAHUNAN';
type SortField = 'npp' | 'nama' | 'hadir' | 'terlambat' | 'alpha' | 'totalJamLembur' | 'nominalLembur';
type SortOrder = 'asc' | 'desc';

const isAttendedOnDay = (att?: Attendance): boolean =>
  Boolean(
    att &&
      (att.status === 'HADIR' ||
        att.status === 'TERLAMBAT' ||
        att.status === 'PULANG_CEPAT' ||
        (att.clockInAt && att.status !== 'SAKIT' && att.status !== 'ALPHA'))
  );

const resolveDayStatus = (
  att?: Attendance,
  shift?: string
): 'HADIR' | 'TERLAMBAT' | 'SAKIT' | 'ALPHA' | 'LIBUR' => {
  if (att) {
    if (att.status === 'SAKIT') return 'SAKIT';
    if (
      att.clockInAt ||
      att.status === 'HADIR' ||
      att.status === 'TERLAMBAT' ||
      att.status === 'PULANG_CEPAT'
    ) {
      return att.status === 'TERLAMBAT' ? 'TERLAMBAT' : 'HADIR';
    }
    return 'ALPHA';
  }
  return shift === 'OFF' ? 'LIBUR' : 'ALPHA';
};

export const ManajemenMonitoringView: React.FC<ManajemenMonitoringViewProps> = ({
  currentUser,
}) => {
  // Sub-Module Switcher (Ringkasan & Rekap | Monitor Kehadiran | Monitor Lembur L1-L4)
  const [monitorSection, setMonitorSection] = useState<MonitorSection>('ringkasan');

  // Period Tabs
  const [activeTab, setActiveTab] = useState<PeriodTab>('BULANAN');

  // Dates Pickers
  const today = new Date();
  const [selectedDate, setSelectedDate] = useState<string>(RosterGenerator.formatDate(today));
  const [selectedMonth, setSelectedMonth] = useState<number>(today.getMonth() + 1); // 1 - 12
  const [selectedYear, setSelectedYear] = useState<number>(today.getFullYear());

  // Privacy & Permission for Overtime Nominal
  // Visible by default for HC, MANAJEMEN, KABID, KAUP, KABID_DUKBIS, KACAB. Excluded for IT, KOORDINATOR, PEGAWAI.
  const isHc = currentUser.roles.includes('HC');
  const isFullScope = currentUser.roles.some((r) =>
    ['HC', 'MANAJEMEN', 'IT', 'KABID_DUKBIS', 'KACAB'].includes(r)
  );
  const canViewNominalInMonitoring = currentUser.roles.some((r) =>
    ['HC', 'MANAJEMEN', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB'].includes(r)
  );
  const [showNominal, setShowNominal] = useState<boolean>(true);
  const effectiveShowNominal = canViewNominalInMonitoring && showNominal;
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Global Filters
  const [selectedLocation, setSelectedLocation] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedTeam, setSelectedTeam] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Table Sorting & Pagination
  const [sortField, setSortField] = useState<SortField>('totalJamLembur');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [empPage, setEmpPage] = useState<number>(1);
  const empPageSize = 10;

  // Drill-down Modal State
  const [drillDownEmployee, setDrillDownEmployee] = useState<Employee | null>(null);

  // Monitor Kehadiran State
  const [kehadiranStatusFilter, setKehadiranStatusFilter] = useState<
    'ALL' | 'HADIR' | 'TERLAMBAT' | 'SAKIT' | 'ALPHA' | 'LIBUR'
  >('ALL');
  const [kehadiranPage, setKehadiranPage] = useState<number>(1);
  const kehadiranPageSize = 10;
  const [previewPhoto, setPreviewPhoto] = useState<{
    nama: string;
    npp: string;
    tanggal: string;
    fotoInUrl?: string;
    fotoOutUrl?: string;
    jamMasuk?: string;
    jamPulang?: string;
    metode?: string;
    jarakIn?: number;
    focus?: 'IN' | 'OUT';
    loading?: boolean;
  } | null>(null);

  // Monitor Lembur (L1 - L4) State
  const [lemburStageFilter, setLemburStageFilter] = useState<'ALL' | OvertimeStatus>('ALL');
  const [lemburTypeFilter, setLemburTypeFilter] = useState<string>('ALL');
  const [lemburPeriodScope, setLemburPeriodScope] = useState<'PERIOD' | 'ALL'>('ALL');
  const [lemburPage, setLemburPage] = useState<number>(1);
  const lemburPageSize = 10;
  const [selectedMonitorSpl, setSelectedMonitorSpl] = useState<OvertimeRequest | null>(null);

  // Excel Export State
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // Modal Download Rekap Bulanan PTT Proyek (Resmi Cabang Sangatta)
  const [showPttRecapModal, setShowPttRecapModal] = useState<boolean>(false);
  const [pttRecapMonth, setPttRecapMonth] = useState<number>(selectedMonth);
  const [pttRecapYear, setPttRecapYear] = useState<number>(selectedYear);
  const [pttRecapLokasi, setPttRecapLokasi] = useState<string>('ALL');
  const [pttRecapKlien, setPttRecapKlien] = useState<string>('ALL');
  const [pttRecapTeam, setPttRecapTeam] = useState<string>('ALL');
  const [pttRecapCabangNama, setPttRecapCabangNama] = useState<string>('CABANG SANGATTA');
  const [isExportingPtt, setIsExportingPtt] = useState<boolean>(false);
  const [pttExportSuccess, setPttExportSuccess] = useState<string | null>(null);

  // Authorization: HC, IT, Koordinator, Kabid, Ka. UP, Kabid Dukbis, Kacab, dan Manajemen (data gaji & nominal dirahasiakan sesuai role)
  const canDownloadPttRecap = currentUser.roles.some((r) =>
    ['HC', 'IT', 'KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'MANAJEMEN'].includes(r)
  );

  // Data fetching from DB
  const locations = db.getLocations();
  const employees = db.getEmployees();
  const attendances = db.getAttendances();
  const spls = db.getOvertimeRequests();
  const rosters = db.getRosters();
  const schedules = db.getSchedules();
  const teams = db.getTeams();
  const holidays = db.getHolidays();

  const openAttendancePhotoPreview = async (params: {
    attId?: string;
    nama: string;
    npp: string;
    tanggal: string;
    fotoInUrl?: string;
    fotoOutUrl?: string;
    hasFotoIn?: boolean;
    hasFotoOut?: boolean;
    jamMasuk?: string;
    jamPulang?: string;
    metode?: string;
    jarakIn?: number;
    focus?: 'IN' | 'OUT';
  }) => {
    const needsFetch = Boolean(
      params.attId &&
        ((params.hasFotoIn && !params.fotoInUrl) || (params.hasFotoOut && !params.fotoOutUrl))
    );
    setPreviewPhoto({
      nama: params.nama,
      npp: params.npp,
      tanggal: params.tanggal,
      fotoInUrl: params.fotoInUrl,
      fotoOutUrl: params.fotoOutUrl,
      jamMasuk: params.jamMasuk,
      jamPulang: params.jamPulang,
      metode: params.metode,
      jarakIn: params.jarakIn,
      focus: params.focus,
      loading: needsFetch,
    });
    if (needsFetch && params.attId) {
      try {
        const res = await ApiClient.getAttendancePhotos(params.attId);
        setPreviewPhoto((prev) => {
          if (!prev || prev.npp !== params.npp || prev.tanggal !== params.tanggal) return prev;
          return {
            ...prev,
            fotoInUrl: res.fotoIn || prev.fotoInUrl,
            fotoOutUrl: res.fotoOut || prev.fotoOutUrl,
            loading: false,
          };
        });
      } catch {
        setPreviewPhoto((prev) => (prev ? { ...prev, loading: false } : prev));
      }
    }
  };

  // Hierarchical scoping: Koordinator, Kabid, Kabid Dukbis, Kacab only see subordinates below them
  const scopedEmployees = useMemo(() => {
    return HierarchyService.getVisibleSubordinates(currentUser, employees, {
      includeSelf: false,
    });
  }, [currentUser, employees]);

  // Filtered employees list based on global filters within hierarchical scope (only active employees)
  const filteredEmployees = useMemo(() => {
    return scopedEmployees.filter((emp) => {
      if (!emp.aktif) return false;
      if (selectedLocation !== 'ALL' && emp.lokasiId !== selectedLocation) return false;
      if (selectedCategory !== 'ALL' && emp.kategori !== selectedCategory) return false;
      if (selectedTeam !== 'ALL' && emp.teamId !== selectedTeam) return false;
      if (
        searchTerm &&
        !emp.nama.toLowerCase().includes(searchTerm.toLowerCase()) &&
        !emp.npp.toLowerCase().includes(searchTerm.toLowerCase()) &&
        !emp.jabatan.toLowerCase().includes(searchTerm.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [scopedEmployees, selectedLocation, selectedCategory, selectedTeam, searchTerm]);

  // Months list for dropdown
  const monthNames = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  // Helper: check if a date string YYYY-MM-DD matches current active period
  const isDateInPeriod = (dateStr: string): boolean => {
    if (!dateStr) return false;
    if (activeTab === 'HARIAN') {
      return dateStr === selectedDate;
    }
    if (activeTab === 'BULANAN') {
      const [y, m] = dateStr.split('-').map(Number);
      return y === selectedYear && m === selectedMonth;
    }
    if (activeTab === 'TAHUNAN') {
      const [y] = dateStr.split('-').map(Number);
      return y === selectedYear;
    }
    return false;
  };

  // Helper for period label string
  const currentPeriodLabel = useMemo(() => {
    if (activeTab === 'HARIAN') return selectedDate;
    if (activeTab === 'BULANAN') return `${monthNames[selectedMonth - 1]} ${selectedYear}`;
    return `Tahun ${selectedYear}`;
  }, [activeTab, selectedDate, selectedMonth, selectedYear]);

  const todayStr = RosterGenerator.formatDate(new Date());

  const rosterOverrideMap = useMemo(() => {
    const map = new Map<string, typeof rosters[number]>();
    rosters.forEach((r) => {
      map.set(`${r.employeeId}|${r.tanggal}`, r);
    });
    return map;
  }, [rosters]);

  const teamById = useMemo(() => {
    const map = new Map<string, typeof teams[number]>();
    teams.forEach((t) => map.set(t.id, t));
    return map;
  }, [teams]);

  const scheduleByKey = useMemo(() => {
    const map = new Map<string, typeof schedules[number]>();
    schedules.forEach((s) => {
      if (s.id) map.set(s.id, s);
      if (s.kode) map.set(s.kode, s);
      if ((s as any)._id) map.set((s as any)._id, s);
    });
    return map;
  }, [schedules]);

  const isScheduledWorkDay = (emp: Employee, dateStr: string): boolean => {
    const empTeam = emp.teamId ? teamById.get(emp.teamId) : undefined;
    const schKey = empTeam?.jadwalId || emp.tipeJadwalId;
    const empSchedule = schKey ? scheduleByKey.get(schKey) : undefined;
    const override = rosterOverrideMap.get(`${emp.id}|${dateStr}`);
    const dayShift = RosterGenerator.hitungShiftHarian(
      dateStr,
      emp.tipeJadwalId,
      empTeam,
      override,
      empSchedule
    );
    const isHol = db.isHoliday(dateStr, emp.lokasiId);
    return !dayShift.isLibur && dayShift.shift !== 'OFF' && !isHol;
  };

  // ==========================================
  // HARIAN METRICS
  // ==========================================
  const harianMetrics = useMemo(() => {
    if (activeTab !== 'HARIAN') return null;

    const dayAtts = attendances.filter((a) => a.tanggalShift === selectedDate);
    const daySpls = spls.filter((s) => s.tanggal === selectedDate);

    // Filter by employee scope
    const empIdsSet = new Set(filteredEmployees.map((e) => e.id));
    const scopedAtts = dayAtts.filter((a) => empIdsSet.has(a.employeeId));
    const scopedSpls = daySpls.filter((s) => empIdsSet.has(s.employeeId));

    const hadir = scopedAtts.filter((a) => isAttendedOnDay(a)).length;
    const terlambat = scopedAtts.filter((a) => a.status === 'TERLAMBAT').length;
    const sakit = scopedAtts.filter((a) => a.status === 'SAKIT').length;

    // Scheduled to work today from master jadwal/tim/roster override
    const scheduledTodayEmps = filteredEmployees.filter((emp) =>
      isScheduledWorkDay(emp, selectedDate)
    );
    const settledEmpIds = new Set(
      scopedAtts.filter((a) => isAttendedOnDay(a) || a.status === 'SAKIT').map((a) => a.employeeId)
    );
    const alphaCount =
      selectedDate <= todayStr
        ? scheduledTodayEmps.filter((emp) => !settledEmpIds.has(emp.id)).length
        : 0;

    // Sedang lembur (SPL aktif yang tidak ditolak & belum clock-out)
    const activeDaySpls = scopedSpls.filter((s) => s.status !== 'DITOLAK' && s.status !== 'DRAFT');
    const sedangLembur = activeDaySpls.filter((s) => {
      const att = scopedAtts.find((a) => a.employeeId === s.employeeId);
      return att && !att.clockOutAt; // Still clocked in
    }).length;

    // Biaya lembur langsung terhitung begitu disetujui Koordinator (L1)
    const countedDaySpls = scopedSpls.filter((s) => HierarchyService.isOvertimeCostCounted(s));
    let totalJam = 0;
    let totalNominal = 0;
    countedDaySpls.forEach((s) => {
      if (s.hasil) {
        totalJam += s.hasil.jamDibayar || 0;
        totalNominal += s.hasil.nominal || 0;
      }
    });

    const pendingSplCount = scopedSpls.filter((s) =>
      [
        'MENUNGGU_KOORDINATOR',
        'MENUNGGU_KABID',
        'MENUNGGU_KABID_DUKBIS',
        'MENUNGGU_KACAB',
      ].includes(s.status)
    ).length;

    return {
      hadir,
      terlambat,
      sakit,
      alpha: alphaCount,
      sedangLembur,
      totalJam,
      totalNominal,
      pendingSplCount,
      totalJadwalKerja: scheduledTodayEmps.length,
    };
  }, [activeTab, selectedDate, todayStr, attendances, spls, filteredEmployees, rosterOverrideMap, teamById, scheduleByKey]);

  // ==========================================
  // BULANAN METRICS & DAILY TREND
  // ==========================================
  const bulananMetrics = useMemo(() => {
    if (activeTab !== 'BULANAN') return null;

    const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
    const empIdsSet = new Set(filteredEmployees.map((e) => e.id));

    // Daily buckets for chart
    const dailyData: Array<{ day: number; dateStr: string; hadir: number; jamLembur: number; nominalLembur: number }> = [];

    let totalJam = 0;
    let totalNominal = 0;
    let totalKehadiranPresensi = 0;
    let totalJadwalBulan = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dAtts = attendances.filter(
        (a) => a.tanggalShift === dStr && empIdsSet.has(a.employeeId) && isAttendedOnDay(a)
      );
      const dSpls = spls.filter(
        (s) =>
          s.tanggal === dStr &&
          empIdsSet.has(s.employeeId) &&
          HierarchyService.isOvertimeCostCounted(s)
      );

      let scheduledDayCount = 0;
      if (dStr <= todayStr) {
        for (const emp of filteredEmployees) {
          if (isScheduledWorkDay(emp, dStr)) scheduledDayCount++;
        }
      }

      let dJam = 0;
      let dNominal = 0;
      dSpls.forEach((s) => {
        if (s.hasil) {
          dJam += s.hasil.jamDibayar || 0;
          dNominal += s.hasil.nominal || 0;
        }
      });

      totalJam += dJam;
      totalNominal += dNominal;
      totalKehadiranPresensi += dAtts.length;
      totalJadwalBulan += scheduledDayCount;

      dailyData.push({
        day: d,
        dateStr: dStr,
        hadir: dAtts.length,
        jamLembur: dJam,
        nominalLembur: dNominal,
      });
    }

    // Previous Month Comparison (MoM)
    const prevYear = selectedMonth === 1 ? selectedYear - 1 : selectedYear;
    const prevMonth = selectedMonth === 1 ? 12 : selectedMonth - 1;
    const prevMonthPrefix = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;

    const prevSpls = spls.filter(
      (s) =>
        s.tanggal.startsWith(prevMonthPrefix) &&
        empIdsSet.has(s.employeeId) &&
        HierarchyService.isOvertimeCostCounted(s)
    );
    let prevJam = 0;
    let prevNominal = 0;
    prevSpls.forEach((s) => {
      if (s.hasil) {
        prevJam += s.hasil.jamDibayar || 0;
        prevNominal += s.hasil.nominal || 0;
      }
    });

    const prevAtts = attendances.filter(
      (a) => a.tanggalShift.startsWith(prevMonthPrefix) && empIdsSet.has(a.employeeId) && isAttendedOnDay(a)
    );
    const prevHadirCount = prevAtts.length;

    // Delta calculations
    const jamDelta = totalJam - prevJam;
    const jamPercent = prevJam > 0 ? ((jamDelta / prevJam) * 100).toFixed(1) : '0';

    const hadirDelta = totalKehadiranPresensi - prevHadirCount;
    const hadirPercent = prevHadirCount > 0 ? ((hadirDelta / prevHadirCount) * 100).toFixed(1) : '0';

    const avgKehadiranPersen = totalJadwalBulan > 0
      ? Math.min(100, Math.round((totalKehadiranPresensi / totalJadwalBulan) * 100))
      : 0;

    return {
      totalJam,
      totalNominal,
      avgKehadiranPersen,
      dailyData,
      prevJam,
      jamDelta,
      jamPercent,
      prevHadirCount,
      hadirDelta,
      hadirPercent,
      prevMonthLabel: `${monthNames[prevMonth - 1]} ${prevYear}`,
    };
  }, [activeTab, selectedMonth, selectedYear, todayStr, filteredEmployees, attendances, spls, rosterOverrideMap, teamById, scheduleByKey]);

  // ==========================================
  // TAHUNAN METRICS & 12-MONTH TREND
  // ==========================================
  const tahunanMetrics = useMemo(() => {
    if (activeTab !== 'TAHUNAN') return null;

    const empIdsSet = new Set(filteredEmployees.map((e) => e.id));
    const monthlySummary: Array<{
      monthIndex: number;
      monthLabel: string;
      hadir: number;
      totalJadwal: number;
      kehadiranPersen: number;
      jamLembur: number;
      nominalLembur: number;
    }> = [];

    let yearTotalJam = 0;
    let yearTotalNominal = 0;
    let yearTotalHadir = 0;
    let yearTotalJadwal = 0;

    for (let m = 1; m <= 12; m++) {
      const prefix = `${selectedYear}-${String(m).padStart(2, '0')}`;
      const mAtts = attendances.filter(
        (a) => a.tanggalShift.startsWith(prefix) && empIdsSet.has(a.employeeId) && isAttendedOnDay(a)
      );
      const mSpls = spls.filter(
        (s) =>
          s.tanggal.startsWith(prefix) &&
          empIdsSet.has(s.employeeId) &&
          HierarchyService.isOvertimeCostCounted(s)
      );

      let jadwalCount = 0;
      const daysInMonth = new Date(selectedYear, m, 0).getDate();
      for (let d = 1; d <= daysInMonth; d++) {
        const dStr = `${prefix}-${String(d).padStart(2, '0')}`;
        if (dStr > todayStr) break;
        for (const emp of filteredEmployees) {
          if (isScheduledWorkDay(emp, dStr)) jadwalCount++;
        }
      }

      let mJam = 0;
      let mNominal = 0;
      mSpls.forEach((s) => {
        if (s.hasil) {
          mJam += s.hasil.jamDibayar || 0;
          mNominal += s.hasil.nominal || 0;
        }
      });

      const hadirCount = mAtts.length;
      const pct = jadwalCount > 0 ? Math.min(100, Math.round((hadirCount / jadwalCount) * 100)) : 0;

      yearTotalJam += mJam;
      yearTotalNominal += mNominal;
      yearTotalHadir += hadirCount;
      yearTotalJadwal += jadwalCount;

      monthlySummary.push({
        monthIndex: m,
        monthLabel: monthNames[m - 1],
        hadir: hadirCount,
        totalJadwal: jadwalCount,
        kehadiranPersen: pct,
        jamLembur: mJam,
        nominalLembur: mNominal,
      });
    }

    const yearAvgKehadiran = yearTotalJadwal > 0
      ? Math.min(100, Math.round((yearTotalHadir / yearTotalJadwal) * 100))
      : 0;

    return {
      yearTotalJam,
      yearTotalNominal,
      yearAvgKehadiran,
      monthlySummary,
    };
  }, [activeTab, selectedYear, todayStr, filteredEmployees, attendances, spls, rosterOverrideMap, teamById, scheduleByKey]);

  // ==========================================
  // REKAP SEMUA PEGAWAI TABLE CALCULATION
  // ==========================================
  const activePeriodDatesUpToToday = useMemo(() => {
    const dates: string[] = [];
    if (activeTab === 'HARIAN') {
      if (selectedDate <= todayStr) dates.push(selectedDate);
    } else if (activeTab === 'BULANAN') {
      const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
      const prefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
      for (let d = 1; d <= daysInMonth; d++) {
        const dStr = `${prefix}-${String(d).padStart(2, '0')}`;
        if (dStr > todayStr) break;
        dates.push(dStr);
      }
    } else if (activeTab === 'TAHUNAN') {
      for (let m = 1; m <= 12; m++) {
        const daysInMonth = new Date(selectedYear, m, 0).getDate();
        const prefix = `${selectedYear}-${String(m).padStart(2, '0')}`;
        for (let d = 1; d <= daysInMonth; d++) {
          const dStr = `${prefix}-${String(d).padStart(2, '0')}`;
          if (dStr > todayStr) break;
          dates.push(dStr);
        }
      }
    }
    return dates;
  }, [activeTab, selectedDate, selectedMonth, selectedYear, todayStr]);

  const employeeRecapList = useMemo(() => {
    return filteredEmployees.map((emp) => {
      const empSite = locations.find((l) => l.id === emp.lokasiId)?.nama || '-';
      const empTeam = teams.find((t) => t.id === emp.teamId)?.nama || '-';
      const empJadwal = schedules.find((s) => s.id === emp.tipeJadwalId || s.kode === emp.tipeJadwalId)?.nama || emp.tipeJadwalId;

      // Filter attendances in the period
      const empAtts = attendances.filter(
        (a) => a.employeeId === emp.id && isDateInPeriod(a.tanggalShift)
      );

      const hadir = empAtts.filter((a) => isAttendedOnDay(a)).length;
      const terlambat = empAtts.filter((a) => a.status === 'TERLAMBAT').length;
      const sakit = empAtts.filter((a) => a.status === 'SAKIT').length;

      const settledDates = new Set(
        empAtts.filter((a) => isAttendedOnDay(a) || a.status === 'SAKIT').map((a) => a.tanggalShift)
      );
      let alpha = 0;
      for (const dStr of activePeriodDatesUpToToday) {
        if (!settledDates.has(dStr) && isScheduledWorkDay(emp, dStr)) {
          alpha++;
        }
      }

      // Overtime in period (counted immediately once approved by Koordinator L1)
      const empSpls = spls.filter(
        (s) =>
          s.employeeId === emp.id &&
          isDateInPeriod(s.tanggal) &&
          HierarchyService.isOvertimeCostCounted(s)
      );
      let totalJamLembur = 0;
      let nominalLembur = 0;
      empSpls.forEach((s) => {
        if (s.hasil) {
          totalJamLembur += s.hasil.jamDibayar || 0;
          nominalLembur += s.hasil.nominal || 0;
        }
      });

      // Warning Indicator (Regulation PP 36/2021)
      // Kuning >= 72h, Merah >= 80h per month
      let warningStatus: 'NORMAL' | 'KUNING' | 'MERAH' = 'NORMAL';
      if (totalJamLembur >= 80) warningStatus = 'MERAH';
      else if (totalJamLembur >= 72) warningStatus = 'KUNING';

      return {
        employee: emp,
        npp: emp.npp,
        nama: emp.nama,
        site: empSite,
        kategori: emp.kategori,
        jadwal: empJadwal,
        tim: empTeam,
        hadir,
        terlambat,
        sakit,
        alpha,
        totalJamLembur,
        nominalLembur,
        warningStatus,
      };
    });
  }, [filteredEmployees, attendances, spls, locations, teams, schedules, activeTab, selectedDate, selectedMonth, selectedYear, activePeriodDatesUpToToday, rosterOverrideMap, teamById, scheduleByKey]);

  // Sorted and Paginated Recap List
  const sortedRecapList = useMemo(() => {
    return [...employeeRecapList].sort((a, b) => {
      let valA: any = a[sortField];
      let valB: any = b[sortField];
      if (typeof valA === 'string') {
        valA = valA.toLowerCase();
        valB = valB.toLowerCase();
      }
      if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });
  }, [employeeRecapList, sortField, sortOrder]);

  const paginatedRecapList = useMemo(() => {
    const start = (empPage - 1) * empPageSize;
    return sortedRecapList.slice(start, start + empPageSize);
  }, [sortedRecapList, empPage, empPageSize]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  // Export to Excel handler
  const handleExportExcel = async () => {
    try {
      setIsExporting(true);
      const filterInfo = `Lokasi: ${
        selectedLocation === 'ALL' ? 'Semua Lokasi' : locations.find((l) => l.id === selectedLocation)?.nama
      } | Kategori: ${selectedCategory} | Tim: ${selectedTeam}`;

      const excelRows = employeeRecapList.map((item) => ({
        npp: item.npp,
        nama: item.nama,
        site: item.site,
        kategori: item.kategori,
        jadwal: item.jadwal,
        hadir: item.hadir,
        terlambat: item.terlambat,
        alpha: item.alpha,
        totalJamLembur: item.totalJamLembur,
        nominalLembur: item.nominalLembur,
        warningStatus:
          item.warningStatus === 'MERAH'
            ? 'Kritis (≥80 Jam)'
            : item.warningStatus === 'KUNING'
            ? 'Peringatan (≥72 Jam)'
            : 'Normal',
      }));

      const buf = await ExcelExportService.generateExecutiveRecapExcel(
        `Rekapitulasi Absensi & Lembur Eksekutif - ${activeTab}`,
        currentPeriodLabel,
        filterInfo,
        excelRows,
        effectiveShowNominal
      );

      const blob = new Blob([buf.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Rekap_Eksekutif_${activeTab}_${currentPeriodLabel.replace(/\s+/g, '_')}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setBannerError(`Gagal mengekspor data Excel: ${err?.message || 'Terjadi kesalahan sistem'}`);
    } finally {
      setIsExporting(false);
    }
  };

  // Daftar unik Klien / Perusahaan untuk dropdown filter rekap
  const availableClients = useMemo(() => {
    const set = new Set<string>();
    scopedEmployees.forEach((e) => {
      if (e.klien) set.add(e.klien);
    });
    return Array.from(set).sort();
  }, [scopedEmployees]);

  // Handler Download Rekap Bulanan Resmi PTT Proyek
  const handleDownloadPttRecap = async () => {
    if (!canDownloadPttRecap) {
      setBannerError('Akses ditolak: Anda tidak memiliki hak mengunduh rekap ini.');
      return;
    }
    try {
      setIsExportingPtt(true);
      const res = await ExcelExportService.generatePttProyekMonthlyRecapExcel({
        month: pttRecapMonth,
        year: pttRecapYear,
        cabangNama: pttRecapCabangNama,
        filterLokasiId: pttRecapLokasi,
        filterKlien: pttRecapKlien,
        filterTeamId: pttRecapTeam,
        employees: scopedEmployees,
        locations,
        teams,
        schedules,
        attendances,
        rosters,
      });

      ExcelExportService.triggerBrowserDownload(res.uint8Array, res.fileName);

      // Audit Log dicatat di server MongoDB Atlas & store lokal
      const auditPayload = {
        aksi: 'DOWNLOAD_REKAP_BULANAN',
        objek: 'rekap_bulanan_ptt_proyek',
        objekId: res.fileName,
        nilaiBaru: {
          bulan: pttRecapMonth,
          tahun: pttRecapYear,
          cabang: pttRecapCabangNama,
          filterLokasi: pttRecapLokasi,
          filterKlien: pttRecapKlien,
          filterTeam: pttRecapTeam,
        },
        alasan: `Unduh Rekap Absensi Bulanan PTT Proyek (${res.fileName}) sesuai template resmi`,
      };
      void ApiClient.createAuditLog(auditPayload).catch((e: any) =>
        console.warn('[Atlas] Gagal menyimpan audit log unduh rekap:', e?.message)
      );
      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: currentUser.roles[0],
        ...auditPayload,
      });

      setPttExportSuccess(`File ${res.fileName} berhasil dibuat dan diunduh!`);
      setTimeout(() => {
        setPttExportSuccess(null);
        setShowPttRecapModal(false);
      }, 2000);
    } catch (err: any) {
      console.error('Gagal membuat rekap bulanan:', err);
      setBannerError(`Gagal membuat rekap Excel: ${err?.message || 'Terjadi kesalahan sistem'}`);
    } finally {
      setIsExportingPtt(false);
    }
  };

  // Drill-down data for a single clicked employee
  const drillDownDetails = useMemo(() => {
    if (!drillDownEmployee) return null;
    const emp = drillDownEmployee;
    const empAtts = attendances.filter((a) => a.employeeId === emp.id && isDateInPeriod(a.tanggalShift));
    const empSpls = spls.filter((s) => s.employeeId === emp.id && isDateInPeriod(s.tanggal));
    const empRosters = rosters.filter((r) => r.employeeId === emp.id && isDateInPeriod(r.tanggal));

    // Consolidate dates
    const allDates = Array.from(
      new Set([
        ...empAtts.map((a) => a.tanggalShift),
        ...empSpls.map((s) => s.tanggal),
        ...empRosters.map((r) => r.tanggal),
      ])
    ).sort();

    const dateRecords = allDates.map((dateStr) => {
      const att = empAtts.find((a) => a.tanggalShift === dateStr);
      const roster = empRosters.find((r) => r.tanggal === dateStr);
      const spl = empSpls.find(
        (s) => s.tanggal === dateStr && HierarchyService.isOvertimeCostCounted(s)
      );

      const clockInStr = att?.clockInAt
        ? new Date(att.clockInAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        : '-';
      const clockOutStr = att?.clockOutAt
        ? new Date(att.clockOutAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        : att?.clockInAt
        ? 'Belum Pulang'
        : '-';

      const empTeamObj = emp.teamId ? teams.find((t) => t.id === emp.teamId) : undefined;
      const targetSchId = empTeamObj?.jadwalId || emp.tipeJadwalId;
      const empScheduleObj = schedules.find(
        (s) => s.id === targetSchId || s.kode === targetSchId || (s as any)._id === targetSchId
      );
      const dayShiftInfo = RosterGenerator.hitungShiftHarian(
        dateStr,
        emp.tipeJadwalId,
        empTeamObj,
        roster,
        empScheduleObj
      );
      const isHol = db.isHoliday(dateStr, emp.lokasiId);
      const effectiveShift = roster ? roster.shift : isHol ? 'OFF' : dayShiftInfo.shift || 'OFF';
      const effectiveJamMulai = roster?.jamMulai || dayShiftInfo.jamMulai;
      const rowStatus = resolveDayStatus(att, effectiveShift);

      let telatMenit: number | undefined;
      if (att?.clockInAt && effectiveJamMulai && rowStatus === 'TERLAMBAT') {
        const [startH, startM] = effectiveJamMulai.split(':').map(Number);
        const inDate = new Date(att.clockInAt);
        const diffMin = inDate.getHours() * 60 + inDate.getMinutes() - (startH * 60 + startM);
        if (diffMin > 0) telatMenit = diffMin;
      }

      return {
        dateStr,
        shift: effectiveShift,
        status: rowStatus,
        telatMenit,
        clockIn: clockInStr,
        clockOut: clockOutStr,
        hasClockIn: Boolean(att?.clockInAt),
        attId: att?.id,
        fotoIn: att?.fotoIn,
        fotoOut: att?.fotoOut,
        hasFotoIn: Boolean(att?.fotoIn || att?.hasFotoIn),
        hasFotoOut: Boolean(att?.fotoOut || att?.hasFotoOut),
        metode: att?.metode,
        jarakIn: att?.jarakIn,
        jamLembur: spl?.hasil?.jamDibayar || 0,
        nominalLembur: spl?.hasil?.nominal || 0,
        catatan: att?.catatan || (spl?.items && spl.items.length > 0 ? spl.items[0].kegiatan : '-') || '-',
      };
    });

    const telatCount = dateRecords.filter((r) => r.status === 'TERLAMBAT').length;

    return {
      emp,
      dateRecords,
      telatCount,
    };
  }, [drillDownEmployee, attendances, spls, rosters, teams, schedules, holidays, activeTab, selectedDate, selectedMonth, selectedYear]);

  // ==========================================
  // MONITOR KEHADIRAN (HARIAN UNTUK L1 - L4)
  // ==========================================
  const attendanceMonitorRows = useMemo(() => {
    return filteredEmployees.map((emp) => {
      const att = attendances.find(
        (a) => a.employeeId === emp.id && a.tanggalShift === selectedDate
      );
      const roster = rosterOverrideMap.get(`${emp.id}|${selectedDate}`);
      const locName = locations.find((l) => l.id === emp.lokasiId)?.nama || '-';
      const empTeam = emp.teamId ? teamById.get(emp.teamId) : undefined;
      const teamName = empTeam?.nama || '-';
      const schKey = empTeam?.jadwalId || emp.tipeJadwalId;
      const empSchedule = schKey ? scheduleByKey.get(schKey) : undefined;
      const scheduleName = empSchedule?.nama || emp.tipeJadwalId;

      const dayShift = RosterGenerator.hitungShiftHarian(
        selectedDate,
        emp.tipeJadwalId,
        empTeam,
        roster,
        empSchedule
      );
      const isHol = db.isHoliday(selectedDate, emp.lokasiId);
      const shiftCode = roster ? roster.shift : isHol ? 'OFF' : dayShift.shift;
      const jamMulai = roster?.jamMulai || dayShift.jamMulai;
      const jamSelesai = roster?.jamSelesai || dayShift.jamSelesai;
      const derivedStatus = resolveDayStatus(att, shiftCode);

      return {
        employee: emp,
        locName,
        teamName,
        scheduleName,
        shiftCode,
        shiftJam:
          jamMulai && jamSelesai && shiftCode !== 'OFF'
            ? `${jamMulai} - ${jamSelesai}`
            : isHol && !roster
            ? 'Libur Nasional'
            : shiftCode === 'OFF'
            ? 'Jadwal Off'
            : '-',
        status: derivedStatus,
        attendance: att,
      };
    });
  }, [filteredEmployees, attendances, rosterOverrideMap, locations, teamById, scheduleByKey, holidays, selectedDate]);

  const attendanceMonitorStats = useMemo(() => {
    const total = attendanceMonitorRows.length;
    const terjadwalKerja = attendanceMonitorRows.filter((r) => r.shiftCode !== 'OFF').length;
    const hadir = attendanceMonitorRows.filter(
      (r) => r.status === 'HADIR' || r.status === 'TERLAMBAT'
    ).length;
    const terlambat = attendanceMonitorRows.filter((r) => r.status === 'TERLAMBAT').length;
    const sakit = attendanceMonitorRows.filter((r) => r.status === 'SAKIT').length;
    const alpha = attendanceMonitorRows.filter((r) => r.status === 'ALPHA').length;
    const libur = attendanceMonitorRows.filter((r) => r.status === 'LIBUR').length;
    return { total, terjadwalKerja, hadir, terlambat, sakit, alpha, libur };
  }, [attendanceMonitorRows]);

  const filteredAttendanceRows = useMemo(() => {
    return attendanceMonitorRows.filter((row) => {
      if (kehadiranStatusFilter === 'ALL') return true;
      if (kehadiranStatusFilter === 'HADIR') {
        return row.status === 'HADIR' || row.status === 'TERLAMBAT';
      }
      return row.status === kehadiranStatusFilter;
    });
  }, [attendanceMonitorRows, kehadiranStatusFilter]);

  const paginatedAttendanceRows = useMemo(() => {
    const start = (kehadiranPage - 1) * kehadiranPageSize;
    return filteredAttendanceRows.slice(start, start + kehadiranPageSize);
  }, [filteredAttendanceRows, kehadiranPage, kehadiranPageSize]);

  // ==========================================
  // MONITOR LEMBUR (L1 - L4 APPROVAL PIPELINE)
  // ==========================================
  const scopedSplPool = useMemo(() => {
    const empMap = new Map(filteredEmployees.map((e) => [e.id, e]));
    return spls
      .filter((spl) => {
        if (!empMap.has(spl.employeeId)) return false;
        if (lemburPeriodScope === 'PERIOD' && !isDateInPeriod(spl.tanggal)) return false;
        if (lemburTypeFilter !== 'ALL' && spl.tipe !== lemburTypeFilter) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt || b.tanggal).getTime() - new Date(a.createdAt || a.tanggal).getTime());
  }, [spls, filteredEmployees, lemburPeriodScope, lemburTypeFilter, activeTab, selectedDate, selectedMonth, selectedYear]);

  const lemburPipelineStats = useMemo(() => {
    const stages: OvertimeStatus[] = [
      'MENUNGGU_KOORDINATOR',
      'MENUNGGU_KABID',
      'MENUNGGU_KABID_DUKBIS',
      'MENUNGGU_KACAB',
      'DISETUJUI',
      'DITOLAK',
    ];
    const map: Record<OvertimeStatus, { count: number; jam: number; nominal: number }> = {
      DRAFT: { count: 0, jam: 0, nominal: 0 },
      MENUNGGU_KOORDINATOR: { count: 0, jam: 0, nominal: 0 },
      MENUNGGU_KABID: { count: 0, jam: 0, nominal: 0 },
      MENUNGGU_KABID_DUKBIS: { count: 0, jam: 0, nominal: 0 },
      MENUNGGU_KACAB: { count: 0, jam: 0, nominal: 0 },
      DISETUJUI: { count: 0, jam: 0, nominal: 0 },
      DITOLAK: { count: 0, jam: 0, nominal: 0 },
    };
    scopedSplPool.forEach((s) => {
      const bucket = map[s.status];
      if (!bucket) return;
      bucket.count += 1;
      bucket.jam += s.hasil?.jamDibayar ?? s.totalJam;
      if (HierarchyService.isOvertimeCostCounted(s) && s.hasil) {
        bucket.nominal += s.hasil.nominal || 0;
      }
    });
    return { stages, map };
  }, [scopedSplPool]);

  const filteredMonitorSpls = useMemo(() => {
    if (lemburStageFilter === 'ALL') return scopedSplPool;
    return scopedSplPool.filter((s) => s.status === lemburStageFilter);
  }, [scopedSplPool, lemburStageFilter]);

  const paginatedMonitorSpls = useMemo(() => {
    const start = (lemburPage - 1) * lemburPageSize;
    return filteredMonitorSpls.slice(start, start + lemburPageSize);
  }, [filteredMonitorSpls, lemburPage, lemburPageSize]);

  // Supervisory Level Label for Header
  const activeHierarchyLevelLabel = useMemo(() => {
    if (isHc) return 'HC Admin (Akses Penuh)';
    if (currentUser.roles.includes('KACAB')) return 'Level 4 · Kacab (Semua Lintas Site)';
    if (currentUser.roles.includes('KABID_DUKBIS')) return 'Level 3 · Kabid Dukbis (Semua Lintas Site)';
    if (currentUser.roles.includes('IT')) return 'Fungsi IT (Monitoring Non-Nominal)';
    if (currentUser.roles.includes('MANAJEMEN')) return 'Manajemen Eksekutif';
    if (currentUser.roles.includes('KABID') || currentUser.roles.includes('KAUP')) return 'Level 2 · Kabid / Ka. UP';
    if (currentUser.roles.includes('KOORDINATOR')) return 'Level 1 · Koordinator';
    return 'Pengawas';
  }, [currentUser.roles, isHc]);

  const hasActiveGlobalFilter =
    selectedLocation !== 'ALL' ||
    selectedCategory !== 'ALL' ||
    selectedTeam !== 'ALL' ||
    searchTerm.trim() !== '';

  const filteredTeamsForDropdown = useMemo(() => {
    if (selectedLocation === 'ALL') return teams;
    return teams.filter((t) => t.lokasiId === selectedLocation);
  }, [teams, selectedLocation]);

  const resetAllPageNumbers = () => {
    setEmpPage(1);
    setKehadiranPage(1);
    setLemburPage(1);
  };

  const resetGlobalFilters = () => {
    setSelectedLocation('ALL');
    setSelectedCategory('ALL');
    setSelectedTeam('ALL');
    setSearchTerm('');
    resetAllPageNumbers();
  };

  const renderFilterSearchCard = (extraControls?: React.ReactNode, bottomSlot?: React.ReactNode) => (
    <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 text-xs">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-slate-500 font-semibold mr-0.5">
            <Filter className="w-3.5 h-3.5 text-sky-600" />
            <span>Filter:</span>
          </div>

          {/* Filter Site / Lokasi */}
          <select
            value={selectedLocation}
            onChange={(e) => {
              const nextLoc = e.target.value;
              setSelectedLocation(nextLoc);
              if (nextLoc !== 'ALL' && selectedTeam !== 'ALL') {
                const currentTeamObj = teams.find((t) => t.id === selectedTeam);
                if (currentTeamObj && currentTeamObj.lokasiId !== nextLoc) {
                  setSelectedTeam('ALL');
                }
              }
              resetAllPageNumbers();
            }}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-sky-500 font-medium"
          >
            <option value="ALL">Semua Site / Lokasi</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.nama}
              </option>
            ))}
          </select>

          {/* Filter Kategori Pegawai */}
          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              resetAllPageNumbers();
            }}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-sky-500 font-medium"
          >
            <option value="ALL">Semua Kategori</option>
            <option value="PT">Pegawai Tetap (PT)</option>
            <option value="PTT_REGULER">PTT Reguler (Office)</option>
            <option value="PTT_PROJECT">PTT Project (Site/Shift)</option>
          </select>

          {/* Filter Tim / Crew */}
          <select
            value={selectedTeam}
            onChange={(e) => {
              setSelectedTeam(e.target.value);
              resetAllPageNumbers();
            }}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-sky-500 font-medium"
          >
            <option value="ALL">Semua Tim / Crew</option>
            {filteredTeamsForDropdown.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nama}
              </option>
            ))}
          </select>

          {extraControls}

          {hasActiveGlobalFilter && (
            <button
              type="button"
              onClick={resetGlobalFilters}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-semibold transition-colors"
            >
              Reset Filter
            </button>
          )}
        </div>

        {/* Search Pegawai */}
        <div className="relative w-full lg:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Cari NPP, Nama, Jabatan..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              resetAllPageNumbers();
            }}
            className="w-full pl-9 pr-7 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs focus:ring-2 focus:ring-sky-500"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                resetAllPageNumbers();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              title="Hapus pencarian"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {bottomSlot}
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {bannerError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center justify-between gap-2">
          <span className="font-semibold">{bannerError}</span>
          <button onClick={() => setBannerError(null)} className="p-1 hover:opacity-70">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ======================================================== */}
      {/* 1. TOP HEADER & PRIVACY TOGGLE */}
      {/* ======================================================== */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-sky-600 dark:text-sky-400">
              {activeHierarchyLevelLabel}
            </span>
            <span>·</span>
            <span>
              {isFullScope
                ? 'Seluruh Site'
                : `${scopedEmployees.length} Pegawai`}
            </span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
            Monitor Kehadiran &amp; Lembur (L1 – L4)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Privacy Toggle Nominal (Khusus HC & Manajemen) */}
          {canViewNominalInMonitoring && (
            <button
              onClick={() => setShowNominal(!showNominal)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-750 text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-2 transition-colors whitespace-nowrap"
              title="Sembunyikan atau tampilkan nominal rupiah lembur"
            >
              {showNominal ? <EyeOff className="w-4 h-4 text-slate-500" /> : <Eye className="w-4 h-4 text-slate-500" />}
              <span>{showNominal ? 'Sembunyikan Nominal' : 'Tampilkan Nominal'}</span>
            </button>
          )}

          {/* Export Excel Button */}
          <button
            onClick={handleExportExcel}
            disabled={isExporting}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-semibold flex items-center gap-2 shadow-sm transition-all disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>{isExporting ? 'Mengekspor...' : 'Export Excel Rekap'}</span>
          </button>

          {/* Download Rekap Bulanan PTT Proyek (Resmi PT SUCOFINDO Cabang Sangatta) */}
          {canDownloadPttRecap && (
            <button
              onClick={() => {
                setPttRecapMonth(selectedMonth);
                setPttRecapYear(selectedYear);
                setPttRecapLokasi(selectedLocation);
                setPttRecapTeam(selectedTeam);
                setShowPttRecapModal(true);
              }}
              className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-95 text-white text-xs font-semibold flex items-center gap-2 shadow-sm transition-all cursor-pointer"
              title="Unduh Rekap Bulanan Excel Resmi format PT SUCOFINDO Cabang Sangatta"
            >
              <FileSpreadsheet className="w-4 h-4 text-blue-200" />
              <span>Download Rekap Bulanan (.xlsx)</span>
            </button>
          )}
        </div>
      </div>

      {/* ======================================================== */}
      {/* SUB-MODUL NAVIGATION: RINGKASAN | MONITOR KEHADIRAN | MONITOR LEMBUR L1-L4 */}
      {/* ======================================================== */}
      <div className="bg-slate-100 dark:bg-slate-800/80 p-1.5 rounded-2xl flex items-center gap-1.5 overflow-x-auto">
        <button
          onClick={() => setMonitorSection('ringkasan')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            monitorSection === 'ringkasan'
              ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>Ringkasan &amp; Rekap Pegawai</span>
        </button>

        <button
          onClick={() => {
            setMonitorSection('kehadiran');
            setKehadiranPage(1);
          }}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            monitorSection === 'kehadiran'
              ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          <span>Monitor Kehadiran</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-mono">
            {attendanceMonitorStats.hadir}/{attendanceMonitorStats.terjadwalKerja}
          </span>
        </button>

        <button
          onClick={() => {
            setMonitorSection('lembur');
            setLemburPage(1);
          }}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            monitorSection === 'lembur'
              ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <ListChecks className="w-4 h-4" />
          <span>Monitor Lembur (L1 – L4)</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 font-mono">
            {scopedSplPool.length}
          </span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* 2. TAB SELECTION & PERIOD PICKERS */}
      {/* ======================================================== */}
      {(monitorSection === 'ringkasan' || (monitorSection === 'lembur' && lemburPeriodScope === 'PERIOD')) && (
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        {/* Tab Buttons: HARIAN, BULANAN, TAHUNAN */}
        <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
          <button
            onClick={() => {
              setActiveTab('HARIAN');
              setEmpPage(1);
            }}
            className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${
              activeTab === 'HARIAN'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>HARIAN</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('BULANAN');
              setEmpPage(1);
            }}
            className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${
              activeTab === 'BULANAN'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <CalendarDays className="w-4 h-4" />
            <span>BULANAN</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('TAHUNAN');
              setEmpPage(1);
            }}
            className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${
              activeTab === 'TAHUNAN'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <CalendarRange className="w-4 h-4" />
            <span>TAHUNAN</span>
          </button>
        </div>

        {/* Dynamic Period Picker based on Active Tab */}
        <div className="flex flex-wrap items-center gap-3">
          {activeTab === 'HARIAN' && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Pilih Tanggal:</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  setEmpPage(1);
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          )}

          {activeTab === 'BULANAN' && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Bulan:</span>
              <select
                value={selectedMonth}
                onChange={(e) => {
                  setSelectedMonth(Number(e.target.value));
                  setEmpPage(1);
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {monthNames.map((m, idx) => (
                  <option key={idx} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(Number(e.target.value));
                  setEmpPage(1);
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {[2024, 2025, 2026, 2027].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}

          {activeTab === 'TAHUNAN' && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Tahun:</span>
              <select
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(Number(e.target.value));
                  setEmpPage(1);
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {[2024, 2025, 2026, 2027].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
            Periode: {currentPeriodLabel}
          </div>
        </div>
      </div>
      )}

      {/* ======================================================== */}
      {/* 3. TAB-SPECIFIC METRICS CARDS & CHARTS (RINGKASAN) */}
      {/* ======================================================== */}

      {monitorSection === 'ringkasan' && (
      <>
      {/* 4A. TAB HARIAN VIEW */}
      {activeTab === 'HARIAN' && harianMetrics && (
        <div className="space-y-5">
          {/* Metrics Cards */}
          <div className={`grid grid-cols-2 sm:grid-cols-4 ${canViewNominalInMonitoring ? 'lg:grid-cols-8' : 'lg:grid-cols-7'} gap-3`}>
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block">Hadir</span>
              <div className="text-xl font-bold font-mono text-emerald-600 mt-1">
                {harianMetrics.hadir}
              </div>
              <span className="text-[10px] text-slate-400">Pegawai</span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block">Terlambat</span>
              <div className="text-xl font-bold font-mono text-amber-600 mt-1">
                {harianMetrics.terlambat}
              </div>
              <span className="text-[10px] text-slate-400">Pegawai</span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block">Tidak Hadir (Alpha)</span>
              <div className="text-xl font-bold font-mono text-rose-600 mt-1">
                {harianMetrics.alpha}
              </div>
              <span className="text-[10px] text-slate-400">Tanpa Keterangan</span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block">Sakit</span>
              <div className="text-xl font-bold font-mono text-indigo-600 mt-1">
                {harianMetrics.sakit}
              </div>
              <span className="text-[10px] text-slate-400">Tercatat Medis</span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block">Sedang Lembur</span>
              <div className="text-xl font-bold font-mono text-sky-600 mt-1">
                {harianMetrics.sedangLembur}
              </div>
              <span className="text-[10px] text-slate-400">Saat ini aktif</span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block">Total Jam Lembur</span>
              <div className="text-xl font-bold font-mono text-purple-600 mt-1">
                {harianMetrics.totalJam}
              </div>
              <span className="text-[10px] text-slate-400">Jam Terhitung</span>
            </div>

            {canViewNominalInMonitoring && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
                <span className="text-[11px] text-slate-500 block">Nominal Lembur</span>
                <div className="text-lg font-bold font-mono text-emerald-600 mt-1 truncate">
                  {effectiveShowNominal ? (
                    `Rp ${harianMetrics.totalNominal.toLocaleString('id-ID')}`
                  ) : (
                    <span className="text-slate-400 font-sans tracking-widest text-xs">••••••</span>
                  )}
                </div>
                <span className="text-[10px] text-slate-400">PP 36/2021</span>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block">SPL Menunggu</span>
              <div className="text-xl font-bold font-mono text-amber-500 mt-1">
                {harianMetrics.pendingSplCount}
              </div>
              <span className="text-[10px] text-slate-400">Approval Berjenjang</span>
            </div>
          </div>
        </div>
      )}

      {/* 4B. TAB BULANAN VIEW */}
      {activeTab === 'BULANAN' && bulananMetrics && (
        <div className="space-y-5">
          {/* Top KPI Cards with MoM Comparison */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewNominalInMonitoring ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-4`}>
            {/* Total Jam Lembur & MoM */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>Total Jam Lembur Bulan Ini</span>
                <Clock className="w-4 h-4 text-sky-500" />
              </div>
              <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white pt-1">
                {bulananMetrics.totalJam}{' '}
                <span className="text-sm font-normal text-slate-500">Jam</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs pt-1">
                {bulananMetrics.jamDelta > 0 ? (
                  <span className="text-rose-600 dark:text-rose-400 font-semibold flex items-center">
                    <ArrowUpRight className="w-3.5 h-3.5" /> +{bulananMetrics.jamPercent}%
                  </span>
                ) : bulananMetrics.jamDelta < 0 ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center">
                    <ArrowDownRight className="w-3.5 h-3.5" /> {bulananMetrics.jamPercent}%
                  </span>
                ) : (
                  <span className="text-slate-400 flex items-center">
                    <Minus className="w-3.5 h-3.5" /> 0%
                  </span>
                )}
                <span className="text-slate-400 text-[11px]">vs {bulananMetrics.prevMonthLabel}</span>
              </div>
            </div>

            {/* Total Nominal Lembur & MoM (Khusus HC & Manajemen) */}
            {canViewNominalInMonitoring && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
                <div className="flex items-center justify-between text-slate-500 text-xs">
                  <span>Total Biaya Lembur (PP 36/2021)</span>
                  <DollarSign className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white pt-1">
                  {effectiveShowNominal ? (
                    `Rp ${bulananMetrics.totalNominal.toLocaleString('id-ID')}`
                  ) : (
                    <span className="text-slate-400 font-sans tracking-widest">••••••••</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400 pt-1">
                  Terhitung sejak approval L1
                </div>
              </div>
            )}

            {/* Rata-Rata Kehadiran */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>Rata-Rata Kehadiran</span>
                <Users className="w-4 h-4 text-indigo-500" />
              </div>
              <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white pt-1">
                {bulananMetrics.avgKehadiranPersen}%
              </div>
              <div className="flex items-center gap-1.5 text-xs pt-1">
                {bulananMetrics.hadirDelta >= 0 ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center">
                    <ArrowUpRight className="w-3.5 h-3.5" /> +{bulananMetrics.hadirPercent}%
                  </span>
                ) : (
                  <span className="text-rose-600 dark:text-rose-400 font-semibold flex items-center">
                    <ArrowDownRight className="w-3.5 h-3.5" /> {bulananMetrics.hadirPercent}%
                  </span>
                )}
                <span className="text-slate-400 text-[11px]">vs {bulananMetrics.prevMonthLabel}</span>
              </div>
            </div>

            {/* Total Pegawai Aktif */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>Pegawai dalam Filter</span>
                <Building className="w-4 h-4 text-purple-500" />
              </div>
              <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white pt-1">
                {filteredEmployees.length}{' '}
                <span className="text-sm font-normal text-slate-500">Pegawai</span>
              </div>
              <div className="text-[11px] text-slate-400 pt-1">
                Dari {scopedEmployees.length} pegawai dalam lingkup akses
              </div>
            </div>
          </div>

          {/* Interactive Daily Trend Chart */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-sky-600" />
                <span>Tren Harian ({monthNames[selectedMonth - 1]} {selectedYear})</span>
              </h3>

              <div className="flex items-center gap-4 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-sky-500 inline-block" />
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Jam Lembur</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-emerald-500 inline-block" />
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Hadir</span>
                </div>
              </div>
            </div>

            {/* Daily Bars Visual Chart */}
            <div className="pt-4 overflow-x-auto">
              <div className="min-w-[650px] flex items-end gap-1.5 h-44 pb-6 border-b border-slate-100 dark:border-slate-800">
                {(() => {
                  const maxJam = Math.max(1, ...bulananMetrics.dailyData.map((d) => d.jamLembur));
                  const maxHadir = Math.max(1, ...bulananMetrics.dailyData.map((d) => d.hadir));

                  return bulananMetrics.dailyData.map((item) => {
                    const jamHeight = Math.max(4, Math.round((item.jamLembur / maxJam) * 120));
                    const hadirHeight = Math.max(4, Math.round((item.hadir / maxHadir) * 120));

                    return (
                      <div
                        key={item.day}
                        className="flex-1 flex flex-col items-center gap-1 group relative cursor-pointer"
                      >
                        {/* Tooltip on Hover */}
                        <div className="absolute -top-14 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-[10px] p-2 rounded-lg opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-20 whitespace-nowrap shadow-lg">
                          <div className="font-bold">Tgl {item.day} {monthNames[selectedMonth - 1]}</div>
                          <div>Lembur: {item.jamLembur} Jam</div>
                          <div>Hadir: {item.hadir} Pegawai</div>
                        </div>

                        {/* Side by side mini bars */}
                        <div className="w-full flex items-end justify-center gap-0.5 h-32">
                          <div
                            style={{ height: `${jamHeight}px` }}
                            className="w-1/2 bg-sky-500 hover:bg-sky-400 rounded-t transition-all"
                          />
                          <div
                            style={{ height: `${hadirHeight}px` }}
                            className="w-1/2 bg-emerald-500 hover:bg-emerald-400 rounded-t transition-all"
                          />
                        </div>

                        {/* Date label */}
                        <span className="text-[10px] text-slate-400 font-mono">
                          {item.day}
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4C. TAB TAHUNAN VIEW */}
      {activeTab === 'TAHUNAN' && tahunanMetrics && (
        <div className="space-y-5">
          {/* Top KPI Cards Year */}
          <div className={`grid grid-cols-1 ${canViewNominalInMonitoring ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-4`}>
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>Akumulasi Lembur Tahunan</span>
                <Clock className="w-4 h-4 text-sky-500" />
              </div>
              <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white pt-1">
                {tahunanMetrics.yearTotalJam}{' '}
                <span className="text-sm font-normal text-slate-500">Jam</span>
              </div>
              <div className="text-[11px] text-slate-400 pt-1">
                Tahun Kalender {selectedYear}
              </div>
            </div>

            {canViewNominalInMonitoring && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
                <div className="flex items-center justify-between text-slate-500 text-xs">
                  <span>Total Estimasi Beban Lembur</span>
                  <DollarSign className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white pt-1">
                  {effectiveShowNominal ? (
                    `Rp ${tahunanMetrics.yearTotalNominal.toLocaleString('id-ID')}`
                  ) : (
                    <span className="text-slate-400 font-sans tracking-widest">••••••••</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400 pt-1">
                  Terhitung sejak approval L1
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500 text-xs">
                <span>Rata-Rata Kehadiran Tahunan</span>
                <Users className="w-4 h-4 text-indigo-500" />
              </div>
              <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white pt-1">
                {tahunanMetrics.yearAvgKehadiran}%
              </div>
              <div className="text-[11px] text-slate-400 pt-1">
                Rata-rata 12 bulan
              </div>
            </div>
          </div>

          {/* 12-Month Bar Chart & Breakdown Table */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-sky-600" />
              <span>Grafik Total Lembur & Kehadiran Per Bulan ({selectedYear})</span>
            </h3>

            {/* 12-Month Bars */}
            <div className="pt-2 overflow-x-auto">
              <div className="min-w-[600px] flex items-end gap-3 h-48 pb-6 border-b border-slate-100 dark:border-slate-800">
                {(() => {
                  const maxJam = Math.max(1, ...tahunanMetrics.monthlySummary.map((m) => m.jamLembur));
                  return tahunanMetrics.monthlySummary.map((m) => {
                    const barHeight = Math.max(6, Math.round((m.jamLembur / maxJam) * 130));
                    return (
                      <div
                        key={m.monthIndex}
                        className="flex-1 flex flex-col items-center gap-1 group relative cursor-pointer"
                      >
                        <div className="absolute -top-14 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-[10px] p-2 rounded-lg opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-20 whitespace-nowrap shadow-lg">
                          <div className="font-bold">{m.monthLabel} {selectedYear}</div>
                          <div>Lembur: {m.jamLembur} Jam</div>
                          <div>Kehadiran: {m.kehadiranPersen}%</div>
                        </div>

                        <div className="w-full flex items-end justify-center h-32">
                          <div
                            style={{ height: `${barHeight}px` }}
                            className="w-full max-w-[36px] bg-sky-500 hover:bg-sky-400 rounded-t transition-all"
                          />
                        </div>

                        <span className="text-[10px] text-slate-500 font-medium truncate w-full text-center">
                          {m.monthLabel.substring(0, 3)}
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            {/* Perbandingan Antar Bulan Table */}
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500">
                    <th className="py-2.5 px-3">Bulan</th>
                    <th className="py-2.5 px-3 text-center">Kehadiran (%)</th>
                    <th className="py-2.5 px-3 text-right">Total Jam Lembur</th>
                    {effectiveShowNominal && <th className="py-2.5 px-3 text-right">Nominal Lembur</th>}
                    <th className="py-2.5 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {tahunanMetrics.monthlySummary.map((m) => (
                    <tr key={m.monthIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                        {m.monthLabel}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {m.kehadiranPersen}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-600">
                        {m.jamLembur} Jam
                      </td>
                      {effectiveShowNominal && (
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-600">
                          Rp {m.nominalLembur.toLocaleString('id-ID')}
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-center">
                        {m.jamLembur > 200 ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700">
                            Tinggi
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                            Normal
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 5. FILTER, SEARCH & TABEL REKAP UTAMA PEGAWAI */}
      {/* ======================================================== */}
      {renderFilterSearchCard()}

      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-sky-600" />
            <span>Rekapitulasi Pegawai ({filteredEmployees.length})</span>
          </h3>

          {/* Indikator Ambang Batas Regulasi */}
          <div className="flex items-center gap-3 text-xs bg-slate-50 dark:bg-slate-800/60 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 font-medium">Batas Lembur:</span>
            <div className="flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
              <span>≥ 72 Jam (Warning)</span>
            </div>
            <div className="flex items-center gap-1 text-[11px] text-rose-700 dark:text-rose-400 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
              <span>≥ 80 Jam (Kritis PP 36)</span>
            </div>
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500">
                <th
                  onClick={() => handleSort('npp')}
                  className="py-3 px-3 cursor-pointer hover:text-sky-600 transition-colors whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    <span>NPP</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort('nama')}
                  className="py-3 px-3 cursor-pointer hover:text-sky-600 transition-colors whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    <span>Nama Pegawai</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-3 whitespace-nowrap">Site / Lokasi</th>
                <th className="py-3 px-3 whitespace-nowrap">Kategori</th>
                <th className="py-3 px-3 whitespace-nowrap">Jadwal / Tim</th>
                <th
                  onClick={() => handleSort('hadir')}
                  className="py-3 px-3 text-center cursor-pointer hover:text-sky-600 transition-colors whitespace-nowrap"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Hadir</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort('terlambat')}
                  className="py-3 px-3 text-center cursor-pointer hover:text-sky-600 transition-colors whitespace-nowrap"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Terlambat</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort('alpha')}
                  className="py-3 px-3 text-center cursor-pointer hover:text-sky-600 transition-colors whitespace-nowrap"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Alpha</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort('totalJamLembur')}
                  className="py-3 px-3 text-right cursor-pointer hover:text-sky-600 transition-colors whitespace-nowrap"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Jam Lembur</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                {effectiveShowNominal && (
                  <th
                    onClick={() => handleSort('nominalLembur')}
                    className="py-3 px-3 text-right cursor-pointer hover:text-sky-600 transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Nominal Lembur</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                )}
                <th className="py-3 px-3 text-center whitespace-nowrap">Status Regulasi</th>
                <th className="py-3 px-2 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedRecapList.length === 0 ? (
                <tr>
                  <td colSpan={effectiveShowNominal ? 12 : 11} className="text-center py-8 text-slate-400">
                    Tidak ada data pegawai yang cocok dengan filter atau pencarian.
                  </td>
                </tr>
              ) : (
                paginatedRecapList.map((item) => (
                  <tr
                    key={item.employee.id}
                    onClick={() => setDrillDownEmployee(item.employee)}
                    className="hover:bg-sky-50/50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors group"
                  >
                    <td className="py-3 px-3 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {item.npp}
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-semibold text-slate-900 dark:text-white block group-hover:text-sky-600 transition-colors">
                        {item.nama}
                      </span>
                      <span className="text-[10px] text-slate-400">{item.employee.jabatan}</span>
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400">{item.site}</td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300">
                        {item.kategori}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                      <div>{item.jadwal}</div>
                      {item.tim !== '-' && (
                        <div className="text-[10px] text-slate-400">{item.tim}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-semibold text-emerald-600">
                      {item.hadir}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-semibold text-amber-600">
                      {item.terlambat}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-semibold text-rose-600">
                      {item.alpha}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold">
                      <span
                        className={
                          item.warningStatus === 'MERAH'
                            ? 'text-rose-600 font-extrabold'
                            : item.warningStatus === 'KUNING'
                            ? 'text-amber-600 font-extrabold'
                            : 'text-slate-800 dark:text-slate-200'
                        }
                      >
                        {item.totalJamLembur} Jam
                      </span>
                    </td>
                    {effectiveShowNominal && (
                      <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        Rp {item.nominalLembur.toLocaleString('id-ID')}
                      </td>
                    )}
                    <td className="py-3 px-3 text-center">
                      {item.warningStatus === 'MERAH' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 inline-flex items-center gap-1">
                          <AlertCircle className="w-3 h-3 text-rose-600" />
                          <span>Kritis (≥80j)</span>
                        </span>
                      ) : item.warningStatus === 'KUNING' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-amber-600" />
                          <span>Peringatan (≥72j)</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                          <span>Aman</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDrillDownEmployee(item.employee);
                        }}
                        className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                        title="Lihat Rincian Harian"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Table Pegawai */}
        <Pagination
          currentPage={empPage}
          totalItems={filteredEmployees.length}
          pageSize={empPageSize}
          onPageChange={setEmpPage}
          itemLabel="pegawai"
        />
      </div>
      </>
      )}

      {/* ======================================================== */}
      {/* MODUL KHUSUS: MONITOR KEHADIRAN HARIAN (L1 - L4) */}
      {/* ======================================================== */}
      {monitorSection === 'kehadiran' && (
        <div className="space-y-5">
          {/* Date Picker & Status Summary Cards */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-600" />
                <span>Daftar Kehadiran &amp; Foto Absen ({selectedDate})</span>
              </h3>

              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500">Tanggal:</span>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    setSelectedDate(e.target.value);
                    setKehadiranPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 block">Jadwal Masuk</span>
                <div className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                  {attendanceMonitorStats.terjadwalKerja}
                </div>
                <span className="text-[10px] text-slate-400">dari {attendanceMonitorStats.total} pegawai</span>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60">
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400 block">Hadir</span>
                <div className="text-xl font-bold font-mono text-emerald-600 mt-0.5">
                  {attendanceMonitorStats.hadir}
                </div>
                <span className="text-[10px] text-emerald-600/80">Sudah absen masuk</span>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
                <span className="text-[11px] text-amber-700 dark:text-amber-400 block">Terlambat</span>
                <div className="text-xl font-bold font-mono text-amber-600 mt-0.5">
                  {attendanceMonitorStats.terlambat}
                </div>
                <span className="text-[10px] text-amber-600/80">Lewat jam masuk</span>
              </div>
              <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60">
                <span className="text-[11px] text-indigo-700 dark:text-indigo-400 block">Sakit</span>
                <div className="text-xl font-bold font-mono text-indigo-600 mt-0.5">
                  {attendanceMonitorStats.sakit}
                </div>
                <span className="text-[10px] text-indigo-600/80">Keterangan sakit</span>
              </div>
              <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60">
                <span className="text-[11px] text-rose-700 dark:text-rose-400 block">Tidak Hadir</span>
                <div className="text-xl font-bold font-mono text-rose-600 mt-0.5">
                  {attendanceMonitorStats.alpha}
                </div>
                <span className="text-[10px] text-rose-600/80">Belum absen masuk</span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 block">Libur / Off</span>
                <div className="text-xl font-bold font-mono text-slate-600 dark:text-slate-300 mt-0.5">
                  {attendanceMonitorStats.libur}
                </div>
                <span className="text-[10px] text-slate-400">Jadwal libur</span>
              </div>
            </div>
          </div>

          {/* Filter & Search Bar + Status Pills langsung di atas Card Utama Kehadiran */}
          {renderFilterSearchCard(
            undefined,
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              {(
                [
                  { id: 'ALL', label: `Semua (${attendanceMonitorRows.length})` },
                  { id: 'HADIR', label: `Hadir (${attendanceMonitorStats.hadir})` },
                  { id: 'TERLAMBAT', label: `Terlambat (${attendanceMonitorStats.terlambat})` },
                  { id: 'SAKIT', label: `Sakit (${attendanceMonitorStats.sakit})` },
                  { id: 'ALPHA', label: `Tidak Hadir (${attendanceMonitorStats.alpha})` },
                  { id: 'LIBUR', label: `Libur (${attendanceMonitorStats.libur})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setKehadiranStatusFilter(tab.id);
                    setKehadiranPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    kehadiranStatusFilter === tab.id
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {/* Attendance Table (Card Utama Kehadiran) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500">
                    <th className="py-3 px-3">Pegawai</th>
                    <th className="py-3 px-3">Lokasi &amp; Tim</th>
                    <th className="py-3 px-3">Jadwal Shift</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3 text-center">Jam Masuk</th>
                    <th className="py-3 px-3 text-center">Jam Pulang</th>
                    <th className="py-3 px-3">Foto Absen (Masuk &amp; Pulang)</th>
                    <th className="py-3 px-3">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedAttendanceRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-8 text-slate-400">
                        Tidak ada data kehadiran yang sesuai pada tanggal {selectedDate}.
                      </td>
                    </tr>
                  ) : (
                    paginatedAttendanceRows.map((row) => {
                      const att = row.attendance;
                      const jamMasukStr = att?.clockInAt
                        ? new Date(att.clockInAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '-';
                      const jamPulangStr = att?.clockOutAt
                        ? new Date(att.clockOutAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : undefined;
                      const statusLabel =
                        row.status === 'HADIR'
                          ? 'Hadir'
                          : row.status === 'TERLAMBAT'
                          ? 'Terlambat'
                          : row.status === 'SAKIT'
                          ? 'Sakit'
                          : row.status === 'LIBUR'
                          ? 'Libur'
                          : 'Tidak Hadir';

                      const openPhotoModal = (focus: 'IN' | 'OUT') => {
                        if (!att) return;
                        void openAttendancePhotoPreview({
                          attId: att.id,
                          nama: row.employee.nama,
                          npp: row.employee.npp,
                          tanggal: selectedDate,
                          fotoInUrl: att.fotoIn,
                          fotoOutUrl: att.fotoOut,
                          hasFotoIn: Boolean(att.fotoIn || att.hasFotoIn),
                          hasFotoOut: Boolean(att.fotoOut || att.hasFotoOut),
                          jamMasuk: jamMasukStr !== '-' ? jamMasukStr : undefined,
                          jamPulang: jamPulangStr,
                          metode: att.metode || 'GPS',
                          jarakIn: att.jarakIn,
                          focus,
                        });
                      };

                      return (
                        <tr
                          key={row.employee.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/30"
                        >
                          <td className="py-3 px-3">
                            <div className="font-mono text-[11px] font-bold text-slate-500">
                              {row.employee.npp}
                            </div>
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {row.employee.nama}
                            </div>
                            <div className="text-[10px] text-slate-400">{row.employee.jabatan}</div>
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                            <div className="font-medium">{row.locName}</div>
                            {row.teamName !== '-' && (
                              <div className="text-[10px] text-indigo-600 dark:text-indigo-400">
                                {row.teamName}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                row.shiftCode === 'PAGI'
                                  ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                  : row.shiftCode === 'MALAM'
                                  ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                  : row.shiftCode === 'NORMAL'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {row.shiftCode}
                            </span>
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                              {row.shiftJam}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                row.status === 'HADIR'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : row.status === 'TERLAMBAT'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  : row.status === 'SAKIT'
                                  ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                  : row.status === 'LIBUR'
                                  ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}
                            >
                              {statusLabel}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center font-mono font-semibold text-slate-800 dark:text-slate-200">
                            {jamMasukStr}
                          </td>
                          <td className="py-3 px-3 text-center font-mono font-semibold text-slate-800 dark:text-slate-200">
                            {jamPulangStr ? (
                              jamPulangStr
                            ) : att?.clockInAt ? (
                              <span className="font-sans text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-full whitespace-nowrap">
                                Belum Pulang
                              </span>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td className="py-3 px-3">
                            {att ? (
                              <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  {att.fotoIn ? (
                                    <button
                                      type="button"
                                      onClick={() => openPhotoModal('IN')}
                                      className="group flex flex-col items-center gap-0.5 focus:outline-none"
                                      title="Klik untuk perbesar foto absen masuk"
                                    >
                                      <img
                                        src={att.fotoIn}
                                        alt="Foto Masuk"
                                        className="w-11 h-11 rounded-lg object-cover border border-emerald-300 dark:border-emerald-700 bg-slate-100 dark:bg-slate-800 shadow-xs group-hover:scale-105 transition-transform"
                                      />
                                      <span className="text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">
                                        Masuk
                                      </span>
                                    </button>
                                  ) : att.hasFotoIn ? (
                                    <button
                                      type="button"
                                      onClick={() => openPhotoModal('IN')}
                                      className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                                      title="Klik untuk memuat foto absen masuk dari server"
                                    >
                                      Lihat Masuk
                                    </button>
                                  ) : (
                                    <span className="text-[10px] text-slate-400 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                                      Masuk: Tanpa foto
                                    </span>
                                  )}

                                  {att.fotoOut ? (
                                    <button
                                      type="button"
                                      onClick={() => openPhotoModal('OUT')}
                                      className="group flex flex-col items-center gap-0.5 focus:outline-none"
                                      title="Klik untuk perbesar foto absen pulang"
                                    >
                                      <img
                                        src={att.fotoOut}
                                        alt="Foto Pulang"
                                        className="w-11 h-11 rounded-lg object-cover border border-sky-300 dark:border-sky-700 bg-slate-100 dark:bg-slate-800 shadow-xs group-hover:scale-105 transition-transform"
                                      />
                                      <span className="text-[9px] font-semibold text-sky-700 dark:text-sky-400">
                                        Pulang
                                      </span>
                                    </button>
                                  ) : att.hasFotoOut ? (
                                    <button
                                      type="button"
                                      onClick={() => openPhotoModal('OUT')}
                                      className="px-2 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[10px] font-semibold text-sky-700 dark:text-sky-300"
                                      title="Klik untuk memuat foto absen pulang dari server"
                                    >
                                      Lihat Pulang
                                    </button>
                                  ) : att.clockOutAt ? (
                                    <span className="text-[10px] text-slate-400 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                                      Pulang: Tanpa foto
                                    </span>
                                  ) : att.clockInAt ? (
                                    <span className="text-[10px] text-slate-400">
                                      Belum pulang
                                    </span>
                                  ) : null}
                                </div>

                                {(att.metode || att.jarakIn !== undefined) && (
                                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                                    <span className="font-medium">{att.metode || 'GPS'}</span>
                                    {att.jarakIn !== undefined && (
                                      <span className="flex items-center gap-0.5">
                                        <MapPin className="w-3 h-3 text-sky-500" />
                                        {Math.round(att.jarakIn)} m dari titik kerja
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-500 max-w-[180px] truncate">
                            {att?.catatan || '-'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              currentPage={kehadiranPage}
              totalItems={filteredAttendanceRows.length}
              pageSize={kehadiranPageSize}
              onPageChange={setKehadiranPage}
              itemLabel="pegawai"
            />
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODUL KHUSUS: MONITOR LEMBUR L1 - L4 (KOORDINATOR S/D KACAB) */}
      {/* ======================================================== */}
      {monitorSection === 'lembur' && (
        <div className="space-y-5">
          {/* Top Pipeline Toolbar & 6 Stage Cards */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ListChecks className="w-4 h-4 text-purple-600" />
                  <span>Monitor Lembur (L1 – L4)</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  L1 Koordinator → L2 Kabid → L3 Kabid Dukbis → L4 Kacab
                </p>
              </div>
            </div>

            {/* 6-Stage Interactive Pipeline Cards (L1 -> L2 -> L3 -> L4 -> Final -> Ditolak) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {(
                [
                  {
                    status: 'MENUNGGU_KOORDINATOR' as OvertimeStatus,
                    badge: 'L1',
                    title: 'Menunggu Koordinator',
                    hint: 'Belum dihitung',
                    color: 'border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/20 text-amber-700 dark:text-amber-300',
                  },
                  {
                    status: 'MENUNGGU_KABID' as OvertimeStatus,
                    badge: 'L2',
                    title: 'Menunggu Kabid / Ka. UP',
                    hint: canViewNominalInMonitoring ? 'Biaya terhitung (L1+)' : 'Antrean L2',
                    color: 'border-sky-200 bg-sky-50/60 dark:border-sky-900/60 dark:bg-sky-950/20 text-sky-700 dark:text-sky-300',
                  },
                  {
                    status: 'MENUNGGU_KABID_DUKBIS' as OvertimeStatus,
                    badge: 'L3',
                    title: 'Menunggu Kabid Dukbis',
                    hint: canViewNominalInMonitoring ? 'Biaya terhitung (L1+)' : 'Antrean L3',
                    color: 'border-indigo-200 bg-indigo-50/60 dark:border-indigo-900/60 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-300',
                  },
                  {
                    status: 'MENUNGGU_KACAB' as OvertimeStatus,
                    badge: 'L4',
                    title: 'Menunggu Kacab',
                    hint: 'Biaya terhitung (L1+)',
                    color: 'border-purple-200 bg-purple-50/60 dark:border-purple-900/60 dark:bg-purple-950/20 text-purple-700 dark:text-purple-300',
                  },
                  {
                    status: 'DISETUJUI' as OvertimeStatus,
                    badge: '✓',
                    title: 'Disetujui Final',
                    hint: 'Tuntas L1 – L4',
                    color: 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    status: 'DITOLAK' as OvertimeStatus,
                    badge: '✕',
                    title: 'Ditolak',
                    hint: 'Tidak dihitung',
                    color: 'border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300',
                  },
                ] as const
              ).map((stage) => {
                const stat = lemburPipelineStats.map[stage.status];
                const isSelected = lemburStageFilter === stage.status;
                return (
                  <button
                    key={stage.status}
                    type="button"
                    onClick={() => {
                      setLemburStageFilter(isSelected ? 'ALL' : stage.status);
                      setLemburPage(1);
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      stage.color
                    } ${
                      isSelected ? 'ring-2 ring-purple-500 shadow-sm scale-[1.01]' : 'hover:opacity-90'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900/70 text-[10px] font-black">
                        {stage.badge}
                      </span>
                      <span className="font-mono font-bold text-lg">{stat.count}</span>
                    </div>
                    <div className="text-[11px] font-bold mt-1.5 leading-tight">{stage.title}</div>
                    <div className="text-[10px] opacity-80 font-mono mt-0.5">
                      {stat.jam} Jam
                      {effectiveShowNominal && stat.nominal > 0
                        ? ` · Rp ${stat.nominal.toLocaleString('id-ID')}`
                        : ''}
                    </div>
                    <div className="text-[9px] opacity-70 mt-0.5">{stage.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filter & Search Bar langsung di atas Card Utama Monitor Lembur */}
          {renderFilterSearchCard(
            <>
              <select
                value={lemburTypeFilter}
                onChange={(e) => {
                  setLemburTypeFilter(e.target.value);
                  setLemburPage(1);
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium"
              >
                <option value="ALL">Semua Tipe SPL</option>
                <option value="RENCANA">Rencana</option>
                <option value="SUSULAN">Susulan</option>
                <option value="OTOMATIS_SHIFT">Otomatis Shift</option>
              </select>

              <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setLemburPeriodScope('PERIOD');
                    setLemburPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                    lemburPeriodScope === 'PERIOD'
                      ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Periode ({currentPeriodLabel})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLemburPeriodScope('ALL');
                    setLemburPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                    lemburPeriodScope === 'ALL'
                      ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Semua Waktu
                </button>
              </div>
            </>,
            lemburStageFilter !== 'ALL' ? (
              <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">
                  Menampilkan tahap:{' '}
                  <strong className="text-purple-600 dark:text-purple-400">
                    {HierarchyService.formatSplStatusLabel(lemburStageFilter)}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLemburStageFilter('ALL');
                    setLemburPage(1);
                  }}
                  className="text-sky-600 hover:underline font-semibold"
                >
                  Tampilkan Semua Tahap ({scopedSplPool.length})
                </button>
              </div>
            ) : undefined
          )}

          {/* Monitor Lembur Table (Card Utama Lembur) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500">
                    <th className="py-3 px-3">Tanggal &amp; Jam</th>
                    <th className="py-3 px-3">Pegawai</th>
                    <th className="py-3 px-3">Tipe</th>
                    <th className="py-3 px-3">Progres L1 → L4</th>
                    <th className="py-3 px-3 text-right">Jam Terhitung</th>
                    {effectiveShowNominal && <th className="py-3 px-3 text-right">Biaya Lembur</th>}
                    <th className="py-3 px-3 text-center">Status Saat Ini</th>
                    <th className="py-3 px-2 text-center">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedMonitorSpls.length === 0 ? (
                    <tr>
                      <td colSpan={effectiveShowNominal ? 8 : 7} className="text-center py-8 text-slate-400">
                        Tidak ada pengajuan lembur yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedMonitorSpls.map((spl) => {
                      const emp = employees.find((e) => e.id === spl.employeeId);
                      const locName = locations.find((l) => l.id === emp?.lokasiId)?.nama || '-';
                      const counted = HierarchyService.isOvertimeCostCounted(spl);

                      const waitingLevel =
                        spl.status === 'MENUNGGU_KOORDINATOR'
                          ? 1
                          : spl.status === 'MENUNGGU_KABID'
                          ? 2
                          : spl.status === 'MENUNGGU_KABID_DUKBIS'
                          ? 3
                          : spl.status === 'MENUNGGU_KACAB'
                          ? 4
                          : spl.status === 'DISETUJUI'
                          ? 5
                          : 0;

                      const steps = [
                        { lvl: 1, short: 'L1 Koor' },
                        { lvl: 2, short: 'L2 Kabid' },
                        { lvl: 3, short: 'L3 Dukbis' },
                        { lvl: 4, short: 'L4 Kacab' },
                      ] as const;

                      return (
                        <tr
                          key={spl.id}
                          onClick={() => setSelectedMonitorSpl(spl)}
                          className="hover:bg-purple-50/40 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                              {spl.tanggal}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {spl.jamMulai} - {spl.jamSelesai} ({spl.totalJam}j)
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {emp?.nama || spl.employeeId}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              NPP {emp?.npp || '-'} · {locName}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                spl.tipe === 'OTOMATIS_SHIFT'
                                  ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300'
                                  : spl.tipe === 'SUSULAN'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                              }`}
                            >
                              {spl.tipe}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              {steps.map((st) => {
                                const app = spl.approvals.find((a) => a.level === st.lvl);
                                const isApprovedStep =
                                  app?.keputusan === 'DISETUJUI' || waitingLevel > st.lvl;
                                const isRejectedStep = app?.keputusan === 'DITOLAK';
                                const isCurrentStep = waitingLevel === st.lvl;

                                return (
                                  <span
                                    key={st.lvl}
                                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                      isRejectedStep
                                        ? 'bg-rose-100 text-rose-700 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                                        : isApprovedStep
                                        ? 'bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                                        : isCurrentStep
                                        ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                                        : 'bg-slate-100 text-slate-400 border-slate-200 dark:bg-slate-800 dark:text-slate-500 dark:border-slate-700'
                                    }`}
                                    title={
                                      app
                                        ? `${st.short}: ${app.approverNama} (${app.keputusan})`
                                        : st.short
                                    }
                                  >
                                    {isApprovedStep && <Check className="w-2.5 h-2.5" />}
                                    <span>{st.short}</span>
                                  </span>
                                );
                              })}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-slate-800 dark:text-slate-200">
                            {counted
                              ? `${spl.hasil?.jamDibayar ?? spl.totalJam} Jam`
                              : `${spl.totalJam} Jam`}
                          </td>
                          {effectiveShowNominal && (
                            <td className="py-3 px-3 text-right font-mono font-semibold">
                              {counted && spl.hasil ? (
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  Rp {(spl.hasil.nominal || 0).toLocaleString('id-ID')}
                                </span>
                              ) : spl.status === 'DITOLAK' ? (
                                <span className="text-rose-500 text-[10px]">Ditolak</span>
                              ) : (
                                <span className="text-slate-400 text-[10px]">Menunggu L1</span>
                              )}
                            </td>
                          )}
                          <td className="py-3 px-3 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                                spl.status === 'DISETUJUI'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : spl.status === 'DITOLAK'
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {HierarchyService.formatSplStatusLabel(spl.status)}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-center">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedMonitorSpl(spl);
                              }}
                              className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                              title="Lihat Rincian & Riwayat Approval L1-L4"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              currentPage={lemburPage}
              totalItems={filteredMonitorSpls.length}
              pageSize={lemburPageSize}
              onPageChange={setLemburPage}
              itemLabel="SPL"
            />
          </div>
        </div>
      )}

      {/* Modal Preview Foto Kehadiran (Read-Only) */}
      {previewPhoto && (
        <div className="fixed inset-0 z-[60] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-2xl w-full overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Foto Absen Masuk &amp; Pulang — {previewPhoto.nama}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  NPP: {previewPhoto.npp} · Tanggal {previewPhoto.tanggal}
                  {previewPhoto.metode ? ` · Metode ${previewPhoto.metode}` : ''}
                  {previewPhoto.jarakIn !== undefined
                    ? ` (±${Math.round(previewPhoto.jarakIn)} m dari lokasi kerja)`
                    : ''}
                </p>
              </div>
              <button
                onClick={() => setPreviewPhoto(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div
                className={`p-3 rounded-2xl border space-y-2 ${
                  previewPhoto.focus === 'IN'
                    ? 'border-emerald-400 dark:border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    Foto Absen Masuk
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {previewPhoto.jamMasuk ? `Masuk · ${previewPhoto.jamMasuk}` : 'Belum masuk'}
                  </span>
                </div>
                {previewPhoto.fotoInUrl ? (
                  <img
                    src={previewPhoto.fotoInUrl}
                    alt="Foto Absen Masuk"
                    className="w-full h-56 object-cover rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                  />
                ) : previewPhoto.loading ? (
                  <div className="h-56 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400">
                    Memuat foto masuk...
                  </div>
                ) : (
                  <div className="h-56 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400">
                    Tidak ada foto masuk
                  </div>
                )}
              </div>

              <div
                className={`p-3 rounded-2xl border space-y-2 ${
                  previewPhoto.focus === 'OUT'
                    ? 'border-sky-400 dark:border-sky-600 bg-sky-50/40 dark:bg-sky-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    Foto Absen Pulang
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                      previewPhoto.jamPulang
                        ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {previewPhoto.jamPulang
                      ? `Pulang · ${previewPhoto.jamPulang}`
                      : 'Belum pulang'}
                  </span>
                </div>
                {previewPhoto.fotoOutUrl ? (
                  <img
                    src={previewPhoto.fotoOutUrl}
                    alt="Foto Absen Pulang"
                    className="w-full h-56 object-cover rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                  />
                ) : previewPhoto.loading ? (
                  <div className="h-56 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400">
                    Memuat foto pulang...
                  </div>
                ) : (
                  <div className="h-56 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400">
                    Belum ada foto pulang
                  </div>
                )}
              </div>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Detail SPL & Progres L1-L4 (Read-Only) */}
      {selectedMonitorSpl && (() => {
        const spl = selectedMonitorSpl;
        const emp = employees.find((e) => e.id === spl.employeeId);
        const counted = HierarchyService.isOvertimeCostCounted(spl);
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 rounded font-semibold bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                      {spl.tipe}
                    </span>
                    <span className="font-mono text-slate-500">{spl.tanggal}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">
                    Rincian SPL: {emp?.nama || spl.employeeId} ({emp?.npp || '-'})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Waktu: {spl.jamMulai} - {spl.jamSelesai} ({spl.totalJam} Jam) · Status:{' '}
                    <strong>{HierarchyService.formatSplStatusLabel(spl.status)}</strong>
                  </p>
                </div>
                <button
                  onClick={() => setSelectedMonitorSpl(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                {counted && spl.hasil && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                      Hasil Perhitungan Lembur (Terhitung Sejak Approval L1):
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                      {spl.hasil.jamDibayar} Jam Terhitung
                      {effectiveShowNominal
                        ? ` · Biaya Lembur: Rp ${(spl.hasil.nominal || 0).toLocaleString('id-ID')}`
                        : ''}
                    </span>
                  </div>
                )}

                <div>
                  <h4 className="font-bold text-slate-900 dark:text-white mb-2">
                    Uraian Kegiatan Per Jam:
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {spl.items.map((it) => (
                      <div
                        key={it.jamKe}
                        className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800"
                      >
                        <span className="font-bold text-slate-700 dark:text-slate-300">
                          Jam ke-{it.jamKe}:
                        </span>{' '}
                        <span className="text-slate-600 dark:text-slate-400">{it.kegiatan}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="font-bold text-slate-900 dark:text-white mb-2">
                    Riwayat Approval Berjenjang (L1 → L4):
                  </h4>
                  {spl.approvals.length === 0 ? (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 text-slate-400 italic">
                      Belum ada persetujuan (menunggu Koordinator L1).
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {spl.approvals.map((app, i) => (
                        <div
                          key={i}
                          className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                        >
                          <div>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold mr-2 ${
                                app.keputusan === 'DISETUJUI'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-rose-100 text-rose-700'
                              }`}
                            >
                              L{app.level} · {app.keputusan}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {app.approverNama}
                            </span>
                            <span className="text-slate-500 ml-2">· {app.catatan}</span>
                          </div>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            {app.waktu ? new Date(app.waktu).toLocaleString('id-ID') : '-'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex justify-end">
                <button
                  onClick={() => setSelectedMonitorSpl(null)}
                  className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ======================================================== */}
      {/* 6. MODAL DRILL-DOWN PEGAWAI PER TANGGAL */}
      {/* ======================================================== */}
      {drillDownDetails && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-bold text-xs bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded text-slate-700 dark:text-slate-300">
                    {drillDownDetails.emp.npp}
                  </span>
                  <span className="text-xs text-sky-600 font-semibold">
                    {drillDownDetails.emp.kategori}
                  </span>
                  {drillDownDetails.telatCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                      Terlambat: {drillDownDetails.telatCount}x
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                  Rincian Kehadiran &amp; Lembur: {drillDownDetails.emp.nama}
                </h3>
                <p className="text-xs text-slate-500">
                  Periode: {currentPeriodLabel} · Jabatan: {drillDownDetails.emp.jabatan}
                </p>
              </div>

              <button
                onClick={() => setDrillDownEmployee(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Table of Dates */}
            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500">
                      <th className="py-2 px-3">Tanggal</th>
                      <th className="py-2 px-3">Shift</th>
                      <th className="py-2 px-3 text-center">Status</th>
                      <th className="py-2 px-3 text-center">Masuk</th>
                      <th className="py-2 px-3 text-center">Pulang</th>
                      <th className="py-2 px-3">Foto Absen</th>
                      <th className="py-2 px-3 text-right">Jam Lembur</th>
                      {effectiveShowNominal && <th className="py-2 px-3 text-right">Nominal</th>}
                      <th className="py-2 px-3">Catatan / Aktivitas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {drillDownDetails.dateRecords.length === 0 ? (
                      <tr>
                        <td colSpan={effectiveShowNominal ? 9 : 8} className="text-center py-6 text-slate-400">
                          Tidak ada catatan presensi atau jadwal di periode ini.
                        </td>
                      </tr>
                    ) : (
                      drillDownDetails.dateRecords.map((r, idx) => {
                        const statusLabel =
                          r.status === 'HADIR'
                            ? 'Hadir'
                            : r.status === 'TERLAMBAT'
                            ? 'Terlambat'
                            : r.status === 'SAKIT'
                            ? 'Sakit'
                            : r.status === 'LIBUR'
                            ? 'Libur'
                            : 'Tidak Hadir';

                        const openRowPhoto = (focus: 'IN' | 'OUT') => {
                          void openAttendancePhotoPreview({
                            attId: r.attId,
                            nama: drillDownDetails.emp.nama,
                            npp: drillDownDetails.emp.npp,
                            tanggal: r.dateStr,
                            fotoInUrl: r.fotoIn,
                            fotoOutUrl: r.fotoOut,
                            hasFotoIn: r.hasFotoIn,
                            hasFotoOut: r.hasFotoOut,
                            jamMasuk: r.clockIn !== '-' ? r.clockIn : undefined,
                            jamPulang:
                              r.clockOut !== '-' && r.clockOut !== 'Belum Pulang'
                                ? r.clockOut
                                : undefined,
                            metode: r.metode || 'GPS',
                            jarakIn: r.jarakIn,
                            focus,
                          });
                        };

                        const isLate = r.status === 'TERLAMBAT';

                        return (
                          <tr
                            key={idx}
                            className={
                              isLate
                                ? 'bg-amber-50/90 dark:bg-amber-950/35 hover:bg-amber-100/80 dark:hover:bg-amber-950/50 border-l-4 border-l-amber-500'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                            }
                          >
                            <td className="py-2.5 px-3 font-mono font-medium whitespace-nowrap">
                              {r.dateStr}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-300">
                              {r.shift}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                                  r.status === 'HADIR'
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : isLate
                                    ? 'bg-amber-500 text-white shadow-xs'
                                    : r.status === 'SAKIT'
                                    ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                    : r.status === 'LIBUR'
                                    ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                }`}
                              >
                                {statusLabel}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono whitespace-nowrap">
                              <div
                                className={
                                  isLate
                                    ? 'font-bold text-amber-700 dark:text-amber-300'
                                    : undefined
                                }
                              >
                                {r.clockIn}
                              </div>
                              {isLate && r.telatMenit !== undefined && (
                                <div className="text-[10px] font-sans font-semibold text-amber-600 dark:text-amber-400">
                                  +{r.telatMenit} menit
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono whitespace-nowrap">
                              {r.clockOut === 'Belum Pulang' ? (
                                <span className="font-sans text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-full">
                                  Belum Pulang
                                </span>
                              ) : (
                                r.clockOut
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {r.fotoIn || r.fotoOut || r.hasFotoIn || r.hasFotoOut ? (
                                <div className="flex items-center gap-2">
                                  {r.fotoIn ? (
                                    <button
                                      type="button"
                                      onClick={() => openRowPhoto('IN')}
                                      className="group flex flex-col items-center gap-0.5 focus:outline-none"
                                      title="Klik untuk memperbesar foto absen masuk"
                                    >
                                      <img
                                        src={r.fotoIn}
                                        alt="Foto Masuk"
                                        className="w-10 h-10 rounded-lg object-cover border border-emerald-300 dark:border-emerald-700 bg-slate-100 dark:bg-slate-800 shadow-xs group-hover:scale-105 transition-transform"
                                      />
                                      <span className="text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">
                                        Masuk
                                      </span>
                                    </button>
                                  ) : r.hasFotoIn ? (
                                    <button
                                      type="button"
                                      onClick={() => openRowPhoto('IN')}
                                      className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                                      title="Klik untuk memuat foto absen masuk dari server"
                                    >
                                      Lihat Masuk
                                    </button>
                                  ) : null}
                                  {r.fotoOut ? (
                                    <button
                                      type="button"
                                      onClick={() => openRowPhoto('OUT')}
                                      className="group flex flex-col items-center gap-0.5 focus:outline-none"
                                      title="Klik untuk memperbesar foto absen pulang"
                                    >
                                      <img
                                        src={r.fotoOut}
                                        alt="Foto Pulang"
                                        className="w-10 h-10 rounded-lg object-cover border border-sky-300 dark:border-sky-700 bg-slate-100 dark:bg-slate-800 shadow-xs group-hover:scale-105 transition-transform"
                                      />
                                      <span className="text-[9px] font-semibold text-sky-700 dark:text-sky-400">
                                        Pulang
                                      </span>
                                    </button>
                                  ) : r.hasFotoOut ? (
                                    <button
                                      type="button"
                                      onClick={() => openRowPhoto('OUT')}
                                      className="px-2 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[10px] font-semibold text-sky-700 dark:text-sky-300"
                                      title="Klik untuk memuat foto absen pulang dari server"
                                    >
                                      Lihat Pulang
                                    </button>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-600 whitespace-nowrap">
                              {r.jamLembur > 0 ? `${r.jamLembur} Jam` : '-'}
                            </td>
                            {effectiveShowNominal && (
                              <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-600 whitespace-nowrap">
                                {r.nominalLembur > 0 ? `Rp ${r.nominalLembur.toLocaleString('id-ID')}` : '-'}
                              </td>
                            )}
                            <td className="py-2.5 px-3 text-slate-500 max-w-[180px] truncate">
                              {r.catatan}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex justify-end">
              <button
                onClick={() => setDrillDownEmployee(null)}
                className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL DOWNLOAD REKAP BULANAN (FORMAT RESMI PTT PROYEK) */}
      {/* ======================================================== */}
      {showPttRecapModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-xl w-full overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-blue-900/10 to-indigo-900/10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shadow-md">
                  <FileSpreadsheet className="w-5 h-5 text-blue-100" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Download Rekap Absensi Bulanan
                  </h3>
                  <p className="text-xs text-slate-500">
                    Format Resmi: Daftar Absensi Pegawai PTT Proyek PT SUCOFINDO
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowPttRecapModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-4 text-xs overflow-y-auto max-h-[75vh]">
              {pttExportSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span className="font-medium">{pttExportSuccess}</span>
                </div>
              )}

              {/* Form Parameter */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Bulan Periode
                  </label>
                  <select
                    value={pttRecapMonth}
                    onChange={(e) => setPttRecapMonth(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  >
                    {[
                      { m: 1, n: '01 - Januari' },
                      { m: 2, n: '02 - Februari' },
                      { m: 3, n: '03 - Maret' },
                      { m: 4, n: '04 - April' },
                      { m: 5, n: '05 - Mei' },
                      { m: 6, n: '06 - Juni' },
                      { m: 7, n: '07 - Juli' },
                      { m: 8, n: '08 - Agustus' },
                      { m: 9, n: '09 - September' },
                      { m: 10, n: '10 - Oktober' },
                      { m: 11, n: '11 - November' },
                      { m: 12, n: '12 - Desember' },
                    ].map((item) => (
                      <option key={item.m} value={item.m}>
                        {item.n}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tahun
                  </label>
                  <select
                    value={pttRecapYear}
                    onChange={(e) => setPttRecapYear(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  >
                    <option value={2025}>2025</option>
                    <option value={2026}>2026</option>
                    <option value={2027}>2027</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nama Cabang (Header Laporan)
                </label>
                <input
                  type="text"
                  value={pttRecapCabangNama}
                  onChange={(e) => setPttRecapCabangNama(e.target.value)}
                  placeholder="Contoh: CABANG SANGATTA"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Filter Lokasi / Site
                  </label>
                  <select
                    value={pttRecapLokasi}
                    onChange={(e) => setPttRecapLokasi(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-xs"
                  >
                    <option value="ALL">Semua Lokasi</option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.nama}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Filter Klien
                  </label>
                  <select
                    value={pttRecapKlien}
                    onChange={(e) => setPttRecapKlien(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-xs"
                  >
                    <option value="ALL">Semua Klien / Perusahaan</option>
                    {availableClients.map((cl) => (
                      <option key={cl} value={cl}>
                        {cl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Filter Tim / Crew
                  </label>
                  <select
                    value={pttRecapTeam}
                    onChange={(e) => setPttRecapTeam(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-xs"
                  >
                    <option value="ALL">Semua Tim / Crew</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nama}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Status Cakupan Pegawai */}
              <div className="pt-2 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
                <span>
                  Hanya pegawai <strong>AKTIF</strong> pada bulan bersangkutan yang dimasukkan.
                </span>
                <span className="font-semibold text-blue-600 dark:text-blue-400">
                  {scopedEmployees.filter((e) => {
                    if (!e.aktif) return false;
                    if (pttRecapLokasi !== 'ALL' && e.lokasiId !== pttRecapLokasi) return false;
                    if (pttRecapKlien !== 'ALL' && e.klien !== pttRecapKlien) return false;
                    if (pttRecapTeam !== 'ALL' && e.teamId !== pttRecapTeam) return false;
                    return true;
                  }).length}{' '}
                  Pegawai Masuk
                </span>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowPttRecapModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-750 text-xs font-semibold text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDownloadPttRecap}
                disabled={isExportingPtt}
                className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-95 text-white text-xs font-semibold flex items-center gap-2 shadow-sm transition-all disabled:opacity-50 cursor-pointer"
              >
                {isExportingPtt ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Memproses Excel...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Download Rekap (.xlsx)</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
