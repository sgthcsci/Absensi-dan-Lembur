/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Employee } from '../types';
import {
  Clock,
  CheckSquare,
  Building2,
  BarChart3,
  Menu,
  FileClock,
} from 'lucide-react';

interface MobileNavDockProps {
  currentUser: Employee;
  activeTab: 'pegawai' | 'approval' | 'hc' | 'manajemen' | 'logs';
  setActiveTab: (tab: 'pegawai' | 'approval' | 'hc' | 'manajemen' | 'logs') => void;
  pendingApprovalCount: number;
  onOpenMobileMenu: () => void;
}

export const MobileNavDock: React.FC<MobileNavDockProps> = ({
  currentUser,
  activeTab,
  setActiveTab,
  pendingApprovalCount,
  onOpenMobileMenu,
}) => {
  const isApprover = currentUser.roles.some((r) =>
    ['KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'HC', 'IT'].includes(r)
  );
  const canAccessMasterData = currentUser.roles.some((r) => ['HC', 'IT'].includes(r));
  const canViewMonitoring = currentUser.roles.some((r) =>
    ['KOORDINATOR', 'KABID', 'KAUP', 'KABID_DUKBIS', 'KACAB', 'MANAJEMEN', 'HC', 'IT'].includes(r)
  );
  const canViewLogs = currentUser.roles.some((r) =>
    ['IT', 'HC', 'KABID_DUKBIS', 'KACAB'].includes(r)
  );

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-lg border-t border-slate-200 dark:border-slate-800 shadow-2xl safe-area-pb">
      <div className="grid grid-cols-4 h-16 items-center px-1">
        {/* 1. Presensi & SPL */}
        <button
          onClick={() => setActiveTab('pegawai')}
          className={`flex flex-col items-center justify-center gap-1 h-full py-1 text-[10px] font-medium transition-colors ${
            activeTab === 'pegawai'
              ? 'text-sky-600 dark:text-sky-400 font-bold'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          <div
            className={`p-1 rounded-xl transition-all ${
              activeTab === 'pegawai' ? 'bg-sky-100 dark:bg-sky-950/80' : ''
            }`}
          >
            <Clock className="w-4 h-4" />
          </div>
          <span>Presensi</span>
        </button>

        {/* 2. Approval (if approver) or Lembur */}
        {isApprover ? (
          <button
            onClick={() => setActiveTab('approval')}
            className={`flex flex-col items-center justify-center gap-1 h-full py-1 text-[10px] font-medium transition-colors relative ${
              activeTab === 'approval'
                ? 'text-amber-600 dark:text-amber-400 font-bold'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            <div
              className={`p-1 rounded-xl relative transition-all ${
                activeTab === 'approval' ? 'bg-amber-100 dark:bg-amber-950/80' : ''
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              {pendingApprovalCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-slate-950 text-[9px] font-black flex items-center justify-center">
                  {pendingApprovalCount}
                </span>
              )}
            </div>
            <span>Approval</span>
          </button>
        ) : (
          <button
            onClick={() => setActiveTab('pegawai')}
            className={`flex flex-col items-center justify-center gap-1 h-full py-1 text-[10px] font-medium text-slate-500`}
          >
            <div className="p-1 rounded-xl">
              <CheckSquare className="w-4 h-4" />
            </div>
            <span>SPL</span>
          </button>
        )}

        {/* 3. HC Master Data / Manajemen */}
        {canAccessMasterData ? (
          <button
            onClick={() => setActiveTab('hc')}
            className={`flex flex-col items-center justify-center gap-1 h-full py-1 text-[10px] font-medium transition-colors ${
              activeTab === 'hc'
                ? 'text-indigo-600 dark:text-indigo-400 font-bold'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            <div
              className={`p-1 rounded-xl transition-all ${
                activeTab === 'hc' ? 'bg-indigo-100 dark:bg-indigo-950/80' : ''
              }`}
            >
              <Building2 className="w-4 h-4" />
            </div>
            <span>Master HC</span>
          </button>
        ) : canViewMonitoring ? (
          <button
            onClick={() => setActiveTab('manajemen')}
            className={`flex flex-col items-center justify-center gap-1 h-full py-1 text-[10px] font-medium transition-colors ${
              activeTab === 'manajemen'
                ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            <div
              className={`p-1 rounded-xl transition-all ${
                activeTab === 'manajemen' ? 'bg-emerald-100 dark:bg-emerald-950/80' : ''
              }`}
            >
              <BarChart3 className="w-4 h-4" />
            </div>
            <span>Monitor</span>
          </button>
        ) : canViewLogs ? (
          <button
            onClick={() => setActiveTab('logs')}
            className={`flex flex-col items-center justify-center gap-1 h-full py-1 text-[10px] font-medium transition-colors ${
              activeTab === 'logs'
                ? 'text-purple-600 dark:text-purple-400 font-bold'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            <div
              className={`p-1 rounded-xl transition-all ${
                activeTab === 'logs' ? 'bg-purple-100 dark:bg-purple-950/80' : ''
              }`}
            >
              <FileClock className="w-4 h-4" />
            </div>
            <span>Audit Log</span>
          </button>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 h-full py-1 text-[10px] text-slate-300 dark:text-slate-700">
            <Building2 className="w-4 h-4" />
            <span>Master</span>
          </div>
        )}

        {/* 4. Menu & Drawer Trigger */}
        <button
          onClick={onOpenMobileMenu}
          className="flex flex-col items-center justify-center gap-1 h-full py-1 text-[10px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 active:scale-95 transition-all"
        >
          <div className="p-1 rounded-xl">
            <Menu className="w-4 h-4" />
          </div>
          <span>Menu</span>
        </button>
      </div>
    </nav>
  );
};
