import { DsqlSigner } from '@aws-sdk/dsql-signer';
import { Client, type QueryResult, type QueryResultRow } from 'pg';

const TOKEN_TTL_MS = 10 * 60 * 1000; // Refresh IAM auth token every 10 minutes

let cachedClient: Client | null = null;
let connectedAt = 0;

function getRequiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function createDsqlClient(): Promise<Client> {
  const hostname = getRequiredEnv('DSQL_ENDPOINT');
  const region = process.env.AWS_REGION || 'us-east-1';

  const signer = new DsqlSigner({ hostname, region });
  const password = await signer.getDbConnectAdminAuthToken();

  const client = new Client({
    host: hostname,
    port: 5432,
    database: 'postgres',
    user: 'admin',
    password,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 8000,
    query_timeout: 10000,
  });

  client.on('error', () => {
    cachedClient = null;
    connectedAt = 0;
  });

  await client.connect();
  return client;
}

async function getClient(): Promise<Client> {
  const now = Date.now();
  if (cachedClient && now - connectedAt < TOKEN_TTL_MS) {
    return cachedClient;
  }

  if (cachedClient) {
    await cachedClient.end().catch(() => {});
    cachedClient = null;
  }

  cachedClient = await createDsqlClient();
  connectedAt = now;
  return cachedClient;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: readonly unknown[] = []
): Promise<QueryResult<T>> {
  try {
    const client = await getClient();
    return await client.query<T>(sql, [...params]);
  } catch (err) {
    // Retry once on dropped idle connection
    if (cachedClient) {
      await cachedClient.end().catch(() => {});
      cachedClient = null;
      connectedAt = 0;
      const freshClient = await getClient();
      return await freshClient.query<T>(sql, [...params]);
    }
    throw err;
  }
}
