/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Attendance,
  AttendanceStatus,
  Employee,
  EmployeeCategory,
  EmployeeWorkStatus,
  Holiday,
  Location,
  Roster,
  Schedule,
  ShiftType,
  Team,
  UserRole,
  Salary,
  CyclePhase,
} from '../types';
import { db } from '../services/db';
import { RosterGenerator } from '../services/RosterGenerator';
import { ExcelExportService } from '../services/ExcelExportService';
import { ApiClient } from '../services/apiClient';
import { AuthService } from '../services/AuthService';
import { AbsensiService } from '../services/AbsensiService';
import { Pagination } from './Pagination';
import bcrypt from 'bcryptjs';
import {
  Building2,
  Users,
  DollarSign,
  Calendar,
  FileSpreadsheet,
  Save,
  Plus,
  MapPin,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  X,
  Search,
  Filter,
  ShieldAlert,
  UserPlus,
  Clock,
  Briefcase,
  Layers,
  Settings2,
  CalendarDays,
  UserCheck,
  UserX,
  Trash2,
  Edit3,
  ArrowRight,
  Download,
  Upload,
  History,
  FileClock,
  Check,
  ChevronRight,
  ShieldCheck,
  Sun,
  Moon,
  Coffee,
  LocateFixed,
  QrCode,
  Power,
  Sparkles,
  KeyRound,
  Archive,
  Database,
  HardDrive,
  ImageOff,
  Eye,
  EyeOff,
} from 'lucide-react';

interface HcMasterDataViewProps {
  currentUser: Employee;
  onOpenQrModal: (location: Location) => void;
}

