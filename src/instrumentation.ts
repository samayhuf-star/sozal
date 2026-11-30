export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startWorker } = await import("./lib/jobs/worker");
  await startWorker();
  const { refreshSettingsCache } = await import("./lib/settings");
  await refreshSettingsCache().catch(() => undefined);
}
