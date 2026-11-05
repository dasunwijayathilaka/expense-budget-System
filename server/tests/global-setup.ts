import { config } from '../config';
import { runMigrations } from '../db/migrate';
import { pool } from '../db/pool';

/**
 * Resets only the dedicated Project 05 test database.
 * Never execute against a development or production database.
 */
export default async function globalSetup(): Promise<void> {
  if (!config.isTest) {
    throw new Error('SAFETY BLOCK: Test mode is not active.');
  }

  const expectedDatabase = 'expense_budget_system_test';

  const developmentUrl = new URL(process.env.DATABASE_URL ?? '');
  const testUrl = new URL(config.databaseUrl);

  if (
    testUrl.pathname !== `/${expectedDatabase}` ||
    developmentUrl.pathname === testUrl.pathname
  ) {
    throw new Error(
      'SAFETY BLOCK: Invalid or shared test database configuration.'
    );
  }

  const client = await pool.connect();

  try {
    const identity = await client.query<{ database_name: string }>(
      'SELECT current_database() AS database_name'
    );

    if (identity.rows[0]?.database_name !== expectedDatabase) {
      throw new Error(
        'SAFETY BLOCK: Connected database is not the dedicated test database.'
      );
    }

    console.log('[test setup] Dedicated test database verified.');

    await client.query('DROP SCHEMA public CASCADE');
    await client.query('CREATE SCHEMA public');
  } finally {
    client.release();
  }

  try {
    await runMigrations();
  } finally {
    await pool.end();
  }
}
