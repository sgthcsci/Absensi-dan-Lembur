/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Employee, Location } from './types';
import { db } from './services/db';
import { AuthService } from './services/AuthService';
import { ApiClient } from './services/apiClient';
import { HierarchyService } from './services/HierarchyService';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { MobileNavDock } from './components/MobileNavDock';
import { LoginView } from './components/LoginView';
import { PegawaiAbsensiView } from './components/PegawaiAbsensiView';
import { ApprovalLemburView } from './components/ApprovalLemburView';
import { HcMasterDataView } from './components/HcMasterDataView';
import { ManajemenMonitoringView } from './components/ManajemenMonitoringView';
import { AuditLogView } from './components/AuditLogView';
import { QrCodeModal } from './components/QrCodeModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { AboutAppModal } from './components/AboutAppModal';

export default function App() {
  const [currentUser, setCurrentUser] = useState<Employee | null>(null);
  const [activeTab, setActiveTab] = useState<'pegawai' | 'approval' | 'hc' | 'manajemen' | 'logs'>('pegawai');
  const [activeQrLocation, setActiveQrLocation] = useState<Location | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState<boolean>(false);
  const [isAboutOpen, setIsAboutOpen] = useState<boolean>(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [, setDbVersion] = useState<number>(0);
  const [isInitializing, setIsInitializing] = useState<boolean>(true);

  const expireSession = (reason?: string) => {
    AuthService.clearLocalSession();
    setCurrentUser(null);
    setActiveTab('pegawai');
    setIsMobileMenuOpen(false);
    setIsChangePasswordOpen(false);
    setSessionNotice(
      reason || 'Sesi token login telah habis (maksimal 2 jam). Silakan masuk kembali.'
    );
  };

  // Verifikasi sesi aktif pada saat aplikasi dimuat & daftarkan handler 401
  useEffect(() => {
    let isMounted = true;

    ApiClient.setUnauthorizedHandler((reason) => {
      if (!isMounted) return;
      expireSession(reason);
    });

    const bootstrapSession = async () => {
      const check = await AuthService.verifySessionWithServer();
      if (!isMounted) return;
      if (check.valid && check.user) {
        setCurrentUser(check.user);
        setSessionNotice(null);
        await db.syncWithAtlas();
      } else {
        setCurrentUser(null);
        if (check.expiredReason) {
          setSessionNotice(check.expiredReason);
        }
      }
      if (isMounted) {
        setIsInitializing(false);
      }
    };

    void bootstrapSession();

    const unsubscribe = db.subscribe(() => {
      setDbVersion((v) => v + 1);
      const current = AuthService.getCurrentUser();
      if (current) {
        setCurrentUser(current);
      } else {
        // Jika sesi lokal baru saja kedaluwarsa saat event db terjadi
        if (AuthService.getSessionExpiresAt() === null) {
          setCurrentUser((prev) => {
            if (prev) {
              setSessionNotice('Sesi token login telah habis (maksimal 2 jam). Silakan masuk kembali.');
            }
            return null;
          });
        }
      }
    });

    return () => {
      isMounted = false;
      ApiClient.setUnauthorizedHandler(null);
      unsubscribe();
    };
  }, []);

  // Timer otomatis mengakhiri sesi tepat setelah 2 jam & verifikasi ulang saat tab kembali aktif
  useEffect(() => {
    if (!currentUser) return;

    const checkExpiration = async () => {
      const expiresAt = AuthService.getSessionExpiresAt();
      if (!expiresAt || Date.now() >= expiresAt) {
        expireSession('Sesi token login Anda telah berakhir (batas maksimal 2 jam). Silakan masuk kembali.');
        return;
      }
      const res = await AuthService.verifySessionWithServer();
      if (!res.valid) {
        expireSession(res.expiredReason);
      }
    };

    const expiresAt = AuthService.getSessionExpiresAt();
    const remainingMs = expiresAt ? Math.max(0, expiresAt - Date.now()) : 0;

    if (remainingMs <= 0) {
      expireSession('Sesi token login Anda telah berakhir (batas maksimal 2 jam). Silakan masuk kembali.');
      return;
    }

    const expiryTimer = setTimeout(() => {
      expireSession('Sesi token login Anda telah habis (2 jam). Demi keamanan, silakan masuk kembali.');
    }, remainingMs + 500);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkExpiration();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      clearTimeout(expiryTimer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [currentUser?.id]);

  // Handle Logout
  const handleLogout = () => {
    AuthService.logout();
    setCurrentUser(null);
    setSessionNotice(null);
    setActiveTab('pegawai');
    setIsMobileMenuOpen(false);
  };

  // If loading session
  if (isInitializing) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#0A1E3C] via-[#103263] to-[#174A8B] flex flex-col items-center justify-center text-white text-xs gap-3">
        <div className="w-9 h-9 rounded-full border-2 border-sky-300/30 border-t-sky-300 animate-spin" />
        <span className="text-sky-100 font-medium">Memverifikasi Sesi...</span>
      </div>
    );
  }

  // If not logged in, show strict enterprise login view
  if (!currentUser) {
    return (
      <LoginView
        sessionNotice={sessionNotice}
        onLoginSuccess={async (user) => {
          setSessionNotice(null);
          setIsInitializing(true);
          setCurrentUser(user);
          await db.syncWithAtlas();
          setIsInitializing(false);
        }}
      />
    );
  }

  // Force password change immediately after login if account still uses default/reset password
  if (currentUser.mustChangePassword) {
    return (
      <ChangePasswordModal
        currentUser={currentUser}
        isForced={true}
        onSuccess={(updatedUser) => setCurrentUser(updatedUser)}
        onLogout={handleLogout}
      />
    );
  }

  // Calculate pending approval count for active approver based on 4-tier hierarchy
  const allSpls = db.getOvertimeRequests();
  const subordinateIds = HierarchyService.getSubordinateIdSet(currentUser, db.getEmployees());
  const pendingApprovalCount = allSpls.filter((spl) =>
    HierarchyService.canUserApproveSpl(currentUser, spl, subordinateIds)
  ).length;
  const canDisplayOfficeQr = currentUser.roles.some((r) => ['HC', 'IT'].includes(r));

  return (
    <div className="flex h-screen overflow-hidden bg-slate-100/80 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans transition-colors antialiased">
      {/* 1. Left Sidebar Navigation (Desktop Persistent + Tablet/Mobile Drawer) */}
      <Sidebar
        currentUser={currentUser}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        pendingApprovalCount={pendingApprovalCount}
        onLogout={handleLogout}
        isMobileOpen={isMobileMenuOpen}
        setIsMobileOpen={setIsMobileMenuOpen}
        onOpenAbout={() => setIsAboutOpen(true)}
      />

      {/* 2. Main Content Viewport Area */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto">
        {/* Sleek Top Content Header */}
        <TopBar
          currentUser={currentUser}
          activeTab={activeTab}
          pendingApprovalCount={pendingApprovalCount}
          onOpenQrModal={canDisplayOfficeQr ? (loc) => setActiveQrLocation(loc) : undefined}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onLogout={handleLogout}
          onOpenChangePassword={() => setIsChangePasswordOpen(true)}
          onOpenAbout={() => setIsAboutOpen(true)}
        />

        {/* Dynamic Workspace Container */}
        <main className="flex-1 px-3 sm:px-6 lg:px-8 py-5 pb-24 md:pb-8 max-w-7xl w-full mx-auto">
          {activeTab === 'pegawai' && (
            <PegawaiAbsensiView currentUser={currentUser} />
          )}

          {activeTab === 'approval' && (
            <ApprovalLemburView currentUser={currentUser} />
          )}

          {activeTab === 'hc' && (
            <HcMasterDataView
              currentUser={currentUser}
              onOpenQrModal={(loc) => {
                if (canDisplayOfficeQr) setActiveQrLocation(loc);
              }}
            />
          )}

          {activeTab === 'manajemen' && (
            <ManajemenMonitoringView currentUser={currentUser} />
          )}

          {activeTab === 'logs' && (
            <AuditLogView currentUser={currentUser} />
          )}
        </main>

        {/* Enterprise Corporate Footer */}
        <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/50 py-3 text-xs text-slate-500 mt-auto">
          <div className="px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 max-w-7xl mx-auto">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Portal Presensi &amp; Manajemen Lembur
            </span>
            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              <span>PP No. 36/2021 &amp; Kepmenaker 102/2004</span>
              <span className="text-slate-300 dark:text-slate-700">•</span>
              <button
                type="button"
                onClick={() => setIsAboutOpen(true)}
                className="text-sky-600 dark:text-sky-400 hover:underline font-medium cursor-pointer"
              >
                Tentang Aplikasi
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* 3. Mobile PWA Bottom Dock for Phones (< 768px) */}
      <MobileNavDock
        currentUser={currentUser}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        pendingApprovalCount={pendingApprovalCount}
        onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
      />

      {/* Modal Dynamic QR Display for Office — Khusus HC / IT */}
      {activeQrLocation && canDisplayOfficeQr && (
        <QrCodeModal
          location={activeQrLocation}
          onClose={() => setActiveQrLocation(null)}
        />
      )}

      {/* Modal Ganti Kata Sandi Mandiri */}
      {isChangePasswordOpen && (
        <ChangePasswordModal
          currentUser={currentUser}
          isForced={false}
          onSuccess={(updatedUser) => {
            setCurrentUser(updatedUser);
            setIsChangePasswordOpen(false);
          }}
          onClose={() => setIsChangePasswordOpen(false)}
        />
      )}

      {/* Modal Tentang Aplikasi */}
      {isAboutOpen && (
        <AboutAppModal onClose={() => setIsAboutOpen(false)} />
      )}
    </div>
  );
}