export const HcMasterDataView: React.FC<HcMasterDataViewProps> = ({
  currentUser,
  onOpenQrModal,
}) => {
  const isHc = currentUser.roles.includes('HC');
  const isIt = currentUser.roles.includes('IT');
  const actorRoleForMaster: UserRole = isHc ? 'HC' : isIt ? 'IT' : 'HC';

  // Sub-tabs
  const [subTab, setSubTab] = useState<
    'pegawai' | 'tidak_bekerja' | 'jadwal_tim' | 'lokasi' | 'roster' | 'hari_libur' | 'koreksi' | 'arsip_bulanan'
  >('pegawai');

  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Database Entities
  const locations = db.getLocations();
  const employees = db.getEmployees();
  const schedules = db.getSchedules();
  const teams = db.getTeams();
  const holidays = db.getHolidays();

  // Excel Input File Ref
  const fileInputRef = useRef<HTMLInputElement>(null);

  // =========================================================================
  // 1. MENU KONFIGURASI PEGAWAI (KHUSUS HC)
  // =========================================================================
  const [empFilterLocation, setEmpFilterLocation] = useState<string>('ALL');
  const [empFilterCategory, setEmpFilterCategory] = useState<string>('ALL');
  const [empFilterStatus, setEmpFilterStatus] = useState<'ALL' | 'AKTIF' | 'NONAKTIF'>('ALL');
  const [empSearch, setEmpSearch] = useState<string>('');
  const [pegawaiPage, setPegawaiPage] = useState<number>(1);
  const pegawaiPageSize = 8;

  // Modal Tambah Pegawai Baru
  const [isCreatingEmployee, setIsCreatingEmployee] = useState<boolean>(false);
  const [newEmpNpp, setNewEmpNpp] = useState<string>(`NPP-${String(employees.length + 1).padStart(4, '0')}`);
  const [newEmpNama, setNewEmpNama] = useState<string>('');
  const [newEmpEmail, setNewEmpEmail] = useState<string>('');
  const [newEmpPassword, setNewEmpPassword] = useState<string>('password123');
  const [newEmpKategori, setNewEmpKategori] = useState<EmployeeCategory>('PTT_PROJECT');
  const [newEmpLokasiId, setNewEmpLokasiId] = useState<string>(locations[0]?.id || '');
  const [newEmpKlien, setNewEmpKlien] = useState<string>('PT Kaltim Prima Coal');
  const [newEmpJabatan, setNewEmpJabatan] = useState<string>('Staff Operasional');
  const [newEmpGolongan, setNewEmpGolongan] = useState<string>('II/A');
  const [newEmpBerhakLembur, setNewEmpBerhakLembur] = useState<boolean>(true);
  const [newEmpTipeJadwal, setNewEmpTipeJadwal] = useState<string>(schedules[0]?.id || schedules[0]?.kode || 'STEADY_DAY');
  const [newEmpTeamId, setNewEmpTeamId] = useState<string>('');
  const [newEmpKoordinatorId, setNewEmpKoordinatorId] = useState<string>('');
  const [newEmpKabidId, setNewEmpKabidId] = useState<string>('');
  const [newEmpKabidDukbisId, setNewEmpKabidDukbisId] = useState<string>('');
  const [newEmpKacabId, setNewEmpKacabId] = useState<string>('');
  const [newEmpUpahPokok, setNewEmpUpahPokok] = useState<number>(0);
  const [newEmpTunjanganTetap, setNewEmpTunjanganTetap] = useState<number>(0);
  const [newEmpRoles, setNewEmpRoles] = useState<UserRole[]>(['PEGAWAI']);

  // Modal Edit Pegawai
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [editUpahPokok, setEditUpahPokok] = useState<number>(0);
  const [editTunjanganTetap, setEditTunjanganTetap] = useState<number>(0);
  const [editSalaryEffectiveDate, setEditSalaryEffectiveDate] = useState<string>(
    RosterGenerator.formatDate(new Date())
  );

  // Privasi Tampilan Gaji (Khusus HC — default tersembunyi demi keamanan layar)
  const [showAllSalaries, setShowAllSalaries] = useState<boolean>(false);
  const [salaryOverrides, setSalaryOverrides] = useState<Record<string, boolean>>({});
  const [showEditSalary, setShowEditSalary] = useState<boolean>(false);
  const [showHistorySalary, setShowHistorySalary] = useState<boolean>(false);

  const isEmployeeSalaryVisible = (empId: string): boolean => {
    if (Object.prototype.hasOwnProperty.call(salaryOverrides, empId)) {
      return Boolean(salaryOverrides[empId]);
    }
    return showAllSalaries;
  };

  const handleToggleAllSalaries = () => {
    setShowAllSalaries((prev) => !prev);
    setSalaryOverrides({});
  };

  const handleHideAllSalaries = () => {
    setShowAllSalaries(false);
    setSalaryOverrides({});
  };

  const handleToggleRowSalary = (empId: string) => {
    const currentlyVisible = isEmployeeSalaryVisible(empId);
    setSalaryOverrides((prev) => ({
      ...prev,
      [empId]: !currentlyVisible,
    }));
  };

  const revealedIndividualCount = !showAllSalaries
    ? Object.values(salaryOverrides).filter(Boolean).length
    : 0;

  // Otomatis sembunyikan kembali gaji saat berpindah sub-tab
  useEffect(() => {
    if (subTab !== 'pegawai') {
      setShowAllSalaries(false);
      setSalaryOverrides({});
    }
  }, [subTab]);

  // Modal Riwayat Gaji
  const [salaryHistoryEmp, setSalaryHistoryEmp] = useState<Employee | null>(null);

  // Modal Import Excel Summary
  const [importSummary, setImportSummary] = useState<{
    count: number;
    errors: string[];
  } | null>(null);

  // Modal Konfirmasi Reset Password HC
  const [resetPasswordTarget, setResetPasswordTarget] = useState<Employee | null>(null);
  const [isResettingPassword, setIsResettingPassword] = useState<boolean>(false);

  // Modal Konfirmasi Hapus Pegawai Permanen
  const [deleteEmpTarget, setDeleteEmpTarget] = useState<Employee | null>(null);
  const [isDeletingEmp, setIsDeletingEmp] = useState<boolean>(false);

  // Modal Konfirmasi Hapus Lokasi, Jadwal, dan Tim
  const [deleteLocTarget, setDeleteLocTarget] = useState<Location | null>(null);
  const [deleteLocReplacementId, setDeleteLocReplacementId] = useState<string>('');
  const [isDeletingLoc, setIsDeletingLoc] = useState<boolean>(false);
  const [isSavingLocation, setIsSavingLocation] = useState<boolean>(false);
  const [isRefreshingData, setIsRefreshingData] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [deleteScheduleTarget, setDeleteScheduleTarget] = useState<Schedule | null>(null);
  const [isDeletingSchedule, setIsDeletingSchedule] = useState<boolean>(false);
  const [deleteTeamTarget, setDeleteTeamTarget] = useState<Team | null>(null);
  const [isDeletingTeam, setIsDeletingTeam] = useState<boolean>(false);

  // =========================================================================
  // 5b. MENU HARI LIBUR & TANGGAL MERAH (HC & IT)
  // =========================================================================
  const [holidayYearFilter, setHolidayYearFilter] = useState<string>('ALL');
  const [holidayLocFilter, setHolidayLocFilter] = useState<string>('ALL');
  const [holidaySearch, setHolidaySearch] = useState<string>('');
  const [holidayModalOpen, setHolidayModalOpen] = useState<boolean>(false);
  const [editingHoliday, setEditingHoliday] = useState<Holiday | null>(null);
  const [holidayTanggal, setHolidayTanggal] = useState<string>(RosterGenerator.formatDate(new Date()));
  const [holidayKeterangan, setHolidayKeterangan] = useState<string>('');
  const [holidayLokasiId, setHolidayLokasiId] = useState<string>('NASIONAL');
  const [isSavingHoliday, setIsSavingHoliday] = useState<boolean>(false);
  const [deleteHolidayTarget, setDeleteHolidayTarget] = useState<Holiday | null>(null);
  const [isDeletingHoliday, setIsDeletingHoliday] = useState<boolean>(false);

  // State Sub-Tab Roster 14 Hari & Override
  const [rosterStartDate, setRosterStartDate] = useState<string>(RosterGenerator.formatDate(new Date()));
  const [rosterLocFilter, setRosterLocFilter] = useState<string>('ALL');
  const [rosterTeamFilter, setRosterTeamFilter] = useState<string>('ALL');
  const [rosterSearch, setRosterSearch] = useState<string>('');
  const [rosterPage, setRosterPage] = useState<number>(1);
  const rosterPageSize = 10;
  const [overrideModalOpen, setOverrideModalOpen] = useState<boolean>(false);
  const [overrideEmpId, setOverrideEmpId] = useState<string>('');
  const [overrideDate, setOverrideDate] = useState<string>(RosterGenerator.formatDate(new Date()));
  const [overrideShift, setOverrideShift] = useState<ShiftType>('PAGI');
  const [overrideJamMulai, setOverrideJamMulai] = useState<string>('06:30');
  const [overrideJamSelesai, setOverrideJamSelesai] = useState<string>('18:30');
  const [overrideAlasan, setOverrideAlasan] = useState<string>('');
  const [isSavingOverride, setIsSavingOverride] = useState<boolean>(false);

  // State Sub-Tab Koreksi Absensi Manual & Input Sakit
  const [koreksiDate, setKoreksiDate] = useState<string>(RosterGenerator.formatDate(new Date()));
  const [koreksiLocFilter, setKoreksiLocFilter] = useState<string>('ALL');
  const [koreksiSearch, setKoreksiSearch] = useState<string>('');
  const [koreksiPage, setKoreksiPage] = useState<number>(1);
  const koreksiPageSize = 10;
  const [koreksiTarget, setKoreksiTarget] = useState<{
    emp: Employee;
    att?: Attendance;
    shiftLabel: string;
  } | null>(null);
  const [koreksiStatus, setKoreksiStatus] = useState<AttendanceStatus>('HADIR');
  const [koreksiJamIn, setKoreksiJamIn] = useState<string>('08:00');
  const [koreksiJamOut, setKoreksiJamOut] = useState<string>('17:00');
  const [koreksiAlasan, setKoreksiAlasan] = useState<string>('');
  const [isSavingKoreksi, setIsSavingKoreksi] = useState<boolean>(false);

  const [leaveModalOpen, setLeaveModalOpen] = useState<boolean>(false);
  const [leaveEmpId, setLeaveEmpId] = useState<string>('');
  const [leaveDate, setLeaveDate] = useState<string>(RosterGenerator.formatDate(new Date()));
  const [leaveStatus, setLeaveStatus] = useState<'SAKIT' | 'ALPHA'>('SAKIT');
  const [leaveCatatan, setLeaveCatatan] = useState<string>('');
  const [isSavingLeave, setIsSavingLeave] = useState<boolean>(false);

  // Modal Catat Pegawai Tidak Bekerja (Resign / Habis Kontrak / PHK / Pensiun)
  const [isDeactivateModalOpen, setIsDeactivateModalOpen] = useState<boolean>(false);
  const [deactivateEmpId, setDeactivateEmpId] = useState<string>('');
  const [deactivateStatusKerja, setDeactivateStatusKerja] = useState<EmployeeWorkStatus>('RESIGN');
  const [deactivateTanggal, setDeactivateTanggal] = useState<string>(
    RosterGenerator.formatDate(new Date())
  );
  const [deactivateAlasan, setDeactivateAlasan] = useState<string>('');
  const [isDeactivatingEmp, setIsDeactivatingEmp] = useState<boolean>(false);

  // Filter Sub-Tab Pegawai Tidak Bekerja
  const [nonActiveStatusFilter, setNonActiveStatusFilter] = useState<string>('ALL');
  const [nonActiveLocFilter, setNonActiveLocFilter] = useState<string>('ALL');
  const [nonActiveSearch, setNonActiveSearch] = useState<string>('');
  const [nonActivePage, setNonActivePage] = useState<number>(1);
  const nonActivePageSize = 8;

  const activeEmployeesOnly = employees.filter((e) => e.aktif);
  const nonWorkingEmployees = employees.filter((e) => !e.aktif);

  const filteredNonWorkingEmployees = nonWorkingEmployees.filter((emp) => {
    const workStatus = emp.statusKerja && emp.statusKerja !== 'AKTIF' ? emp.statusKerja : 'NON_AKTIF';
    if (nonActiveStatusFilter !== 'ALL' && workStatus !== nonActiveStatusFilter) return false;
    if (nonActiveLocFilter !== 'ALL' && emp.lokasiId !== nonActiveLocFilter) return false;
    if (
      nonActiveSearch &&
      !emp.nama.toLowerCase().includes(nonActiveSearch.toLowerCase()) &&
      !emp.npp.toLowerCase().includes(nonActiveSearch.toLowerCase()) &&
      !emp.jabatan.toLowerCase().includes(nonActiveSearch.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const paginatedNonWorkingEmployees = filteredNonWorkingEmployees.slice(
    (nonActivePage - 1) * nonActivePageSize,
    nonActivePage * nonActivePageSize
  );

  // Filtered Employees List
  const filteredEmployees = employees.filter((emp) => {
    if (empFilterLocation !== 'ALL' && emp.lokasiId !== empFilterLocation) return false;
    if (empFilterCategory !== 'ALL' && emp.kategori !== empFilterCategory) return false;
    if (empFilterStatus === 'AKTIF' && !emp.aktif) return false;
    if (empFilterStatus === 'NONAKTIF' && emp.aktif) return false;
    if (
      empSearch &&
      !emp.nama.toLowerCase().includes(empSearch.toLowerCase()) &&
      !emp.npp.toLowerCase().includes(empSearch.toLowerCase()) &&
      !emp.jabatan.toLowerCase().includes(empSearch.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const paginatedEmployees = filteredEmployees.slice(
    (pegawaiPage - 1) * pegawaiPageSize,
    pegawaiPage * pegawaiPageSize
  );

  // =========================================================================
  // 1B. STATE REKAP BULANAN, ARSIP ZIP + FOTO & PEMBERSIHAN FOTO (KHUSUS HC)
  // =========================================================================
  interface HcArchiveMonthRow {
    month: string;
    totalAttendances: number;
    photoCount: number;
    photoBytes: number;
    totalSpls: number;
    approvedSpls: number;
    approvedHours: number;
    approvedNominal: number;
  }
  interface HcArchiveSummaryData {
    months: HcArchiveMonthRow[];
    storage: {
      dataSizeBytes: number;
      storageSizeBytes: number;
      indexSizeBytes: number;
      totalAllocatedBytes: number;
      freeTierLimitBytes: number;
      totalPhotosStored: number;
      totalPhotoBytesStored: number;
    };
  }

  const [archiveMonth, setArchiveMonth] = useState<string>(
    RosterGenerator.formatDate(new Date()).substring(0, 7)
  );
  const [archiveLokasiId, setArchiveLokasiId] = useState<string>('ALL');
  const [archiveSummary, setArchiveSummary] = useState<HcArchiveSummaryData | null>(null);
  const [isLoadingArchive, setIsLoadingArchive] = useState<boolean>(false);
  const [isExportingHcExcel, setIsExportingHcExcel] = useState<boolean>(false);
  const [isExportingHcZip, setIsExportingHcZip] = useState<boolean>(false);
  const [purgeConfirmMonth, setPurgeConfirmMonth] = useState<string | null>(null);
  const [isPurgingPhotos, setIsPurgingPhotos] = useState<boolean>(false);

  const formatBytesLabel = (bytes: number): string => {
    if (!bytes || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const formatRupiahId = (val: number): string => {
    return `Rp ${Math.round(val || 0).toLocaleString('id-ID')}`;
  };

  const loadArchiveSummary = useCallback(async () => {
    if (!isHc) return;
    setIsLoadingArchive(true);
    try {
      const res = await ApiClient.getHcArchiveSummary(archiveLokasiId);
      setArchiveSummary({
        months: Array.isArray(res?.months) ? res.months : [],
        storage: res?.storage || {
          dataSizeBytes: 0,
          storageSizeBytes: 0,
          indexSizeBytes: 0,
          totalAllocatedBytes: 0,
          freeTierLimitBytes: 512 * 1024 * 1024,
          totalPhotosStored: 0,
          totalPhotoBytesStored: 0,
        },
      });
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Gagal memuat ringkasan kapasitas arsip bulanan HC.',
      });
    } finally {
      setIsLoadingArchive(false);
    }
  }, [isHc, archiveLokasiId]);

  useEffect(() => {
    if (isHc && subTab === 'arsip_bulanan') {
      loadArchiveSummary();
    }
  }, [isHc, subTab, loadArchiveSummary]);

  const handleExportHcExcel = async (targetMonth: string = archiveMonth) => {
    if (!isHc || isExportingHcExcel) return;
    setIsExportingHcExcel(true);
    setMessage(null);
    try {
      await ApiClient.downloadHcRekapExcel(targetMonth, archiveLokasiId);
      setMessage({
        type: 'success',
        text: `Rekap Excel HC (Kehadiran, Jam Lembur & Nominal Uang Lembur) periode ${targetMonth} berhasil diunduh.`,
      });
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Gagal mengunduh Rekap Excel HC.',
      });
    } finally {
      setIsExportingHcExcel(false);
    }
  };

  const handleExportHcZip = async (targetMonth: string = archiveMonth) => {
    if (!isHc || isExportingHcZip) return;
    setIsExportingHcZip(true);
    setMessage(null);
    try {
      await ApiClient.downloadHcArchiveZip(targetMonth, archiveLokasiId);
      setMessage({
        type: 'success',
        text: `Paket Arsip Lengkap (.ZIP berisi Excel + Foto Selfie) periode ${targetMonth} berhasil diunduh.`,
      });
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Gagal mengunduh Paket Arsip ZIP HC.',
      });
    } finally {
      setIsExportingHcZip(false);
    }
  };

  const handleConfirmPurgePhotos = async () => {
    if (!isHc || !purgeConfirmMonth || isPurgingPhotos) return;
    setIsPurgingPhotos(true);
    setMessage(null);
    try {
      const targetMonth = purgeConfirmMonth;
      const res = await ApiClient.purgeHcMonthlyPhotos({
        month: targetMonth,
        lokasiId: archiveLokasiId,
      });
      setPurgeConfirmMonth(null);
      await loadArchiveSummary();
      await db.syncWithAtlas();
      setMessage({
        type: 'success',
        text:
          res?.photosRemovedCount > 0
            ? `Berhasil membersihkan ${res.photosRemovedCount} foto selfie periode ${targetMonth} (~${res.freedMb} MB dibebaskan). Seluruh data presensi, jam & nominal lembur tetap tersimpan utuh.`
            : res?.message || `Tidak ada foto selfie tersisa pada periode ${targetMonth}.`,
      });
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Gagal membersihkan foto periode bulanan.',
      });
    } finally {
      setIsPurgingPhotos(false);
    }
  };

  // Handler: Unduh Template Excel
  const handleDownloadTemplate = async () => {
    try {
      const buf = await ExcelExportService.generateEmployeeTemplate(isHc, {
        employees,
        locations,
        teams,
        schedules,
      });
      const blob = new Blob([buf.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = isHc ? 'Template_Import_Pegawai_HC.xlsx' : 'Template_Import_Pegawai.xlsx';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setMessage({ type: 'error', text: `Gagal membuat template Excel: ${err?.message}` });
    }
  };

  // Handler: Import Excel Pegawai
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const parsed = await ExcelExportService.parseEmployeeImportExcel(buffer, {
        lokasiId: locations[0]?.id || '',
        tipeJadwalId: schedules[0]?.kode || schedules[0]?.id || 'STEADY_DAY',
      });

      if (!parsed.success && parsed.data.length === 0) {
        setMessage({
          type: 'error',
          text: `Gagal mengimpor Excel: ${parsed.errors.join(', ')}`,
        });
        return;
      }

      const payloadItems = isHc
        ? parsed.data
        : parsed.data.map(({ roles: _ignoredRoles, upahPokok: _u, tunjanganTetap: _t, ...rest }) => rest);

      const atlasRes = await ApiClient.bulkImportEmployees(
        { items: payloadItems, actorId: currentUser.id, actorNama: currentUser.nama },
        actorRoleForMaster
      );

      await db.syncWithAtlas();
      if (Array.isArray(atlasRes?.employees)) {
        for (const importedEmp of atlasRes.employees) {
          const empId = importedEmp?._id || importedEmp?.id;
          if (empId) db.regenerateFutureRosters(empId);
        }
      }

      const serverErrors: string[] = Array.isArray(atlasRes?.errors) ? atlasRes.errors : [];
      const importedCount = Number(atlasRes?.importedCount ?? atlasRes?.employees?.length ?? 0);

      setImportSummary({
        count: importedCount,
        errors: [...parsed.errors, ...serverErrors],
      });

      setMessage({
        type: 'success',
        text: `Berhasil mengimpor ${importedCount} pegawai ke MongoDB Atlas! Akun baru otomatis memakai password bawaan "password123" (wajib diganti saat login pertama).`,
      });
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Gagal mengimpor file Excel ke MongoDB Atlas.',
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Handler: Buka Edit Pegawai
  const handleOpenEditEmployee = (emp: Employee) => {
    setModalError(null);
    setEditingEmployee(emp);
    if (isHc) {
      const currSal = db.getCurrentSalary(emp.id);
      setEditUpahPokok(currSal?.upahPokok ?? 0);
      setEditTunjanganTetap(currSal?.tunjanganTetap ?? 0);
      setEditSalaryEffectiveDate(RosterGenerator.formatDate(new Date()));
      setShowEditSalary(isEmployeeSalaryVisible(emp.id));
    }
  };

  // Handler: Simpan Edit Pegawai
  const handleSaveEditEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmployee) return;
    setModalError(null);

    try {
      // Validasi NPP unik
      if (!db.validateNppUnique(editingEmployee.npp, editingEmployee.id)) {
        const errText = `NPP "${editingEmployee.npp}" sudah digunakan oleh pegawai lain! Mohon gunakan NPP yang unik.`;
        setModalError(errText);
        setMessage({ type: 'error', text: errText });
        return;
      }

      const existingEmp = employees.find((x) => x.id === editingEmployee.id);
      const preservedRoles: UserRole[] =
        existingEmp?.roles && existingEmp.roles.length > 0
          ? existingEmp.roles
          : ['PEGAWAI'];
      const normalizedRoles: UserRole[] = isHc
        ? editingEmployee.roles && editingEmployee.roles.length > 0
          ? editingEmployee.roles
          : ['PEGAWAI']
        : preservedRoles;
      const employeeToSave: Employee = {
        ...editingEmployee,
        roles: normalizedRoles,
      };

      // 1. Simpan perubahan data pegawai ke MongoDB Atlas terlebih dahulu
      await ApiClient.updateEmployee(
        {
          employeeId: editingEmployee.id,
          npp: editingEmployee.npp,
          nama: editingEmployee.nama,
          email: editingEmployee.email,
          berhakLembur: editingEmployee.berhakLembur,
          kategori: editingEmployee.kategori,
          klien: editingEmployee.klien,
          jabatan: editingEmployee.jabatan,
          golongan: editingEmployee.golongan,
          tipeJadwalId: editingEmployee.tipeJadwalId,
          lokasiId: editingEmployee.lokasiId,
          teamId: editingEmployee.teamId || null,
          koordinatorId: editingEmployee.koordinatorId || null,
          kabidId: editingEmployee.kabidId || null,
          kabidDukbisId: editingEmployee.kabidDukbisId || null,
          kacabId: editingEmployee.kacabId || null,
          ...(isHc ? { roles: normalizedRoles } : {}),
          aktif: editingEmployee.aktif,
          statusKerja: editingEmployee.statusKerja,
        },
        actorRoleForMaster
      );

      // 2. Periksa apakah gaji berubah (khusus HC), simpan ke MongoDB Atlas
      let salaryChanged = false;
      let nextUpahPokok = 0;
      let nextTunjangan = 0;
      let serverSalaryId: string | undefined;
      if (isHc) {
        const currSal = db.getCurrentSalary(editingEmployee.id);
        nextUpahPokok = Number(editUpahPokok) || 0;
        nextTunjangan = Number(editTunjanganTetap) || 0;
        salaryChanged = currSal
          ? currSal.upahPokok !== nextUpahPokok ||
            currSal.tunjanganTetap !== nextTunjangan
          : nextUpahPokok > 0 || nextTunjangan > 0;

        if (salaryChanged) {
          const salRes = await ApiClient.createSalary(
            {
              employeeId: editingEmployee.id,
              upahPokok: nextUpahPokok,
              tunjanganTetap: nextTunjangan,
              berlakuMulai: editSalaryEffectiveDate,
              diubahOleh: currentUser.id,
            },
            'HC'
          );
          serverSalaryId = salRes?.salary?._id || salRes?.salary?.id;
        }
      }

      // 3. Perbarui cache lokal & regenerasi roster masa depan
      db.saveEmployee(employeeToSave, {
        id: currentUser.id,
        nama: currentUser.nama,
        role: actorRoleForMaster,
      });

      if (isHc && salaryChanged) {
        db.updateEmployeeSalary(
          editingEmployee.id,
          nextUpahPokok,
          nextTunjangan,
          { id: currentUser.id, nama: currentUser.nama, role: 'HC' },
          editSalaryEffectiveDate,
          serverSalaryId
        );
      }

      setMessage({
        type: 'success',
        text: isHc
          ? `Data pegawai ${editingEmployee.nama} dan riwayat gaji berhasil disimpan ke MongoDB Atlas!`
          : `Data pegawai ${editingEmployee.nama} berhasil disimpan ke MongoDB Atlas!`,
      });
      setModalError(null);
      setEditingEmployee(null);
    } catch (err: any) {
      const errText = err?.message || 'Gagal menyimpan perubahan pegawai ke database';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
    }
  };

  // Handler: Tambah Pegawai Baru
  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      const trimmedNpp = newEmpNpp.trim();
      if (!db.validateNppUnique(trimmedNpp)) {
        const errText = `NPP "${trimmedNpp}" sudah digunakan oleh pegawai lain! Mohon gunakan NPP yang unik.`;
        setModalError(errText);
        setMessage({ type: 'error', text: errText });
        return;
      }

      const defaultPasswordPlain = 'password123';
      const defaultHash = await bcrypt.hash(defaultPasswordPlain, 8);
      const rolesToSave: UserRole[] =
        isHc && newEmpRoles.length > 0 ? newEmpRoles : ['PEGAWAI'];

      // Simpan langsung ke MongoDB Atlas agar ID & gaji awal tersimpan permanen
      const atlasRes = await ApiClient.createEmployee(
        {
          npp: trimmedNpp,
          nama: newEmpNama.trim(),
          email: newEmpEmail.trim() || `${trimmedNpp.toLowerCase()}@perusahaan.co.id`,
          password: defaultPasswordPlain,
          kategori: newEmpKategori,
          lokasiId: newEmpLokasiId,
          klien: newEmpKlien.trim() || undefined,
          jabatan: newEmpJabatan,
          golongan: newEmpGolongan,
          berhakLembur: newEmpBerhakLembur,
          tipeJadwalId: newEmpTipeJadwal,
          teamId: newEmpTeamId || null,
          koordinatorId: newEmpKoordinatorId || null,
          kabidId: newEmpKabidId || null,
          kabidDukbisId: newEmpKabidDukbisId || null,
          kacabId: newEmpKacabId || null,
          roles: rolesToSave,
          ...(isHc
            ? {
                upahPokok: Number(newEmpUpahPokok),
                tunjanganTetap: Number(newEmpTunjanganTetap),
              }
            : {}),
          mustChangePassword: true,
        },
        actorRoleForMaster
      );

      const finalId = atlasRes?.employee?._id || atlasRes?.employee?.id || `emp-${Date.now()}`;

      const payload: Employee = {
        id: finalId,
        npp: trimmedNpp,
        nama: newEmpNama.trim(),
        email: newEmpEmail.trim() || `${trimmedNpp.toLowerCase()}@perusahaan.co.id`,
        passwordHash: defaultHash,
        kategori: newEmpKategori,
        lokasiId: newEmpLokasiId,
        klien: newEmpKlien.trim() || undefined,
        jabatan: newEmpJabatan,
        golongan: newEmpGolongan,
        berhakLembur: newEmpBerhakLembur,
        tipeJadwalId: newEmpTipeJadwal,
        teamId: newEmpTeamId || undefined,
        koordinatorId: newEmpKoordinatorId || undefined,
        kabidId: newEmpKabidId || undefined,
        kabidDukbisId: newEmpKabidDukbisId || undefined,
        kacabId: newEmpKacabId || undefined,
        roles: rolesToSave,
        aktif: true,
        statusKerja: 'AKTIF',
        mustChangePassword: true,
      };

      db.saveEmployee(payload, { id: currentUser.id, nama: currentUser.nama, role: actorRoleForMaster });

      // Sinkronkan juga riwayat gaji awal dari server agar ID konsisten
      await db.syncWithAtlas();

      setMessage({
        type: 'success',
        text: `Pegawai baru ${newEmpNama} (NPP: ${trimmedNpp}) berhasil didaftarkan ke MongoDB Atlas! Password awal: "password123".`,
      });

      setModalError(null);
      setIsCreatingEmployee(false);
      setNewEmpNama('');
      setNewEmpEmail('');
      setNewEmpPassword('password123');
      setNewEmpRoles(['PEGAWAI']);
      setNewEmpKoordinatorId('');
      setNewEmpKabidId('');
      setNewEmpKabidDukbisId('');
      setNewEmpUpahPokok(0);
      setNewEmpTunjanganTetap(0);
      setNewEmpKacabId('');
      setNewEmpNpp(`NPP-${String(employees.length + 2).padStart(4, '0')}`);
    } catch (err: any) {
      const errText = err?.message || 'Gagal mendaftarkan pegawai baru ke database';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
    }
  };

  // Handler: Konfirmasi Reset Password Pegawai oleh HC
  const handleConfirmResetPassword = async () => {
    if (!resetPasswordTarget) return;
    setIsResettingPassword(true);
    try {
      await AuthService.resetPasswordByHc(resetPasswordTarget, currentUser);
      setMessage({
        type: 'success',
        text: `Kata sandi untuk ${resetPasswordTarget.nama} (NPP: ${resetPasswordTarget.npp}) berhasil direset ke "password123". Pegawai wajib mengganti kata sandi saat login berikutnya.`,
      });
      setResetPasswordTarget(null);
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Gagal mereset kata sandi pegawai.',
      });
    } finally {
      setIsResettingPassword(false);
    }
  };

  // Handler: Buka Modal Non-Aktifkan Pegawai / Aktifkan Kembali
  const handleOpenDeactivateModal = (emp?: Employee) => {
    setDeactivateEmpId(emp ? emp.id : activeEmployeesOnly[0]?.id || '');
    setDeactivateStatusKerja('RESIGN');
    setDeactivateTanggal(RosterGenerator.formatDate(new Date()));
    setDeactivateAlasan('');
    setIsDeactivateModalOpen(true);
  };

  const handleConfirmDeactivateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = employees.find((x) => x.id === deactivateEmpId);
    if (!target) {
      setMessage({ type: 'error', text: 'Pilih pegawai terlebih dahulu.' });
      return;
    }
    if (target.id === currentUser.id) {
      setMessage({ type: 'error', text: 'Akun HC yang sedang aktif digunakan tidak dapat dinonaktifkan.' });
      return;
    }

    setIsDeactivatingEmp(true);
    try {
      const updated: Employee = {
        ...target,
        aktif: false,
        statusKerja: deactivateStatusKerja,
        tanggalBerhenti: deactivateTanggal || RosterGenerator.formatDate(new Date()),
        alasanBerhenti: deactivateAlasan.trim() || `Status diubah menjadi ${deactivateStatusKerja}`,
      };

      await ApiClient.updateEmployee(
        {
          employeeId: target.id,
          npp: target.npp,
          aktif: false,
          statusKerja: updated.statusKerja,
          tanggalBerhenti: updated.tanggalBerhenti,
          alasanBerhenti: updated.alasanBerhenti,
        },
        actorRoleForMaster
      );

      db.saveEmployee(updated, { id: currentUser.id, nama: currentUser.nama, role: actorRoleForMaster });

      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: actorRoleForMaster,
        aksi: 'DEACTIVATE_EMPLOYEE',
        objek: 'employees',
        objekId: target.id,
        nilaiBaru: {
          aktif: false,
          statusKerja: updated.statusKerja,
          tanggalBerhenti: updated.tanggalBerhenti,
          alasanBerhenti: updated.alasanBerhenti,
        },
        alasan: `${actorRoleForMaster} ${currentUser.nama} menandai ${target.nama} (${target.npp}) tidak bekerja (${updated.statusKerja})`,
      });

      setMessage({
        type: 'success',
        text: `${target.nama} (${target.npp}) dipindahkan ke daftar Pegawai Tidak Bekerja (${updated.statusKerja}).`,
      });
      setIsDeactivateModalOpen(false);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal mencatat pegawai tidak bekerja ke database.' });
    } finally {
      setIsDeactivatingEmp(false);
    }
  };

  const handleReactivateEmployee = async (emp: Employee) => {
    try {
      const updated: Employee = {
        ...emp,
        aktif: true,
        statusKerja: 'AKTIF',
        tanggalBerhenti: undefined,
        alasanBerhenti: undefined,
      };

      await ApiClient.updateEmployee(
        {
          employeeId: emp.id,
          npp: emp.npp,
          aktif: true,
          statusKerja: 'AKTIF',
          tanggalBerhenti: '',
          alasanBerhenti: '',
        },
        actorRoleForMaster
      );

      db.saveEmployee(updated, { id: currentUser.id, nama: currentUser.nama, role: actorRoleForMaster });

      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: actorRoleForMaster,
        aksi: 'ACTIVATE_EMPLOYEE',
        objek: 'employees',
        objekId: emp.id,
        nilaiBaru: { aktif: true, statusKerja: 'AKTIF' },
        alasan: `${actorRoleForMaster} ${currentUser.nama} mengaktifkan kembali pegawai ${emp.nama} (${emp.npp})`,
      });

      setMessage({
        type: 'success',
        text: `Pegawai ${emp.nama} berhasil diaktifkan kembali.`,
      });
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal mengaktifkan kembali pegawai di database.' });
    }
  };

  // Handler: Toggle Status Aktif Pegawai
  const handleToggleAktif = (emp: Employee) => {
    if (emp.aktif) {
      handleOpenDeactivateModal(emp);
      return;
    }
    void handleReactivateEmployee(emp);
  };

  // Handler: Hapus Pegawai Permanen
  const handleConfirmDeleteEmployee = async () => {
    if (!deleteEmpTarget) return;
    if (deleteEmpTarget.id === currentUser.id) {
      setMessage({ type: 'error', text: 'Akun HC yang sedang Anda gunakan tidak dapat dihapus.' });
      setDeleteEmpTarget(null);
      return;
    }

    setIsDeletingEmp(true);
    try {
      try {
        await ApiClient.deleteEmployee(deleteEmpTarget.id, deleteEmpTarget.npp);
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (!msg.includes('tidak ditemukan') && typeof err?.status === 'number' && err.status < 500) {
          throw err;
        }
        console.warn('[Atlas] Delete employee warning:', msg);
      }

      db.deleteEmployee(deleteEmpTarget.id, {
        id: currentUser.id,
        nama: currentUser.nama,
        role: actorRoleForMaster,
      });

      setMessage({
        type: 'success',
        text: `Data pegawai ${deleteEmpTarget.nama} (${deleteEmpTarget.npp}) berhasil dihapus permanen.`,
      });
      setDeleteEmpTarget(null);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal menghapus pegawai.' });
    } finally {
      setIsDeletingEmp(false);
    }
  };

  // =========================================================================
  // 2. MENU KONFIGURASI JADWAL & TIM (KHUSUS HC)
  // =========================================================================
  const PRESET_PHASES_TB: CyclePhase[] = [
    { id: 'p1', namaFase: 'Pagi', tipeShift: 'PAGI', jumlahHari: 5, jamMulai: '06:30', jamSelesai: '18:30', lemburOtomatisJam: 2 },
    { id: 'p2', namaFase: 'Off', tipeShift: 'OFF', jumlahHari: 2 },
    { id: 'p3', namaFase: 'Malam', tipeShift: 'MALAM', jumlahHari: 5, jamMulai: '18:30', jamSelesai: '06:30', lemburOtomatisJam: 2 },
    { id: 'p4', namaFase: 'Off', tipeShift: 'OFF', jumlahHari: 3 },
  ];

  const PRESET_PHASES_IDX: CyclePhase[] = [
    { id: 'p1', namaFase: 'Pagi', tipeShift: 'PAGI', jumlahHari: 5, jamMulai: '07:00', jamSelesai: '19:00', lemburOtomatisJam: 2 },
    { id: 'p2', namaFase: 'Malam', tipeShift: 'MALAM', jumlahHari: 5, jamMulai: '19:00', jamSelesai: '07:00', lemburOtomatisJam: 2 },
    { id: 'p3', namaFase: 'Off', tipeShift: 'OFF', jumlahHari: 5 },
  ];

  const PRESET_PHASES_14: CyclePhase[] = [
    { id: 'p1', namaFase: 'Pagi', tipeShift: 'PAGI', jumlahHari: 4, jamMulai: '06:30', jamSelesai: '18:30', lemburOtomatisJam: 2 },
    { id: 'p2', namaFase: 'Off', tipeShift: 'OFF', jumlahHari: 3 },
    { id: 'p3', namaFase: 'Malam', tipeShift: 'MALAM', jumlahHari: 4, jamMulai: '18:30', jamSelesai: '06:30', lemburOtomatisJam: 2 },
    { id: 'p4', namaFase: 'Off', tipeShift: 'OFF', jumlahHari: 3 },
  ];

  const PRESET_PHASES_7: CyclePhase[] = [
    { id: 'p1', namaFase: 'Pagi', tipeShift: 'PAGI', jumlahHari: 4, jamMulai: '06:30', jamSelesai: '18:30', lemburOtomatisJam: 2 },
    { id: 'p2', namaFase: 'Off', tipeShift: 'OFF', jumlahHari: 3 },
  ];

  const PRESET_PHASES_STEADY: CyclePhase[] = [
    { id: 'p1', namaFase: 'Normal', tipeShift: 'NORMAL', jumlahHari: 5, jamMulai: '08:00', jamSelesai: '17:00', lemburOtomatisJam: 0 },
    { id: 'p2', namaFase: 'Off', tipeShift: 'OFF', jumlahHari: 2 },
  ];

  const [selectedJadwalSite, setSelectedJadwalSite] = useState<string>('ALL');

  // Modal Master Jadwal
  const [editingSchedule, setEditingSchedule] = useState<Schedule | null>(null);
  const [isCreatingSchedule, setIsCreatingSchedule] = useState<boolean>(false);
  const [schNama, setSchNama] = useState<string>('');
  const [schKode, setSchKode] = useState<string>('');
  const [schSite, setSchSite] = useState<string>('ALL');
  const [schKategori, setSchKategori] = useState<'SHIFT' | 'STEADY_DAY'>('SHIFT');
  const [schJamMulai, setSchJamMulai] = useState<string>('06:30');
  const [schJamSelesai, setSchJamSelesai] = useState<string>('18:30');
  const [schJamIstirahat, setSchJamIstirahat] = useState<number>(2);
  const [schJamKerjaNormal, setSchJamKerjaNormal] = useState<number>(8);
  const [schLemburOtomatis, setSchLemburOtomatis] = useState<number>(2);
  const [schPolaRotasi, setSchPolaRotasi] = useState<string>('5 Hari Pagi ➔ 2 Hari Off ➔ 5 Hari Malam ➔ 3 Hari Off (15 Hari)');
  const [schHariKerjaPerMinggu, setSchHariKerjaPerMinggu] = useState<number>(5);
  const [schCyclePhases, setSchCyclePhases] = useState<CyclePhase[]>([...PRESET_PHASES_TB]);

  // Modal Master Tim
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [isCreatingTeam, setIsCreatingTeam] = useState<boolean>(false);
  const [teamNama, setTeamNama] = useState<string>('');
  const [teamSite, setTeamSite] = useState<string>(locations[0]?.id || '');
  const [teamJadwalId, setTeamJadwalId] = useState<string>(schedules[0]?.id || 'STEADY_DAY');
  const [teamOffsetRotasi, setTeamOffsetRotasi] = useState<number>(0);
  const [teamTglAwal, setTeamTglAwal] = useState<string>('2026-01-01');

  // Preview Roster Sebulan per Tim
  const [previewTeamId, setPreviewTeamId] = useState<string>(teams[0]?.id || '');
  const [previewYear, setPreviewYear] = useState<number>(2026);
  const [previewMonth, setPreviewMonth] = useState<number>(3); // Maret 2026

  const selectedPreviewTeam = teams.find((t) => t.id === previewTeamId);
  const selectedPreviewSchedule = selectedPreviewTeam?.jadwalId
    ? schedules.find(
        (s) =>
          s.id === selectedPreviewTeam.jadwalId ||
          s.kode === selectedPreviewTeam.jadwalId ||
          (s as any)._id === selectedPreviewTeam.jadwalId
      )
    : undefined;
  const monthlyRosterDays = selectedPreviewTeam
    ? RosterGenerator.previewTeamMonthly(
        selectedPreviewTeam,
        previewYear,
        previewMonth,
        selectedPreviewSchedule
      )
    : [];

  // =========================================================================
  // 4. MENU KONFIGURASI LOKASI KERJA / SITE (KHUSUS HC)
  // =========================================================================
  const [locSearch, setLocSearch] = useState<string>('');
  const [locFilterStatus, setLocFilterStatus] = useState<'ALL' | 'AKTIF' | 'NONAKTIF'>('ALL');
  const [editingLocation, setEditingLocation] = useState<Location | null>(null);
  const [isCreatingLocation, setIsCreatingLocation] = useState<boolean>(false);
  const [locId, setLocId] = useState<string>('');
  const [locNama, setLocNama] = useState<string>('');
  const [locAlamat, setLocAlamat] = useState<string>('');
  const [locKlienDefault, setLocKlienDefault] = useState<string>('');
  const [locLat, setLocLat] = useState<string>('-0.4948');
  const [locLng, setLocLng] = useState<string>('117.5385');
  const [locRadius, setLocRadius] = useState<number>(150);
  const [locTimezone, setLocTimezone] = useState<'Asia/Makassar' | 'Asia/Jakarta'>('Asia/Makassar');
  const [locAktif, setLocAktif] = useState<boolean>(true);
  const [isGettingGps, setIsGettingGps] = useState<boolean>(false);

  // Handlers for Location
  const handleOpenCreateLocation = () => {
    setModalError(null);
    setEditingLocation(null);
    setIsCreatingLocation(true);
    setLocId(`loc-${Date.now().toString(36)}`);
    setLocNama('');
    setLocAlamat('');
    setLocKlienDefault('');
    setLocLat('-0.4948');
    setLocLng('117.5385');
    setLocRadius(150);
    setLocTimezone('Asia/Makassar');
    setLocAktif(true);
  };

  const handleOpenEditLocation = (loc: Location) => {
    setModalError(null);
    setEditingLocation(loc);
    setIsCreatingLocation(false);
    setLocId(loc.id);
    setLocNama(loc.nama);
    setLocAlamat(loc.alamat);
    setLocKlienDefault(loc.klienDefault || '');
    setLocLat(String(loc.lat));
    setLocLng(String(loc.lng));
    setLocRadius(loc.radiusMeter);
    setLocTimezone(loc.timezone);
    setLocAktif(loc.aktif !== false);
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const parsedLat = Number(String(locLat).replace(',', '.').trim());
    const parsedLng = Number(String(locLng).replace(',', '.').trim());
    const parsedRadius = Number(locRadius);

    if (!locNama.trim()) {
      const errText = 'Nama lokasi kerja wajib diisi.';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
      return;
    }
    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      const errText = 'Koordinat Latitude tidak valid (rentang -90 s.d. 90).';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
      return;
    }
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      const errText = 'Koordinat Longitude tidak valid (rentang -180 s.d. 180).';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
      return;
    }
    if (!Number.isFinite(parsedRadius) || parsedRadius < 10) {
      const errText = 'Radius geofence minimal 10 meter.';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
      return;
    }

    setIsSavingLocation(true);
    try {
      const id = editingLocation ? editingLocation.id : (locId.trim() || `loc-${Date.now().toString(36)}`);
      const payload: Location & { oldNama?: string } = {
        id,
        oldNama: editingLocation?.nama,
        nama: locNama.trim(),
        alamat: locAlamat.trim(),
        klienDefault: locKlienDefault.trim() || undefined,
        lat: parsedLat,
        lng: parsedLng,
        radiusMeter: parsedRadius,
        timezone: locTimezone,
        aktif: locAktif,
      };

      const res = await ApiClient.saveLocation(payload);
      const savedId = res?.location?._id || res?.location?.id || id;
      const savedLoc: Location = {
        id: savedId,
        nama: res?.location?.nama || payload.nama,
        alamat: res?.location?.alamat || payload.alamat,
        klienDefault: res?.location?.klienDefault ?? payload.klienDefault,
        lat: res?.location?.lat ?? payload.lat,
        lng: res?.location?.lng ?? payload.lng,
        radiusMeter: res?.location?.radiusMeter ?? payload.radiusMeter,
        timezone: res?.location?.timezone || payload.timezone,
        aktif: res?.location?.aktif !== false,
        qrSecret: res?.location?.qrSecret || editingLocation?.qrSecret,
      };

      db.saveLocation(savedLoc, editingLocation?.id);
      if (editingLocation && editingLocation.id !== savedId) {
        await db.syncWithAtlas();
      } else {
        db.addAuditLog({
          id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          waktu: new Date().toISOString(),
          userId: currentUser.id,
          userNama: currentUser.nama,
          userRole: actorRoleForMaster,
          aksi: editingLocation ? 'UPDATE_LOCATION' : 'CREATE_LOCATION',
          objek: 'locations',
          objekId: savedId,
          nilaiLama: editingLocation ? { ...editingLocation } : undefined,
          nilaiBaru: savedLoc,
          alasan: `Konfigurasi Titik Lokasi ${savedLoc.nama} (${savedId}) disimpan oleh ${actorRoleForMaster} ${currentUser.nama}`,
        });
      }

      setMessage({ type: 'success', text: `Data Lokasi Kerja ${savedLoc.nama} berhasil disimpan ke MongoDB Atlas!` });
      setModalError(null);
      setEditingLocation(null);
      setIsCreatingLocation(false);
    } catch (err: any) {
      const errText = err?.message || 'Gagal menyimpan lokasi ke database';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
    } finally {
      setIsSavingLocation(false);
    }
  };

  const handleDeleteLocation = (loc: Location) => {
    setModalError(null);
    const otherLocs = locations.filter((l) => l.id !== loc.id);
    setDeleteLocReplacementId(otherLocs[0]?.id || '');
    setDeleteLocTarget(loc);
  };

  const handleConfirmDeleteLocation = async () => {
    if (!deleteLocTarget) return;
    setModalError(null);
    const affectedActiveCount = employees.filter(
      (e) => e.lokasiId === deleteLocTarget.id && e.aktif
    ).length;

    if (affectedActiveCount > 0 && !deleteLocReplacementId) {
      const errText = 'Pilih lokasi pengganti terlebih dahulu untuk memindahkan pegawai aktif.';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
      return;
    }

    setIsDeletingLoc(true);
    try {
      const replacementId = affectedActiveCount > 0 ? deleteLocReplacementId : undefined;
      await ApiClient.deleteLocation(deleteLocTarget.id, deleteLocTarget.nama, replacementId);
      const deletedNama = deleteLocTarget.nama;
      db.deleteLocation(deleteLocTarget.id);
      await db.syncWithAtlas();
      setMessage({
        type: 'success',
        text: replacementId
          ? `Lokasi ${deletedNama} dihapus & ${affectedActiveCount} pegawai aktif dipindahkan ke lokasi pengganti.`
          : `Lokasi ${deletedNama} berhasil dihapus dari database.`,
      });
      setDeleteLocTarget(null);
      setDeleteLocReplacementId('');
      setModalError(null);
    } catch (err: any) {
      const errText = err?.message || 'Gagal menghapus lokasi dari database';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
    } finally {
      setIsDeletingLoc(false);
    }
  };

  const handleToggleLocationActive = async (loc: Location) => {
    try {
      const updated: Location = { ...loc, aktif: !loc.aktif };
      await ApiClient.saveLocation(updated);
      db.saveLocation(updated, loc.id);
      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: actorRoleForMaster,
        aksi: 'UPDATE_LOCATION',
        objek: 'locations',
        objekId: loc.id,
        nilaiBaru: { aktif: updated.aktif },
        alasan: `Status lokasi ${loc.nama} diubah menjadi ${updated.aktif ? 'AKTIF' : 'NONAKTIF'} oleh ${actorRoleForMaster} ${currentUser.nama}`,
      });
      setMessage({
        type: 'success',
        text: `Status lokasi ${loc.nama} diubah menjadi ${updated.aktif ? 'Aktif' : 'Non-Aktif'}.`,
      });
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal mengubah status lokasi di database' });
    }
  };

  const handleGetCurrentGpsLocation = () => {
    if (!navigator.geolocation) {
      const errText = 'Browser tidak mendukung GPS Geolocation';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
      return;
    }
    setIsGettingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocLat(String(parseFloat(pos.coords.latitude.toFixed(6))));
        setLocLng(String(parseFloat(pos.coords.longitude.toFixed(6))));
        setIsGettingGps(false);
        setMessage({ type: 'success', text: 'Koordinat GPS Anda saat ini berhasil diambil!' });
      },
      (err) => {
        setIsGettingGps(false);
        const errText = `Gagal membaca GPS: ${err.message}`;
        setModalError(errText);
        setMessage({ type: 'error', text: errText });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Handlers for Schedule Phase Builder
  const handleAddCyclePhase = () => {
    const newPhase: CyclePhase = {
      id: `ph-${Date.now()}`,
      namaFase: 'Fase Baru',
      tipeShift: 'PAGI',
      jumlahHari: 5,
      jamMulai: schJamMulai || '06:30',
      jamSelesai: schJamSelesai || '18:30',
      lemburOtomatisJam: 2,
    };
    const nextPhases = [...schCyclePhases, newPhase];
    setSchCyclePhases(nextPhases);
    setSchPolaRotasi(RosterGenerator.describePhases(nextPhases));
  };

  const handleRemoveCyclePhase = (phaseId: string) => {
    if (schCyclePhases.length <= 1) {
      setMessage({ type: 'error', text: 'Siklus minimal harus memiliki 1 fase.' });
      return;
    }
    const nextPhases = schCyclePhases.filter((p) => p.id !== phaseId);
    setSchCyclePhases(nextPhases);
    setSchPolaRotasi(RosterGenerator.describePhases(nextPhases));
  };

  const handleUpdateCyclePhase = (phaseId: string, updates: Partial<CyclePhase>) => {
    const nextPhases = schCyclePhases.map((p) => {
      if (p.id !== phaseId) return p;
      const updated = { ...p, ...updates };
      if (updates.tipeShift) {
        if (!p.namaFase || p.namaFase === 'Pagi' || p.namaFase === 'Malam' || p.namaFase === 'Off' || p.namaFase === 'Normal') {
          updated.namaFase = updates.tipeShift === 'PAGI' ? 'Pagi' : updates.tipeShift === 'MALAM' ? 'Malam' : updates.tipeShift === 'OFF' ? 'Off' : 'Normal';
        }
        if (updates.tipeShift === 'OFF') {
          updated.lemburOtomatisJam = 0;
        }
      }
      return updated;
    });
    setSchCyclePhases(nextPhases);
    setSchPolaRotasi(RosterGenerator.describePhases(nextPhases));
  };

  const handleApplyPreset = (presetType: '15_TB' | '15_IDX' | '14_STD' | '7_STD' | 'STEADY') => {
    let preset: CyclePhase[] = [];
    if (presetType === '15_TB') preset = [...PRESET_PHASES_TB];
    else if (presetType === '15_IDX') preset = [...PRESET_PHASES_IDX];
    else if (presetType === '14_STD') preset = [...PRESET_PHASES_14];
    else if (presetType === '7_STD') preset = [...PRESET_PHASES_7];
    else if (presetType === 'STEADY') preset = [...PRESET_PHASES_STEADY];

    setSchCyclePhases(preset);
    const desc = RosterGenerator.describePhases(preset);
    setSchPolaRotasi(desc);
    if (preset[0]?.jamMulai) setSchJamMulai(preset[0].jamMulai);
    if (preset[0]?.jamSelesai) setSchJamSelesai(preset[0].jamSelesai);
  };

  // Handler: Buka Create Schedule
  const handleOpenCreateSchedule = () => {
    setModalError(null);
    setEditingSchedule(null);
    setIsCreatingSchedule(true);
    setSchNama('Shift Tambang (Siklus 15 Hari)');
    setSchKode(`SHIFT_${Date.now().toString().slice(-4)}`);
    setSchSite(locations[0]?.id || 'ALL');
    setSchKategori('SHIFT');
    setSchJamMulai('06:30');
    setSchJamSelesai('18:30');
    setSchJamIstirahat(2);
    setSchJamKerjaNormal(8);
    setSchLemburOtomatis(2);
    setSchHariKerjaPerMinggu(5);
    setSchCyclePhases([...PRESET_PHASES_TB]);
    setSchPolaRotasi('5 Hari Pagi (06:30-18:30) ➔ 2 Hari Off ➔ 5 Hari Malam (18:30-06:30) ➔ 3 Hari Off (Total 15 Hari)');
  };

  // Handler: Buka Edit Schedule
  const handleOpenEditSchedule = (sch: Schedule) => {
    setModalError(null);
    setEditingSchedule(sch);
    setIsCreatingSchedule(false);
    setSchNama(sch.nama);
    setSchKode(sch.kode);
    setSchSite(sch.lokasiId || 'ALL');
    setSchKategori(sch.kategori || (sch.kode === 'STEADY_DAY' ? 'STEADY_DAY' : 'SHIFT'));
    setSchJamMulai(sch.jamMulai);
    setSchJamSelesai(sch.jamSelesai);
    setSchJamIstirahat(sch.jamIstirahat);
    setSchJamKerjaNormal(sch.jamKerjaNormal);
    setSchLemburOtomatis(sch.lemburOtomatisJam);
    setSchHariKerjaPerMinggu(sch.hariKerjaPerMinggu);
    if (sch.cyclePhases && sch.cyclePhases.length > 0) {
      setSchCyclePhases(sch.cyclePhases.map((p) => ({ ...p })));
    } else if (sch.kode.includes('IDX')) {
      setSchCyclePhases([...PRESET_PHASES_IDX]);
    } else if (sch.kode === 'STEADY_DAY') {
      setSchCyclePhases([...PRESET_PHASES_STEADY]);
    } else {
      setSchCyclePhases([...PRESET_PHASES_TB]);
    }
    setSchPolaRotasi(sch.polaRotasi || '');
  };

  // Handler: Simpan Master Schedule ke MongoDB Atlas
  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      const trimmedKode = schKode.trim();
      const totalHari = schCyclePhases.reduce((acc, p) => acc + (p.jumlahHari || 0), 0);
      const deskripsi = RosterGenerator.describePhases(schCyclePhases);

      const payload: Schedule & { _id?: string } = {
        id: trimmedKode,
        _id: (editingSchedule as any)?._id,
        kode: trimmedKode,
        nama: schNama.trim(),
        lokasiId: schSite,
        kategori: schKategori,
        jamMulai: schJamMulai,
        jamSelesai: schJamSelesai,
        jamIstirahat: Number(schJamIstirahat),
        jamKerjaNormal: Number(schJamKerjaNormal),
        lemburOtomatisJam: Number(schLemburOtomatis),
        polaRotasi: deskripsi,
        panjangSiklusHari: totalHari,
        cyclePhases: schCyclePhases,
        hariKerjaPerMinggu: Number(schHariKerjaPerMinggu),
        aktif: editingSchedule ? editingSchedule.aktif !== false : true,
      };

      const res = await ApiClient.saveSchedule(payload);
      const savedSch: Schedule & { _id?: string } = {
        ...payload,
        _id: res?.schedule?._id || payload._id,
      };
      db.saveSchedule(savedSch, undefined, editingSchedule?.id);
      await db.syncWithAtlas();

      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: actorRoleForMaster,
        aksi: editingSchedule ? 'UPDATE_SCHEDULE' : 'CREATE_SCHEDULE',
        objek: 'schedules',
        objekId: savedSch._id || trimmedKode,
        nilaiBaru: savedSch,
        alasan: `Konfigurasi Master Jadwal ${schNama} (${totalHari} hari siklus) disimpan oleh ${actorRoleForMaster} ${currentUser.nama}`,
      });

      const syncedTeamsCount = Number(res?.syncedTeamsCount || 0);
      setMessage({
        type: 'success',
        text:
          syncedTeamsCount > 0
            ? `Master Jadwal ${schNama} disimpan ke MongoDB & otomatis disinkronkan ke ${syncedTeamsCount} Tim terkait!`
            : `Master Jadwal ${schNama} berhasil disimpan ke MongoDB Atlas!`,
      });
      setModalError(null);
      setEditingSchedule(null);
      setIsCreatingSchedule(false);
    } catch (err: any) {
      const errText = err?.message || 'Gagal menyimpan jadwal ke database';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
    }
  };

  const handleToggleScheduleActive = async (sch: Schedule) => {
    try {
      const updated: Schedule & { _id?: string } = {
        ...sch,
        _id: (sch as any)._id,
        aktif: sch.aktif === false ? true : false,
      };
      const res = await ApiClient.saveSchedule(updated);
      db.saveSchedule({ ...updated, _id: res?.schedule?._id || updated._id });
      setMessage({
        type: 'success',
        text: `Status jadwal ${sch.nama} diubah menjadi ${updated.aktif ? 'Aktif' : 'Non-Aktif'}.`,
      });
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal mengubah status jadwal di database' });
    }
  };

  const handleConfirmDeleteSchedule = async () => {
    if (!deleteScheduleTarget) return;
    setIsDeletingSchedule(true);
    try {
      const mongoOrCodeId = (deleteScheduleTarget as any)._id || deleteScheduleTarget.id;
      await ApiClient.deleteSchedule(mongoOrCodeId, deleteScheduleTarget.kode);
      db.deleteSchedule(deleteScheduleTarget.id, {
        id: currentUser.id,
        nama: currentUser.nama,
        role: actorRoleForMaster,
      });
      setMessage({
        type: 'success',
        text: `Master Jadwal ${deleteScheduleTarget.nama} berhasil dihapus dari database.`,
      });
      setDeleteScheduleTarget(null);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal menghapus jadwal dari database' });
    } finally {
      setIsDeletingSchedule(false);
    }
  };

  // Handler: Simpan Tim / Crew ke MongoDB Atlas
  const handleSaveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      const tId = editingTeam ? editingTeam.id : `team-${Date.now()}`;
      const targetSchedule = schedules.find(
        (s) => s.id === teamJadwalId || s.kode === teamJadwalId || (s as any)._id === teamJadwalId
      );
      if (targetSchedule?.kategori === 'STEADY_DAY') {
        const errText = 'Tim / Crew hanya dapat menggunakan Master Jadwal bertipe Shift Rotasi, bukan Steady Day.';
        setModalError(errText);
        return;
      }
      if (targetSchedule?.lokasiId && targetSchedule.lokasiId !== 'ALL' && targetSchedule.lokasiId !== teamSite) {
        const errText = `Jadwal "${targetSchedule.nama}" berlaku untuk site lain. Pilih jadwal Universal atau sesuai site tim.`;
        setModalError(errText);
        return;
      }

      const phases =
        targetSchedule?.cyclePhases && targetSchedule.cyclePhases.length > 0
          ? targetSchedule.cyclePhases
          : [...PRESET_PHASES_TB];
      const polaArray = RosterGenerator.buildPolaFromPhases(phases);
      const pagiPhase = phases.find((p) => p.tipeShift === 'PAGI');
      const malamPhase = phases.find((p) => p.tipeShift === 'MALAM');

      const payload: Team = {
        id: tId,
        nama: teamNama.trim(),
        lokasiId: teamSite,
        jadwalId: targetSchedule?.kode || teamJadwalId,
        kategori: targetSchedule?.kategori || 'SHIFT',
        pola: polaArray,
        cyclePhases: phases,
        offsetRotasi: Number(teamOffsetRotasi),
        tanggalAwalRotasi: teamTglAwal,
        jamMulaiPagi: pagiPhase?.jamMulai || targetSchedule?.jamMulai || '06:30',
        jamSelesaiPagi: pagiPhase?.jamSelesai || targetSchedule?.jamSelesai || '18:30',
        jamMulaiMalam: malamPhase?.jamMulai || '18:30',
        jamSelesaiMalam: malamPhase?.jamSelesai || '06:30',
        lemburOtomatisJam: targetSchedule?.lemburOtomatisJam ?? 2,
        aktif: editingTeam ? editingTeam.aktif !== false : true,
      };

      const res = await ApiClient.saveTeam(payload, actorRoleForMaster);
      const savedId = res?.team?._id || res?.team?.id || tId;
      const savedTeam: Team = { ...payload, id: savedId };

      db.saveTeam(savedTeam);
      await db.syncWithAtlas();

      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: actorRoleForMaster,
        aksi: editingTeam ? 'UPDATE_TEAM' : 'CREATE_TEAM',
        objek: 'teams',
        objekId: savedId,
        nilaiBaru: savedTeam,
        alasan: `Konfigurasi Tim/Crew ${teamNama} (Offset +${teamOffsetRotasi} hari) disimpan oleh ${actorRoleForMaster} ${currentUser.nama}`,
      });

      setMessage({ type: 'success', text: `Konfigurasi Tim/Crew ${teamNama} berhasil disimpan & disinkronkan ke MongoDB Atlas!` });
      setModalError(null);
      setEditingTeam(null);
      setIsCreatingTeam(false);
    } catch (err: any) {
      const errText = err?.message || 'Gagal menyimpan konfigurasi tim ke database';
      setModalError(errText);
      setMessage({ type: 'error', text: errText });
    }
  };

  const handleConfirmDeleteTeam = async () => {
    if (!deleteTeamTarget) return;
    setIsDeletingTeam(true);
    try {
      await ApiClient.deleteTeam(deleteTeamTarget.id, deleteTeamTarget.nama);
      db.deleteTeam(deleteTeamTarget.id);
      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: actorRoleForMaster,
        aksi: 'DELETE_TEAM',
        objek: 'teams',
        objekId: deleteTeamTarget.id,
        alasan: `Tim ${deleteTeamTarget.nama} dihapus oleh ${actorRoleForMaster} ${currentUser.nama}`,
      });
      setMessage({ type: 'success', text: `Tim ${deleteTeamTarget.nama} berhasil dihapus dari database.` });
      setDeleteTeamTarget(null);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal menghapus tim dari database' });
    } finally {
      setIsDeletingTeam(false);
    }
  };

  // Helper menentukan jam default shift berdasarkan Master Jadwal / Tim pegawai terpilih
  const resolveEmployeeShiftDefaults = (empId: string, shift: ShiftType) => {
    const targetEmp = employees.find((x) => x.id === empId);
    const targetTeam = targetEmp?.teamId ? teams.find((t) => t.id === targetEmp.teamId) : undefined;
    const targetSchRef = targetTeam?.jadwalId || targetEmp?.tipeJadwalId;
    const targetSchedule = targetSchRef
      ? schedules.find((s) => s.id === targetSchRef || s.kode === targetSchRef)
      : undefined;
    return RosterGenerator.resolveDefaultShiftTimes(shift, targetSchedule, targetTeam);
  };

  // Handler: Override Roster Single Day
  const handleOpenOverrideModal = (emp?: Employee, dateStr?: string, currentShift?: ShiftType, jamMulai?: string, jamSelesai?: string) => {
    const targetEmp = emp || activeEmployeesOnly[0];
    const targetEmpId = targetEmp?.id || '';
    setOverrideEmpId(targetEmpId);
    setOverrideDate(dateStr || rosterStartDate);
    const nextShift: ShiftType = currentShift || 'PAGI';
    setOverrideShift(nextShift);
    const defaults = resolveEmployeeShiftDefaults(targetEmpId, nextShift);
    setOverrideJamMulai(jamMulai || defaults.jamMulai || '08:00');
    setOverrideJamSelesai(jamSelesai || defaults.jamSelesai || '17:00');
    setOverrideAlasan('');
    setOverrideModalOpen(true);
  };

  const handleSaveOverrideRoster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideEmpId || !overrideDate) return;
    setIsSavingOverride(true);
    try {
      const payload = {
        employeeId: overrideEmpId,
        tanggal: overrideDate,
        shift: overrideShift,
        jamMulai: overrideShift === 'OFF' ? undefined : overrideJamMulai,
        jamSelesai: overrideShift === 'OFF' ? undefined : overrideJamSelesai,
        alasan: overrideAlasan.trim() || `Penyesuaian roster shift menjadi ${overrideShift}`,
      };
      const res = await ApiClient.overrideRoster(payload);
      const savedRoster: Roster = {
        id: res?.roster?._id || res?.roster?.id || `ovr-${overrideEmpId}-${overrideDate}`,
        employeeId: overrideEmpId,
        tanggal: overrideDate,
        shift: overrideShift,
        source: 'OVERRIDE',
        jamMulai: res?.roster?.jamMulai ?? payload.jamMulai,
        jamSelesai: res?.roster?.jamSelesai ?? payload.jamSelesai,
      };
      db.saveRoster(savedRoster);

      if (Array.isArray(res?.updatedOvertimes)) {
        for (const splDoc of res.updatedOvertimes) {
          const splId = splDoc?._id || splDoc?.id;
          if (splId) {
            db.saveOvertimeRequest({ ...splDoc, id: splId });
          }
        }
      }

      const empObj = employees.find((x) => x.id === overrideEmpId);
      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: actorRoleForMaster,
        aksi: 'OVERRIDE_ROSTER',
        objek: 'rosters',
        objekId: savedRoster.id,
        nilaiBaru: payload,
        alasan: payload.alasan,
      });

      setMessage({
        type: 'success',
        text: `Roster ${empObj?.nama || ''} tanggal ${overrideDate} berhasil di-override ke ${overrideShift} & disimpan ke MongoDB!`,
      });
      setOverrideModalOpen(false);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal menyimpan override roster ke database' });
    } finally {
      setIsSavingOverride(false);
    }
  };

  const handleResetOverrideRoster = async () => {
    if (!overrideEmpId || !overrideDate) return;
    setIsSavingOverride(true);
    try {
      const empObj = employees.find((x) => x.id === overrideEmpId);
      const res = await ApiClient.deleteRosterOverride(
        overrideEmpId,
        overrideDate,
        overrideAlasan.trim() || `Reset override jadwal ${empObj?.nama || ''} tanggal ${overrideDate} kembali ke rotasi otomatis`
      );
      db.deleteRoster(overrideEmpId, overrideDate);

      if (Array.isArray(res?.updatedOvertimes)) {
        for (const splDoc of res.updatedOvertimes) {
          const splId = splDoc?._id || splDoc?.id;
          if (splId) {
            db.saveOvertimeRequest({ ...splDoc, id: splId });
          }
        }
      }

      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: actorRoleForMaster,
        aksi: 'RESET_ROSTER_OVERRIDE',
        objek: 'rosters',
        objekId: `${overrideEmpId}-${overrideDate}`,
        alasan: overrideAlasan.trim() || `Reset override tanggal ${overrideDate} ke jadwal otomatis`,
      });

      setMessage({
        type: 'success',
        text: `Override roster ${empObj?.nama || ''} tanggal ${overrideDate} telah dihapus dan dikembalikan ke jadwal otomatis.`,
      });
      setOverrideModalOpen(false);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal mereset override roster.' });
    } finally {
      setIsSavingOverride(false);
    }
  };

  // =========================================================================
  // HANDLERS: HARI LIBUR & TANGGAL MERAH (HC & IT)
  // =========================================================================
  const handleOpenAddHoliday = () => {
    setEditingHoliday(null);
    setHolidayTanggal(RosterGenerator.formatDate(new Date()));
    setHolidayKeterangan('');
    setHolidayLokasiId('NASIONAL');
    setModalError(null);
    setHolidayModalOpen(true);
  };

  const handleOpenEditHoliday = (hol: Holiday) => {
    setEditingHoliday(hol);
    setHolidayTanggal(hol.tanggal);
    setHolidayKeterangan(hol.keterangan);
    setHolidayLokasiId(hol.lokasiId || 'NASIONAL');
    setModalError(null);
    setHolidayModalOpen(true);
  };

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!holidayTanggal || !holidayKeterangan.trim()) {
      setModalError('Tanggal dan keterangan hari libur wajib diisi.');
      return;
    }
    setIsSavingHoliday(true);
    try {
      const res = await ApiClient.saveHoliday({
        id: editingHoliday?.id,
        tanggal: holidayTanggal,
        keterangan: holidayKeterangan.trim(),
        lokasiId: holidayLokasiId === 'NASIONAL' ? null : holidayLokasiId,
      });
      const srvHol = res?.holiday;
      const savedHol: Holiday = {
        id: srvHol?._id || srvHol?.id || editingHoliday?.id || `hol-${Date.now()}`,
        tanggal: srvHol?.tanggal || holidayTanggal,
        keterangan: srvHol?.keterangan || holidayKeterangan.trim(),
        lokasiId: srvHol?.lokasiId || undefined,
      };
      db.saveHoliday(savedHol);

      if (Array.isArray(res?.updatedOvertimes)) {
        for (const splDoc of res.updatedOvertimes) {
          const splId = splDoc?._id || splDoc?.id;
          if (splId) db.saveOvertimeRequest({ ...splDoc, id: splId });
        }
      }

      setMessage({
        type: 'success',
        text: editingHoliday
          ? `Hari libur ${savedHol.tanggal} (${savedHol.keterangan}) berhasil diperbarui!`
          : `Tanggal merah ${savedHol.tanggal} (${savedHol.keterangan}) berhasil ditambahkan & aktif di seluruh kalkulasi!`,
      });
      setHolidayModalOpen(false);
    } catch (err: any) {
      setModalError(err?.message || 'Gagal menyimpan data hari libur.');
    } finally {
      setIsSavingHoliday(false);
    }
  };

  const handleConfirmDeleteHoliday = async () => {
    if (!deleteHolidayTarget) return;
    setIsDeletingHoliday(true);
    try {
      const res = await ApiClient.deleteHoliday(deleteHolidayTarget.id);
      db.deleteHoliday(deleteHolidayTarget.id);
      if (Array.isArray(res?.updatedOvertimes)) {
        for (const splDoc of res.updatedOvertimes) {
          const splId = splDoc?._id || splDoc?.id;
          if (splId) db.saveOvertimeRequest({ ...splDoc, id: splId });
        }
      }
      setMessage({
        type: 'success',
        text: `Tanggal merah ${deleteHolidayTarget.tanggal} (${deleteHolidayTarget.keterangan}) berhasil dihapus.`,
      });
      setDeleteHolidayTarget(null);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal menghapus data hari libur.' });
    } finally {
      setIsDeletingHoliday(false);
    }
  };

  // Handler: Koreksi Absensi Manual & Input Sakit
  const toTimeHHMM = (isoStr?: string): string => {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const handleOpenKoreksiModal = (
    emp: Employee,
    att: Attendance | undefined,
    shiftLabel: string,
    defaultIn?: string,
    defaultOut?: string
  ) => {
    setKoreksiTarget({ emp, att, shiftLabel });
    setKoreksiStatus(att?.status || 'HADIR');
    setKoreksiJamIn(toTimeHHMM(att?.clockInAt) || defaultIn || '08:00');
    setKoreksiJamOut(toTimeHHMM(att?.clockOutAt) || defaultOut || '17:00');
    setKoreksiAlasan('');
  };

  const handleSaveKoreksiManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!koreksiTarget) return;
    if (koreksiAlasan.trim().length < 5) {
      setMessage({ type: 'error', text: 'Alasan koreksi wajib diisi minimal 5 karakter.' });
      return;
    }

    setIsSavingKoreksi(true);
    try {
      const { emp, att } = koreksiTarget;
      let clockInIso: string | undefined;
      let clockOutIso: string | undefined;

      if (koreksiStatus !== 'SAKIT' && koreksiStatus !== 'ALPHA') {
        if (koreksiJamIn) {
          clockInIso = new Date(`${koreksiDate}T${koreksiJamIn}:00`).toISOString();
        }
        if (koreksiJamOut) {
          let outDateStr = koreksiDate;
          if (koreksiJamIn && koreksiJamOut < koreksiJamIn) {
            const nextD = new Date(`${koreksiDate}T00:00:00`);
            nextD.setDate(nextD.getDate() + 1);
            outDateStr = RosterGenerator.formatDate(nextD);
          }
          clockOutIso = new Date(`${outDateStr}T${koreksiJamOut}:00`).toISOString();
        }
      }

      await AbsensiService.koreksiManual(
        att?.id || `new-${emp.id}-${koreksiDate}`,
        {
          employeeId: emp.id,
          tanggalShift: koreksiDate,
          clockInAt: clockInIso,
          clockOutAt: clockOutIso,
          status: koreksiStatus,
          alasan: koreksiAlasan.trim(),
        },
        { id: currentUser.id, nama: currentUser.nama, role: actorRoleForMaster }
      );

      setMessage({
        type: 'success',
        text: `Koreksi absensi ${emp.nama} tanggal ${koreksiDate} (${koreksiStatus}) berhasil disimpan ke MongoDB Atlas!`,
      });
      setKoreksiTarget(null);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal menyimpan koreksi absensi ke database' });
    } finally {
      setIsSavingKoreksi(false);
    }
  };

  const handleOpenLeaveModal = (emp?: Employee) => {
    setLeaveEmpId(emp?.id || activeEmployeesOnly[0]?.id || '');
    setLeaveDate(koreksiDate);
    setLeaveStatus('SAKIT');
    setLeaveCatatan('');
    setLeaveModalOpen(true);
  };

  const handleSaveLeaveInput = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveEmpId || !leaveDate) return;
    setIsSavingLeave(true);
    try {
      const res = await ApiClient.recordLeave(
        {
          employeeId: leaveEmpId,
          tanggalShift: leaveDate,
          status: leaveStatus,
          catatan: leaveCatatan.trim() || `Pencatatan ${leaveStatus} oleh ${actorRoleForMaster}`,
          operatorNama: currentUser.nama,
        },
        actorRoleForMaster
      );

      const srv = res?.record;
      const existing = db.getAttendanceByEmployeeAndDate(leaveEmpId, leaveDate);
      db.saveAttendance({
        ...(existing || {}),
        id: srv?._id || srv?.id || existing?.id || `att-${leaveEmpId}-${leaveDate}`,
        employeeId: leaveEmpId,
        tanggalShift: leaveDate,
        status: leaveStatus,
        metode: 'MANUAL',
        catatan: srv?.catatan || leaveCatatan.trim() || `Pencatatan ${leaveStatus} oleh ${actorRoleForMaster}`,
        dikoreksiOleh: currentUser.nama,
        alasanKoreksi: srv?.alasanKoreksi || `Input ${leaveStatus} oleh ${actorRoleForMaster}`,
      });

      const empObj = employees.find((x) => x.id === leaveEmpId);
      db.addAuditLog({
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        waktu: new Date().toISOString(),
        userId: currentUser.id,
        userNama: currentUser.nama,
        userRole: actorRoleForMaster,
        aksi: `RECORD_${leaveStatus}`,
        objek: 'attendances',
        objekId: srv?._id || leaveEmpId,
        nilaiBaru: { employeeId: leaveEmpId, tanggalShift: leaveDate, status: leaveStatus, catatan: leaveCatatan },
        alasan: `Pencatatan ${leaveStatus} pegawai ${empObj?.nama || ''} oleh ${actorRoleForMaster} ${currentUser.nama}`,
      });

      setMessage({
        type: 'success',
        text: `Status ${leaveStatus} untuk ${empObj?.nama || ''} (${leaveDate}) berhasil disimpan ke MongoDB Atlas!`,
      });
      setLeaveModalOpen(false);
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Gagal mencatat ketidakhadiran ke database' });
    } finally {
      setIsSavingLeave(false);
    }
  };

  // Quick helper lists for atasan dropdowns
  const potentialKoordinator = employees.filter((e) => e.roles.includes('KOORDINATOR'));
  const potentialKabid = employees.filter((e) => e.roles.includes('KABID') || e.roles.includes('KAUP'));
  const potentialKabidDukbis = employees.filter((e) => e.roles.includes('KABID_DUKBIS'));
  const potentialKacab = employees.filter((e) => e.roles.includes('KACAB'));

  const systemRoleOptions: { role: UserRole; label: string; desc: string }[] = [
    { role: 'PEGAWAI', label: 'Pegawai', desc: 'Presensi & Pengajuan SPL' },
    { role: 'KOORDINATOR', label: 'Koordinator (L1)', desc: 'Approval L1 (Jam Lembur)' },
    { role: 'KABID', label: 'Kabid (L2)', desc: 'Approval L2 Cabang & Monitoring' },
    { role: 'KAUP', label: 'Kepala UP (L2)', desc: 'Approval L2 Unit Pelaksana & Monitoring UP' },
    { role: 'KABID_DUKBIS', label: 'Kabid Dukbis (L3)', desc: 'Approval L3 Sebelum Kacab' },
    { role: 'KACAB', label: 'Kacab (L4 Final)', desc: 'Approval Final & Monitoring Cabang / UP' },
    { role: 'MANAJEMEN', label: 'Manajemen', desc: 'Monitoring Lintas Site (Tanpa Gaji)' },
    { role: 'IT', label: 'Fungsi IT', desc: 'Akses Sistem & Audit Penuh (Tanpa Nominal Uang)' },
    { role: 'HC', label: 'HC Admin', desc: 'Konfigurasi Master, Gaji & Roster' },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Toast Alert Banner */}
      {message && (
        <div
          className={`p-4 rounded-2xl flex items-center justify-between text-xs font-semibold shadow-sm animate-in fade-in ${
            message.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
              : 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {message.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{message.text}</span>
          </div>
          <button onClick={() => setMessage(null)} className="p-1 hover:opacity-70">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {isHc
              ? 'Master Data Pegawai, Gaji, Jadwal & Tim'
              : 'Master Data Pegawai, Jadwal & Tim'}
          </h2>
        </div>

        {/* Action Buttons: Refresh Data, Unduh Template & Import Excel Pegawai */}
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".xlsx"
            className="hidden"
          />

          <button
            type="button"
            disabled={isRefreshingData}
            onClick={async () => {
              if (isRefreshingData) return;
              setIsRefreshingData(true);
              setMessage(null);
              try {
                const ok = await db.syncWithAtlas();
                if (ok) {
                  setMessage({
                    type: 'success',
                    text: 'Data terbaru (pegawai, kehadiran, gaji, jadwal & roster) berhasil dimuat ulang.',
                  });
                } else {
                  setMessage({
                    type: 'error',
                    text: 'Gagal memuat ulang data terbaru dari server. Silakan coba kembali.',
                  });
                }
              } catch {
                setMessage({
                  type: 'error',
                  text: 'Terjadi gangguan koneksi saat memuat ulang data terbaru.',
                });
              } finally {
                setIsRefreshingData(false);
              }
            }}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-sky-700 dark:hover:text-sky-300 flex items-center gap-2 transition-colors whitespace-nowrap disabled:opacity-60"
            title="Muat ulang data terbaru dari database"
          >
            <RefreshCw className={`w-4 h-4 text-sky-600 dark:text-sky-400 ${isRefreshingData ? 'animate-spin' : ''}`} />
            <span>{isRefreshingData ? 'Menyegarkan...' : 'Refresh Data'}</span>
          </button>

          <button
            onClick={handleDownloadTemplate}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2 transition-colors whitespace-nowrap"
            title="Unduh file Excel (.xlsx) contoh template impor pegawai"
          >
            <Download className="w-4 h-4 text-emerald-600" />
            <span>Unduh Template Excel</span>
          </button>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 active:scale-95 text-white text-xs font-semibold flex items-center gap-2 shadow-sm transition-all"
            title="Impor banyak data pegawai sekaligus dari spreadsheet Excel"
          >
            <Upload className="w-4 h-4" />
            <span>Import Excel Pegawai</span>
          </button>
        </div>
      </div>

      {/* Sub-Tab Navigation Bar */}
      <div className="bg-slate-100 dark:bg-slate-800/80 p-1.5 rounded-2xl flex items-center gap-1.5 overflow-x-auto">
        <button
          onClick={() => setSubTab('pegawai')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            subTab === 'pegawai'
              ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Data Pegawai ({employees.length})</span>
        </button>

        <button
          onClick={() => setSubTab('tidak_bekerja')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            subTab === 'tidak_bekerja'
              ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <UserX className="w-4 h-4" />
          <span>Pegawai Tidak Bekerja ({nonWorkingEmployees.length})</span>
        </button>

        <button
          onClick={() => setSubTab('jadwal_tim')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            subTab === 'jadwal_tim'
              ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Konfigurasi Jadwal & Tim</span>
        </button>

        <button
          onClick={() => setSubTab('lokasi')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            subTab === 'lokasi'
              ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Lokasi Kantor & Geofence</span>
        </button>

        <button
          onClick={() => setSubTab('roster')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            subTab === 'roster'
              ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>Roster 14 Hari & Override</span>
        </button>

        <button
          onClick={() => setSubTab('hari_libur')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            subTab === 'hari_libur'
              ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <CalendarDays className="w-4 h-4" />
          <span>Hari Libur &amp; Tgl Merah ({holidays.length})</span>
        </button>

        <button
          onClick={() => setSubTab('koreksi')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
            subTab === 'koreksi'
              ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <FileClock className="w-4 h-4" />
          <span>Koreksi Absensi Manual</span>
        </button>

        {isHc && (
          <button
            onClick={() => setSubTab('arsip_bulanan')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${
              subTab === 'arsip_bulanan'
                ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Archive className="w-4 h-4" />
            <span>Rekap, Arsip & Bersihkan Foto</span>
          </button>
        )}
      </div>

      {/* ========================================================================= */}
      {/* SUB-TAB 1: KONFIGURASI PEGAWAI (KHUSUS HC DENGAN GAJI MELEKAT)             */}
      {/* ========================================================================= */}
      {subTab === 'pegawai' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-purple-600" />
                <span>
                  {isHc
                    ? `Daftar Pegawai & Gaji (${filteredEmployees.length})`
                    : `Daftar Pegawai (${filteredEmployees.length})`}
                </span>
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {isHc && (
                <>
                  <button
                    type="button"
                    onClick={handleToggleAllSalaries}
                    className={`px-3.5 py-2 rounded-xl font-semibold text-xs flex items-center gap-1.5 border shadow-xs whitespace-nowrap transition-all ${
                      showAllSalaries
                        ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:hover:bg-amber-950/80 dark:text-amber-300 dark:border-amber-800/70'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700'
                    }`}
                    title={
                      showAllSalaries
                        ? 'Sembunyikan seluruh nominal gaji di layar'
                        : 'Tampilkan seluruh nominal gaji pegawai'
                    }
                  >
                    {showAllSalaries ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Sembunyikan Gaji</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Tampilkan Gaji</span>
                      </>
                    )}
                  </button>

                  {revealedIndividualCount > 0 && (
                    <button
                      type="button"
                      onClick={handleHideAllSalaries}
                      className="px-2.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 font-semibold text-xs flex items-center gap-1 whitespace-nowrap transition-all"
                      title="Tutup kembali semua gaji yang sedang diintip"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Tutup ({revealedIndividualCount})</span>
                    </button>
                  )}
                </>
              )}

              <button
                onClick={() => {
                  setModalError(null);
                  const firstLoc = locations[0];
                  const firstLocId = firstLoc?.id || '';
                  const firstSiteSched =
                    schedules.find(
                      (s) => !s.lokasiId || s.lokasiId === 'ALL' || s.lokasiId === firstLocId
                    ) || schedules[0];
                  setNewEmpNpp(`NPP-${String(employees.length + 1).padStart(4, '0')}`);
                  setNewEmpNama('');
                  setNewEmpEmail('');
                  setNewEmpLokasiId(firstLocId);
                  setNewEmpKlien(firstLoc?.klienDefault || '');
                  setNewEmpTipeJadwal(firstSiteSched?.id || firstSiteSched?.kode || 'STEADY_DAY');
                  setNewEmpTeamId('');
                  setNewEmpRoles(['PEGAWAI']);
                  setNewEmpKoordinatorId('');
                  setNewEmpKabidId('');
                  setNewEmpKabidDukbisId('');
                  setNewEmpKacabId('');
                  setNewEmpUpahPokok(0);
                  setNewEmpTunjanganTetap(0);
                  setIsCreatingEmployee(true);
                }}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm whitespace-nowrap transition-all"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>+ Tambah Pegawai Baru</span>
              </button>
            </div>
          </div>

          {/* Filter Bar Pegawai */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs pt-1">
            {/* Lokasi Filter */}
            <select
              value={empFilterLocation}
              onChange={(e) => {
                setEmpFilterLocation(e.target.value);
                setPegawaiPage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
            >
              <option value="ALL">Semua Site / Lokasi</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nama}
                </option>
              ))}
            </select>

            {/* Kategori Filter */}
            <select
              value={empFilterCategory}
              onChange={(e) => {
                setEmpFilterCategory(e.target.value);
                setPegawaiPage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
            >
              <option value="ALL">Semua Kategori</option>
              <option value="PT">PT (Pegawai Tetap)</option>
              <option value="PTT_REGULER">PTT Reguler</option>
              <option value="PTT_PROJECT">PTT Project</option>
            </select>

            {/* Status Aktif Filter */}
            <select
              value={empFilterStatus}
              onChange={(e) => {
                setEmpFilterStatus(e.target.value as any);
                setPegawaiPage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
            >
              <option value="ALL">Semua Status (Aktif & Nonaktif)</option>
              <option value="AKTIF">Hanya Aktif</option>
              <option value="NONAKTIF">Hanya Non-Aktif</option>
            </select>

            {/* Search Box */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari NPP, Nama, Jabatan..."
                value={empSearch}
                onChange={(e) => {
                  setEmpSearch(e.target.value);
                  setPegawaiPage(1);
                }}
                className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          {/* Table Pegawai dengan Data Gaji Melekat */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500 font-semibold">
                  <th className="py-3 px-3">NPP & Nama</th>
                  <th className="py-3 px-3">Site / Lokasi</th>
                  <th className="py-3 px-3">Kategori & Peran Sistem</th>
                  <th className="py-3 px-3">Jadwal & Tim</th>
                  <th className="py-3 px-3">Atasan (Koor / Kabid / Dukbis / Kacab)</th>
                  {isHc && <th className="py-3 px-3 text-right">Upah Pokok</th>}
                  {isHc && <th className="py-3 px-3 text-right">Tunjangan Tetap</th>}
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={isHc ? 9 : 7} className="py-8 text-center text-slate-400">
                      Tidak ada data pegawai yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  paginatedEmployees.map((emp) => {
                    const sal = isHc ? db.getCurrentSalary(emp.id) : undefined;
                    const loc = locations.find((l) => l.id === emp.lokasiId)?.nama || '-';
                    const tm = teams.find((t) => t.id === emp.teamId)?.nama || '-';
                    const sch = schedules.find((s) => s.id === emp.tipeJadwalId || s.kode === emp.tipeJadwalId)?.nama || emp.tipeJadwalId;

                    const koorNama = employees.find((e) => e.id === emp.koordinatorId)?.nama;
                    const kabidNama = employees.find((e) => e.id === emp.kabidId)?.nama;
                    const kabidDukbisNama = employees.find((e) => e.id === emp.kabidDukbisId)?.nama;
                    const kacabNama = employees.find((e) => e.id === emp.kacabId)?.nama;

                    const roleShortMap: Record<UserRole, string> = {
                      PEGAWAI: 'Pegawai',
                      KOORDINATOR: 'Koor (L1)',
                      KABID: 'Kabid (L2)',
                      KAUP: 'Ka. UP (L2)',
                      KABID_DUKBIS: 'Kabid Dukbis (L3)',
                      KACAB: 'Kacab (L4)',
                      MANAJEMEN: 'Manajemen',
                      IT: 'IT',
                      HC: 'HC',
                    };

                    return (
                      <tr key={emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        {/* NPP & Nama */}
                        <td className="py-3 px-3">
                          <span className="font-mono font-bold text-slate-900 dark:text-white block">
                            {emp.npp}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {emp.nama}
                          </span>
                          <span className="text-[10px] text-slate-400 block truncate max-w-[140px]">
                            {emp.email}
                          </span>
                        </td>

                        {/* Site */}
                        <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                          {loc}
                        </td>

                        {/* Kategori, Jabatan & Peran Sistem */}
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300">
                              {emp.kategori}
                            </span>
                            {emp.roles
                              .filter((r) => r !== 'PEGAWAI')
                              .map((r) => (
                                <span
                                  key={r}
                                  className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                                >
                                  {roleShortMap[r] || r}
                                </span>
                              ))}
                          </div>
                          <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300 mt-0.5">
                            {emp.jabatan} ({emp.golongan})
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {emp.berhakLembur ? '✓ Berhak Lembur' : '✗ Bebas Lembur'}
                          </div>
                        </td>

                        {/* Jadwal & Tim */}
                        <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                          <div className="font-medium truncate max-w-[150px]">{sch}</div>
                          {tm !== '-' && (
                            <div className="text-[10px] text-indigo-600 dark:text-indigo-400">
                              Crew: {tm}
                            </div>
                          )}
                        </td>

                        {/* Atasan */}
                        <td className="py-3 px-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
                          {koorNama && <div>Koor: <span className="font-semibold">{koorNama}</span></div>}
                          {kabidNama && <div>Kabid/Ka.UP: <span className="font-semibold">{kabidNama}</span></div>}
                          {kabidDukbisNama && <div>Dukbis: <span className="font-semibold">{kabidDukbisNama}</span></div>}
                          {kacabNama && <div>Kacab: <span className="font-semibold">{kacabNama}</span></div>}
                          {!koorNama && !kabidNama && !kabidDukbisNama && !kacabNama && <span className="text-slate-400">-</span>}
                        </td>

                        {/* Upah Pokok (HC Only) */}
                        {isHc && (
                          <td className="py-3 px-3 text-right font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {isEmployeeSalaryVisible(emp.id) ? (
                              <span>Rp {(sal?.upahPokok || 0).toLocaleString('id-ID')}</span>
                            ) : (
                              <span
                                className="text-slate-400 dark:text-slate-500 tracking-widest select-none"
                                title="Nominal gaji disembunyikan"
                              >
                                Rp ••••••••
                              </span>
                            )}
                          </td>
                        )}

                        {/* Tunjangan Tetap (HC Only) + Tombol Mata Intip Per Pegawai */}
                        {isHc && (
                          <td className="py-3 px-3 text-right font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                              {isEmployeeSalaryVisible(emp.id) ? (
                                <span>Rp {(sal?.tunjanganTetap || 0).toLocaleString('id-ID')}</span>
                              ) : (
                                <span
                                  className="text-slate-400 dark:text-slate-500 tracking-widest select-none"
                                  title="Nominal gaji disembunyikan"
                                >
                                  Rp ••••••••
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleToggleRowSalary(emp.id)}
                                className={`p-1 rounded-lg transition-colors ${
                                  isEmployeeSalaryVisible(emp.id)
                                    ? 'text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/50'
                                    : 'text-slate-400 hover:text-purple-600 hover:bg-purple-50 dark:hover:text-purple-300 dark:hover:bg-purple-950/50'
                                }`}
                                title={
                                  isEmployeeSalaryVisible(emp.id)
                                    ? `Sembunyikan gaji ${emp.nama}`
                                    : `Intip gaji ${emp.nama}`
                                }
                              >
                                {isEmployeeSalaryVisible(emp.id) ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                        )}

                        {/* Status Aktif */}
                        <td className="py-3 px-3 text-center space-y-1">
                          <button
                            onClick={() => handleToggleAktif(emp)}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors ${
                              emp.aktif
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 hover:bg-rose-100 hover:text-rose-800'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 hover:bg-emerald-100 hover:text-emerald-800'
                            }`}
                            title="Klik untuk mengubah status aktif"
                          >
                            {emp.aktif ? '● Aktif' : '○ Non-Aktif'}
                          </button>
                          {emp.mustChangePassword && (
                            <div className="text-[9px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-md px-1.5 py-0.5 inline-block">
                              🔑 Password Default
                            </div>
                          )}
                        </td>

                        {/* Aksi */}
                        <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => setResetPasswordTarget(emp)}
                            className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 hover:bg-amber-100 text-[11px] font-semibold"
                            title="Reset Kata Sandi Pegawai ke Default (password123)"
                          >
                            <KeyRound className="w-3 h-3 inline mr-1" />
                            Reset PW
                          </button>

                          {isHc && (
                            <button
                              onClick={() => {
                                setShowHistorySalary(isEmployeeSalaryVisible(emp.id));
                                setSalaryHistoryEmp(emp);
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 text-[11px] font-medium"
                              title="Lihat Riwayat Perubahan Gaji"
                            >
                              <History className="w-3 h-3 inline mr-1" />
                              Gaji
                            </button>
                          )}

                          <button
                            onClick={() => handleOpenEditEmployee(emp)}
                            className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-semibold transition-colors"
                          >
                            <Edit3 className="w-3 h-3 inline mr-1" />
                            Edit
                          </button>

                          <button
                            onClick={() => setDeleteEmpTarget(emp)}
                            disabled={emp.id === currentUser.id}
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                              emp.id === currentUser.id
                                ? 'bg-slate-100 text-slate-400 cursor-not-allowed dark:bg-slate-800 dark:text-slate-600'
                                : 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100'
                            }`}
                            title={
                              emp.id === currentUser.id
                                ? 'Akun yang sedang aktif digunakan tidak dapat dihapus'
                                : 'Hapus data pegawai permanen'
                            }
                          >
                            <Trash2 className="w-3 h-3 inline mr-1" />
                            Hapus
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
            currentPage={pegawaiPage}
            totalItems={filteredEmployees.length}
            pageSize={pegawaiPageSize}
            onPageChange={setPegawaiPage}
            itemLabel="pegawai"
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 1B: DATA PEGAWAI TIDAK BEKERJA (RESIGN / HABIS KONTRAK / PHK)     */}
      {/* ========================================================================= */}
      {subTab === 'tidak_bekerja' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <UserX className="w-4 h-4 text-rose-600" />
                <span>Data Pegawai Tidak Bekerja ({filteredNonWorkingEmployees.length})</span>
              </h3>
            </div>

            <button
              onClick={() => handleOpenDeactivateModal()}
              disabled={activeEmployeesOnly.length === 0}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm whitespace-nowrap transition-all"
            >
              <UserX className="w-3.5 h-3.5" />
              <span>+ Catat Pegawai Tidak Bekerja</span>
            </button>
          </div>

          {/* Ringkasan Status Berhenti */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">Total Tidak Bekerja</div>
              <div className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                {nonWorkingEmployees.length}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/60">
              <div className="text-[11px] text-rose-700 dark:text-rose-300">Resign</div>
              <div className="text-lg font-bold text-rose-800 dark:text-rose-200 mt-0.5">
                {nonWorkingEmployees.filter((e) => e.statusKerja === 'RESIGN').length}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/60">
              <div className="text-[11px] text-amber-700 dark:text-amber-300">Habis Kontrak</div>
              <div className="text-lg font-bold text-amber-800 dark:text-amber-200 mt-0.5">
                {nonWorkingEmployees.filter((e) => e.statusKerja === 'HABIS_KONTRAK').length}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-600 dark:text-slate-400">PHK / Pensiun / Lainnya</div>
              <div className="text-lg font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                {
                  nonWorkingEmployees.filter(
                    (e) => e.statusKerja !== 'RESIGN' && e.statusKerja !== 'HABIS_KONTRAK'
                  ).length
                }
              </div>
            </div>
          </div>

          {/* Filter Bar Pegawai Tidak Bekerja */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <select
              value={nonActiveStatusFilter}
              onChange={(e) => {
                setNonActiveStatusFilter(e.target.value);
                setNonActivePage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
            >
              <option value="ALL">Semua Alasan Berhenti</option>
              <option value="RESIGN">Resign</option>
              <option value="HABIS_KONTRAK">Habis Kontrak</option>
              <option value="PHK">PHK</option>
              <option value="PENSIUN">Pensiun</option>
              <option value="NON_AKTIF">Non-Aktif Lainnya</option>
            </select>

            <select
              value={nonActiveLocFilter}
              onChange={(e) => {
                setNonActiveLocFilter(e.target.value);
                setNonActivePage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
            >
              <option value="ALL">Semua Site / Lokasi</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nama}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari NPP, Nama, Jabatan..."
                value={nonActiveSearch}
                onChange={(e) => {
                  setNonActiveSearch(e.target.value);
                  setNonActivePage(1);
                }}
                className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          {/* Tabel Pegawai Tidak Bekerja */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500 font-semibold">
                  <th className="py-3 px-3">NPP &amp; Nama</th>
                  <th className="py-3 px-3">Site / Klien</th>
                  <th className="py-3 px-3">Jabatan Terakhir</th>
                  <th className="py-3 px-3 text-center">Status Berhenti</th>
                  <th className="py-3 px-3">Tanggal Berhenti</th>
                  <th className="py-3 px-3">Keterangan / Alasan</th>
                  <th className="py-3 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedNonWorkingEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      Tidak ada data pegawai yang tidak bekerja.
                    </td>
                  </tr>
                ) : (
                  paginatedNonWorkingEmployees.map((emp) => {
                    const loc = locations.find((l) => l.id === emp.lokasiId)?.nama || '-';
                    const workStatus =
                      emp.statusKerja && emp.statusKerja !== 'AKTIF' ? emp.statusKerja : 'NON_AKTIF';
                    const badgeMap: Record<string, string> = {
                      RESIGN: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
                      HABIS_KONTRAK: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
                      PHK: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300',
                      PENSIUN: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
                      NON_AKTIF: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
                    };
                    const labelMap: Record<string, string> = {
                      RESIGN: 'Resign',
                      HABIS_KONTRAK: 'Habis Kontrak',
                      PHK: 'PHK',
                      PENSIUN: 'Pensiun',
                      NON_AKTIF: 'Non-Aktif',
                    };

                    return (
                      <tr key={emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-3">
                          <span className="font-mono font-bold text-slate-900 dark:text-white block">
                            {emp.npp}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {emp.nama}
                          </span>
                          <span className="text-[10px] text-slate-400 block">{emp.email}</span>
                        </td>
                        <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                          <div className="font-medium">{loc}</div>
                          <div className="text-[10px] text-slate-400">{emp.klien || '-'}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {emp.jabatan}
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 inline-block mt-0.5">
                            {emp.kategori}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                              badgeMap[workStatus] || badgeMap.NON_AKTIF
                            }`}
                          >
                            {labelMap[workStatus] || workStatus}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300">
                          {emp.tanggalBerhenti || '-'}
                        </td>
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-xs">
                          {emp.alasanBerhenti || 'Status dinonaktifkan oleh HC'}
                        </td>
                        <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => void handleReactivateEmployee(emp)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100 text-[11px] font-semibold"
                            title="Aktifkan kembali akun pegawai ini"
                          >
                            <UserCheck className="w-3 h-3 inline mr-1" />
                            Aktifkan
                          </button>
                          <button
                            onClick={() => setDeleteEmpTarget(emp)}
                            className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 text-[11px] font-semibold"
                            title="Hapus data pegawai permanen"
                          >
                            <Trash2 className="w-3 h-3 inline mr-1" />
                            Hapus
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
            currentPage={nonActivePage}
            totalItems={filteredNonWorkingEmployees.length}
            pageSize={nonActivePageSize}
            onPageChange={setNonActivePage}
            itemLabel="pegawai tidak bekerja"
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 2: KONFIGURASI JADWAL & TIM (KHUSUS HC)                            */}
      {/* ========================================================================= */}
      {subTab === 'jadwal_tim' && (
        <div className="space-y-6">
          {/* SECTION A: MASTER JADWAL KERJA PER SITE */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-purple-600" />
                <span>Master Jadwal Kerja ({schedules.length})</span>
              </h3>

              <button
                onClick={handleOpenCreateSchedule}
                className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Tambah Jadwal Baru</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500 font-semibold">
                    <th className="py-2.5 px-3">Kode & Nama Jadwal</th>
                    <th className="py-2.5 px-3">Site / Lokasi</th>
                    <th className="py-2.5 px-3 text-center">Siklus Rotasi</th>
                    <th className="py-2.5 px-3 text-center">Jam Kerja</th>
                    <th className="py-2.5 px-3 text-center">Auto Lembur</th>
                    <th className="py-2.5 px-3">Rangkaian Fase Siklus</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {schedules.map((sch) => {
                    const loc = locations.find((l) => l.id === sch.lokasiId)?.nama || (sch.lokasiId === 'ALL' ? 'Semua Site' : sch.lokasiId);
                    const cycleDays = sch.panjangSiklusHari || (sch.cyclePhases?.reduce((acc, p) => acc + (p.jumlahHari || 0), 0)) || 7;

                    return (
                      <tr key={sch.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3">
                          <span className="font-bold text-slate-900 dark:text-white block">
                            {sch.nama}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">{sch.kode}</span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{loc}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                            {cycleDays} Hari Siklus
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-medium">
                          <div>{sch.jamMulai} - {sch.jamSelesai}</div>
                          <div className="text-[10px] text-slate-400">{sch.jamKerjaNormal}h Normal ({sch.jamIstirahat}h Istirahat)</div>
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold text-amber-600">
                          {sch.lemburOtomatisJam > 0 ? `+${sch.lemburOtomatisJam} Jam` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 text-[11px] max-w-[260px]">
                          <div className="font-medium text-slate-800 dark:text-slate-200 truncate" title={sch.polaRotasi}>
                            {sch.polaRotasi || `${sch.hariKerjaPerMinggu} hari kerja / minggu`}
                          </div>
                          {sch.cyclePhases && sch.cyclePhases.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              {sch.cyclePhases.map((p, idx) => (
                                <span
                                  key={idx}
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                    p.tipeShift === 'PAGI'
                                      ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                                      : p.tipeShift === 'MALAM'
                                      ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'
                                      : p.tipeShift === 'OFF'
                                      ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  }`}
                                >
                                  {p.jumlahHari}h {p.tipeShift}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              sch.aktif !== false
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {sch.aktif !== false ? 'Aktif' : 'Non-Aktif'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
                          {(() => {
                            const usedByActive = employees.some(
                              (e) =>
                                e.aktif &&
                                (e.tipeJadwalId === sch.id || e.tipeJadwalId === sch.kode)
                            );
                            const isAktif = sch.aktif !== false;
                            return (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleScheduleActive(sch)}
                                  title={isAktif ? 'Nonaktifkan Jadwal' : 'Aktifkan Jadwal'}
                                  className={`p-1.5 rounded-lg border align-middle ${
                                    isAktif
                                      ? 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100'
                                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  }`}
                                >
                                  <Power className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditSchedule(sch)}
                                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 text-[11px] font-semibold align-middle"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={usedByActive}
                                  onClick={() => setDeleteScheduleTarget(sch)}
                                  title={
                                    usedByActive
                                      ? 'Jadwal masih digunakan oleh pegawai aktif'
                                      : 'Hapus Jadwal'
                                  }
                                  className={`p-1.5 rounded-lg border align-middle ${
                                    usedByActive
                                      ? 'border-slate-200 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                      : 'border-rose-200 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                  }`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* SECTION B: MASTER TIM / CREW PER SITE */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600" />
                <span>Master Tim / Crew ({teams.length})</span>
              </h3>

              <button
                onClick={() => {
                  setModalError(null);
                  setEditingTeam(null);
                  setIsCreatingTeam(true);
                  const defaultLocId = locations[0]?.id || '';
                  const validShiftSch =
                    schedules.find(
                      (s) =>
                        s.kategori !== 'STEADY_DAY' &&
                        (!s.lokasiId || s.lokasiId === 'ALL' || s.lokasiId === defaultLocId)
                    ) || schedules.find((s) => s.kategori !== 'STEADY_DAY') || schedules[0];
                  setTeamNama('Crew 1');
                  setTeamSite(defaultLocId);
                  setTeamJadwalId(validShiftSch?.id || validShiftSch?.kode || 'SHIFT_4_3');
                  setTeamOffsetRotasi(0);
                  setTeamTglAwal(RosterGenerator.formatDate(new Date()));
                }}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Tambah Tim Baru</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500 font-semibold">
                    <th className="py-2.5 px-3">Nama Tim</th>
                    <th className="py-2.5 px-3">Site / Lokasi</th>
                    <th className="py-2.5 px-3">Jadwal yang Digunakan</th>
                    <th className="py-2.5 px-3 text-center">Offset Rotasi</th>
                    <th className="py-2.5 px-3 text-center">Tanggal Awal</th>
                    <th className="py-2.5 px-3 text-center">Pegawai Terdaftar</th>
                    <th className="py-2.5 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {teams.map((tm) => {
                    const loc = locations.find((l) => l.id === tm.lokasiId)?.nama || tm.lokasiId;
                    const sch = schedules.find((s) => s.id === tm.jadwalId)?.nama || tm.jadwalId || 'Shift 4-3';
                    const memberCount = employees.filter((e) => e.teamId === tm.id).length;

                    return (
                      <tr key={tm.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                          {tm.nama}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{loc}</td>
                        <td className="py-2.5 px-3 font-medium text-indigo-600 dark:text-indigo-400">
                          {sch}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold">
                          +{tm.offsetRotasi} Hari
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-slate-600 dark:text-slate-400">
                          {tm.tanggalAwalRotasi}
                        </td>
                        <td className="py-2.5 px-3 text-center font-semibold text-slate-800 dark:text-slate-200">
                          {memberCount} Pegawai
                        </td>
                        <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
                          {(() => {
                            const activeMembers = employees.filter(
                              (e) => e.aktif && e.teamId === tm.id
                            ).length;
                            return (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setModalError(null);
                                    setEditingTeam(tm);
                                    setIsCreatingTeam(false);
                                    setTeamNama(tm.nama);
                                    setTeamSite(tm.lokasiId);
                                    const matchedSch = schedules.find(
                                      (s) =>
                                        s.id === tm.jadwalId ||
                                        s.kode === tm.jadwalId ||
                                        (s as any)._id === tm.jadwalId
                                    );
                                    const fallbackSch = schedules.find((s) => s.kategori !== 'STEADY_DAY');
                                    setTeamJadwalId(matchedSch?.id || tm.jadwalId || fallbackSch?.id || '');
                                    setTeamOffsetRotasi(tm.offsetRotasi);
                                    setTeamTglAwal(tm.tanggalAwalRotasi);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 text-[11px] font-semibold align-middle"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={activeMembers > 0}
                                  onClick={() => setDeleteTeamTarget(tm)}
                                  title={
                                    activeMembers > 0
                                      ? 'Tim masih memiliki pegawai aktif'
                                      : 'Hapus Tim'
                                  }
                                  className={`p-1.5 rounded-lg border align-middle ${
                                    activeMembers > 0
                                      ? 'border-slate-200 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                      : 'border-rose-200 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                  }`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* SECTION C: PRATINJAU ROSTER SEBULAN PER TIM (MONTHLY PREVIEW) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-sky-600" />
                <span>Pratinjau Roster Bulanan Tim</span>
              </h3>

              {/* Selector Tim, Bulan, dan Tahun */}
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <select
                  value={previewTeamId}
                  onChange={(e) => setPreviewTeamId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
                >
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nama}
                    </option>
                  ))}
                </select>

                <select
                  value={previewMonth}
                  onChange={(e) => setPreviewMonth(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
                >
                  {[
                    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
                    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
                  ].map((m, idx) => (
                    <option key={idx} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>

                <select
                  value={previewYear}
                  onChange={(e) => setPreviewYear(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
                >
                  {[2025, 2026, 2027].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Shift Color Legend */}
            {(() => {
              const pagiPh = selectedPreviewSchedule?.cyclePhases?.find((p) => p.tipeShift === 'PAGI');
              const malamPh = selectedPreviewSchedule?.cyclePhases?.find((p) => p.tipeShift === 'MALAM');
              const pagiLabel = pagiPh?.jamMulai && pagiPh?.jamSelesai
                ? `${pagiPh.jamMulai} - ${pagiPh.jamSelesai}`
                : `${selectedPreviewTeam?.jamMulaiPagi || '06:30'} - ${selectedPreviewTeam?.jamSelesaiPagi || '18:30'}`;
              const malamLabel = malamPh?.jamMulai && malamPh?.jamSelesai
                ? `${malamPh.jamMulai} - ${malamPh.jamSelesai}`
                : `${selectedPreviewTeam?.jamMulaiMalam || '18:30'} - ${selectedPreviewTeam?.jamSelesaiMalam || '06:30'}`;
              return (
                <div className="flex flex-wrap items-center gap-4 text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-sky-500 inline-block" />
                    <span className="text-slate-700 dark:text-slate-300 font-medium">Shift Pagi ({pagiLabel})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-indigo-600 inline-block" />
                    <span className="text-slate-700 dark:text-slate-300 font-medium">Shift Malam ({malamLabel})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-slate-300 dark:bg-slate-600 inline-block" />
                    <span className="text-slate-700 dark:text-slate-300 font-medium">Hari Libur / Off</span>
                  </div>
                </div>
              );
            })()}

            {/* Calendar Grid Days */}
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5 pt-2">
              {monthlyRosterDays.map((item) => {
                const isPagi = item.shift === 'PAGI';
                const isMalam = item.shift === 'MALAM';
                const isOff = item.shift === 'OFF';

                return (
                  <div
                    key={item.tanggal}
                    className={`p-3 rounded-xl border transition-all ${
                      isPagi
                        ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800'
                        : isMalam
                        ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800'
                        : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {item.dayNumber} {item.dayName}
                      </span>
                      {isPagi && <Sun className="w-3.5 h-3.5 text-sky-500" />}
                      {isMalam && <Moon className="w-3.5 h-3.5 text-indigo-500" />}
                      {isOff && <Coffee className="w-3.5 h-3.5 text-slate-400" />}
                    </div>

                    <div className="mt-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold inline-block ${
                          isPagi
                            ? 'bg-sky-200 dark:bg-sky-900 text-sky-800 dark:text-sky-200'
                            : isMalam
                            ? 'bg-indigo-200 dark:bg-indigo-900 text-indigo-800 dark:text-indigo-200'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {item.shift}
                      </span>
                    </div>

                    <div className="mt-1 text-[10px] text-slate-500 font-mono">
                      {item.jamMulai ? `${item.jamMulai} - ${item.jamSelesai}` : 'Libur'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 3: LOKASI KANTOR (PREVIOUS LOGIC PRESERVED)                       */}
      {/* ========================================================================= */}
      {subTab === 'lokasi' && (() => {
        const filteredLocs = locations.filter((loc) => {
          const matchSearch =
            !locSearch ||
            loc.nama.toLowerCase().includes(locSearch.toLowerCase()) ||
            loc.alamat.toLowerCase().includes(locSearch.toLowerCase()) ||
            (loc.klienDefault && loc.klienDefault.toLowerCase().includes(locSearch.toLowerCase()));
          const matchStatus =
            locFilterStatus === 'ALL'
              ? true
              : locFilterStatus === 'AKTIF'
              ? loc.aktif !== false
              : loc.aktif === false;
          return matchSearch && matchStatus;
        });

        return (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-purple-600" />
                <span>Lokasi Kerja &amp; Radius Geofence ({locations.length})</span>
              </h3>

              <button
                onClick={handleOpenCreateLocation}
                className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Tambah Lokasi / Site Baru</span>
              </button>
            </div>

            {/* Filter & Pencarian Lokasi */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari nama site, alamat, atau rekanan klien..."
                  value={locSearch}
                  onChange={(e) => setLocSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                />
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 text-[11px]">Filter Status:</span>
                <select
                  value={locFilterStatus}
                  onChange={(e) => setLocFilterStatus(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  <option value="ALL">Semua Lokasi ({locations.length})</option>
                  <option value="AKTIF">Hanya Aktif</option>
                  <option value="NONAKTIF">Hanya Non-Aktif</option>
                </select>
              </div>
            </div>

            {/* Grid Kartu Lokasi */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              {filteredLocs.map((loc) => {
                const activeEmployeesCount = employees.filter((e) => e.lokasiId === loc.id && e.aktif).length;
                const isAktif = loc.aktif !== false;

                return (
                  <div
                    key={loc.id}
                    className={`p-4 rounded-2xl border transition-all space-y-3 text-xs flex flex-col justify-between ${
                      isAktif
                        ? 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 hover:border-purple-300 dark:hover:border-purple-700'
                        : 'border-slate-200/60 dark:border-slate-800/50 bg-slate-100/40 dark:bg-slate-900/40 opacity-75'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-bold text-slate-900 dark:text-white block text-sm">
                            {loc.nama}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">ID: {loc.id}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                            {loc.timezone === 'Asia/Makassar' ? 'WITA' : 'WIB'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              isAktif
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {isAktif ? 'Aktif' : 'Non-Aktif'}
                          </span>
                        </div>
                      </div>

                      <p className="text-slate-600 dark:text-slate-400 text-[11px] line-clamp-2">
                        {loc.alamat || 'Alamat operasional belum diatur'}
                      </p>

                      {loc.klienDefault && (
                        <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
                          <Briefcase className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                          <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
                            {loc.klienDefault}
                          </span>
                        </div>
                      )}

                      <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700/60 font-mono text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1 text-slate-500">
                            <MapPin className="w-3 h-3 text-rose-500 shrink-0" /> Koordinat:
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {loc.lat}, {loc.lng}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Radius Geofence:</span>
                          <span className="font-bold text-purple-600 dark:text-purple-400">
                            {loc.radiusMeter} Meter
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-700">
                          <span className="flex items-center gap-1 text-slate-500 font-sans">
                            <Users className="w-3 h-3 text-sky-500 shrink-0" /> Pegawai Aktif:
                          </span>
                          <span className="font-bold text-sky-600 font-sans">
                            {activeEmployeesCount} Personil
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Tombol Aksi Lokasi */}
                    <div className="flex items-center justify-between gap-1.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenQrModal(loc)}
                          title="Tampilkan QR Code Presensi"
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                        >
                          <QrCode className="w-3.5 h-3.5 text-purple-600" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleLocationActive(loc)}
                          title={isAktif ? 'Nonaktifkan Lokasi' : 'Aktifkan Lokasi'}
                          className={`p-1.5 rounded-lg border text-xs font-semibold ${
                            isAktif
                              ? 'border-slate-200 dark:border-slate-700 text-slate-600 hover:bg-slate-100'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          <Power className={`w-3.5 h-3.5 ${isAktif ? 'text-slate-400' : 'text-emerald-600'}`} />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditLocation(loc)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-[11px] flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3 text-purple-600" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLocation(loc)}
                          title={
                            activeEmployeesCount > 0
                              ? `Hapus / Pindahkan ${activeEmployeesCount} Pegawai Aktif dari Lokasi`
                              : 'Hapus Lokasi'
                          }
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredLocs.length === 0 && (
              <div className="py-8 text-center text-slate-400 text-xs">
                Tidak ada titik lokasi yang sesuai dengan pencarian atau filter status.
              </div>
            )}
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* SUB-TAB 5: ROSTER 14 HARI & OVERRIDE SHIFT (TERKONEKSI MONGODB ATLAS)    */}
      {/* ========================================================================= */}
      {subTab === 'roster' && (() => {
        const dates14: string[] = [];
        const baseDate = new Date(`${rosterStartDate}T00:00:00`);
        for (let i = 0; i < 14; i++) {
          const d = new Date(baseDate);
          d.setDate(baseDate.getDate() + i);
          dates14.push(RosterGenerator.formatDate(d));
        }

        const filteredRosterEmps = activeEmployeesOnly.filter((emp) => {
          if (rosterLocFilter !== 'ALL' && emp.lokasiId !== rosterLocFilter) return false;
          if (rosterTeamFilter !== 'ALL' && (emp.teamId || '') !== rosterTeamFilter) return false;
          if (
            rosterSearch &&
            !emp.nama.toLowerCase().includes(rosterSearch.toLowerCase()) &&
            !emp.npp.toLowerCase().includes(rosterSearch.toLowerCase())
          ) {
            return false;
          }
          return true;
        });

        const paginatedRosterEmps = filteredRosterEmps.slice(
          (rosterPage - 1) * rosterPageSize,
          rosterPage * rosterPageSize
        );

        return (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-sky-600" />
                  <span>Matriks Roster 14 Hari &amp; Override Shift ({filteredRosterEmps.length} Pegawai)</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Klik sel tanggal mana saja untuk mengubah jadwal kerja pegawai pada hari tertentu (tersimpan ke MongoDB).
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleOpenOverrideModal()}
                disabled={activeEmployeesOnly.length === 0}
                className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Override Shift Pegawai</span>
              </button>
            </div>

            {/* Filter Bar Roster */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Tanggal Mulai (14 Hari)</label>
                <input
                  type="date"
                  value={rosterStartDate}
                  onChange={(e) => {
                    if (e.target.value) setRosterStartDate(e.target.value);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Filter Site / Lokasi</label>
                <select
                  value={rosterLocFilter}
                  onChange={(e) => {
                    setRosterLocFilter(e.target.value);
                    setRosterPage(1);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                >
                  <option value="ALL">Semua Site / Lokasi</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Filter Tim / Crew</label>
                <select
                  value={rosterTeamFilter}
                  onChange={(e) => {
                    setRosterTeamFilter(e.target.value);
                    setRosterPage(1);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                >
                  <option value="ALL">Semua Tim / Crew</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Cari Pegawai</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="NPP atau Nama..."
                    value={rosterSearch}
                    onChange={(e) => {
                      setRosterSearch(e.target.value);
                      setRosterPage(1);
                    }}
                    className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>
            </div>

            {/* Tabel Matriks Roster 14 Hari */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-slate-500 font-semibold">
                    <th className="py-2.5 px-3 sticky left-0 bg-slate-50 dark:bg-slate-800 z-10 min-w-[170px]">
                      Pegawai &amp; Tim
                    </th>
                    {dates14.map((dt) => {
                      const dObj = new Date(`${dt}T00:00:00`);
                      const dayShort = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][dObj.getDay()];
                      return (
                        <th key={dt} className="py-2 px-1.5 text-center min-w-[66px]">
                          <div className="font-bold text-slate-700 dark:text-slate-200">{dt.slice(8, 10)}/{dt.slice(5, 7)}</div>
                          <div className="text-[9px] font-normal text-slate-400">{dayShort}</div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedRosterEmps.length === 0 ? (
                    <tr>
                      <td colSpan={15} className="py-8 text-center text-slate-400">
                        Tidak ada pegawai aktif yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedRosterEmps.map((emp) => {
                      const tm = emp.teamId ? db.getTeamById(emp.teamId) : undefined;
                      return (
                        <tr key={emp.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                          <td className="py-2 px-3 sticky left-0 bg-white dark:bg-slate-900 z-10 border-r border-slate-100 dark:border-slate-800">
                            <div className="font-bold text-slate-900 dark:text-white truncate max-w-[160px]">
                              {emp.nama}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {emp.npp} · {tm?.nama || emp.tipeJadwalId}
                            </div>
                          </td>
                          {dates14.map((dt) => {
                            const overrideRec = db.getRoster(emp.id, dt);
                            const empSch = db.getScheduleById(tm?.jadwalId || emp.tipeJadwalId);
                            const dayRes = RosterGenerator.hitungShiftHarian(
                              dt,
                              emp.tipeJadwalId,
                              tm,
                              overrideRec,
                              empSch
                            );
                            const isOverride = overrideRec?.source === 'OVERRIDE';
                            const badgeCls =
                              dayRes.shift === 'PAGI'
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                                : dayRes.shift === 'MALAM'
                                ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                : dayRes.shift === 'NORMAL'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border-slate-200 dark:border-slate-700';

                            return (
                              <td key={dt} className="py-1.5 px-1 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenOverrideModal(
                                      emp,
                                      dt,
                                      dayRes.shift,
                                      dayRes.jamMulai,
                                      dayRes.jamSelesai
                                    )
                                  }
                                  title={`${emp.nama} (${dt}): ${dayRes.shift}${dayRes.jamMulai ? ` (${dayRes.jamMulai}-${dayRes.jamSelesai})` : ''}. Klik untuk override.`}
                                  className={`w-full py-1 px-1 rounded-lg border text-[10px] font-bold transition-all hover:scale-105 ${badgeCls} ${
                                    isOverride ? 'ring-2 ring-amber-400 dark:ring-amber-500' : ''
                                  }`}
                                >
                                  <div>{dayRes.shift === 'NORMAL' ? 'NRM' : dayRes.shift}</div>
                                  {isOverride && (
                                    <div className="text-[8px] font-extrabold text-amber-700 dark:text-amber-300">
                                      OVR
                                    </div>
                                  )}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              currentPage={rosterPage}
              totalItems={filteredRosterEmps.length}
              pageSize={rosterPageSize}
              onPageChange={setRosterPage}
              itemLabel="pegawai"
            />
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* SUB-TAB 6: KOREKSI ABSENSI MANUAL & INPUT SAKIT (MONGODB ATLAS)           */}
      {/* ========================================================================= */}
      {subTab === 'koreksi' && (() => {
        const filteredKoreksiEmps = activeEmployeesOnly.filter((emp) => {
          if (koreksiLocFilter !== 'ALL' && emp.lokasiId !== koreksiLocFilter) return false;
          if (
            koreksiSearch &&
            !emp.nama.toLowerCase().includes(koreksiSearch.toLowerCase()) &&
            !emp.npp.toLowerCase().includes(koreksiSearch.toLowerCase())
          ) {
            return false;
          }
          return true;
        });

        const paginatedKoreksiEmps = filteredKoreksiEmps.slice(
          (koreksiPage - 1) * koreksiPageSize,
          koreksiPage * koreksiPageSize
        );

        return (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileClock className="w-4 h-4 text-purple-600" />
                  <span>Koreksi Absensi Manual &amp; Input Sakit ({filteredKoreksiEmps.length} Pegawai)</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Penyesuaian jam masuk/pulang maupun pencatatan Sakit/Alpha tersimpan permanen ke MongoDB dan Audit Log.
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleOpenLeaveModal()}
                disabled={activeEmployeesOnly.length === 0}
                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Input Sakit / Ketidakhadiran</span>
              </button>
            </div>

            {/* Filter Bar Koreksi */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Tanggal Shift</label>
                <input
                  type="date"
                  value={koreksiDate}
                  onChange={(e) => {
                    if (e.target.value) setKoreksiDate(e.target.value);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Filter Site / Lokasi</label>
                <select
                  value={koreksiLocFilter}
                  onChange={(e) => {
                    setKoreksiLocFilter(e.target.value);
                    setKoreksiPage(1);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                >
                  <option value="ALL">Semua Site / Lokasi</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Cari Pegawai</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="NPP atau Nama..."
                    value={koreksiSearch}
                    onChange={(e) => {
                      setKoreksiSearch(e.target.value);
                      setKoreksiPage(1);
                    }}
                    className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>
            </div>

            {/* Tabel Data Presensi Harian & Koreksi */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500 font-semibold">
                    <th className="py-2.5 px-3">NPP &amp; Nama</th>
                    <th className="py-2.5 px-3">Lokasi &amp; Shift</th>
                    <th className="py-2.5 px-3 text-center">Jam Masuk</th>
                    <th className="py-2.5 px-3 text-center">Jam Pulang</th>
                    <th className="py-2.5 px-3 text-center">Status &amp; Metode</th>
                    <th className="py-2.5 px-3">Catatan / Alasan Koreksi</th>
                    <th className="py-2.5 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedKoreksiEmps.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Tidak ada pegawai aktif yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedKoreksiEmps.map((emp) => {
                      const loc = locations.find((l) => l.id === emp.lokasiId)?.nama || '-';
                      const tm = emp.teamId ? db.getTeamById(emp.teamId) : undefined;
                      const empSch = db.getScheduleById(tm?.jadwalId || emp.tipeJadwalId);
                      const ovr = db.getRoster(emp.id, koreksiDate);
                      const dayShift = RosterGenerator.hitungShiftHarian(
                        koreksiDate,
                        emp.tipeJadwalId,
                        tm,
                        ovr,
                        empSch
                      );
                      const att = db.getAttendanceByEmployeeAndDate(emp.id, koreksiDate);
                      const statusText = att?.status || (dayShift.isLibur ? 'OFF' : 'BELUM_ABSEN');

                      const statusBadge =
                        statusText === 'HADIR'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : statusText === 'TERLAMBAT'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          : statusText === 'SAKIT'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : statusText === 'PULANG_CEPAT'
                          ? 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
                          : statusText === 'OFF'
                          ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300';

                      return (
                        <tr key={emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">{emp.npp}</div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200">{emp.nama}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-slate-700 dark:text-slate-300">{loc}</div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {dayShift.shift} {dayShift.jamMulai ? `(${dayShift.jamMulai}-${dayShift.jamSelesai})` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-semibold">
                            {att?.clockInAt
                              ? new Date(att.clockInAt).toLocaleTimeString('id-ID', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-semibold">
                            {att?.clockOutAt
                              ? new Date(att.clockOutAt).toLocaleTimeString('id-ID', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge}`}>
                              {statusText}
                            </span>
                            {att?.metode && (
                              <div className="text-[9px] text-slate-400 mt-0.5 font-mono">
                                {att.metode}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-400 max-w-xs">
                            {att?.alasanKoreksi || att?.catatan || '-'}
                            {att?.dikoreksiOleh && (
                              <div className="text-[10px] text-purple-600 dark:text-purple-400 font-medium">
                                Oleh: {att.dikoreksiOleh}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenKoreksiModal(
                                  emp,
                                  att,
                                  `${dayShift.shift}${dayShift.jamMulai ? ` (${dayShift.jamMulai}-${dayShift.jamSelesai})` : ''}`,
                                  dayShift.jamMulai,
                                  dayShift.jamSelesai
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-semibold"
                            >
                              <Edit3 className="w-3 h-3 inline mr-1" />
                              Koreksi
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenLeaveModal(emp)}
                              className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 hover:bg-amber-100 text-[11px] font-semibold"
                            >
                              Sakit/Alpha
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
              currentPage={koreksiPage}
              totalItems={filteredKoreksiEmps.length}
              pageSize={koreksiPageSize}
              onPageChange={setKoreksiPage}
              itemLabel="pegawai"
            />
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* SUB-TAB 6b (HC & IT): HARI LIBUR NASIONAL & TANGGAL MERAH                 */}
      {/* ========================================================================= */}
      {subTab === 'hari_libur' && (() => {
        const sortedHolidays = [...holidays].sort((a, b) => a.tanggal.localeCompare(b.tanggal));
        const availableYears = Array.from(
          new Set(sortedHolidays.map((h) => h.tanggal.slice(0, 4)).filter(Boolean))
        ).sort();
        const filteredHolidays = sortedHolidays.filter((h) => {
          const matchYear = holidayYearFilter === 'ALL' || h.tanggal.startsWith(holidayYearFilter);
          const matchLoc =
            holidayLocFilter === 'ALL' ||
            (holidayLocFilter === 'NASIONAL' ? !h.lokasiId : h.lokasiId === holidayLocFilter);
          const q = holidaySearch.trim().toLowerCase();
          const matchSearch =
            !q || h.keterangan.toLowerCase().includes(q) || h.tanggal.toLowerCase().includes(q);
          return matchYear && matchLoc && matchSearch;
        });

        const formatIndoDate = (ymd: string) => {
          const dt = new Date(`${ymd}T00:00:00`);
          if (Number.isNaN(dt.getTime())) return ymd;
          return dt.toLocaleDateString('id-ID', {
            weekday: 'long',
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          });
        };

        return (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-rose-600" />
                  <span>Master Hari Libur Nasional &amp; Tanggal Merah ({holidays.length})</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Dikelola oleh HC &amp; IT. Setiap tanggal merah yang terdaftar otomatis mengaktifkan status <strong>LIBUR</strong> di monitoring/rekap serta tarif lembur hari libur <strong>2x / 3x / 4x (PP 36/2021)</strong> bagi pegawai yang bekerja.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenAddHoliday}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Tanggal Merah</span>
                </button>
              </div>
            </div>

            {/* Filter Bar Hari Libur */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Filter Tahun</label>
                <select
                  value={holidayYearFilter}
                  onChange={(e) => setHolidayYearFilter(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                >
                  <option value="ALL">Semua Tahun ({holidays.length})</option>
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      Tahun {yr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Cakupan Lokasi</label>
                <select
                  value={holidayLocFilter}
                  onChange={(e) => setHolidayLocFilter(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                >
                  <option value="ALL">Semua Cakupan</option>
                  <option value="NASIONAL">Nasional (Semua Site)</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      Khusus {l.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-500 font-semibold block mb-1">Cari Hari Libur</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Nama hari libur atau YYYY-MM-DD..."
                    value={holidaySearch}
                    onChange={(e) => setHolidaySearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>
            </div>

            {/* Tabel Hari Libur */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 text-slate-500 font-semibold">
                    <th className="py-2.5 px-3">Tanggal</th>
                    <th className="py-2.5 px-3">Hari &amp; Kalender</th>
                    <th className="py-2.5 px-3">Keterangan Hari Libur</th>
                    <th className="py-2.5 px-3">Cakupan Berlaku</th>
                    <th className="py-2.5 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredHolidays.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-400">
                        <div className="flex flex-col items-center gap-2">
                          <CalendarDays className="w-7 h-7 text-slate-300 dark:text-slate-600" />
                          <p className="font-medium text-slate-500 dark:text-slate-400">
                            Belum ada tanggal merah terdaftar{holidaySearch || holidayYearFilter !== 'ALL' || holidayLocFilter !== 'ALL' ? ' yang cocok dengan filter' : ''}.
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Klik <strong>Tambah Tanggal Merah</strong> untuk menambahkan hari libur resmi sesuai ketetapan perusahaan/SKB.
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredHolidays.map((hol) => {
                      const locName = hol.lokasiId
                        ? locations.find((l) => l.id === hol.lokasiId)?.nama || hol.lokasiId
                        : null;
                      return (
                        <tr
                          key={hol.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-3 font-mono font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                            {hol.tanggal}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {formatIndoDate(hol.tanggal)}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                            {hol.keterangan}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {locName ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-semibold">
                                <MapPin className="w-3 h-3" />
                                <span>{locName}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold">
                                Nasional (Semua Site)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenEditHoliday(hol)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1"
                              >
                                <Edit3 className="w-3 h-3 text-purple-600" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteHolidayTarget(hol)}
                                className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60 text-[11px] font-semibold inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Hapus</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* SUB-TAB 7 (KHUSUS HC): REKAP BULANAN, ARSIP ZIP + FOTO & BERSIHKAN FOTO  */}
      {/* ========================================================================= */}
      {isHc && subTab === 'arsip_bulanan' && (() => {
        const storage = archiveSummary?.storage;
        const allocatedBytes = storage?.totalAllocatedBytes || 0;
        const limitBytes = storage?.freeTierLimitBytes || 512 * 1024 * 1024;
        const usagePct = Math.min(100, Math.round((allocatedBytes / limitBytes) * 1000) / 10);
        const monthsList = archiveSummary?.months || [];
        const selectedRow: HcArchiveMonthRow = monthsList.find((m) => m.month === archiveMonth) || {
          month: archiveMonth,
          totalAttendances: 0,
          photoCount: 0,
          photoBytes: 0,
          totalSpls: 0,
          approvedSpls: 0,
          approvedHours: 0,
          approvedNominal: 0,
        };

        return (
          <div className="space-y-5">
            {/* Panel Kapasitas Database & Siklus Arsip Tahunan */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Database className="w-4 h-4 text-emerald-600" />
                    <span>Pemeliharaan Kapasitas Database & Arsip Resmi HC</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Tarik rekap lengkap HC (jam lembur, nominal uang lembur Rp & kehadiran), unduh paket arsip foto (.ZIP), lalu bersihkan file foto selfie bulan lalu agar database tetap ringan bertahun-tahun tanpa kehilangan riwayat angka.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isLoadingArchive}
                  onClick={loadArchiveSummary}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${isLoadingArchive ? 'animate-spin' : ''}`} />
                  <span>{isLoadingArchive ? 'Memeriksa...' : 'Cek Kapasitas Terbaru'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <HardDrive className="w-3.5 h-3.5 text-sky-600" />
                      <span>Kapasitas Database Terpakai</span>
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {formatBytesLabel(allocatedBytes)} / 512 MB ({usagePct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        usagePct >= 80
                          ? 'bg-rose-500'
                          : usagePct >= 50
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.max(2, usagePct)}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Data BSON: {formatBytesLabel(storage?.dataSizeBytes || 0)} · Index: {formatBytesLabel(storage?.indexSizeBytes || 0)}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 flex flex-col justify-between">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Total Foto Selfie Tersimpan di Database
                  </span>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-lg font-extrabold text-slate-900 dark:text-white">
                      {(storage?.totalPhotosStored || 0).toLocaleString('id-ID')} Foto
                    </span>
                    <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                      ~{formatBytesLabel(storage?.totalPhotoBytesStored || 0)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Foto selfie mendominasi &gt;95% ukuran penyimpanan.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex flex-col justify-between">
                  <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Jaminan Keamanan Data Tahunan</span>
                  </span>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300/90 mt-1 leading-relaxed">
                    Tombol bersihkan foto <strong>hanya menghapus lampiran gambar selfie</strong>. Tanggal, jam masuk/pulang, status hadir, jam lembur & nominal Rp tetap tersimpan permanen untuk rekap akhir tahun.
                  </p>
                </div>
              </div>
            </div>

            {/* Panel Tarik Rekap & Aksi Periode Terpilih */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-xl">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      Pilih Periode Bulan Rekap & Arsip
                    </label>
                    <input
                      type="month"
                      value={archiveMonth}
                      onChange={(e) => setArchiveMonth(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      Cakupan Lokasi Kerja
                    </label>
                    <select
                      value={archiveLokasiId}
                      onChange={(e) => setArchiveLokasiId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                    >
                      <option value="ALL">Semua Lokasi Kantor ({locations.length})</option>
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.nama}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isExportingHcExcel}
                    onClick={() => handleExportHcExcel(archiveMonth)}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-all disabled:opacity-60"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>
                      {isExportingHcExcel
                        ? 'Menyiapkan Excel...'
                        : 'Tarik Rekap Excel HC (Jam & Nominal)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isExportingHcZip}
                    onClick={() => handleExportHcZip(archiveMonth)}
                    className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-all disabled:opacity-60"
                  >
                    <Archive className="w-4 h-4" />
                    <span>
                      {isExportingHcZip
                        ? 'Mengemas ZIP + Foto...'
                        : 'Unduh Paket Arsip (.ZIP + Foto)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedRow.photoCount === 0 || isPurgingPhotos}
                    onClick={() => setPurgeConfirmMonth(archiveMonth)}
                    className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    title={
                      selectedRow.photoCount === 0
                        ? 'Tidak ada foto tersimpan di periode ini'
                        : 'Bersihkan foto selfie periode ini setelah paket arsip diunduh'
                    }
                  >
                    <ImageOff className="w-4 h-4" />
                    <span>Bersihkan Foto Bulan Ini</span>
                  </button>
                </div>
              </div>

              {/* Ringkasan Angka Bulan Terpilih */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Total Presensi ({archiveMonth})
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {selectedRow.totalAttendances.toLocaleString('id-ID')} Data
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Jam Lembur Disetujui
                  </div>
                  <div className="text-lg font-extrabold text-sky-700 dark:text-sky-400 mt-0.5">
                    {selectedRow.approvedHours.toLocaleString('id-ID')} Jam
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {selectedRow.approvedSpls} dari {selectedRow.totalSpls} SPL
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/30">
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Nominal Uang Lembur (Khusus HC)
                  </div>
                  <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {formatRupiahId(selectedRow.approvedNominal)}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Foto Selfie Tersimpan
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {selectedRow.photoCount.toLocaleString('id-ID')} File
                  </div>
                  <div className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                    {selectedRow.photoCount > 0
                      ? `Ukuran ~${formatBytesLabel(selectedRow.photoBytes)}`
                      : 'Sudah Dibersihkan (Ringan)'}
                  </div>
                </div>
              </div>
            </div>

            {/* Tabel Riwayat Arsip Multi-Bulan / Multi-Tahun */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Riwayat Data Per Bulan & Status Pembersihan Foto
                </h4>
                <span className="text-[11px] text-slate-500">
                  {monthsList.length} Periode Tercatat
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                      <th className="py-2.5 pr-3">Periode</th>
                      <th className="py-2.5 px-3 text-center">Presensi</th>
                      <th className="py-2.5 px-3 text-center">SPL Disetujui</th>
                      <th className="py-2.5 px-3 text-center">Jam Lembur</th>
                      <th className="py-2.5 px-3 text-right">Nominal Lembur (Rp)</th>
                      <th className="py-2.5 px-3 text-center">Foto Selfie</th>
                      <th className="py-2.5 px-3 text-center">Status Penyimpanan</th>
                      <th className="py-2.5 pl-3 text-right">Aksi Cepat HC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {monthsList.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-400">
                          {isLoadingArchive
                            ? 'Memuat ringkasan arsip bulanan...'
                            : 'Belum ada catatan presensi atau lembur pada lokasi yang dipilih.'}
                        </td>
                      </tr>
                    ) : (
                      monthsList.map((row) => (
                        <tr
                          key={row.month}
                          className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors ${
                            row.month === archiveMonth ? 'bg-emerald-50/40 dark:bg-emerald-950/20' : ''
                          }`}
                        >
                          <td className="py-3 pr-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {row.month}
                          </td>
                          <td className="py-3 px-3 text-center font-semibold text-slate-700 dark:text-slate-300">
                            {row.totalAttendances}
                          </td>
                          <td className="py-3 px-3 text-center text-slate-600 dark:text-slate-300">
                            {row.approvedSpls} / {row.totalSpls}
                          </td>
                          <td className="py-3 px-3 text-center font-bold text-sky-700 dark:text-sky-400">
                            {row.approvedHours} Jam
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            {formatRupiahId(row.approvedNominal)}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            {row.photoCount > 0 ? (
                              <span className="font-semibold text-amber-700 dark:text-amber-400">
                                {row.photoCount} file ({formatBytesLabel(row.photoBytes)})
                              </span>
                            ) : (
                              <span className="text-slate-400">0 file</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            {row.photoCount > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                Foto Tersimpan
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                Foto Bersih · Ringan
                              </span>
                            )}
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setArchiveMonth(row.month);
                                  handleExportHcExcel(row.month);
                                }}
                                disabled={isExportingHcExcel}
                                className="px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 font-bold text-[11px]"
                                title="Tarik Rekap Excel HC bulan ini"
                              >
                                Excel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setArchiveMonth(row.month);
                                  handleExportHcZip(row.month);
                                }}
                                disabled={isExportingHcZip}
                                className="px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 font-bold text-[11px]"
                                title="Unduh Paket Arsip ZIP + Foto bulan ini"
                              >
                                ZIP + Foto
                              </button>
                              {row.photoCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setArchiveMonth(row.month);
                                    setPurgeConfirmMonth(row.month);
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 font-bold text-[11px]"
                                  title="Bersihkan foto selfie bulan ini"
                                >
                                  Bersihkan Foto
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODAL 1: EDIT PEGAWAI & GAJI MELEKAT                                      */}
      {/* ========================================================================= */}
      {editingEmployee && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {isHc ? 'Edit Data Pegawai & Komponen Gaji:' : 'Edit Data Pegawai:'} {editingEmployee.nama}
                </h3>
                <span className="font-mono text-xs text-purple-600">{editingEmployee.npp}</span>
              </div>
              <button
                onClick={() => setEditingEmployee(null)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEditEmployee} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold block mb-1">NPP</label>
                  <input
                    type="text"
                    required
                    value={editingEmployee.npp}
                    onChange={(e) => setEditingEmployee({ ...editingEmployee, npp: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold"
                  />
                  {!db.validateNppUnique(editingEmployee.npp, editingEmployee.id) && (
                    <span className="text-[10px] text-rose-500 font-medium block mt-0.5">
                      ⚠️ NPP ini sudah dipakai pegawai lain!
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold block mb-1">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={editingEmployee.nama}
                    onChange={(e) => setEditingEmployee({ ...editingEmployee, nama: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                  />
                </div>

                <div>
                  <label className="font-semibold block mb-1">Email Resmi</label>
                  <input
                    type="email"
                    required
                    value={editingEmployee.email}
                    onChange={(e) => setEditingEmployee({ ...editingEmployee, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Kategori Pegawai</label>
                  <select
                    value={editingEmployee.kategori}
                    onChange={(e) =>
                      setEditingEmployee({
                        ...editingEmployee,
                        kategori: e.target.value as EmployeeCategory,
                        berhakLembur: true,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="PT">PT (Pegawai Tetap)</option>
                    <option value="PTT_REGULER">PTT Reguler</option>
                    <option value="PTT_PROJECT">PTT Project</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold block mb-1">Site / Lokasi Kerja</label>
                  <select
                    value={editingEmployee.lokasiId}
                    onChange={(e) => {
                      const nextLocId = e.target.value;
                      const prevLoc = locations.find((l) => l.id === editingEmployee.lokasiId);
                      const nextLoc = locations.find((l) => l.id === nextLocId);
                      const currentTeam = editingEmployee.teamId
                        ? teams.find((t) => t.id === editingEmployee.teamId)
                        : undefined;
                      const keepTeam = currentTeam && currentTeam.lokasiId === nextLocId;
                      const nextTeamId = keepTeam ? editingEmployee.teamId : undefined;
                      const shouldAutoKlien =
                        !editingEmployee.klien ||
                        (prevLoc?.klienDefault && editingEmployee.klien === prevLoc.klienDefault);
                      const nextKlien = shouldAutoKlien
                        ? nextLoc?.klienDefault || ''
                        : editingEmployee.klien;

                      let nextJadwal = editingEmployee.tipeJadwalId;
                      if (!nextTeamId) {
                        const currSch = schedules.find(
                          (s) => s.id === nextJadwal || s.kode === nextJadwal
                        );
                        if (currSch?.lokasiId && currSch.lokasiId !== 'ALL' && currSch.lokasiId !== nextLocId) {
                          const fallbackSch = schedules.find(
                            (s) => !s.lokasiId || s.lokasiId === 'ALL' || s.lokasiId === nextLocId
                          );
                          if (fallbackSch) nextJadwal = fallbackSch.id;
                        }
                      }

                      setEditingEmployee({
                        ...editingEmployee,
                        lokasiId: nextLocId,
                        klien: nextKlien,
                        teamId: nextTeamId,
                        tipeJadwalId: nextJadwal,
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.nama}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-semibold block mb-1">Klien / Perusahaan</label>
                  <input
                    type="text"
                    value={editingEmployee.klien || ''}
                    onChange={(e) => setEditingEmployee({ ...editingEmployee, klien: e.target.value })}
                    placeholder="Otomatis dari default lokasi atau isi manual"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="font-semibold block mb-1">Golongan</label>
                  <input
                    type="text"
                    value={editingEmployee.golongan}
                    onChange={(e) => setEditingEmployee({ ...editingEmployee, golongan: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              {(() => {
                const siteTeams = teams.filter((t) => t.lokasiId === editingEmployee.lokasiId);
                const selectedTeamObj = editingEmployee.teamId
                  ? teams.find((t) => t.id === editingEmployee.teamId)
                  : undefined;
                const isTeamSiteMismatch = Boolean(
                  selectedTeamObj && selectedTeamObj.lokasiId !== editingEmployee.lokasiId
                );
                const validSchedulesForSite = schedules.filter(
                  (s) =>
                    !s.lokasiId ||
                    s.lokasiId === 'ALL' ||
                    s.lokasiId === editingEmployee.lokasiId ||
                    s.id === editingEmployee.tipeJadwalId ||
                    s.kode === editingEmployee.tipeJadwalId
                );
                const teamLockedSchedule = selectedTeamObj?.jadwalId
                  ? schedules.find(
                      (s) => s.id === selectedTeamObj.jadwalId || s.kode === selectedTeamObj.jadwalId
                    )
                  : undefined;

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="font-semibold block mb-1">Tim / Crew (Sesuai Site)</label>
                      <select
                        value={editingEmployee.teamId || ''}
                        onChange={(e) => {
                          const nextTeamId = e.target.value || undefined;
                          const chosenTeam = nextTeamId ? teams.find((t) => t.id === nextTeamId) : undefined;
                          const steadyFallback =
                            schedules.find((s) => s.kategori === 'STEADY_DAY')?.id || 'STEADY_DAY';
                          setEditingEmployee({
                            ...editingEmployee,
                            teamId: nextTeamId,
                            tipeJadwalId: chosenTeam?.jadwalId || (nextTeamId ? editingEmployee.tipeJadwalId : steadyFallback),
                          });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                      >
                        <option value="">-- Tanpa Tim (Non-Shift / Individual) --</option>
                        {siteTeams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.nama}
                          </option>
                        ))}
                        {isTeamSiteMismatch && selectedTeamObj && (
                          <option value={selectedTeamObj.id}>
                            {selectedTeamObj.nama} (Beda Site!)
                          </option>
                        )}
                      </select>
                      {isTeamSiteMismatch && (
                        <span className="text-[10px] text-amber-600 mt-0.5 block font-semibold">
                          Tim saat ini berada di site lain. Pilih tim di site yang sama atau lepas tim.
                        </span>
                      )}
                    </div>

                    <div>
                      <label className="font-semibold flex items-center justify-between mb-1">
                        <span>Jadwal Kerja</span>
                        {selectedTeamObj && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-semibold">
                            Mengikuti Tim
                          </span>
                        )}
                      </label>
                      <select
                        disabled={Boolean(selectedTeamObj && selectedTeamObj.jadwalId)}
                        value={selectedTeamObj?.jadwalId || editingEmployee.tipeJadwalId}
                        onChange={(e) => setEditingEmployee({ ...editingEmployee, tipeJadwalId: e.target.value })}
                        className={`w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-medium ${
                          selectedTeamObj && selectedTeamObj.jadwalId
                            ? 'bg-slate-100 dark:bg-slate-800/60 text-indigo-700 dark:text-indigo-300 cursor-not-allowed'
                            : 'bg-white dark:bg-slate-800 text-purple-600'
                        }`}
                      >
                        {validSchedulesForSite.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.nama}
                          </option>
                        ))}
                      </select>
                      {selectedTeamObj && (
                        <span className="text-[10px] text-slate-400 mt-0.5 block">
                          Otomatis mengikuti {teamLockedSchedule?.nama || selectedTeamObj.jadwalId}.
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Setting Peran / Jabatan Sistem (Khusus HC) */}
              {isHc ? (
                <div className="p-3.5 bg-sky-50/50 dark:bg-sky-950/20 rounded-2xl border border-sky-200 dark:border-sky-800/60 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sky-900 dark:text-sky-200">
                      Setting Peran & Kewenangan Approval (Jabatan Sistem):
                    </span>
                    <span className="text-[10px] text-slate-500">Bisa pilih lebih dari satu</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {systemRoleOptions.map((opt) => {
                      const checked = editingEmployee.roles.includes(opt.role);
                      return (
                        <label
                          key={opt.role}
                          className={`flex items-start gap-2 p-2 rounded-xl border cursor-pointer transition-colors ${
                            checked
                              ? 'bg-white dark:bg-slate-800 border-sky-400 dark:border-sky-600 shadow-xs'
                              : 'bg-white/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const nextRoles = e.target.checked
                                ? Array.from(new Set([...editingEmployee.roles, opt.role]))
                                : editingEmployee.roles.filter((r) => r !== opt.role);
                              setEditingEmployee({
                                ...editingEmployee,
                                roles: nextRoles.length > 0 ? nextRoles : ['PEGAWAI'],
                              });
                            }}
                            className="mt-0.5 accent-sky-600 rounded"
                          />
                          <div className="leading-tight">
                            <span className="font-semibold text-slate-900 dark:text-white block text-[11px]">
                              {opt.label}
                            </span>
                            <span className="text-[10px] text-slate-500">{opt.desc}</span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      Setting Peran & Kewenangan Approval (Jabatan Sistem):
                    </span>
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                      Hanya HC yang berhak mengubah peran sistem
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {editingEmployee.roles.map((r) => {
                      const opt = systemRoleOptions.find((o) => o.role === r);
                      return (
                        <span
                          key={r}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {opt?.label || r}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Atasan Berjenjang (4 Tingkat) */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
                <span className="font-bold text-slate-800 dark:text-slate-200 block">
                  Atasan Approval Berjenjang (Koordinator → Kabid → Kabid Dukbis → Kacab):
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">1. Koordinator (L1)</label>
                    <select
                      value={editingEmployee.koordinatorId || ''}
                      onChange={(e) => setEditingEmployee({ ...editingEmployee, koordinatorId: e.target.value || undefined })}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {potentialKoordinator
                        .filter((k) => k.id !== editingEmployee.id)
                        .map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.nama}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">2. Kabid / Kepala UP (L2)</label>
                    <select
                      value={editingEmployee.kabidId || ''}
                      onChange={(e) => setEditingEmployee({ ...editingEmployee, kabidId: e.target.value || undefined })}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {potentialKabid
                        .filter((k) => k.id !== editingEmployee.id)
                        .map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.nama}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">3. Kabid Dukbis (L3)</label>
                    <select
                      value={editingEmployee.kabidDukbisId || ''}
                      onChange={(e) => setEditingEmployee({ ...editingEmployee, kabidDukbisId: e.target.value || undefined })}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {potentialKabidDukbis
                        .filter((k) => k.id !== editingEmployee.id)
                        .map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.nama}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">4. Kacab (L4 Final)</label>
                    <select
                      value={editingEmployee.kacabId || ''}
                      onChange={(e) => setEditingEmployee({ ...editingEmployee, kacabId: e.target.value || undefined })}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {potentialKacab
                        .filter((k) => k.id !== editingEmployee.id)
                        .map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.nama}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Data Gaji Melekat (Khusus HC) */}
              {isHc && (
                <div className="p-3.5 bg-purple-50/50 dark:bg-purple-950/30 rounded-2xl border border-purple-200 dark:border-purple-800/60 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-purple-900 dark:text-purple-300 flex items-center gap-1.5">
                      <DollarSign className="w-4 h-4 text-purple-600" />
                      <span>Komponen Gaji Tetap</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowEditSalary((prev) => !prev)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 border transition-colors ${
                        showEditSalary
                          ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70'
                          : 'bg-white hover:bg-purple-100/60 text-purple-700 border-purple-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-purple-300 dark:border-purple-800/60'
                      }`}
                    >
                      {showEditSalary ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Sembunyikan Gaji</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          <span>Tampilkan / Edit Gaji</span>
                        </>
                      )}
                    </button>
                  </div>

                  {showEditSalary ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Upah Pokok (Rp)</label>
                        <input
                          type="number"
                          step="1"
                          required
                          value={editUpahPokok}
                          onChange={(e) => setEditUpahPokok(Number(e.target.value))}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Tunjangan Tetap (Rp)</label>
                        <input
                          type="number"
                          step="1"
                          required
                          value={editTunjanganTetap}
                          onChange={(e) => setEditTunjanganTetap(Number(e.target.value))}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Berlaku Mulai</label>
                        <input
                          type="date"
                          value={editSalaryEffectiveDate}
                          onChange={(e) => setEditSalaryEffectiveDate(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="px-3 py-2 rounded-xl border border-purple-200/70 dark:border-purple-800/50 bg-white/70 dark:bg-slate-900/50 flex items-center justify-between">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">Upah Pokok</span>
                        <span className="font-mono font-bold text-slate-400 dark:text-slate-500 tracking-widest select-none">
                          Rp ••••••••
                        </span>
                      </div>
                      <div className="px-3 py-2 rounded-xl border border-purple-200/70 dark:border-purple-800/50 bg-white/70 dark:bg-slate-900/50 flex items-center justify-between">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">Tunjangan Tetap</span>
                        <span className="font-mono font-bold text-slate-400 dark:text-slate-500 tracking-widest select-none">
                          Rp ••••••••
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Hak Lembur Checkbox */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Berhak Kompensasi Lembur
                </span>
                <input
                  type="checkbox"
                  checked={editingEmployee.berhakLembur}
                  onChange={(e) => setEditingEmployee({ ...editingEmployee, berhakLembur: e.target.checked })}
                  className="w-5 h-5 accent-purple-600 rounded cursor-pointer shrink-0"
                />
              </div>

              {/* Reset Keamanan Akun */}
              <div className="p-3 bg-amber-50/70 dark:bg-amber-950/30 rounded-xl border border-amber-200 dark:border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                  <span>
                    {editingEmployee.mustChangePassword
                      ? 'Status: Kata sandi bawaan'
                      : 'Kata sandi akun'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const emp = editingEmployee;
                    setEditingEmployee(null);
                    setResetPasswordTarget(emp);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] flex items-center gap-1.5 shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Reset Password ke Default</span>
                </button>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingEmployee(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold shadow-sm"
                >
                  Simpan Perubahan Pegawai
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: RIWAYAT GAJI PEGAWAI                                             */}
      {/* ========================================================================= */}
      {isHc && salaryHistoryEmp && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Riwayat Komponen Gaji: {salaryHistoryEmp.nama}
                </h3>
                <span className="font-mono text-xs text-purple-600">{salaryHistoryEmp.npp}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowHistorySalary((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 border transition-colors ${
                    showHistorySalary
                      ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700'
                  }`}
                >
                  {showHistorySalary ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Sembunyikan</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      <span>Tampilkan</span>
                    </>
                  )}
                </button>
                <button
                  onClick={() => setSalaryHistoryEmp(null)}
                  className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
                >
                  ×
                </button>
              </div>
            </div>

            <div className="overflow-x-auto text-xs">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-500 font-semibold">
                    <th className="py-2.5 px-3">Berlaku Mulai</th>
                    <th className="py-2.5 px-3 text-right">Upah Pokok</th>
                    <th className="py-2.5 px-3 text-right">Tunjangan Tetap</th>
                    <th className="py-2.5 px-3 text-right">Total Gaji Tetap</th>
                    <th className="py-2.5 px-3 text-center">Diubah Oleh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {db.getSalaryHistory(salaryHistoryEmp.id).map((sal, idx) => (
                    <tr key={sal.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3 font-mono font-medium">
                        {sal.berlakuMulai}
                        {idx === 0 && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800">
                            Aktif
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold">
                        {showHistorySalary ? (
                          `Rp ${sal.upahPokok.toLocaleString('id-ID')}`
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500 tracking-widest select-none">
                            Rp ••••••••
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold">
                        {showHistorySalary ? (
                          `Rp ${sal.tunjanganTetap.toLocaleString('id-ID')}`
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500 tracking-widest select-none">
                            Rp ••••••••
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600">
                        {showHistorySalary ? (
                          `Rp ${(sal.upahPokok + sal.tunjanganTetap).toLocaleString('id-ID')}`
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500 tracking-widest select-none">
                            Rp ••••••••
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-[10px] text-slate-400">
                        {sal.diubahOleh}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={() => setSalaryHistoryEmp(null)}
                className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: TAMBAH PEGAWAI BARU                                              */}
      {/* ========================================================================= */}
      {isCreatingEmployee && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Tambah Pegawai Baru
              </h3>
              <button
                onClick={() => setIsCreatingEmployee(false)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleCreateEmployee} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold block mb-1">NPP (Nomor Pokok Pegawai)</label>
                  <input
                    type="text"
                    required
                    value={newEmpNpp}
                    onChange={(e) => setNewEmpNpp(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold"
                  />
                  {!db.validateNppUnique(newEmpNpp.trim()) && (
                    <span className="text-[10px] text-rose-500 font-medium block mt-0.5">
                      ⚠️ NPP ini sudah dipakai pegawai lain!
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold block mb-1">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={newEmpNama}
                    onChange={(e) => setNewEmpNama(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="font-semibold block mb-1">Email Resmi</label>
                  <input
                    type="email"
                    value={newEmpEmail}
                    onChange={(e) => setNewEmpEmail(e.target.value)}
                    placeholder="email@perusahaan.co.id"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Kategori Pegawai</label>
                  <select
                    value={newEmpKategori}
                    onChange={(e) => {
                      const kat = e.target.value as EmployeeCategory;
                      setNewEmpKategori(kat);
                      setNewEmpBerhakLembur(true);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="PT">PT (Pegawai Tetap)</option>
                    <option value="PTT_REGULER">PTT Reguler</option>
                    <option value="PTT_PROJECT">PTT Project</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold block mb-1">Site / Lokasi Kerja</label>
                  <select
                    value={newEmpLokasiId}
                    onChange={(e) => {
                      const nextLocId = e.target.value;
                      const prevLoc = locations.find((l) => l.id === newEmpLokasiId);
                      const nextLoc = locations.find((l) => l.id === nextLocId);
                      setNewEmpLokasiId(nextLocId);
                      if (!newEmpKlien || (prevLoc?.klienDefault && newEmpKlien === prevLoc.klienDefault)) {
                        setNewEmpKlien(nextLoc?.klienDefault || '');
                      }
                      const currTeam = newEmpTeamId ? teams.find((t) => t.id === newEmpTeamId) : undefined;
                      if (currTeam && currTeam.lokasiId !== nextLocId) {
                        setNewEmpTeamId('');
                      }
                      const currSch = schedules.find((s) => s.id === newEmpTipeJadwal || s.kode === newEmpTipeJadwal);
                      if (currSch?.lokasiId && currSch.lokasiId !== 'ALL' && currSch.lokasiId !== nextLocId) {
                        const fallbackSch = schedules.find(
                          (s) => !s.lokasiId || s.lokasiId === 'ALL' || s.lokasiId === nextLocId
                        );
                        if (fallbackSch) setNewEmpTipeJadwal(fallbackSch.id);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.nama}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-semibold block mb-1">Klien / Perusahaan</label>
                  <input
                    type="text"
                    value={newEmpKlien}
                    onChange={(e) => setNewEmpKlien(e.target.value)}
                    placeholder="Otomatis dari default lokasi atau isi manual"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="font-semibold block mb-1">Jabatan & Golongan</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={newEmpJabatan}
                      onChange={(e) => setNewEmpJabatan(e.target.value)}
                      placeholder="Jabatan"
                      className="w-2/3 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <input
                      type="text"
                      required
                      value={newEmpGolongan}
                      onChange={(e) => setNewEmpGolongan(e.target.value)}
                      placeholder="Gol"
                      className="w-1/3 px-2 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-mono"
                    />
                  </div>
                </div>
              </div>

              {(() => {
                const siteTeams = teams.filter((t) => t.lokasiId === newEmpLokasiId);
                const selectedTeamObj = newEmpTeamId ? teams.find((t) => t.id === newEmpTeamId) : undefined;
                const validSchedules = schedules.filter(
                  (s) => !s.lokasiId || s.lokasiId === 'ALL' || s.lokasiId === newEmpLokasiId
                );
                const lockedSch = selectedTeamObj?.jadwalId
                  ? schedules.find((s) => s.id === selectedTeamObj.jadwalId || s.kode === selectedTeamObj.jadwalId)
                  : undefined;

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="font-semibold block mb-1">Tim / Crew (Sesuai Site)</label>
                      <select
                        value={newEmpTeamId}
                        onChange={(e) => {
                          const nextTId = e.target.value;
                          setNewEmpTeamId(nextTId);
                          const chosenTeam = nextTId ? teams.find((t) => t.id === nextTId) : undefined;
                          if (chosenTeam?.jadwalId) {
                            setNewEmpTipeJadwal(chosenTeam.jadwalId);
                          } else if (!nextTId) {
                            const steady = schedules.find((s) => s.kategori === 'STEADY_DAY')?.id;
                            if (steady) setNewEmpTipeJadwal(steady);
                          }
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="">-- Tanpa Tim (Non-Shift / Individual) --</option>
                        {siteTeams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.nama}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="font-semibold flex items-center justify-between mb-1">
                        <span>Jadwal Kerja</span>
                        {selectedTeamObj && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-semibold">
                            Mengikuti Tim
                          </span>
                        )}
                      </label>
                      <select
                        disabled={Boolean(selectedTeamObj && selectedTeamObj.jadwalId)}
                        value={selectedTeamObj?.jadwalId || newEmpTipeJadwal}
                        onChange={(e) => setNewEmpTipeJadwal(e.target.value)}
                        className={`w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold ${
                          selectedTeamObj && selectedTeamObj.jadwalId
                            ? 'bg-slate-100 dark:bg-slate-800/60 text-indigo-700 dark:text-indigo-300 cursor-not-allowed'
                            : 'bg-white dark:bg-slate-800 text-purple-600'
                        }`}
                      >
                        {validSchedules.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.nama}
                          </option>
                        ))}
                      </select>
                      {selectedTeamObj && (
                        <span className="text-[10px] text-slate-400 mt-0.5 block">
                          Otomatis mengikuti {lockedSch?.nama || selectedTeamObj.jadwalId}.
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Setting Peran / Jabatan Sistem (Khusus HC) */}
              {isHc ? (
                <div className="p-3.5 bg-sky-50/50 dark:bg-sky-950/20 rounded-2xl border border-sky-200 dark:border-sky-800/60 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sky-900 dark:text-sky-200">
                      Setting Peran & Kewenangan Approval (Jabatan Sistem):
                    </span>
                    <span className="text-[10px] text-slate-500">Default: Pegawai</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {systemRoleOptions.map((opt) => {
                      const checked = newEmpRoles.includes(opt.role);
                      return (
                        <label
                          key={opt.role}
                          className={`flex items-start gap-2 p-2 rounded-xl border cursor-pointer transition-colors ${
                            checked
                              ? 'bg-white dark:bg-slate-800 border-sky-400 dark:border-sky-600 shadow-xs'
                              : 'bg-white/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const nextRoles = e.target.checked
                                ? Array.from(new Set([...newEmpRoles, opt.role]))
                                : newEmpRoles.filter((r) => r !== opt.role);
                              setNewEmpRoles(nextRoles.length > 0 ? nextRoles : ['PEGAWAI']);
                            }}
                            className="mt-0.5 accent-sky-600 rounded"
                          />
                          <div className="leading-tight">
                            <span className="font-semibold text-slate-900 dark:text-white block text-[11px]">
                              {opt.label}
                            </span>
                            <span className="text-[10px] text-slate-500">{opt.desc}</span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Peran Sistem Pegawai Baru: <span className="font-bold text-slate-900 dark:text-white">Pegawai</span>
                  </span>
                  <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                    Penetapan peran tambahan hanya oleh HC
                  </span>
                </div>
              )}

              {/* Atasan Approval Berjenjang (4 Tingkat - Fleksibel Cabang / UP) */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
                <span className="font-bold text-slate-800 dark:text-slate-200 block">
                  Atasan Approval Berjenjang (L1 Koordinator → L2 Kabid / Ka. UP → L3 Kabid Dukbis → L4 Kacab):
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">1. Koordinator (L1)</label>
                    <select
                      value={newEmpKoordinatorId}
                      onChange={(e) => setNewEmpKoordinatorId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {potentialKoordinator.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">2. Kabid / Kepala UP (L2)</label>
                    <select
                      value={newEmpKabidId}
                      onChange={(e) => setNewEmpKabidId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {potentialKabid.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">3. Kabid Dukbis (L3)</label>
                    <select
                      value={newEmpKabidDukbisId}
                      onChange={(e) => setNewEmpKabidDukbisId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {potentialKabidDukbis.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">4. Kacab (L4 Final)</label>
                    <select
                      value={newEmpKacabId}
                      onChange={(e) => setNewEmpKacabId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="">-- Tidak Ada --</option>
                      {potentialKacab.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Data Gaji Melekat (Khusus HC) */}
              {isHc && (
                <div className="p-3.5 bg-purple-50/50 dark:bg-purple-950/30 rounded-2xl border border-purple-200 dark:border-purple-800/60 space-y-2">
                  <span className="font-bold text-purple-900 dark:text-purple-300 block">
                    Penetapan Komponen Gaji Awal (Khusus HC):
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-slate-500 block mb-1">Upah Pokok (Rp)</label>
                      <input
                        type="number"
                        step="1"
                        required
                        value={newEmpUpahPokok}
                        onChange={(e) => setNewEmpUpahPokok(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500 block mb-1">Tunjangan Tetap (Rp)</label>
                      <input
                        type="number"
                        step="1"
                        required
                        value={newEmpTunjanganTetap}
                        onChange={(e) => setNewEmpTunjanganTetap(Number(e.target.value))}
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Hak Lembur Checkbox */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Berhak Kompensasi Lembur
                </span>
                <input
                  type="checkbox"
                  checked={newEmpBerhakLembur}
                  onChange={(e) => setNewEmpBerhakLembur(e.target.checked)}
                  className="w-5 h-5 accent-purple-600 rounded cursor-pointer shrink-0"
                />
              </div>

              {/* Info Akun Login & Password Default */}
              <div className="p-3 bg-sky-50/70 dark:bg-sky-950/30 rounded-2xl border border-sky-200 dark:border-sky-800/60 flex items-center gap-2 text-[11px] text-sky-900 dark:text-sky-200">
                <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>
                  Kata sandi awal akun baru: <strong className="font-mono">password123</strong> (wajib diganti saat login pertama).
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreatingEmployee(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold flex items-center gap-1.5 shadow-sm"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Daftarkan Pegawai Baru</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: TAMBAH / EDIT MASTER JADWAL KERJA (CYCLE BUILDER BY SYSTEM)       */}
      {/* ========================================================================= */}
      {(isCreatingSchedule || editingSchedule) && (() => {
        const totalCycleDays = schCyclePhases.reduce((acc, p) => acc + (p.jumlahHari || 0), 0);
        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[92vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Clock className="w-5 h-5 text-purple-600" />
                  <span>{editingSchedule ? `Edit Jadwal: ${editingSchedule.nama}` : 'Tambah Jadwal Baru'}</span>
                </h3>
                <button
                  onClick={() => {
                    setEditingSchedule(null);
                    setIsCreatingSchedule(false);
                  }}
                  className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900"
                >
                  ×
                </button>
              </div>

              {modalError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <form onSubmit={handleSaveSchedule} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Nama Jadwal</label>
                    <input
                      type="text"
                      required
                      value={schNama}
                      onChange={(e) => setSchNama(e.target.value)}
                      placeholder="Contoh: Shift Tambang (Siklus 15 Hari)"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                    />
                  </div>

                  <div>
                    <label className="font-semibold block mb-1">Kode Jadwal (ID Unik)</label>
                    <input
                      type="text"
                      required
                      value={schKode}
                      onChange={(e) => setSchKode(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono uppercase"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Berlaku Untuk Site / Lokasi</label>
                    <select
                      value={schSite}
                      onChange={(e) => setSchSite(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="ALL">Semua Site (Universal)</option>
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.nama}
                        </option>
                      ))}
                    </select>
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Jadwal hanya dapat dipilih oleh Tim &amp; Pegawai di site ini (atau semua site jika Universal).
                    </span>
                  </div>

                  <div>
                    <label className="font-semibold block mb-1">Kategori Pola Kerja</label>
                    <select
                      value={schKategori}
                      onChange={(e) => {
                        const val = e.target.value as any;
                        setSchKategori(val);
                        if (val === 'STEADY_DAY') handleApplyPreset('STEADY');
                        else handleApplyPreset('15_TB');
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-purple-600"
                    >
                      <option value="SHIFT">Shift Rotasi Multi-Fase (Pagi/Malam/Off)</option>
                      <option value="STEADY_DAY">Non-Shift / Steady Day (Senin-Jumat Office)</option>
                    </select>
                  </div>
                </div>

                {/* TEMPLATE CEPAT PRESETS */}
                <div className="p-3 rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-purple-900 dark:text-purple-300 flex items-center gap-1.5 text-[11px]">
                      <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                      Pilihan Template Siklus Cepat (1-Klik Terapkan):
                    </span>
                    <span className="text-[10px] text-purple-600 dark:text-purple-400 font-mono">
                      Total: {totalCycleDays} Hari Siklus
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('15_TB')}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200 hover:bg-purple-100 dark:hover:bg-purple-900/60 font-semibold text-[11px] transition-all"
                    >
                      15 Hari: 5 Pagi ➔ 2 Off ➔ 5 Malam ➔ 3 Off (06:30-18:30)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('15_IDX')}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200 hover:bg-purple-100 dark:hover:bg-purple-900/60 font-semibold text-[11px] transition-all"
                    >
                      15 Hari: 5 Pagi ➔ 5 Malam ➔ 5 Off (07:00-19:00)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('14_STD')}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200 hover:bg-purple-100 dark:hover:bg-purple-900/60 font-semibold text-[11px] transition-all"
                    >
                      14 Hari: 4 Pagi ➔ 3 Off ➔ 4 Malam ➔ 3 Off
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('7_STD')}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200 hover:bg-purple-100 dark:hover:bg-purple-900/60 font-semibold text-[11px] transition-all"
                    >
                      7 Hari: 4 Pagi ➔ 3 Off
                    </button>
                  </div>
                </div>

                {/* VISUAL DIAGRAM SIKLUS ROTASI */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-700 dark:text-slate-300">
                      Siklus Rotasi ({totalCycleDays} Hari)
                    </span>
                  </div>
                  <div className="w-full flex rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 h-9 bg-slate-100 dark:bg-slate-800 p-1 gap-1">
                    {schCyclePhases.map((phase, pIdx) => {
                      const pct = Math.max(8, (phase.jumlahHari / (totalCycleDays || 1)) * 100);
                      const bgClass =
                        phase.tipeShift === 'PAGI'
                          ? 'bg-sky-500 text-white'
                          : phase.tipeShift === 'MALAM'
                          ? 'bg-indigo-600 text-white'
                          : phase.tipeShift === 'OFF'
                          ? 'bg-slate-300 dark:bg-slate-600 text-slate-800 dark:text-slate-200'
                          : 'bg-emerald-500 text-white';

                      return (
                        <div
                          key={phase.id || pIdx}
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-lg flex items-center justify-center font-bold text-[10px] px-1 truncate shadow-xs transition-all ${bgClass}`}
                          title={`${phase.namaFase || phase.tipeShift}: ${phase.jumlahHari} Hari (${phase.jamMulai || ''}-${phase.jamSelesai || ''})`}
                        >
                          {phase.jumlahHari}h {phase.tipeShift}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* BUILDER FASE SIKLUS BERURUTAN */}
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-purple-600" />
                      <span>Rincian Urutan Fase Siklus ({schCyclePhases.length} Fase)</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleAddCyclePhase}
                      className="px-2.5 py-1 rounded-lg bg-purple-100 dark:bg-purple-950 hover:bg-purple-200 text-purple-800 dark:text-purple-300 font-bold text-[11px] flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Tambah Fase Siklus</span>
                    </button>
                  </div>

                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {schCyclePhases.map((phase, idx) => (
                      <div
                        key={phase.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-purple-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <input
                            type="text"
                            value={phase.namaFase}
                            onChange={(e) => handleUpdateCyclePhase(phase.id, { namaFase: e.target.value })}
                            placeholder="Nama Fase"
                            className="w-24 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-xs"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div>
                            <span className="text-[10px] text-slate-400 block">Tipe Shift</span>
                            <select
                              value={phase.tipeShift}
                              onChange={(e) => handleUpdateCyclePhase(phase.id, { tipeShift: e.target.value as any })}
                              className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold text-xs"
                            >
                              <option value="PAGI">Pagi (Day)</option>
                              <option value="MALAM">Malam (Night)</option>
                              <option value="OFF">Libur / OFF</option>
                              <option value="NORMAL">Normal</option>
                            </select>
                          </div>

                          <div>
                            <span className="text-[10px] text-slate-400 block">Durasi</span>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min="1"
                                max="30"
                                required
                                value={phase.jumlahHari}
                                onChange={(e) => handleUpdateCyclePhase(phase.id, { jumlahHari: Math.max(1, Number(e.target.value)) })}
                                className="w-14 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-bold text-xs"
                              />
                              <span className="text-slate-500 text-[11px]">Hari</span>
                            </div>
                          </div>

                          {phase.tipeShift !== 'OFF' ? (
                            <>
                              <div>
                                <span className="text-[10px] text-slate-400 block">Mulai</span>
                                <input
                                  type="time"
                                  value={phase.jamMulai || '06:30'}
                                  onChange={(e) => handleUpdateCyclePhase(phase.id, { jamMulai: e.target.value })}
                                  className="w-20 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                                />
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-400 block">Selesai</span>
                                <input
                                  type="time"
                                  value={phase.jamSelesai || '18:30'}
                                  onChange={(e) => handleUpdateCyclePhase(phase.id, { jamSelesai: e.target.value })}
                                  className="w-20 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                                />
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-400 block">Auto SPL</span>
                                <input
                                  type="number"
                                  step="any"
                                  value={phase.lemburOtomatisJam ?? 2}
                                  onChange={(e) => handleUpdateCyclePhase(phase.id, { lemburOtomatisJam: Number(e.target.value) })}
                                  className="w-12 px-1 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-bold text-amber-600 text-xs"
                                />
                              </div>
                            </>
                          ) : (
                            <div className="text-[11px] text-slate-400 italic px-2 pt-3">
                              Hari Libur Operasional (Off)
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveCyclePhase(phase.id)}
                            title="Hapus Fase Ini"
                            disabled={schCyclePhases.length <= 1}
                            className={`p-1.5 rounded-lg border transition-all mt-3 ${
                              schCyclePhases.length <= 1
                                ? 'border-slate-200 text-slate-300 cursor-not-allowed'
                                : 'border-rose-200 text-rose-600 hover:bg-rose-50'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* PARAMETER JAM NORMAL & ISTIRAHAT */}
                <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <label className="font-semibold block mb-1">Jam Normal</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={schJamKerjaNormal}
                      onChange={(e) => setSchJamKerjaNormal(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-bold"
                    />
                  </div>

                  <div>
                    <label className="font-semibold block mb-1">Istirahat (Jam)</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={schJamIstirahat}
                      onChange={(e) => setSchJamIstirahat(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center"
                    />
                  </div>

                  <div>
                    <label className="font-semibold block mb-1">Hari Kerja/Mgg</label>
                    <input
                      type="number"
                      min="1"
                      max="7"
                      required
                      value={schHariKerjaPerMinggu}
                      onChange={(e) => setSchHariKerjaPerMinggu(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-semibold block mb-1">Deskripsi Pola Rotasi</label>
                  <input
                    type="text"
                    readOnly
                    value={schPolaRotasi}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 text-xs font-mono"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSchedule(null);
                      setIsCreatingSchedule(false);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold shadow-sm flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>Simpan Master Jadwal</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODAL 5: TAMBAH / EDIT TIM / CREW (WITH CYCLE OFFSET PRESETS)              */}
      {/* ========================================================================= */}
      {(isCreatingTeam || editingTeam) && (() => {
        const shiftSchedulesForSite = schedules.filter(
          (s) =>
            s.kategori !== 'STEADY_DAY' &&
            (!s.lokasiId || s.lokasiId === 'ALL' || s.lokasiId === teamSite)
        );
        const selectedSch = schedules.find(
          (s) => s.id === teamJadwalId || s.kode === teamJadwalId || (s as any)._id === teamJadwalId
        );
        const cycleLength =
          selectedSch?.panjangSiklusHari ||
          selectedSch?.cyclePhases?.reduce((acc, p) => acc + (p.jumlahHari || 0), 0) ||
          15;
        const offsetCrew2 = Math.max(1, Math.round(cycleLength / 3));
        const offsetCrew3 = Math.max(2, Math.round((cycleLength * 2) / 3));
        const mockTeam: Team = {
          id: 'preview',
          nama: teamNama,
          lokasiId: teamSite,
          jadwalId: teamJadwalId,
          kategori: 'SHIFT',
          pola: selectedSch?.cyclePhases ? RosterGenerator.buildPolaFromPhases(selectedSch.cyclePhases) : ['PAGI', 'MALAM', 'OFF'],
          cyclePhases: selectedSch?.cyclePhases,
          offsetRotasi: Number(teamOffsetRotasi),
          tanggalAwalRotasi: teamTglAwal,
        };
        const initialDayResult = RosterGenerator.hitungShiftHarian(
          teamTglAwal,
          teamJadwalId,
          mockTeam,
          undefined,
          selectedSch
        );

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-5 h-5 text-indigo-600" />
                  <span>{editingTeam ? `Edit Tim: ${editingTeam.nama}` : 'Tambah Tim Baru'}</span>
                </h3>
                <button
                  onClick={() => {
                    setEditingTeam(null);
                    setIsCreatingTeam(false);
                  }}
                  className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900"
                >
                  ×
                </button>
              </div>

              {modalError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <form onSubmit={handleSaveTeam} className="space-y-3.5 text-xs">
                <div>
                  <label className="font-semibold block mb-1">Nama Tim / Crew</label>
                  <input
                    type="text"
                    required
                    value={teamNama}
                    onChange={(e) => setTeamNama(e.target.value)}
                    placeholder="Contoh: Crew 1 (Tim 1) - Tanjung Bara"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Site / Lokasi</label>
                    <select
                      value={teamSite}
                      onChange={(e) => {
                        const nextSite = e.target.value;
                        setTeamSite(nextSite);
                        const curr = schedules.find(
                          (s) => s.id === teamJadwalId || s.kode === teamJadwalId
                        );
                        if (curr && curr.lokasiId && curr.lokasiId !== 'ALL' && curr.lokasiId !== nextSite) {
                          const firstValid = schedules.find(
                            (s) =>
                              s.kategori !== 'STEADY_DAY' &&
                              (!s.lokasiId || s.lokasiId === 'ALL' || s.lokasiId === nextSite)
                          );
                          if (firstValid) setTeamJadwalId(firstValid.id);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.nama}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="font-semibold block mb-1">Jadwal Shift (Master Jadwal)</label>
                    <select
                      value={teamJadwalId}
                      onChange={(e) => setTeamJadwalId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-indigo-600"
                    >
                      {shiftSchedulesForSite.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nama} ({s.panjangSiklusHari || 15} Hari)
                        </option>
                      ))}
                      {selectedSch && !shiftSchedulesForSite.some((s) => s.id === selectedSch.id) && (
                        <option value={selectedSch.id}>
                          {selectedSch.nama} (Perlu disesuaikan)
                        </option>
                      )}
                    </select>
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Pola siklus &amp; jam kerja mengikuti Master Jadwal ini secara otomatis.
                    </span>
                  </div>
                </div>

                {/* SIKLUS INFO & OFFSET PRESETS */}
                <div className="p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-indigo-900 dark:text-indigo-300">
                      Pilihan Cepat Offset Rotasi Crew ({cycleLength} Hari Siklus):
                    </span>
                    <span className="text-indigo-600 dark:text-indigo-400 font-mono font-bold">
                      Offset Saat Ini: +{teamOffsetRotasi} Hari
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTeamOffsetRotasi(0)}
                      className={`p-2 rounded-xl border text-center font-semibold text-xs transition-all ${
                        teamOffsetRotasi === 0
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-white dark:bg-slate-800 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 hover:bg-indigo-50'
                      }`}
                    >
                      <div>Crew 1</div>
                      <div className="text-[10px] opacity-80">Offset 0 Hari</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTeamOffsetRotasi(offsetCrew2)}
                      className={`p-2 rounded-xl border text-center font-semibold text-xs transition-all ${
                        teamOffsetRotasi === offsetCrew2
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-white dark:bg-slate-800 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 hover:bg-indigo-50'
                      }`}
                    >
                      <div>Crew 2</div>
                      <div className="text-[10px] opacity-80">Offset {offsetCrew2} Hari</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTeamOffsetRotasi(offsetCrew3)}
                      className={`p-2 rounded-xl border text-center font-semibold text-xs transition-all ${
                        teamOffsetRotasi === offsetCrew3
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-white dark:bg-slate-800 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 hover:bg-indigo-50'
                      }`}
                    >
                      <div>Crew 3</div>
                      <div className="text-[10px] opacity-80">Offset {offsetCrew3} Hari</div>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Offset Manual (Hari)</label>
                    <input
                      type="number"
                      min="0"
                      max={cycleLength - 1}
                      required
                      value={teamOffsetRotasi}
                      onChange={(e) => setTeamOffsetRotasi(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-bold text-indigo-600"
                    />
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Rentang: 0 s/d {cycleLength - 1} hari
                    </span>
                  </div>

                  <div>
                    <label className="font-semibold block mb-1">Tanggal Awal Rotasi</label>
                    <input
                      type="date"
                      required
                      value={teamTglAwal}
                      onChange={(e) => setTeamTglAwal(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                </div>

                {/* PRATINJAU SHIFT HARI PERTAMA */}
                <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-1">
                  <div className="text-[11px] text-slate-500">Pratinjau Posisi Tim pada Tanggal Awal ({teamTglAwal}):</div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold text-xs ${
                        initialDayResult.shift === 'PAGI'
                          ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                          : initialDayResult.shift === 'MALAM'
                          ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Shift {initialDayResult.shift}
                    </span>
                    <span className="font-mono text-slate-700 dark:text-slate-300 text-xs">
                      {initialDayResult.isLibur ? 'Hari Off / Libur' : `${initialDayResult.jamMulai} - ${initialDayResult.jamSelesai} (${initialDayResult.lemburOtomatisJam}h SPL)`}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTeam(null);
                      setIsCreatingTeam(false);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-sm flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>Simpan Konfigurasi Tim</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODAL 6: TAMBAH / EDIT TITIK LOKASI KERJA & GEOFENCE                      */}
      {/* ========================================================================= */}
      {(isCreatingLocation || editingLocation) && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-5 h-5 text-purple-600" />
                <span>{editingLocation ? `Edit Lokasi: ${editingLocation.nama}` : 'Tambah Lokasi Kerja'}</span>
              </h3>
              <button
                onClick={() => {
                  setEditingLocation(null);
                  setIsCreatingLocation(false);
                }}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                ×
              </button>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveLocation} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-semibold block mb-1">Nama Site / Lokasi</label>
                  <input
                    type="text"
                    required
                    value={locNama}
                    onChange={(e) => setLocNama(e.target.value)}
                    placeholder="Contoh: Site SKI GAM"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                  />
                </div>

                <div>
                  <label className="font-semibold block mb-1">ID Lokasi</label>
                  <input
                    type="text"
                    required
                    disabled={!!editingLocation}
                    value={locId}
                    onChange={(e) => setLocId(e.target.value)}
                    placeholder="loc-xxx"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1">Alamat Operasional Lengkap</label>
                <textarea
                  rows={2}
                  required
                  value={locAlamat}
                  onChange={(e) => setLocAlamat(e.target.value)}
                  placeholder="Contoh: Area Tambang PT Ganda Alam Makmur, Kaubun, Kutai Timur"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Perusahaan / Klien Rekanan Default</label>
                <input
                  type="text"
                  value={locKlienDefault}
                  onChange={(e) => setLocKlienDefault(e.target.value)}
                  placeholder="Contoh: PT Ganda Alam Makmur"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              {/* KOORDINAT GPS DENGAN TOMBOL GEOLOCATION */}
              <div className="p-3 rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900/60 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-purple-900 dark:text-purple-300 flex items-center gap-1.5 text-xs">
                    <MapPin className="w-3.5 h-3.5 text-purple-600" />
                    Titik Koordinat Pusat Site:
                  </span>
                  <button
                    type="button"
                    onClick={handleGetCurrentGpsLocation}
                    disabled={isGettingGps}
                    className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-semibold text-[11px] flex items-center gap-1 transition-all shadow-xs"
                  >
                    <LocateFixed className={`w-3.5 h-3.5 ${isGettingGps ? 'animate-spin' : ''}`} />
                    <span>{isGettingGps ? 'Membaca GPS...' : 'Ambil Koordinat Saya'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-500 font-medium block mb-1">Latitude</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={locLat}
                      onChange={(e) => setLocLat(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-semibold"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-500 font-medium block mb-1">Longitude</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={locLng}
                      onChange={(e) => setLocLng(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-semibold"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Radius Geofence (Meter)</label>
                  <input
                    type="number"
                    min="10"
                    max="5000"
                    step="1"
                    required
                    value={locRadius}
                    onChange={(e) => setLocRadius(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold text-purple-600"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Minimal 10 meter · Disarankan: 100 - 300 meter untuk area site
                  </span>
                </div>

                <div>
                  <label className="font-semibold block mb-1">Zona Waktu</label>
                  <select
                    value={locTimezone}
                    onChange={(e) => setLocTimezone(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                  >
                    <option value="Asia/Makassar">WITA (Asia/Makassar) - Kaltim</option>
                    <option value="Asia/Jakarta">WIB (Asia/Jakarta) - Pusat</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="locAktifCheck"
                  checked={locAktif}
                  onChange={(e) => setLocAktif(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4"
                />
                <label htmlFor="locAktifCheck" className="font-semibold text-slate-800 dark:text-slate-200 text-xs">
                  Titik Lokasi Aktif (dapat dipilih pada master pegawai & validasi presensi)
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isSavingLocation}
                  onClick={() => {
                    setModalError(null);
                    setEditingLocation(null);
                    setIsCreatingLocation(false);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingLocation}
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-semibold shadow-sm flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingLocation ? 'Menyimpan...' : 'Simpan Titik Lokasi'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}


      {/* ========================================================================= */}
      {/* MODAL 6: KONFIRMASI RESET PASSWORD PEGAWAI (KHUSUS HC)                    */}
      {/* ========================================================================= */}
      {resetPasswordTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Reset Kata Sandi Pegawai
                  </h3>
                </div>
              </div>
              <button
                onClick={() => setResetPasswordTarget(null)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white text-sm">
                  {resetPasswordTarget.nama}
                </div>
                <div className="text-slate-500 font-mono">
                  NPP: {resetPasswordTarget.npp} · {resetPasswordTarget.jabatan}
                </div>
                <div className="text-[11px] text-slate-400">
                  {resetPasswordTarget.email}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 text-[11px]">
                Kata sandi akan dikembalikan ke <strong className="font-mono">password123</strong> dan wajib diganti saat login berikutnya.
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <button
                type="button"
                disabled={isResettingPassword}
                onClick={() => setResetPasswordTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isResettingPassword}
                onClick={handleConfirmResetPassword}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold flex items-center gap-1.5 shadow-sm"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{isResettingPassword ? 'Mereset...' : 'Ya, Reset ke password123'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 7: KONFIRMASI HAPUS PEGAWAI PERMANEN (KHUSUS HC)                     */}
      {/* ========================================================================= */}
      {deleteEmpTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Hapus Data Pegawai
                  </h3>
                </div>
              </div>
              <button
                onClick={() => setDeleteEmpTarget(null)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white text-sm">
                  {deleteEmpTarget.nama}
                </div>
                <div className="text-slate-500 font-mono">
                  NPP: {deleteEmpTarget.npp} · {deleteEmpTarget.jabatan}
                </div>
                <div className="text-[11px] text-slate-400">
                  {locations.find((l) => l.id === deleteEmpTarget.lokasiId)?.nama || '-'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200 text-[11px]">
                Penghapusan bersifat permanen. Jika ingin menyimpan arsip histori kerja pegawai yang resign/habis kontrak, gunakan status <strong>Pegawai Tidak Bekerja</strong>.
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <button
                type="button"
                disabled={isDeletingEmp}
                onClick={() => setDeleteEmpTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeletingEmp}
                onClick={handleConfirmDeleteEmployee}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold flex items-center gap-1.5 shadow-sm"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingEmp ? 'Menghapus...' : 'Ya, Hapus Permanen'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 8: CATAT PEGAWAI TIDAK BEKERJA (RESIGN / HABIS KONTRAK / PHK)       */}
      {/* ========================================================================= */}
      {isDeactivateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <UserX className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Catat Pegawai Tidak Bekerja
                  </h3>
                </div>
              </div>
              <button
                onClick={() => setIsDeactivateModalOpen(false)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleConfirmDeactivateEmployee} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Pegawai</label>
                <select
                  required
                  value={deactivateEmpId}
                  onChange={(e) => setDeactivateEmpId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                >
                  {activeEmployeesOnly
                    .filter((e) => e.id !== currentUser.id)
                    .map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.npp} - {emp.nama} ({emp.jabatan})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Status Berhenti</label>
                  <select
                    required
                    value={deactivateStatusKerja}
                    onChange={(e) => setDeactivateStatusKerja(e.target.value as EmployeeWorkStatus)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                  >
                    <option value="RESIGN">Resign</option>
                    <option value="HABIS_KONTRAK">Habis Kontrak</option>
                    <option value="PHK">PHK</option>
                    <option value="PENSIUN">Pensiun</option>
                    <option value="NON_AKTIF">Non-Aktif Lainnya</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold block mb-1">Tanggal Berhenti</label>
                  <input
                    type="date"
                    required
                    value={deactivateTanggal}
                    onChange={(e) => setDeactivateTanggal(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1">Keterangan / Alasan</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Contoh: Mengundurkan diri per akhir bulan / kontrak selesai"
                  value={deactivateAlasan}
                  onChange={(e) => setDeactivateAlasan(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isDeactivatingEmp}
                  onClick={() => setIsDeactivateModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isDeactivatingEmp}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold flex items-center gap-1.5 shadow-sm"
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>{isDeactivatingEmp ? 'Menyimpan...' : 'Simpan Status Tidak Bekerja'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 9: KONFIRMASI HAPUS LOKASI / JADWAL / TIM (TANPA window.confirm)    */}
      {/* ========================================================================= */}
      {deleteLocTarget && (() => {
        const affectedActiveEmployees = employees.filter(
          (e) => e.lokasiId === deleteLocTarget.id && e.aktif
        );
        const otherLocations = locations.filter((l) => l.id !== deleteLocTarget.id);
        const needsReplacement = affectedActiveEmployees.length > 0;
        const canDelete = !needsReplacement || (otherLocations.length > 0 && Boolean(deleteLocReplacementId));

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
              <div className="flex items-center gap-2.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center">
                  <Trash2 className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Hapus Titik Lokasi Kerja
                </h3>
              </div>

              {modalError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <p className="text-xs text-slate-600 dark:text-slate-300">
                Apakah Anda yakin ingin menghapus lokasi <strong>{deleteLocTarget.nama}</strong> secara permanen dari MongoDB Atlas?
              </p>

              {needsReplacement && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 space-y-2.5 text-xs">
                  <div className="font-semibold text-amber-900 dark:text-amber-200">
                    Terdapat {affectedActiveEmployees.length} pegawai aktif pada lokasi ini:
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-800 dark:text-amber-300">
                    {affectedActiveEmployees.slice(0, 5).map((e) => (
                      <li key={e.id}>
                        {e.nama} (<span className="font-mono">{e.npp}</span>)
                      </li>
                    ))}
                    {affectedActiveEmployees.length > 5 && (
                      <li>dan {affectedActiveEmployees.length - 5} pegawai lainnya...</li>
                    )}
                  </ul>

                  {otherLocations.length > 0 ? (
                    <div className="pt-1">
                      <label className="font-bold text-amber-950 dark:text-amber-100 block mb-1">
                        Lokasi Pengganti (Wajib dipilih untuk memindahkan pegawai)
                      </label>
                      <select
                        value={deleteLocReplacementId}
                        onChange={(e) => setDeleteLocReplacementId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
                      >
                        {otherLocations.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.nama} ({l.timezone})
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-lg bg-rose-100/80 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 font-medium text-[11px]">
                      Tidak ada lokasi pengganti lain. Tambahkan lokasi baru terlebih dahulu sebelum menghapus satu-satunya lokasi yang digunakan pegawai aktif.
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <button
                  type="button"
                  disabled={isDeletingLoc}
                  onClick={() => {
                    setModalError(null);
                    setDeleteLocTarget(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isDeletingLoc || !canDelete}
                  onClick={() => void handleConfirmDeleteLocation()}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-semibold"
                >
                  {isDeletingLoc
                    ? 'Menghapus...'
                    : needsReplacement
                    ? 'Pindahkan Pegawai & Hapus Lokasi'
                    : 'Ya, Hapus Lokasi'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {deleteScheduleTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center">
                <Trash2 className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Hapus Master Jadwal Kerja
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Hapus master jadwal <strong>{deleteScheduleTarget.nama}</strong> ({deleteScheduleTarget.kode}) dari MongoDB Atlas?
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <button
                type="button"
                disabled={isDeletingSchedule}
                onClick={() => setDeleteScheduleTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeletingSchedule}
                onClick={() => void handleConfirmDeleteSchedule()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold"
              >
                {isDeletingSchedule ? 'Menghapus...' : 'Ya, Hapus Jadwal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTeamTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center">
                <Trash2 className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Hapus Master Tim / Crew
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Hapus konfigurasi tim <strong>{deleteTeamTarget.nama}</strong> dari MongoDB Atlas?
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <button
                type="button"
                disabled={isDeletingTeam}
                onClick={() => setDeleteTeamTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeletingTeam}
                onClick={() => void handleConfirmDeleteTeam()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold"
              >
                {isDeletingTeam ? 'Menghapus...' : 'Ya, Hapus Tim'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 10: OVERRIDE ROSTER HARIAN PEGAWAI                                  */}
      {/* ========================================================================= */}
      {overrideModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-sky-600" />
                <span>Override Shift Roster Harian</span>
              </h3>
              <button
                onClick={() => setOverrideModalOpen(false)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSaveOverrideRoster} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Pegawai</label>
                <select
                  required
                  value={overrideEmpId}
                  onChange={(e) => {
                    const nextEmpId = e.target.value;
                    setOverrideEmpId(nextEmpId);
                    if (overrideShift !== 'OFF') {
                      const defaults = resolveEmployeeShiftDefaults(nextEmpId, overrideShift);
                      if (defaults.jamMulai) setOverrideJamMulai(defaults.jamMulai);
                      if (defaults.jamSelesai) setOverrideJamSelesai(defaults.jamSelesai);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                >
                  {activeEmployeesOnly.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.npp} - {emp.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={overrideDate}
                    onChange={(e) => setOverrideDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </div>

                <div>
                  <label className="font-semibold block mb-1">Shift Pengganti</label>
                  <select
                    required
                    value={overrideShift}
                    onChange={(e) => {
                      const sh = e.target.value as ShiftType;
                      setOverrideShift(sh);
                      if (sh !== 'OFF') {
                        const defaults = resolveEmployeeShiftDefaults(overrideEmpId, sh);
                        if (defaults.jamMulai) setOverrideJamMulai(defaults.jamMulai);
                        if (defaults.jamSelesai) setOverrideJamSelesai(defaults.jamSelesai);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                  >
                    <option value="PAGI">PAGI</option>
                    <option value="MALAM">MALAM</option>
                    <option value="NORMAL">NORMAL</option>
                    <option value="OFF">OFF / LIBUR</option>
                  </select>
                </div>
              </div>

              {overrideShift !== 'OFF' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Jam Mulai</label>
                    <input
                      type="time"
                      required
                      value={overrideJamMulai}
                      onChange={(e) => setOverrideJamMulai(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Jam Selesai</label>
                    <input
                      type="time"
                      required
                      value={overrideJamSelesai}
                      onChange={(e) => setOverrideJamSelesai(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                </div>
              )}

              {db.getRoster(overrideEmpId, overrideDate)?.source === 'OVERRIDE' && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-200">
                  <span>Tanggal ini sedang aktif menggunakan override manual.</span>
                  <button
                    type="button"
                    disabled={isSavingOverride}
                    onClick={() => void handleResetOverrideRoster()}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40"
                  >
                    Reset ke Otomatis
                  </button>
                </div>
              )}

              <div>
                <label className="font-semibold block mb-1">Alasan Override</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Contoh: Tukar shift dengan personil Crew 2 / kebutuhan operasional site"
                  value={overrideAlasan}
                  onChange={(e) => setOverrideAlasan(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isSavingOverride}
                  onClick={() => setOverrideModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingOverride}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-semibold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingOverride ? 'Menyimpan...' : 'Simpan Override'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 11: KOREKSI ABSENSI MANUAL                                          */}
      {/* ========================================================================= */}
      {koreksiTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Koreksi Absensi Manual: {koreksiTarget.emp.nama}
                </h3>
                <div className="text-[11px] text-slate-500 font-mono">
                  {koreksiDate} · {koreksiTarget.shiftLabel}
                </div>
              </div>
              <button
                onClick={() => setKoreksiTarget(null)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSaveKoreksiManual} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Status Kehadiran</label>
                <select
                  value={koreksiStatus}
                  onChange={(e) => setKoreksiStatus(e.target.value as AttendanceStatus)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                >
                  <option value="HADIR">HADIR</option>
                  <option value="TERLAMBAT">TERLAMBAT</option>
                  <option value="PULANG_CEPAT">PULANG CEPAT</option>
                  <option value="SAKIT">SAKIT</option>
                  <option value="ALPHA">ALPHA</option>
                </select>
              </div>

              {koreksiStatus !== 'SAKIT' && koreksiStatus !== 'ALPHA' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Jam Masuk (WIB/WITA)</label>
                    <input
                      type="time"
                      value={koreksiJamIn}
                      onChange={(e) => setKoreksiJamIn(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Jam Pulang</label>
                    <input
                      type="time"
                      value={koreksiJamOut}
                      onChange={(e) => setKoreksiJamOut(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="font-semibold block mb-1">Alasan Koreksi (Wajib minimal 5 karakter)</label>
                <textarea
                  rows={2}
                  required
                  minLength={5}
                  placeholder="Contoh: Kendala jaringan GPS di pit tambang saat jam masuk shift"
                  value={koreksiAlasan}
                  onChange={(e) => setKoreksiAlasan(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isSavingKoreksi}
                  onClick={() => setKoreksiTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingKoreksi}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingKoreksi ? 'Menyimpan...' : 'Simpan Koreksi'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 12: INPUT SAKIT / KETIDAKHADIRAN                                    */}
      {/* ========================================================================= */}
      {leaveModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Input Sakit / Ketidakhadiran Pegawai
              </h3>
              <button
                onClick={() => setLeaveModalOpen(false)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSaveLeaveInput} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Pegawai</label>
                <select
                  required
                  value={leaveEmpId}
                  onChange={(e) => setLeaveEmpId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                >
                  {activeEmployeesOnly.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.npp} - {emp.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Tanggal Shift</label>
                  <input
                    type="date"
                    required
                    value={leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Status</label>
                  <select
                    value={leaveStatus}
                    onChange={(e) => setLeaveStatus(e.target.value as 'SAKIT' | 'ALPHA')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                  >
                    <option value="SAKIT">SAKIT (Dengan Surat/Keterangan)</option>
                    <option value="ALPHA">ALPHA (Tanpa Keterangan)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1">Keterangan / Nomor Surat Dokter</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Contoh: Sakit demam, surat keterangan klinik site terlampir"
                  value={leaveCatatan}
                  onChange={(e) => setLeaveCatatan(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isSavingLeave}
                  onClick={() => setLeaveModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingLeave}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingLeave ? 'Menyimpan...' : 'Simpan Ketidakhadiran'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL KONFIRMASI BERSIHKAN FOTO BULANAN (KHUSUS HC)                       */}
      {/* ========================================================================= */}
      {isHc && purgeConfirmMonth && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Bersihkan Foto Selfie Periode {purgeConfirmMonth}?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Pastikan Anda sudah mengunduh <strong>Paket Arsip Lengkap (.ZIP + Foto)</strong> periode{' '}
                  <strong>{purgeConfirmMonth}</strong> sebelum melanjutkan.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
              <p className="font-bold">Yang akan dihapus vs tetap aman:</p>
              <ul className="list-disc pl-4 space-y-1 text-[11px]">
                <li>
                  <strong>Dihapus permanen dari DB:</strong> Lampiran foto selfie masuk & pulang periode{' '}
                  <strong>{purgeConfirmMonth}</strong> untuk membebaskan kapasitas penyimpanan.
                </li>
                <li>
                  <strong>Tetap tersimpan utuh:</strong> Riwayat tanggal presensi, jam masuk/pulang, status hadir/terlambat/cuti, total jam lembur, dan nominal uang lembur (Rp) untuk keperluan laporan tahunan.
                </li>
              </ul>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={isPurgingPhotos}
                onClick={() => setPurgeConfirmMonth(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isPurgingPhotos || isExportingHcZip}
                onClick={() => handleExportHcZip(purgeConfirmMonth)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isExportingHcZip ? 'Mengemas ZIP...' : 'Unduh ZIP Dulu'}</span>
              </button>
              <button
                type="button"
                disabled={isPurgingPhotos}
                onClick={handleConfirmPurgePhotos}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isPurgingPhotos ? 'Membersihkan...' : 'Ya, Bersihkan Foto'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 14: TAMBAH / EDIT HARI LIBUR & TANGGAL MERAH (HC & IT)              */}
      {/* ========================================================================= */}
      {holidayModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-rose-600" />
                <span>{editingHoliday ? 'Edit Tanggal Merah' : 'Tambah Tanggal Merah / Hari Libur'}</span>
              </h3>
              <button
                type="button"
                disabled={isSavingHoliday}
                onClick={() => setHolidayModalOpen(false)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                ×
              </button>
            </div>

            {modalError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
                {modalError}
              </div>
            )}

            <form onSubmit={handleSaveHoliday} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Tanggal Libur *</label>
                <input
                  type="date"
                  required
                  value={holidayTanggal}
                  onChange={(e) => setHolidayTanggal(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Keterangan Hari Libur *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={160}
                  placeholder="Contoh: Proklamasi Kemerdekaan RI / Cuti Bersama Idulfitri"
                  value={holidayKeterangan}
                  onChange={(e) => setHolidayKeterangan(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Berlaku Untuk</label>
                <select
                  value={holidayLokasiId}
                  onChange={(e) => setHolidayLokasiId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                >
                  <option value="NASIONAL">Nasional — Berlaku di Semua Site / Lokasi</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      Khusus Site: {l.nama}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-400 mt-1">
                  Pilih &quot;Nasional&quot; untuk tanggal merah resmi pemerintah, atau pilih site tertentu untuk libur lokal/khusus site.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isSavingHoliday}
                  onClick={() => setHolidayModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingHoliday}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingHoliday ? 'Menyimpan...' : 'Simpan Tanggal Merah'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 15: KONFIRMASI HAPUS TANGGAL MERAH (HC & IT)                        */}
      {/* ========================================================================= */}
      {deleteHolidayTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Hapus Tanggal Merah?</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Tanggal <strong>{deleteHolidayTarget.tanggal}</strong> ({deleteHolidayTarget.keterangan}) akan dihapus dari kalender hari libur dan SPL terkait akan disesuaikan ulang.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <button
                type="button"
                disabled={isDeletingHoliday}
                onClick={() => setDeleteHolidayTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeletingHoliday}
                onClick={() => void handleConfirmDeleteHoliday()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold disabled:opacity-60"
              >
                {isDeletingHoliday ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
