import * as fs from 'node:fs';
import * as path from 'node:path';
import { DsqlSigner } from '@aws-sdk/dsql-signer';
import { Client } from 'pg';

async function main() {
  const endpoint = process.env.DSQL_ENDPOINT;
  if (!endpoint) {
    throw new Error(
      'Set DSQL_ENDPOINT (e.g. DSQL_ENDPOINT=<id>.dsql.us-east-1.on.aws AWS_PROFILE=dev npm run init-db)'
    );
  }

  const region = process.env.AWS_REGION || 'us-east-1';
  const profile = process.env.AWS_PROFILE || 'dev';

  const signer = new DsqlSigner({
    hostname: endpoint,
    region,
    profile,
  });
  const password = await signer.getDbConnectAdminAuthToken();

  const client = new Client({
    host: endpoint,
    port: 5432,
    database: 'postgres',
    user: 'admin',
    password,
    ssl: { rejectUnauthorized: true },
  });

  await client.connect();
  try {
    const schemaPath = path.join(__dirname, '..', 'db', 'schema.sql');
    const rawSql = fs.readFileSync(schemaPath, 'utf8');

    // Aurora DSQL executes one DDL statement per transaction
    const statements = rawSql
      .split(';')
      .map((s) =>
        s
          .split('\n')
          .filter((line) => !line.trim().startsWith('--'))
          .join('\n')
          .trim()
      )
      .filter((s) => s.length > 0);

    for (const stmt of statements) {
      const preview = stmt.split('\n')[0].slice(0, 80);
      console.log(`Executing: ${preview}...`);
      await client.query(stmt);
    }

    // Additive column migration for existing users table
    const colCheck = await client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'rest_days'`
    );
    if (colCheck.rows.length === 0) {
      console.log('Migrating users table: adding rest_days JSONB column...');
      await client.query(`ALTER TABLE users ADD COLUMN rest_days JSONB`);
    }

    // Additive column migration for trainer_attempts.played_uci
    const playedColCheck = await client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'trainer_attempts' AND column_name = 'played_uci'`
    );
    if (playedColCheck.rows.length === 0) {
      console.log('Migrating trainer_attempts: adding played_uci TEXT column...');
      await client.query(`ALTER TABLE trainer_attempts ADD COLUMN played_uci TEXT`);
    }

    const tables = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`
    );
    console.log(
      'Schema initialized. Tables:',
      tables.rows.map((r) => r.table_name).join(', ')
    );
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Failed to initialize Aurora DSQL schema:', err);
  process.exit(1);
});
