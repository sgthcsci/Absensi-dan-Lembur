/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { AuditLog, Employee } from '../types';
import { db } from '../services/db';
import { ApiClient } from '../services/apiClient';
import { Pagination } from './Pagination';
import {
  FileClock,
  Search,
  RefreshCw,
  ShieldAlert,
  Eye,
  X,
  Filter,
} from 'lucide-react';

interface AuditLogViewProps {
  currentUser: Employee;
}

const isSalarySensitiveLog = (log: AuditLog): boolean => {
  const act = (log.aksi || '').toUpperCase();
  const obj = (log.objek || '').toLowerCase();
  return obj === 'salaries' || act.includes('SALARY') || act.includes('GAJI');
};

const redactSalaryPayload = (payload: any): any => {
  if (!payload || typeof payload !== 'object') return payload;
  if (Array.isArray(payload)) return payload.map(redactSalaryPayload);
  const copy: Record<string, any> = {};
  for (const [key, val] of Object.entries(payload)) {
    if (
      ['upahpokok', 'tunjangantetap', 'gajitetap', 'nominal', 'upah', 'gaji', 'upahperjam'].includes(
        key.toLowerCase()
      )
    ) {
      copy[key] = '[Disembunyikan]';
    } else if (val && typeof val === 'object') {
      copy[key] = redactSalaryPayload(val);
    } else {
      copy[key] = val;
    }
  }
  return copy;
};

