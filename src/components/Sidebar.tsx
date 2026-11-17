/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Employee } from '../types';
import { db } from '../services/db';
import {
  Clock,
  CheckSquare,
  Building2,
  BarChart3,
  X,
  CalendarCheck,
  ShieldAlert,
  ChevronRight,
  FileClock,
  Info,
} from 'lucide-react';

interface SidebarProps {
  currentUser: Employee;
  activeTab: 'pegawai' | 'approval' | 'hc' | 'manajemen' | 'logs';
  setActiveTab: (tab: 'pegawai' | 'approval' | 'hc' | 'manajemen' | 'logs') => void;
  pendingApprovalCount: number;
  onLogout: () => void;
  isMobileOpen: boolean;
  setIsMobileOpen: (open: boolean) => void;
  onOpenAbout?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentUser,
  activeTab,
  setActiveTab,
  pendingApprovalCount,
  isMobileOpen,
  setIsMobileOpen,
  onOpenAbout,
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

  const navItems = [
    {
      id: 'pegawai' as const,
      label: 'Presensi & SPL Saya',
      icon: Clock,
      visible: true,
      badge: null,
    },
    {
      id: 'approval' as const,
      label: 'Antrean Approval',
      icon: CheckSquare,
      visible: isApprover,
      badge: pendingApprovalCount > 0 ? pendingApprovalCount : null,
    },
    {
      id: 'hc' as const,
      label: 'Master Data & Roster',
      icon: Building2,
      visible: canAccessMasterData,
      badge: null,
    },
    {
      id: 'manajemen' as const,
      label: 'Monitor Kehadiran & Lembur',
      icon: BarChart3,
      visible: canViewMonitoring,
      badge: null,
    },
    {
      id: 'logs' as const,
      label: 'Audit Log Sistem',
      icon: FileClock,
      visible: canViewLogs,
      badge: null,
    },
  ];

  const handleNavClick = (tabId: 'pegawai' | 'approval' | 'hc' | 'manajemen' | 'logs') => {
    setActiveTab(tabId);
    setIsMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 select-none">
      {/* 1. Header / Logo Bersih & Minimalis */}
      <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-sky-600 flex items-center justify-center font-bold text-white text-sm shadow-xs">
            AL
          </div>
          <div>
            <span className="font-bold text-sm tracking-tight text-slate-900 dark:text-white block leading-none">
              Absensi & Lembur
            </span>
            <span className="text-[10px] text-slate-400 font-medium">
              Portal Korporat
            </span>
          </div>
        </div>

        {/* Close Button on Mobile Drawer */}
        <button
          onClick={() => setIsMobileOpen(false)}
          className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* 2. Modul Aplikasi - Bersih & Langsung */}
      <div className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Modul Utama
        </div>

        {navItems
          .filter((item) => item.visible)
          .map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all flex items-center justify-between group ${
                  isActive
                    ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-semibold border-l-3 border-sky-600 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </div>

                {item.badge !== null && (
                  <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-slate-950 shrink-0">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
      </div>

      {/* 3. Footer Sederhana & Tentang Aplikasi */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        {onOpenAbout && (
          <button
            type="button"
            onClick={() => {
              setIsMobileOpen(false);
              onOpenAbout();
            }}
            className="w-full px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-sky-700 dark:hover:text-sky-300 flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <Info className="w-4 h-4 text-slate-400" />
            <span>Tentang Aplikasi</span>
          </button>
        )}
        <div className="px-3 text-[11px] text-slate-400">
          <span>Kepatuhan PP 36/2021</span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop / Tablet Persistent Left Sidebar */}
      <aside className="hidden md:flex flex-col w-64 h-screen sticky top-0 shrink-0 z-30 shadow-xs">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {isMobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity"
            onClick={() => setIsMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[80vw] h-full shadow-2xl z-50 animate-in slide-in-from-left duration-200">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
