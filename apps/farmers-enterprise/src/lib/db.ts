import { PrismaClient } from '../generated/prisma-farmers';

const globalForFarmersPrisma = globalThis as unknown as {
  farmersPrisma?: PrismaClient;
};

export const farmersDb =
  globalForFarmersPrisma.farmersPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForFarmersPrisma.farmersPrisma = farmersDb;
}

export default farmersDb;
