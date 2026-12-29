import postgres from 'postgres';

const { PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD } = process.env;
if (!PGHOST || !PGPORT || !PGDATABASE || !PGUSER || !PGPASSWORD) {
  throw new Error('Conexão da autenticação incompleta.');
}

export const db = postgres({
  host: PGHOST, port: Number(PGPORT), database: PGDATABASE, username: PGUSER, password: PGPASSWORD,
  max: 8, connect_timeout: 8, idle_timeout: 30, connection: { application_name: 'gowifi-auth-dev' },
});

export async function initialize() {
  await db`
    CREATE TABLE IF NOT EXISTS accounts (
      id uuid PRIMARY KEY,
      email text UNIQUE NOT NULL CHECK (email = lower(btrim(email))),
      name text NOT NULL,
      password_hash text NOT NULL,
      must_change boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      last_sign_in_at timestamptz,
      disabled boolean NOT NULL DEFAULT false
    )
  `;
  await db`
    CREATE TABLE IF NOT EXISTS access_roles (
      account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
      application text NOT NULL,
      role text NOT NULL CHECK (role IN ('adminmaster','admin','analista','tecnico')),
      PRIMARY KEY (account_id, application)
    )
  `;
  await db`
    CREATE TABLE IF NOT EXISTS sessions (
      digest text PRIMARY KEY,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      application text NOT NULL,
      last_activity timestamptz NOT NULL DEFAULT now()
    )
  `;
  await db`
    CREATE TABLE IF NOT EXISTS password_resets (
      digest text PRIMARY KEY,
      account_id uuid UNIQUE NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL
    )
  `;
}
