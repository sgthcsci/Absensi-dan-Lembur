/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Employee, Location } from '../types';
import { db } from '../services/db';
import { AuthService } from '../services/AuthService';
import {
  Menu,
  MapPin,
  Clock,
  QrCode,
  LogOut,
  User,
  ChevronDown,
  Building2,
  Shield,
  Layers,
  ChevronRight,
  KeyRound,
  RefreshCw,
  Check,
  Info,
} from 'lucide-react';

interface TopBarProps {
  currentUser: Employee;
  activeTab: 'pegawai' | 'approval' | 'hc' | 'manajemen' | 'logs';
  pendingApprovalCount: number;
  onOpenQrModal?: (loc: Location) => void;
  onOpenMobileMenu: () => void;
  onLogout: () => void;
  onOpenChangePassword?: () => void;
  onOpenAbout?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  currentUser,
  activeTab,
  pendingApprovalCount,
  onOpenQrModal,
  onOpenMobileMenu,
  onLogout,
  onOpenChangePassword,
  onOpenAbout,
}) => {
  const lokasi = db.getLocationById(currentUser.lokasiId);
  const team = currentUser.teamId ? db.getTeamById(currentUser.teamId) : undefined;
  const [isProfileOpen, setIsProfileOpen] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [refreshJustDone, setRefreshJustDone] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Real-time Clock & 2-hour Session Countdown
  const [timeStr, setTimeStr] = useState<string>('');
  const [remainingSec, setRemainingSec] = useState<number>(() => AuthService.getRemainingSessionSeconds());

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const tz = lokasi?.timezone || 'Asia/Jakarta';
      const tzLabel = tz === 'Asia/Makassar' ? 'WITA' : 'WIB';
      try {
        const time = new Intl.DateTimeFormat('id-ID', {
          timeZone: tz,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(now);
        setTimeStr(`${time} ${tzLabel}`);
      } catch {
        setTimeStr(now.toLocaleTimeString('id-ID'));
      }
      setRemainingSec(AuthService.getRemainingSessionSeconds());
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, [lokasi?.timezone]);

  const formatSessionRemaining = (sec: number): string => {
    if (sec <= 0) return '00:00';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}j ${String(m).padStart(2, '0')}m`;
    return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}d`;
  };

  const titles: Record<string, string> = {
    pegawai: 'Presensi & SPL Mandiri',
    approval: 'Antrean Approval Lembur',
    hc: 'Master Data & Roster',
    manajemen: 'Monitor Kehadiran & Lembur (L1 – L4)',
    logs: 'Audit Log Sistem',
  };

  const roleNameMap: Record<string, string> = {
    HC: 'HC Admin',
    IT: 'Fungsi IT',
    KACAB: 'Kepala Cabang',
    KABID_DUKBIS: 'Kabid Dukbis',
    KABID: 'Kepala Bidang',
    KAUP: 'Kepala UP',
    KOORDINATOR: 'Koordinator',
    PEGAWAI: 'Pegawai',
    MANAJEMEN: 'Manajemen',
  };

  const rolePriority = ['HC', 'IT', 'MANAJEMEN', 'KACAB', 'KABID_DUKBIS', 'KABID', 'KAUP', 'KOORDINATOR', 'PEGAWAI'];
  const primaryRole =
    rolePriority.find((r) => currentUser.roles.includes(r as Employee['roles'][number])) ||
    currentUser.roles[0] ||
    'PEGAWAI';

  return (
    <header className="sticky top-0 z-20 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 transition-colors">
      <div className="px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Left: Mobile Hamburger & Page Title / Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onOpenMobileMenu}
            className="md:hidden p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none"
            aria-label="Buka Menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-400 font-medium">
              <span>Portal</span>
              <ChevronRight className="w-3 h-3 text-slate-300 dark:text-slate-600" />
              <span className="text-slate-600 dark:text-slate-300 truncate">
                {lokasi?.nama || 'Kantor Pusat'}
              </span>
            </div>
            <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate leading-tight">
              {titles[activeTab] || 'Portal Presensi & Lembur'}
            </h1>
          </div>
        </div>

        {/* Right: Clock, Session Timer & User Profile with Logout Dropdown */}
        <div className="flex items-center gap-2.5 shrink-0">
          {/* 2-Hour Session Timer */}
          {remainingSec > 0 && (
            <div
              title="Batas masa aktif sesi login adalah 2 jam"
              className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-mono font-semibold tabular-nums ${
                remainingSec <= 120
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : remainingSec <= 600
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>Sesi {formatSessionRemaining(remainingSec)}</span>
            </div>
          )}

          {/* Real-time Clock */}
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
            <Clock className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span className="font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              {timeStr}
            </span>
          </div>

          {/* Refresh Data Terbaru — Khusus HC */}
          {currentUser.roles.includes('HC') && (
            <button
              type="button"
              disabled={isRefreshing}
              onClick={async () => {
                if (isRefreshing) return;
                setIsRefreshing(true);
                setRefreshJustDone(false);
                try {
                  const ok = await db.syncWithAtlas();
                  if (ok) {
                    setRefreshJustDone(true);
                    setTimeout(() => setRefreshJustDone(false), 2000);
                  }
                } finally {
                  setIsRefreshing(false);
                }
              }}
              className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
                refreshJustDone
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-50 hover:bg-sky-50 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400'
              }`}
              title="Refresh data terbaru dari database (Khusus HC)"
            >
              {refreshJustDone ? (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-sky-600 dark:text-sky-400' : ''}`} />
              )}
              <span className="hidden sm:inline">
                {isRefreshing ? 'Menyegarkan...' : refreshJustDone ? 'Tersinkron' : 'Refresh Data'}
              </span>
            </button>
          )}

          {/* Quick QR Office Modal button — Khusus HC & IT (Admin/Operator Kios Kantor) */}
          {lokasi && onOpenQrModal && currentUser.roles.some((r) => ['HC', 'IT'].includes(r)) && (
            <button
              onClick={() => onOpenQrModal(lokasi)}
              className="p-2 rounded-xl bg-slate-50 hover:bg-sky-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 border border-slate-200 dark:border-slate-700 transition-colors"
              title="Tampilkan Layar QR Kios Kantor (Khusus HC/IT)"
            >
              <QrCode className="w-4 h-4" />
            </button>
          )}

          {/* User Profile Trigger & Dropdown Menu */}
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setIsProfileOpen(!isProfileOpen)}
              className="flex items-center gap-2 p-1.5 sm:px-3 sm:py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <div className="w-8 h-8 rounded-lg bg-sky-600 text-white font-bold flex items-center justify-center text-xs shadow-xs">
                {currentUser.nama.charAt(0)}
              </div>
              <div className="hidden md:flex flex-col text-left">
                <span className="text-xs font-semibold text-slate-900 dark:text-white truncate max-w-[140px] leading-tight">
                  {currentUser.nama}
                </span>
                <span className="text-[10px] text-slate-400 leading-tight">
                  {roleNameMap[primaryRole] || primaryRole}
                </span>
              </div>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                  isProfileOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {/* Profile & Logout Dropdown Menu */}
            {isProfileOpen && (
              <div className="absolute right-0 mt-2 w-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl py-2 z-50 animate-in fade-in zoom-in-95 duration-150">
                {/* Profile Header Info */}
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                    {currentUser.nama}
                  </div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">
                    NPP: {currentUser.npp}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate mt-0.5">
                    {currentUser.email}
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {currentUser.roles.map((r) => (
                      <span
                        key={r}
                        className="px-2 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300 border border-sky-200 dark:border-sky-800"
                      >
                        {roleNameMap[r] || r}
                      </span>
                    ))}
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {currentUser.kategori}
                    </span>
                  </div>
                </div>

                {/* Assignment & Location Details */}
                <div className="px-4 py-2.5 space-y-1 text-xs text-slate-600 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Jabatan:</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate ml-2">
                      {currentUser.jabatan}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Lokasi:</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate ml-2">
                      {lokasi?.nama || '-'} ({lokasi?.timezone === 'Asia/Makassar' ? 'WITA' : 'WIB'})
                    </span>
                  </div>
                  {team && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Tim Shift:</span>
                      <span className="font-semibold text-indigo-600 dark:text-indigo-400 truncate ml-2">
                        {team.nama}
                      </span>
                    </div>
                  )}
                </div>

                {/* About, Change Password & Logout Buttons */}
                <div className="p-2 space-y-1">
                  {onOpenAbout && (
                    <button
                      onClick={() => {
                        setIsProfileOpen(false);
                        onOpenAbout();
                      }}
                      className="w-full px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl flex items-center gap-2 transition-colors"
                    >
                      <Info className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <span>Tentang Aplikasi</span>
                    </button>
                  )}

                  {onOpenChangePassword && (
                    <button
                      onClick={() => {
                        setIsProfileOpen(false);
                        onOpenChangePassword();
                      }}
                      className="w-full px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl flex items-center gap-2 transition-colors"
                    >
                      <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <span>Ganti Kata Sandi</span>
                    </button>
                  )}

                  <button
                    onClick={() => {
                      setIsProfileOpen(false);
                      onLogout();
                    }}
                    className="w-full px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl flex items-center gap-2 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keluar dari Sistem</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
