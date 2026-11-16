import mongoose from 'mongoose';
import { OvertimeRateModel } from './models';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://sgthcsci_db_user:D8842qv9pQc26LgU@cluster0.8r1jdet.mongodb.net/absensi_db?retryWrites=true&w=majority';

export let isConnectedToMongo = false;
export let mongoHost = 'cluster0.8r1jdet.mongodb.net';

export async function connectMongo(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState >= 1) {
    isConnectedToMongo = true;
    return mongoose;
  }

  try {
    console.log('[MongoDB] Menghubungkan ke MongoDB Atlas...');
    const conn = await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 45000,
    });

    isConnectedToMongo = true;
    mongoHost = conn.connection.host || 'cluster0.8r1jdet.mongodb.net';
    console.log(`[MongoDB] Terhubung ke MongoDB Atlas: ${mongoHost} / ${conn.connection.name}`);

    await ensureStaticOvertimeRates();

    return conn;
  } catch (err: any) {
    console.error('[MongoDB] Gagal terhubung ke MongoDB Atlas:', err.message);
    isConnectedToMongo = false;
    throw err;
  }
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
