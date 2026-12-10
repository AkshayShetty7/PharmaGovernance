import { query } from "../db.js";

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const res = await query<{ value: T }>(
    "SELECT value FROM app_settings WHERE key = $1",
    [key],
  );
  return res.rows[0] ? res.rows[0].value : fallback;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  await query(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}