export const AuditLogView: React.FC<AuditLogViewProps> = ({ currentUser }) => {
  const isHc = currentUser.roles.includes('HC');
  const isIt = currentUser.roles.includes('IT');
  const canViewNominalLogs = currentUser.roles.some((r) =>
    ['HC', 'KABID_DUKBIS', 'KACAB', 'MANAJEMEN', 'KABID', 'KAUP'].includes(r)
  );
  const isPureIt = isIt && !canViewNominalLogs;
  const canViewLogs = currentUser.roles.some((r) =>
    ['HC', 'IT', 'KABID_DUKBIS', 'KACAB'].includes(r)
  );

  const [serverLogs, setServerLogs] = useState<AuditLog[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<
    'ALL' | 'AUTH' | 'PEGAWAI' | 'ABSENSI' | 'LEMBUR' | 'REKAP' | 'SISTEM'
  >('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const pageSize = 15;
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  const actorHeaderRole = isHc
    ? 'HC'
    : isIt
    ? 'IT'
    : currentUser.roles.includes('KACAB')
    ? 'KACAB'
    : currentUser.roles.includes('KABID_DUKBIS')
    ? 'KABID_DUKBIS'
    : currentUser.roles[0] || 'PEGAWAI';

  const fetchServerLogs = async () => {
    if (!canViewLogs) return;
    setIsLoading(true);
    try {
      const res = await ApiClient.getAuditLogs(actorHeaderRole);
      if (Array.isArray(res.auditLogs)) {
        setServerLogs(
          res.auditLogs.map((l: any) => ({
            ...l,
            id: l.id || l._id || `log-${Math.random().toString(36).slice(2)}`,
          }))
        );
      }
    } catch {
      // Fallback gracefully to local store logs when offline
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchServerLogs();
  }, [currentUser.id]);

  // Gabungkan log lokal & server tanpa duplikasi id
  const mergedLogs = useMemo(() => {
    const localLogs = db.getAuditLogs();
    const map = new Map<string, AuditLog>();
    [...serverLogs, ...localLogs].forEach((log) => {
      if (!log || !log.id) return;
      if (!map.has(log.id)) {
        map.set(log.id, log);
      }
    });

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.waktu).getTime() - new Date(a.waktu).getTime()
    );
  }, [serverLogs, db.getAuditLogs().length]);

  const categorizeLog = (log: AuditLog): string => {
    const act = (log.aksi || '').toUpperCase();
    const obj = (log.objek || '').toUpperCase();
    if (act.includes('LOGIN') || act.includes('PASSWORD') || obj === 'AUTH') return 'AUTH';
    if (act.includes('REKAP') || act.includes('DOWNLOAD') || act.includes('EXPORT')) return 'REKAP';
    if (
      act.includes('SPL') ||
      act.includes('OVERTIME') ||
      act.includes('LEMBUR') ||
      obj.includes('OVERTIME')
    )
      return 'LEMBUR';
    if (
      act.includes('ABSEN') ||
      act.includes('ROSTER') ||
      act.includes('CLOCK') ||
      obj.includes('ATTENDANCE') ||
      obj.includes('ROSTER')
    )
      return 'ABSENSI';
    if (
      act.includes('EMPLOYEE') ||
      act.includes('PEGAWAI') ||
      act.includes('SALARY') ||
      act.includes('GAJI') ||
      act.includes('LOCATION') ||
      act.includes('LOKASI') ||
      act.includes('TEAM') ||
      obj.includes('EMPLOYEE') ||
      obj.includes('SALARIES')
    )
      return 'PEGAWAI';
    return 'SISTEM';
  };

  const filteredLogs = useMemo(() => {
    return mergedLogs.filter((log) => {
      if (categoryFilter !== 'ALL' && categorizeLog(log) !== categoryFilter) return false;
      if (roleFilter !== 'ALL' && log.userRole !== roleFilter) return false;
      if (dateFilter) {
        const logDate = log.waktu ? new Date(log.waktu).toISOString().slice(0, 10) : '';
        if (logDate !== dateFilter) return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const haystack = [log.aksi, log.userNama, log.userRole, log.objek, log.objekId, log.alasan]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [mergedLogs, categoryFilter, roleFilter, dateFilter, searchTerm]);

  const paginatedLogs = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, page]);

  if (!canViewLogs) {
    return (
      <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-900/60 p-8 text-center space-y-2 shadow-sm">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">Akses Terbatas</h2>
        <p className="text-xs text-slate-500">
          Menu Audit Log Sistem hanya dapat diakses oleh HC, Fungsi IT, Kabid Dukbis, dan Kacab.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header & Refresh */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
            <FileClock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Audit Log Sistem
            </h2>
            <p className="text-xs text-slate-500">
              Jejak aktivitas sistem &amp; keamanan data · Akses HC, Fungsi IT, Kabid Dukbis &amp; Kacab
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Total {filteredLogs.length} catatan
          </span>
          <button
            type="button"
            onClick={fetchServerLogs}
            disabled={isLoading}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              placeholder="Cari aksi, nama pengguna, alasan..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value as typeof categoryFilter);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-800 dark:text-slate-200 font-medium"
            >
              <option value="ALL">Semua Kategori</option>
              <option value="AUTH">Login &amp; Keamanan Akun</option>
              <option value="PEGAWAI">Pegawai, Lokasi &amp; Master</option>
              <option value="ABSENSI">Presensi &amp; Roster</option>
              <option value="LEMBUR">Lembur &amp; Approval SPL</option>
              <option value="REKAP">Unduhan Rekap Excel</option>
              <option value="SISTEM">Sistem Lainnya</option>
            </select>
          </div>

          <div>
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-800 dark:text-slate-200 font-medium"
            >
              <option value="ALL">Semua Peran Aktor</option>
              <option value="HC">HC Admin</option>
              <option value="IT">Fungsi IT</option>
              <option value="KACAB">Kacab</option>
              <option value="KABID_DUKBIS">Kabid Dukbis</option>
              <option value="KABID">Kabid</option>
              <option value="KAUP">Kepala UP</option>
              <option value="KOORDINATOR">Koordinator</option>
              <option value="MANAJEMEN">Manajemen</option>
              <option value="PEGAWAI">Pegawai</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-800 dark:text-slate-200 font-medium"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => {
                  setDateFilter('');
                  setPage(1);
                }}
                className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 text-xs font-semibold"
                title="Hapus filter tanggal"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 text-slate-500">
                <th className="py-3 px-3 whitespace-nowrap">Waktu</th>
                <th className="py-3 px-3">Pengguna &amp; Peran</th>
                <th className="py-3 px-3">Aksi</th>
                <th className="py-3 px-3">Objek / Modul</th>
                <th className="py-3 px-3">Keterangan / Alasan</th>
                <th className="py-3 px-3 text-center">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Tidak ada catatan log yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((log) => {
                  const hasPayload = Boolean(log.nilaiLama || log.nilaiBaru);
                  return (
                    <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {log.waktu ? new Date(log.waktu).toLocaleString('id-ID') : '-'}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {log.userNama || '-'}
                        </div>
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                          {log.userRole}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-mono text-[10px] font-bold">
                          {log.aksi}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        <div className="font-medium">{log.objek || '-'}</div>
                        {log.objekId && (
                          <div className="text-[10px] text-slate-400 font-mono truncate max-w-[140px]">
                            {log.objekId}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300 max-w-xs">
                        {log.alasan || '-'}
                      </td>
                      <td className="py-3 px-3 text-center">
                        {hasPayload ? (
                          <button
                            type="button"
                            onClick={() => setSelectedLog(log)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/50 text-slate-700 dark:text-slate-200 hover:text-purple-700 dark:hover:text-purple-300 text-[11px] font-semibold transition-colors"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Lihat</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={page}
          totalItems={filteredLogs.length}
          pageSize={pageSize}
          onPageChange={setPage}
          itemLabel="log"
        />
      </div>

      {/* Modal Detail Perubahan Log */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Detail Audit Log — {selectedLog.aksi}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedLog.userNama} ({selectedLog.userRole}) ·{' '}
                  {selectedLog.waktu ? new Date(selectedLog.waktu).toLocaleString('id-ID') : '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1">
                <div>
                  <span className="text-slate-400">Objek:</span>{' '}
                  <span className="font-mono font-semibold">{selectedLog.objek}</span> (
                  {selectedLog.objekId})
                </div>
                {selectedLog.alasan && (
                  <div>
                    <span className="text-slate-400">Keterangan:</span> {selectedLog.alasan}
                  </div>
                )}
              </div>

              {selectedLog.nilaiLama != null && (
                <div className="space-y-1">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    Data Sebelumnya
                  </div>
                  <pre className="p-3 rounded-xl bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto">
                    {JSON.stringify(
                      isPureIt || (!isHc && isSalarySensitiveLog(selectedLog))
                        ? redactSalaryPayload(selectedLog.nilaiLama)
                        : selectedLog.nilaiLama,
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}

              {selectedLog.nilaiBaru != null && (
                <div className="space-y-1">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    Data Baru
                  </div>
                  <pre className="p-3 rounded-xl bg-slate-950 text-emerald-300 font-mono text-[11px] overflow-x-auto">
                    {JSON.stringify(
                      isPureIt || (!isHc && isSalarySensitiveLog(selectedLog))
                        ? redactSalaryPayload(selectedLog.nilaiBaru)
                        : selectedLog.nilaiBaru,
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}
            </div>

            <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
