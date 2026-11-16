/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Employee } from '../types';
import { db } from '../services/db';
import { LogOut, User, MapPin } from 'lucide-react';

interface HeaderProps {
  currentUser: Employee;
  activeTab: 'pegawai' | 'approval' | 'hc' | 'manajemen' | 'logs';
  setActiveTab: (tab: 'pegawai' | 'approval' | 'hc' | 'manajemen' | 'logs') => void;
  pendingApprovalCount: number;
  onLogout: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  activeTab,
  setActiveTab,
  pendingApprovalCount,
  onLogout,
}) => {
  const lokasi = db.getLocationById(currentUser.lokasiId);
  const isApprover = currentUser.roles.some((r) =>
    ['KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC', 'IT'].includes(r)
  );
  const canAccessMasterData = currentUser.roles.some((r) => ['HC', 'IT'].includes(r));
  const isManajemen = currentUser.roles.some((r) =>
    ['KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'MANAJEMEN', 'HC', 'IT'].includes(r)
  );
  const canViewLogs = currentUser.roles.some((r) =>
    ['IT', 'HC', 'KABID_DUKBIS', 'KACAB'].includes(r)
  );

  return (
    <header className="sticky top-0 z-30 bg-slate-900 border-b border-slate-800 text-white shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Brand Zone */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-sky-600 flex items-center justify-center font-bold text-white shadow-md shadow-sky-600/30 text-sm">
            AL
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-bold tracking-tight text-white leading-tight">
              Portal Presensi & Lembur
            </span>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3 text-sky-400" />
                <span>{lokasi?.nama || 'Kantor Pusat'} ({lokasi?.timezone || 'WIB'})</span>
              </span>
            </div>
          </div>
        </div>

        {/* Navigation Tabs based on Role */}
        <nav className="hidden sm:flex items-center gap-1">
          <button
            onClick={() => setActiveTab('pegawai')}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'pegawai'
                ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
            }`}
          >
            Presensi & SPL Saya
          </button>

          {isApprover && (
            <button
              onClick={() => setActiveTab('approval')}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                activeTab === 'approval'
                  ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <span>Antrean Approval</span>
              {pendingApprovalCount > 0 && (
                <span className="bg-amber-500 text-slate-950 font-bold px-1.5 py-0.2 rounded-full text-[10px]">
                  {pendingApprovalCount}
                </span>
              )}
            </button>
          )}

          {canAccessMasterData && (
            <button
              onClick={() => setActiveTab('hc')}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'hc'
                  ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              Master Data &amp; Roster
            </button>
          )}

          {isManajemen && (
            <button
              onClick={() => setActiveTab('manajemen')}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'manajemen'
                  ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              Monitor Kehadiran & Lembur
            </button>
          )}

          {canViewLogs && (
            <button
              onClick={() => setActiveTab('logs')}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'logs'
                  ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              Audit Log
            </button>
          )}
        </nav>

        {/* User Account & Logout */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-sky-400">
              {currentUser.nama.charAt(0)}
            </div>
            <div className="hidden md:flex flex-col text-right">
              <span className="text-xs font-semibold text-slate-200 leading-tight">
                {currentUser.nama}
              </span>
              <span className="text-[10px] text-slate-400">
                NPP: {currentUser.npp} · {currentUser.jabatan}
              </span>
            </div>
          </div>

          <button
            onClick={onLogout}
            className="p-2 rounded-xl bg-slate-800/80 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-700 hover:border-rose-800 transition-colors"
            title="Keluar dari Sistem"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mobile Nav Bar */}
      <div className="sm:hidden flex items-center justify-around border-t border-slate-800 bg-slate-950 px-2 py-1.5 text-xs">
        <button
          onClick={() => setActiveTab('pegawai')}
          className={`px-3 py-1.5 rounded-lg font-medium ${
            activeTab === 'pegawai' ? 'bg-slate-800 text-sky-400' : 'text-slate-400'
          }`}
        >
          Presensi
        </button>
        {isApprover && (
          <button
            onClick={() => setActiveTab('approval')}
            className={`px-3 py-1.5 rounded-lg font-medium flex items-center gap-1 ${
              activeTab === 'approval' ? 'bg-slate-800 text-sky-400' : 'text-slate-400'
            }`}
          >
            Approval {pendingApprovalCount > 0 && `(${pendingApprovalCount})`}
          </button>
        )}
        {canAccessMasterData && (
          <button
            onClick={() => setActiveTab('hc')}
            className={`px-3 py-1.5 rounded-lg font-medium ${
              activeTab === 'hc' ? 'bg-slate-800 text-sky-400' : 'text-slate-400'
            }`}
          >
            Master
          </button>
        )}
        {isManajemen && (
          <button
            onClick={() => setActiveTab('manajemen')}
            className={`px-3 py-1.5 rounded-lg font-medium ${
              activeTab === 'manajemen' ? 'bg-slate-800 text-sky-400' : 'text-slate-400'
            }`}
          >
            Monitor
          </button>
        )}
        {canViewLogs && (
          <button
            onClick={() => setActiveTab('logs')}
            className={`px-3 py-1.5 rounded-lg font-medium ${
              activeTab === 'logs' ? 'bg-slate-800 text-sky-400' : 'text-slate-400'
            }`}
          >
            Log
          </button>
        )}
      </div>
    </header>
  );
};
