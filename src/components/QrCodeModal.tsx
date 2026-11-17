/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Location } from '../types';
import { GeofenceService } from '../services/GeofenceService';
import QRCode from 'qrcode';
import { QrCode, RefreshCw, X, ShieldCheck } from 'lucide-react';

interface QrCodeModalProps {
  location: Location;
  onClose: () => void;
}

export const QrCodeModal: React.FC<QrCodeModalProps> = ({ location, onClose }) => {
  const [qrToken, setQrToken] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [secondsRemaining, setSecondsRemaining] = useState<number>(300);

  useEffect(() => {
    const updateToken = async () => {
      const data = GeofenceService.generateDynamicQrToken(location.id, location.qrSecret);
      setQrToken(data.token);

      try {
        const url = await QRCode.toDataURL(data.token, {
          width: 280,
          margin: 2,
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        });
        setQrDataUrl(url);
      } catch (err) {
        console.error('Failed to generate QR Code:', err);
      }

      const remaining = Math.max(0, Math.floor((data.expiresAt - Date.now()) / 1000));
      setSecondsRemaining(remaining);
    };

    updateToken();
    const interval = setInterval(updateToken, 10000); // Check every 10s

    const timer = setInterval(() => {
      setSecondsRemaining((prev) => (prev > 0 ? prev - 1 : 300));
    }, 1000);

    return () => {
      clearInterval(interval);
      clearInterval(timer);
    };
  }, [location]);

  const minutes = Math.floor(secondsRemaining / 60);
  const seconds = secondsRemaining % 60;
  const timeFormatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-sm w-full p-6 text-center border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs text-sky-600 dark:text-sky-400 font-semibold">
            <ShieldCheck className="w-4 h-4" />
            <span>Layar Kios QR Kantor (HC / IT)</span>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <h3 className="font-bold text-base text-slate-900 dark:text-white">
            {location.nama}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Tampilkan pada perangkat/layar kios di area kantor untuk dipindai pegawai saat masuk kerja.
          </p>
        </div>

        {/* QR Image Viewport */}
        <div className="p-3 bg-white rounded-2xl border border-slate-200 inline-block shadow-sm">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="Kode QR Absensi" className="w-64 h-64 mx-auto" />
          ) : (
            <div className="w-64 h-64 flex items-center justify-center text-xs text-slate-400">
              Membuat Kode QR...
            </div>
          )}
        </div>

        {/* Rolling Timer Badge */}
        <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-500 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-500" />
            <span>Bergulir dalam:</span>
          </span>
          <span className="font-mono font-bold text-sky-600 dark:text-sky-400 text-sm">
            {timeFormatted}
          </span>
        </div>

        {/* Token String for Manual Copy */}
        <div className="text-[11px] text-slate-400 font-mono truncate bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">
          {qrToken}
        </div>
      </div>
    </div>
  );
};
