import * as path from 'path';
import type { DataSourceOptions } from 'typeorm';

function isLocalHost(value: string | undefined): boolean {
  if (!value) return true;
  return (
    value.includes('localhost') ||
    value.includes('127.0.0.1') ||
    value.includes('::1')
  );
}

function resolveSslOption(): boolean | { rejectUnauthorized: boolean } {
  const explicit = process.env.DATABASE_SSL?.toLowerCase();
  if (explicit === 'true') {
    return { rejectUnauthorized: false };
  }
  if (explicit === 'false') {
    return false;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl) {
    if (databaseUrl.includes('sslmode=disable') || isLocalHost(databaseUrl)) {
      return false;
    }
    return { rejectUnauthorized: false };
  }

  if (
    process.env.NODE_ENV === 'production' &&
    !isLocalHost(process.env.DATABASE_HOST)
  ) {
    return { rejectUnauthorized: false };
  }

  return false;
}

/**
 * Builds shared TypeORM PostgreSQL options supporting both DATABASE_URL
 * (managed cloud databases) and individual DATABASE_* environment variables.
 */
export function buildDatabaseOptions(baseDir: string): DataSourceOptions {
  const ssl = resolveSslOption();
  const baseOptions = {
    type: 'postgres' as const,
    entities: [path.join(baseDir, '**/*.entity{.ts,.js}')],
    migrations: [path.join(baseDir, 'migrations/*{.ts,.js}')],
    ...(ssl ? { ssl } : {}),
  };

  if (process.env.DATABASE_URL) {
    return {
      ...baseOptions,
      url: process.env.DATABASE_URL,
    };
  }

  return {
    ...baseOptions,
    host: process.env.DATABASE_HOST || 'localhost',
    port: Number(process.env.DATABASE_PORT) || 5432,
    username: process.env.DATABASE_USER || 'postgres',
    password: process.env.DATABASE_PASSWORD || 'postgres',
    database: process.env.DATABASE_NAME || 'testgenai',
  };
}
