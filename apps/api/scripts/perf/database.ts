/**
 * The performance scripts empty and refill tables, so they only ever touch one
 * database: `karmacircle_perf` on this computer.
 */
export const PERF_DATABASE_URL =
  process.env.PERF_DATABASE_URL ??
  "postgresql://localhost:5432/karmacircle_perf";

export function assertPerfDatabase(url: string): void {
  const { hostname, pathname } = new URL(url);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  if (!local || pathname !== "/karmacircle_perf") {
    throw new Error(
      `Refusing to use '${pathname.slice(1)}' on '${hostname}': the performance scripts only touch a local karmacircle_perf.`,
    );
  }
}
