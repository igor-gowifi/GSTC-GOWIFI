import postgres from 'postgres';

const { PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD } = process.env;
if (!PGHOST || !PGPORT || !PGDATABASE || !PGUSER || !PGPASSWORD) {
  throw new Error('Configuração do PostgreSQL incompleta.');
}

export const sql = postgres({
  host: PGHOST,
  port: Number(PGPORT),
  database: PGDATABASE,
  username: PGUSER,
  password: PGPASSWORD,
  max: 10,
  connect_timeout: 8,
  idle_timeout: 30,
  connection: { application_name: 'gowifi-data-dev' },
  types: {
    // Preserve calendar dates and the numeric IDs expected by the UI.
    calendarDate: { to: 1082, from: [1082], parse: String, serialize: String },
    integer: { to: 20, from: [20], parse: Number, serialize: String },
    decimal: { to: 1700, from: [1700], parse: Number, serialize: String },
    timestamp: { to: 1184, from: [1184], parse: (value: string) => new Date(value).toISOString(), serialize: String },
  },
});

// postgres.js exposes a callable transaction tag, but its Omit-based declaration drops call signatures.
export type Transaction = postgres.TransactionSql & {
  (template: TemplateStringsArray, ...values: (string | number | postgres.Helper<object>)[]): postgres.PendingQuery<postgres.Row[]>;
  (row: object): postgres.Helper<object>;
};
