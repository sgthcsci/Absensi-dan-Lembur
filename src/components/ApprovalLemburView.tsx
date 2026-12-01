/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Employee, OvertimeRequest, UserRole } from '../types';
import { db } from '../services/db';
import { LemburService } from '../services/LemburService';
import { HierarchyService } from '../services/HierarchyService';
import { Pagination } from './Pagination';
import {
  CheckSquare,
  Square,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Clock,
  User,
  FileCheck,
  ChevronRight,
  Filter,
} from 'lucide-react';

interface ApprovalLemburViewProps {
  currentUser: Employee;
}

export const ApprovalLemburView: React.FC<ApprovalLemburViewProps> = ({ currentUser }) => {
  const isHc = currentUser.roles.includes('HC');
  const hasOperationalApprovalRole =
    isHc ||
    currentUser.roles.some((r) =>
      ['KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB'].includes(r)
    );
  const [filterTab, setFilterTab] = useState<'pending_me' | 'all_active' | 'approved' | 'rejected'>(
    hasOperationalApprovalRole ? 'pending_me' : 'all_active'
  );
  const [filterType, setFilterType] = useState<string>('ALL');
  const [selectedSplIds, setSelectedSplIds] = useState<Set<string>>(new Set());
  const [rejectModalSpl, setRejectModalSpl] = useState<OvertimeRequest | null>(null);
  const [rejectReason, setRejectReason] = useState<string>('');
  const [approveNote, setApproveNote] = useState<string>('');
  const [activeSplDetail, setActiveSplDetail] = useState<OvertimeRequest | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const allSpls = db.getOvertimeRequests();
  const allEmployees = db.getEmployees();
  const isFullScope = currentUser.roles.some((r) =>
    ['HC', 'IT', 'KABID_DUKBIS', 'KACAB'].includes(r)
  );
  const subordinateIds = HierarchyService.getSubordinateIdSet(currentUser, allEmployees);
  const scopedEmployees = HierarchyService.getVisibleSubordinates(currentUser, allEmployees);
  const scopedSpls = isFullScope
    ? allSpls
    : allSpls.filter((spl) => subordinateIds.has(spl.employeeId));

  // Determine current user's approval authority level
  const isKoor = currentUser.roles.includes('KOORDINATOR') || isHc;
  const isUpperApprover = currentUser.roles.some((r) =>
    ['KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB'].includes(r)
  );

  // Filter requests waiting for this user (respecting role & hierarchy)
  const isWaitingForMe = (spl: OvertimeRequest): boolean =>
    HierarchyService.canUserApproveSpl(currentUser, spl, subordinateIds);

  const filteredSpls = scopedSpls
    .filter((spl) => {
      if (filterType !== 'ALL' && spl.tipe !== filterType) return false;

      if (filterTab === 'pending_me') {
        return isWaitingForMe(spl);
      } else if (filterTab === 'all_active') {
        return [
          'MENUNGGU_KOORDINATOR',
          'MENUNGGU_KABID',
          'MENUNGGU_KABID_DUKBIS',
          'MENUNGGU_KACAB',
        ].includes(spl.status);
      } else if (filterTab === 'approved') {
        return spl.status === 'DISETUJUI';
      } else if (filterTab === 'rejected') {
        return spl.status === 'DITOLAK';
      }
      return true;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // Pagination for SPL List
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 6;
  const paginatedSpls = filteredSpls.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  // Batch selection handlers
  const handleToggleSelect = (id: string) => {
    setSelectedSplIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllShiftAuto = () => {
    const shiftSpls = filteredSpls.filter(
      (s) => s.tipe === 'OTOMATIS_SHIFT' && s.status === 'MENUNGGU_KOORDINATOR'
    );
    if (selectedSplIds.size === shiftSpls.length) {
      setSelectedSplIds(new Set());
    } else {
      setSelectedSplIds(new Set(shiftSpls.map((s) => s.id)));
    }
  };

  // Approve single action
  const handleApprove = async (spl: OvertimeRequest) => {
    setIsProcessing(true);
    setActionMessage(null);
    try {
      const approverRole: UserRole =
        HierarchyService.resolveApproverRoleForStatus(currentUser, spl.status) ||
        currentUser.roles[0];
      await LemburService.prosesApproval(
        spl.id,
        'DISETUJUI',
        approveNote || 'Disetujui',
        {
          id: currentUser.id,
          nama: currentUser.nama,
          role: approverRole,
        }
      );
      setActionMessage({
        type: 'success',
        text: `SPL untuk ${getEmployeeName(spl.employeeId)} berhasil disetujui!`,
      });
      setApproveNote('');
      setActiveSplDetail(null);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Gagal memproses persetujuan';
      setActionMessage({ type: 'error', text: errMsg });
    } finally {
      setIsProcessing(false);
    }
  };

  // Reject action
  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalSpl) return;
    setIsProcessing(true);
    setActionMessage(null);
    try {
      const approverRole: UserRole =
        HierarchyService.resolveApproverRoleForStatus(currentUser, rejectModalSpl.status) ||
        currentUser.roles[0];
      await LemburService.prosesApproval(
        rejectModalSpl.id,
        'DITOLAK',
        rejectReason,
        {
          id: currentUser.id,
          nama: currentUser.nama,
          role: approverRole,
        }
      );
      setActionMessage({
        type: 'success',
        text: `SPL ${rejectModalSpl.id} berhasil ditolak dan dikembalikan ke pegawai.`,
      });
      setRejectModalSpl(null);
      setRejectReason('');
      setActiveSplDetail(null);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Gagal menolak SPL';
      setActionMessage({ type: 'error', text: errMsg });
    } finally {
      setIsProcessing(false);
    }
  };

  // Batch approve action
  const handleBatchApprove = async () => {
    if (selectedSplIds.size === 0) return;
    setIsProcessing(true);
    setActionMessage(null);
    try {
      const batchRole: UserRole = currentUser.roles.includes('KOORDINATOR') ? 'KOORDINATOR' : 'HC';
      const count = await LemburService.batchApproveShiftOtomatis(
        Array.from(selectedSplIds),
        {
          id: currentUser.id,
          nama: currentUser.nama,
          role: batchRole,
        }
      );
      setActionMessage({
        type: 'success',
        text: `Berhasil menyetujui massal ${count} SPL Lembur Otomatis Shift dan meneruskannya ke tahap berikutnya!`,
      });
      setSelectedSplIds(new Set());
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Gagal batch approve';
      setActionMessage({ type: 'error', text: errMsg });
    } finally {
      setIsProcessing(false);
    }
  };

  const getEmployeeName = (empId: string) => {
    const emp = allEmployees.find((e) => e.id === empId);
    return emp ? `${emp.nama} (${emp.npp})` : empId;
  };

  const getEmployee = (empId: string) => allEmployees.find((e) => e.id === empId);

  const roundHours = (val: number): number => Math.round(val * 10) / 10;

  const formatMonthShort = (ym: string): string => {
    const [y, m] = ym.split('-');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const idx = Number(m) - 1;
    return idx >= 0 && idx < 12 ? `${months[idx]} ${y}` : ym;
  };

  // Hitung akumulasi jam lembur pegawai pada bulan SPL tsb SEBELUM SPL ini & proyeksi setelahnya
  const getMonthlyOvertimeSummary = (spl: OvertimeRequest) => {
    const targetMonth = (spl.tanggal || '').substring(0, 7); // YYYY-MM
    let jamDisetujuiSebelumnya = 0;
    let jamPendingLain = 0;

    for (const other of allSpls) {
      if (other.id === spl.id) continue;
      if (other.employeeId !== spl.employeeId) continue;
      if (other.status === 'DITOLAK' || other.status === 'DRAFT') continue;
      if (!other.tanggal || !other.tanggal.startsWith(targetMonth)) continue;

      const jamOther = other.hasil ? (other.hasil.jamDibayar ?? other.totalJam) : other.totalJam;
      if (other.status === 'DISETUJUI') {
        jamDisetujuiSebelumnya += jamOther;
      } else {
        jamPendingLain += jamOther;
      }
    }

    const jamSebelumSplIni = roundHours(jamDisetujuiSebelumnya + jamPendingLain);
    const jamSplIni = roundHours(
      spl.hasil ? (spl.hasil.jamDibayar ?? spl.totalJam) : spl.totalJam
    );
    const proyeksiTotal =
      spl.status === 'DITOLAK'
        ? jamSebelumSplIni
        : roundHours(jamSebelumSplIni + jamSplIni);

    return {
      monthLabel: formatMonthShort(targetMonth),
      jamDisetujuiSebelumnya: roundHours(jamDisetujuiSebelumnya),
      jamPendingLain: roundHours(jamPendingLain),
      jamSebelumSplIni,
      jamSplIni,
      proyeksiTotal,
    };
  };

  // Ringkasan jumlah SPL & jumlah pegawai unik yang mengajukan
  const pendingForMeSpls = scopedSpls.filter((spl) => isWaitingForMe(spl));
  const pendingForMeEmployeesCount = new Set(pendingForMeSpls.map((s) => s.employeeId)).size;
  const activeScopedSpls = scopedSpls.filter((spl) =>
    ['MENUNGGU_KOORDINATOR', 'MENUNGGU_KABID', 'MENUNGGU_KABID_DUKBIS', 'MENUNGGU_KACAB'].includes(
      spl.status
    )
  );
  const activeScopedEmployeesCount = new Set(activeScopedSpls.map((s) => s.employeeId)).size;
  const filteredUniqueEmployeesCount = new Set(filteredSpls.map((s) => s.employeeId)).size;

  // Watchboard: Find subordinate team members approaching 72h / 80h limit
  const todayStr = new Date().toISOString().substring(0, 10);
  const teamMembersNearLimit = scopedEmployees
    .filter((e) => e.berhakLembur)
    .map((e) => {
      const { jamBulanIni } = LemburService.hitungAkumulasiJam(e.id, todayStr);
      return { employee: e, jamBulanIni: roundHours(jamBulanIni) };
    })
    .filter((item) => item.jamBulanIni >= 70)
    .sort((a, b) => b.jamBulanIni - a.jamBulanIni);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Alert Banner */}
      {actionMessage && (
        <div
          className={`p-4 rounded-xl flex items-center justify-between gap-3 text-xs font-medium border ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
              : 'bg-rose-50 text-rose-900 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
          }`}
        >
          <span>{actionMessage.text}</span>
          <button onClick={() => setActionMessage(null)} className="font-bold">
            ×
          </button>
        </div>
      )}

      {/* Header & Watchboard Warning if any */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Approval Lembur (SPL)
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  L1 Koordinator → L2 Kabid / Ka. UP → L3 Kabid Dukbis → L4 Kacab (total biaya lembur tampil mulai Kabid / Ka. UP s.d. Kacab)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60">
                  <span className="text-[10px] text-amber-700 dark:text-amber-400 block leading-tight">
                    Perlu Approval Saya
                  </span>
                  <span className="font-bold text-amber-900 dark:text-amber-200">
                    {pendingForMeSpls.length} SPL · {pendingForMeEmployeesCount} Pegawai
                  </span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block leading-tight">
                    Semua Pengajuan Berjalan
                  </span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {activeScopedSpls.length} SPL · {activeScopedEmployeesCount} Pegawai
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Tab Filter & Type Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              <button
                onClick={() => {
                  setFilterTab('pending_me');
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  filterTab === 'pending_me'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Perlu Approval Saya
              </button>
              <button
                onClick={() => {
                  setFilterTab('all_active');
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  filterTab === 'all_active'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Semua Berjalan
              </button>
              <button
                onClick={() => {
                  setFilterTab('approved');
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  filterTab === 'approved'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Disetujui
              </button>
              <button
                onClick={() => {
                  setFilterTab('rejected');
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  filterTab === 'rejected'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Ditolak
              </button>
            </div>

            {/* Filter Type */}
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Tipe:</span>
              <select
                value={filterType}
                onChange={(e) => {
                  setFilterType(e.target.value);
                  setCurrentPage(1);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
              >
                <option value="ALL">Semua Tipe</option>
                <option value="RENCANA">Rencana</option>
                <option value="SUSULAN">Susulan</option>
                <option value="OTOMATIS_SHIFT">Otomatis Shift</option>
              </select>
            </div>
          </div>
        </div>

        {/* Right: Watchboard Pegawai Mendekati Batas 80 Jam */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>Batas Lembur Bulanan</span>
            </span>
            <span className="text-[10px] text-slate-400">72h / 80h</span>
          </div>

          <div className="space-y-2 max-h-40 overflow-y-auto pr-1 text-xs">
            {teamMembersNearLimit.length === 0 ? (
              <div className="text-slate-400 text-[11px] py-4 text-center">
                Tidak ada pegawai mendekati batas (&ge; 70 Jam).
              </div>
            ) : (
              teamMembersNearLimit.map((item) => (
                <div
                  key={item.employee.id}
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex items-center justify-between"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {item.employee.nama}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      NPP {item.employee.npp} · {item.employee.jabatan}
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      className={`font-mono font-bold text-xs ${
                        item.jamBulanIni >= 80 ? 'text-rose-600' : 'text-amber-600'
                      }`}
                    >
                      {item.jamBulanIni} Jam
                    </span>
                    <span className="block text-[9px] text-slate-400">/ 80 Jam</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Batch Shift Approval Toolbar for Koordinator */}
      {isKoor &&
        filterTab === 'pending_me' &&
        filteredSpls.some((s) => s.tipe === 'OTOMATIS_SHIFT' && s.status === 'MENUNGGU_KOORDINATOR') && (
        <div className="bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <button
              onClick={handleSelectAllShiftAuto}
              className="flex items-center gap-1.5 font-semibold text-sky-900 dark:text-sky-300 hover:underline"
            >
              {selectedSplIds.size > 0 ? (
                <CheckSquare className="w-4 h-4 text-sky-600" />
              ) : (
                <Square className="w-4 h-4 text-slate-400" />
              )}
              <span>Pilih Semua Lembur Otomatis Shift</span>
            </button>
            <span className="text-slate-500">
              ({selectedSplIds.size} dipilih dari antrean)
            </span>
          </div>

          <button
            disabled={selectedSplIds.size === 0 || isProcessing}
            onClick={handleBatchApprove}
            className={`px-4 py-2 rounded-lg font-medium text-xs flex items-center gap-1.5 shadow-sm transition-all ${
              selectedSplIds.size > 0
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed dark:bg-slate-800'
            }`}
          >
            <FileCheck className="w-3.5 h-3.5" />
            <span>Setujui Massal ({selectedSplIds.size})</span>
          </button>
        </div>
      )}

      {/* Requests List */}
      <div className="space-y-3">
        {filteredSpls.length > 0 && (
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
            <span>
              Menampilkan <strong className="text-slate-800 dark:text-slate-200">{filteredSpls.length}</strong> pengajuan dari{' '}
              <strong className="text-slate-800 dark:text-slate-200">{filteredUniqueEmployeesCount}</strong> pegawai
            </span>
          </div>
        )}
        {filteredSpls.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 text-center border border-slate-200 dark:border-slate-800 text-slate-400 text-xs">
            Tidak ada permohonan lembur dalam kategori ini.
          </div>
        ) : (
          paginatedSpls.map((spl) => {
            const emp = getEmployee(spl.employeeId);
            const isSelected = selectedSplIds.has(spl.id);
            const waitingForMe = isWaitingForMe(spl);
            const canSeeTotalCost = isHc || isUpperApprover;
            const monthly = getMonthlyOvertimeSummary(spl);
            const isOver80 = monthly.proyeksiTotal >= 80;
            const isNear72 = monthly.proyeksiTotal >= 72 && monthly.proyeksiTotal < 80;

            return (
              <div
                key={spl.id}
                className={`bg-white dark:bg-slate-900 rounded-2xl p-5 border transition-all ${
                  isSelected
                    ? 'border-sky-500 shadow-md ring-1 ring-sky-500'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {/* Checkbox for Shift Auto batch */}
                    {isKoor && spl.tipe === 'OTOMATIS_SHIFT' && spl.status === 'MENUNGGU_KOORDINATOR' && (
                      <button
                        onClick={() => handleToggleSelect(spl.id)}
                        className="mt-1 text-sky-600"
                      >
                        {isSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                      </button>
                    )}

                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {emp ? emp.nama : spl.employeeId}
                        </span>
                        <span className="text-xs text-slate-500">
                          (NPP: {emp?.npp} · {emp?.jabatan})
                        </span>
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
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mt-1">
                        <span>Tanggal: <strong>{spl.tanggal}</strong></span>
                        <span>·</span>
                        <span>Waktu: <strong>{spl.jamMulai} - {spl.jamSelesai}</strong></span>
                        <span>·</span>
                        <span>Durasi: <strong>{spl.totalJam} Jam</strong></span>
                        {spl.hasil && (
                          <>
                            <span>·</span>
                            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              Terhitung: {spl.hasil.jamDibayar ?? spl.totalJam} Jam
                              {canSeeTotalCost
                                ? ` · Total Biaya Lembur: Rp ${(spl.hasil.nominal ?? 0).toLocaleString('id-ID')}`
                                : ''}
                            </span>
                            {(spl.hasil.jenisHari === 'LIBUR_5_HARI' || spl.hasil.jenisHari === 'LIBUR_6_HARI') && (
                              <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 text-[10px] font-semibold">
                                Tarif Libur / OFF (2x–4x)
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      {/* Ringkasan Akumulasi Jam Lembur Bulanan Pegawai (Sebelum & Proyeksi Sesudah SPL ini) */}
                      <div
                        className={`mt-2.5 inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1.5 rounded-xl border text-[11px] ${
                          isOver80
                            ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200'
                            : isNear72
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <Clock className="w-3.5 h-3.5 shrink-0 opacity-80" />
                          <span>Akumulasi {monthly.monthLabel}:</span>
                        </span>
                        <span>
                          Sebelum SPL ini:{' '}
                          <strong className="font-mono text-slate-900 dark:text-white">
                            {monthly.jamSebelumSplIni} Jam
                          </strong>
                          {monthly.jamPendingLain > 0 && (
                            <span className="text-[10px] opacity-80 ml-1">
                              ({monthly.jamDisetujuiSebelumnya} disetujui + {monthly.jamPendingLain} pending lain)
                            </span>
                          )}
                        </span>
                        {spl.status !== 'DITOLAK' && (
                          <>
                            <span className="opacity-50">→</span>
                            <span>
                              {spl.status === 'DISETUJUI' ? 'Total termasuk SPL ini:' : 'Jika disetujui:'}{' '}
                              <strong
                                className={`font-mono ${
                                  isOver80
                                    ? 'text-rose-700 dark:text-rose-300'
                                    : isNear72
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-sky-700 dark:text-sky-300'
                                }`}
                              >
                                {monthly.proyeksiTotal} / 80 Jam
                              </strong>
                            </span>
                            {isOver80 && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                ≥ 80 Jam
                              </span>
                            )}
                            {isNear72 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
                                Mendekati Batas
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Status Badge & Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded text-xs font-semibold ${
                        spl.status === 'DISETUJUI'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : spl.status === 'DITOLAK'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {HierarchyService.formatSplStatusLabel(spl.status)}
                    </span>

                    <button
                      onClick={() => setActiveSplDetail(activeSplDetail?.id === spl.id ? null : spl)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {activeSplDetail?.id === spl.id ? 'Tutup Detail' : 'Detail'}
                    </button>
                  </div>
                </div>

                {/* Expanded Details: Hourly Items & Approval Trail */}
                {activeSplDetail?.id === spl.id && (
                  <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4 text-xs">
                    <div>
                      <h5 className="font-bold text-slate-900 dark:text-white mb-2">
                        Uraian Kegiatan Per Jam:
                      </h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {spl.items.map((item) => (
                          <div
                            key={item.jamKe}
                            className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800"
                          >
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                              Jam ke-{item.jamKe}:
                            </span>{' '}
                            <span className="text-slate-600 dark:text-slate-400">
                              {item.kegiatan}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Riwayat Approval Berjenjang */}
                    <div>
                      <h5 className="font-bold text-slate-900 dark:text-white mb-2">
                        Riwayat Verifikasi & Persetujuan:
                      </h5>
                      <div className="space-y-1.5">
                        {spl.approvals.length === 0 ? (
                          <div className="text-slate-400 italic">Belum ada approver yang menandatangani.</div>
                        ) : (
                          spl.approvals.map((app, idx) => (
                            <div
                              key={idx}
                              className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                            >
                              <div>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  Level {app.level} ({app.approverNama})
                                </span>
                                <span className="text-slate-500 ml-2">· {app.catatan}</span>
                              </div>
                              <span className="font-mono text-[11px] text-slate-400">
                                {app.waktu ? new Date(app.waktu).toLocaleString('id-ID') : '-'}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Total Biaya Lembur (dapat dilihat oleh L2-L4: Kabid, Ka. UP, Kabid Dukbis, Kacab & HC, tanpa rincian gaji) */}
                    {canSeeTotalCost && spl.hasil && (
                      <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-emerald-900 dark:text-emerald-200">
                            Total Biaya Lembur (SPL ini)
                          </div>
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                            Jam lembur terhitung: {spl.hasil.jamDibayar ?? spl.totalJam} Jam ·{' '}
                            {spl.hasil.jenisHari === 'LIBUR_6_HARI'
                              ? 'Tarif Hari Libur 6 Hari Kerja (2x–4x PP 36/2021)'
                              : spl.hasil.jenisHari === 'LIBUR_5_HARI'
                              ? 'Tarif Hari Libur / OFF 5 Hari Kerja (2x–4x PP 36/2021)'
                              : 'Tarif Hari Kerja Biasa (1,5x–2x PP 36/2021)'}
                          </div>
                        </div>
                        <div className="text-base font-mono font-extrabold text-emerald-700 dark:text-emerald-300">
                          Rp {(spl.hasil.nominal ?? 0).toLocaleString('id-ID')}
                        </div>
                      </div>
                    )}

                    {/* Action Bar for Current Waiting Approver */}
                    {waitingForMe && (
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex-1 min-w-[200px]">
                          <input
                            type="text"
                            placeholder="Catatan persetujuan (opsional)..."
                            value={approveNote}
                            onChange={(e) => setApproveNote(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                          />
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            disabled={isProcessing}
                            onClick={() => setRejectModalSpl(spl)}
                            className="px-3.5 py-2 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400 text-xs font-medium"
                          >
                            Tolak SPL
                          </button>
                          <button
                            disabled={isProcessing}
                            onClick={() => handleApprove(spl)}
                            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs flex items-center gap-1.5 shadow-sm"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Setujui Permohonan</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        <Pagination
          currentPage={currentPage}
          totalItems={filteredSpls.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          itemLabel="permohonan lembur"
        />
      </div>

      {/* Reject Modal */}
      {rejectModalSpl && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Tolak Pengajuan Lembur
              </h3>
            </div>

            <form onSubmit={handleReject} className="space-y-4 text-xs">
              <div>
                <label className="font-semibold block mb-1 text-slate-700 dark:text-slate-300">
                  Alasan Penolakan:
                </label>
                <textarea
                  required
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Tuliskan alasan penolakan..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectModalSpl(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isProcessing}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium"
                >
                  Konfirmasi Penolakan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
