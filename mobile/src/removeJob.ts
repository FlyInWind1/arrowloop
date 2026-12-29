import type { api } from "./api";

type Engine = Pick<typeof api, "config" | "forgetState" | "writeConfig">;

/**
 * Takes a job and its record away. The record goes first, since the engine
 * only finds it through the job, and a job that runs right now stays.
 */
export async function removeJob(engine: Engine, name: string): Promise<void> {
  try {
    await engine.forgetState(name);
  } catch (e) {
    if ((e as { code?: string }).code === "job-running") throw e;
  }
  const config = await engine.config();
  await engine.writeConfig({ ...config, jobs: config.jobs.filter((j) => j.name !== name) });
}
