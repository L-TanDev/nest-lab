export function validateEnv(config: Record<string, unknown>) {
  const port = Number(config.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${String(config.PORT)}`);
  }

  const dbPort = Number(config.DB_PORT ?? 5432);
  if (!Number.isInteger(dbPort) || dbPort < 1 || dbPort > 65535) {
    throw new Error(`Invalid DB_PORT: ${String(config.DB_PORT)}`);
  }

  return {
    ...config,
    PORT: String(port),
    DB_PORT: String(dbPort),
  };
}
