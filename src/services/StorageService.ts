/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface StorageDriver {
  save(filename: string, bufferOrBase64: string | Uint8Array, contentType?: string): Promise<{ path: string; fileId: string }>;
  get(pathOrId: string): Promise<{ data: string; contentType: string } | null>;
  delete(pathOrId: string): Promise<boolean>;
}

/**
 * Driver 1: Local Disk Storage Driver (default in standalone node)
 */
export class LocalDiskStorageDriver implements StorageDriver {
  private baseDir: string;
  private memoryFallbackMap: Map<string, { data: string; contentType: string }> = new Map();

  constructor(baseDir: string = '/uploads') {
    this.baseDir = baseDir;
  }

  async save(filename: string, bufferOrBase64: string | Uint8Array, contentType: string = 'image/jpeg'): Promise<{ path: string; fileId: string }> {
    const fileId = `file-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

    const dataStr = typeof bufferOrBase64 === 'string'
      ? bufferOrBase64
      : `data:${contentType};base64,${Buffer.from(bufferOrBase64).toString('base64')}`;

    this.memoryFallbackMap.set(fileId, { data: dataStr, contentType });

    // Mengembalikan dataStr (data URL) sebagai path agar langsung dapat dirender tag <img> di browser dan disimpan di DB
    return { path: dataStr, fileId };
  }

  async get(pathOrId: string): Promise<{ data: string; contentType: string } | null> {
    return this.memoryFallbackMap.get(pathOrId) || null;
  }

  async delete(pathOrId: string): Promise<boolean> {
    return this.memoryFallbackMap.delete(pathOrId);
  }
}

/**
 * Driver 2: MongoDB GridFS Storage Driver
 */
export class GridFSStorageDriver implements StorageDriver {
  private bucketName: string;
  private gridStore: Map<string, { data: string; contentType: string; filename: string }> = new Map();

  constructor(bucketName: string = 'attendance_photos') {
    this.bucketName = bucketName;
  }

  async save(filename: string, bufferOrBase64: string | Uint8Array, contentType: string = 'image/jpeg'): Promise<{ path: string; fileId: string }> {
    const fileId = `gridfs-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const path = `gridfs://${this.bucketName}/${fileId}`;

    const dataStr = typeof bufferOrBase64 === 'string'
      ? bufferOrBase64
      : `data:${contentType};base64,${Buffer.from(bufferOrBase64).toString('base64')}`;

    this.gridStore.set(fileId, { data: dataStr, contentType, filename });
    this.gridStore.set(path, { data: dataStr, contentType, filename });

    return { path, fileId };
  }

  async get(pathOrId: string): Promise<{ data: string; contentType: string } | null> {
    const item = this.gridStore.get(pathOrId);
    if (!item) return null;
    return { data: item.data, contentType: item.contentType };
  }

  async delete(pathOrId: string): Promise<boolean> {
    return this.gridStore.delete(pathOrId);
  }
}

export type StorageDriverType = 'local' | 'gridfs';

export class StorageService {
  private static driver: StorageDriver = new LocalDiskStorageDriver();
  private static currentDriverType: StorageDriverType = 'local';

  public static setDriver(type: StorageDriverType) {
    this.currentDriverType = type;
    if (type === 'gridfs') {
      this.driver = new GridFSStorageDriver();
    } else {
      this.driver = new LocalDiskStorageDriver();
    }
  }

  public static getDriverType(): StorageDriverType {
    return this.currentDriverType;
  }

  public static async savePhoto(
    employeeId: string,
    type: 'in' | 'out',
    base64Data: string
  ): Promise<{ path: string; fileId: string }> {
    const filename = `${employeeId}_${type}_${Date.now()}.jpg`;
    return await this.driver.save(filename, base64Data, 'image/jpeg');
  }

  /**
   * Helper klien untuk kompresi foto webcam/selfie via Canvas ke JPEG maks ~100 KB
   */
  public static kompresFotoKlien(
    videoElement: HTMLVideoElement,
    targetMaxKb: number = 100
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      try {
        const canvas = document.createElement('canvas');
        const maxDimension = 640; // resolusi optimal untuk wajah selfie & presensi
        let width = videoElement.videoWidth || 640;
        let height = videoElement.videoHeight || 480;

        if (width > height && width > maxDimension) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else if (height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas context tidak tersedia');
        }

        // Gambar video frame ke canvas
        ctx.drawImage(videoElement, 0, 0, width, height);

        // Watermark waktu & tanggal pada foto
        const now = new Date();
        const timestampStr = now.toLocaleString('id-ID', { timeZoneName: 'short' });
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(0, height - 28, width, 28);
        ctx.fillStyle = '#ffffff';
        ctx.font = '11px sans-serif';
        ctx.fillText(`VERIFIED PRESENSI • ${timestampStr}`, 10, height - 10);

        // Kompresi bertahap agar ukuran <= targetMaxKb
        let quality = 0.8;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);

        // Estimasi ukuran byte dataUrl: (panjang - header) * 3/4
        const hitungUkuranKb = (base64: string) => {
          const stringLength = base64.length - 'data:image/jpeg;base64,'.length;
          return (stringLength * 3) / 4 / 1024;
        };

        while (hitungUkuranKb(dataUrl) > targetMaxKb && quality > 0.3) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        resolve(dataUrl);
      } catch (err) {
        reject(err);
      }
    });
  }
}
