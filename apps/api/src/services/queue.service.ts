// BullMQ producer for Pure To C workflow scheduling on yusan-workflows and user/global purge cleanup.
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { WorkflowQueuePayload } from './queue-contracts.js';

export const WORKFLOW_QUEUE_NAME = 'yusan-workflows';
export type { WorkflowQueuePayload } from './queue-contracts.js';

export interface QueuePort {
  enqueueWorkflow(payload: WorkflowQueuePayload, priority?: number): Promise<string>;
  removeUserJobs(userId: string): Promise<number>;
  drainAndObliterate(): Promise<number>;
  close(): Promise<void>;
}

export class BullQueueService implements QueuePort {
  private readonly connection: Redis;
  private readonly queue: Queue<WorkflowQueuePayload>;

  constructor(redisUrl: string, prefix = 'yusan:bull') {
    this.connection = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    this.queue = new Queue<WorkflowQueuePayload>(WORKFLOW_QUEUE_NAME, {
      connection: this.connection,
      prefix,
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });
  }

  async enqueueWorkflow(payload: WorkflowQueuePayload, priority = 50): Promise<string> {
    const clamped = Math.min(100, Math.max(1, Math.round(priority)));
    const job = await this.queue.add(payload.jobType, payload, {
      jobId: payload.idempotencyKey,
      priority: clamped,
    });
    return job.id ?? payload.idempotencyKey;
  }

  async removeUserJobs(userId: string): Promise<number> {
    const jobs = await this.queue.getJobs(['waiting', 'delayed', 'prioritized', 'paused']);
    let removed = 0;
    for (const job of jobs) {
      if (job.data.userId === userId) {
        await job.remove();
        removed += 1;
      }
    }
    return removed;
  }

  async drainAndObliterate(): Promise<number> {
    const counts = (await this.queue.getJobCounts(
      'waiting',
      'delayed',
      'prioritized',
      'active',
      'paused',
    )) as Record<string, number>;
    const total = Object.values(counts).reduce((sum: number, val: number) => sum + val, 0);
    await this.queue.pause();
    await this.queue.drain(true);
    await this.queue.obliterate({ force: true });
    await this.queue.resume();
    return total;
  }

  async close(): Promise<void> {
    await this.queue.close();
    await this.connection.quit();
  }
}
