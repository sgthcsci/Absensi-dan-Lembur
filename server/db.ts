import 'dotenv/config';
import mongoose from 'mongoose';
import { OvertimeRateModel } from './models.js';

export let isConnectedToMongo = false;
export let mongoHost = '';

let inFlightConnect: Promise<typeof mongoose> | null = null;

mongoose.connection.on('connected', () => {
  isConnectedToMongo = true;
});
mongoose.connection.on('disconnected', () => {
  isConnectedToMongo = false;
});
mongoose.connection.on('error', () => {
  isConnectedToMongo = false;
});

function resolveDbName(uri: string): string {
  if (process.env.MONGODB_DB_NAME && process.env.MONGODB_DB_NAME.trim()) {
    return process.env.MONGODB_DB_NAME.trim();
  }
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+(?:\/([^?]*))?/i);
  const rawPathDb = match?.[1]?.trim();
  if (!rawPathDb || rawPathDb === 'test') {
    return 'absensi_db';
  }
  return rawPathDb;
}

export async function connectMongo(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    isConnectedToMongo = true;
    return mongoose;
  }

  if (inFlightConnect) {
    return inFlightConnect;
  }

  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error('Environment variable MONGODB_URI belum dikonfigurasi.');
  }
  const targetDbName = resolveDbName(uri);
  inFlightConnect = (async () => {
    try {
      console.log('[MongoDB] Menghubungkan ke MongoDB Atlas...');
      const conn = await mongoose.connect(uri, {
        dbName: targetDbName,
        serverSelectionTimeoutMS: 15000,
        socketTimeoutMS: 45000,
        maxPoolSize: 10,
        minPoolSize: 0,
      });

      isConnectedToMongo = true;
      mongoHost = conn.connection.host || '';
      console.log(`[MongoDB] Terhubung ke MongoDB Atlas: ${mongoHost} / ${conn.connection.name}`);

      await ensureStaticOvertimeRates();

      return conn;
    } catch (err: any) {
      console.error('[MongoDB] Gagal terhubung ke MongoDB Atlas:', err.message);
      isConnectedToMongo = false;
      throw err;
    } finally {
      inFlightConnect = null;
    }
  })();

  return inFlightConnect;
}

async function ensureStaticOvertimeRates() {
  try {
    const rateCount = await OvertimeRateModel.countDocuments();
    if (rateCount === 0) {
      await OvertimeRateModel.create([
        { jenisHari: 'KERJA_BIASA', jamDari: 0, jamSampai: 1, pengali: 1.5 },
        { jenisHari: 'KERJA_BIASA', jamDari: 1, jamSampai: 24, pengali: 2.0 },
        { jenisHari: 'LIBUR_5_HARI', jamDari: 0, jamSampai: 8, pengali: 2.0 },
        { jenisHari: 'LIBUR_5_HARI', jamDari: 8, jamSampai: 9, pengali: 3.0 },
        { jenisHari: 'LIBUR_5_HARI', jamDari: 9, jamSampai: 24, pengali: 4.0 },
        { jenisHari: 'LIBUR_6_HARI', jamDari: 0, jamSampai: 7, pengali: 2.0 },
        { jenisHari: 'LIBUR_6_HARI', jamDari: 7, jamSampai: 8, pengali: 3.0 },
        { jenisHari: 'LIBUR_6_HARI', jamDari: 8, jamSampai: 24, pengali: 4.0 },
      ]);
    }
  } catch (err: any) {
    console.error('[MongoDB] Gagal memeriksa tarif lembur default:', err.message);
  }
}
