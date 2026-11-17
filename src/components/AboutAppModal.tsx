/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { X, Info, ShieldCheck, Clock, Calculator, MapPin, Award } from 'lucide-react';

interface AboutAppModalProps {
  onClose: () => void;
}

export const AboutAppModal: React.FC<AboutAppModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent Strip */}
        <div className="h-1.5 w-full bg-gradient-to-r from-[#1D4ED8] via-[#0284C7] to-[#0EA5E9]" />

        <div className="p-6 sm:p-7 space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-sky-600 text-white font-bold flex items-center justify-center text-sm shadow-xs shrink-0">
                AL
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                  Tentang Aplikasi
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Portal Presensi &amp; Manajemen Lembur
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Deskripsi Ringkas */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs text-slate-600 dark:text-slate-300 space-y-2.5 leading-relaxed">
            <p>
              Sistem informasi terpadu untuk pengelolaan kehadiran multi-lokasi, pengaturan shift
              dan roster kerja, serta persetujuan lembur (SPL) berjenjang sesuai ketentuan
              ketenagakerjaan yang berlaku.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Geofencing GPS &amp; QR</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Shift &amp; Roster Otomatis</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Calculator className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Tarif Lembur PP 36/2021</span>
              </div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Approval L1 – L4 &amp; Audit</span>
              </div>
            </div>
          </div>

          {/* Informasi Pembuat / Pengembang */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-sky-50 via-blue-50/70 to-white dark:from-sky-950/50 dark:via-slate-800/70 dark:to-slate-900 border border-sky-200/90 dark:border-sky-800/70 space-y-2">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
              <Award className="w-3.5 h-3.5" />
              <span>Dikembangkan Oleh</span>
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Ade Dwi Fatwa Sembiring - 22275
              </div>
              <div className="text-xs font-semibold text-sky-700 dark:text-sky-300 mt-0.5">
                FLP Generalist 2026
              </div>
            </div>
          </div>

          {/* Kepatuhan & Tutup */}
          <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Info className="w-3.5 h-3.5" />
              <span>PP No. 36/2021 &amp; Kepmenaker 102/2004</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition-colors shadow-xs cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
