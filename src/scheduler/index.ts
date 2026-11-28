import { Cron } from 'croner';
import type { Config } from '../config/types.ts';
import type { RunJobDeps } from './runJob.ts';
import { runJob } from './runJob.ts';

export { runJob } from './runJob.ts';

/**
 * Register a cron job for every schedule in `config.schedules`.
 *
 * Each task runs in Asia/Jerusalem timezone and uses `runJob` to fetch
 * the route and push the train list to the owner via Signal.
 *
 * @param config  Validated application configuration.
 * @param deps    Injected runtime dependencies (same shape as RunJobDeps).
 * @returns       Array of `Cron` jobs (one per schedule entry).
 *                The caller can call `.stop()` on each task for graceful shutdown.
 */
export function startScheduler(config: Config, deps: RunJobDeps): Cron[] {
  const tasks: Cron[] = [];

  for (const schedule of config.schedules) {
    // croner (not node-cron): node-cron 4 sets one long setTimeout to the next
    // run and silently skips it if the timer wakes even 1s late, which happens
    // when the host's wall clock is stepped. croner waits in <=30s chunks and
    // re-reads the clock each time, so a stepped clock can't drop a run.
    const task = new Cron(
      schedule.cron,
      { timezone: 'Asia/Jerusalem', mode: '5-or-6-parts' },
      () => {
        // Fire-and-forget: runJob never throws out of its handler.
        void runJob(schedule, config, deps);
      },
    );
    tasks.push(task);
  }

  return tasks;
}
