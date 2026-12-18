import { Pool } from "pg";

const globalForPg = globalThis as unknown as { __vocabeePgPool?: Pool };

export function getPgPool(): Pool {
  if (!globalForPg.__vocabeePgPool) {
    const connectionString = process.env.DATABASE_URL;
    const isLocal =
      !connectionString ||
      connectionString.includes("localhost") ||
      connectionString.includes("127.0.0.1");

    globalForPg.__vocabeePgPool = new Pool({
      connectionString,
      max: 8,
      connectionTimeoutMillis: 6000,
      idleTimeoutMillis: 15000,
      ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
    });
  }
  return globalForPg.__vocabeePgPool;
}
