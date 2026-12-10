/* eslint-disable no-console */
type LogFields = Record<string, unknown>;

function format(level: string, message: string, fields?: LogFields): string {
  const ts = new Date().toISOString();
  const extra = fields ? ` ${JSON.stringify(fields)}` : "";
  return `[${ts}] [${level}] ${message}${extra}`;
}

export const logger = {
  info(message: string, fields?: LogFields) {
    console.log(format("INFO", message, fields));
  },
  warn(message: string, fields?: LogFields) {
    console.warn(format("WARN", message, fields));
  },
  error(message: string, err?: unknown, fields?: LogFields) {
    console.error(format("ERROR", message, fields));
    if (err) console.error(err);
  },
  debug(message: string, fields?: LogFields) {
    if (process.env.NODE_ENV !== "production") {
      console.debug(format("DEBUG", message, fields));
    }
  },
};
