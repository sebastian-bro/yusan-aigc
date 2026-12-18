// Three-tier atomic data purge service (USER_SELF, ADMIN_BUSINESS, ADMIN_FACTORY) with dual verification.
import {
  isValidPurgePhrase,
  type PurgeExecutionStep,
  type PurgeMode,
  type PurgeResult,
} from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import { verifyPassword } from './password.js';

export interface PurgeUserCredential {
  id: string;
  role: 'ADMIN' | 'USER';
  passwordHash: string;
}

export interface PurgeDatabasePort {
  findUserCredential(userId: string): Promise<PurgeUserCredential | null>;
  purgeUserRecords(userId: string): Promise<number>;
  truncateBusinessTables(): Promise<number>;
  truncateAllTablesAndResetFactory(): Promise<number>;
}

export interface PurgeQueuePort {
  removeUserJobs(userId: string): Promise<number>;
  drainAndObliterate(): Promise<number>;
}

export interface PurgeStoragePort {
  deletePrefix(prefix: string): Promise<number>;
}

export interface PurgeCachePort {
  flushUserCache(userId: string): Promise<number>;
  flushAllNamespaceAndSessions(): Promise<number>;
}

export interface PurgeDependencies {
  db: PurgeDatabasePort;
  queue: PurgeQueuePort;
  storage: PurgeStoragePort;
  cache: PurgeCachePort;
  now?: () => number;
}

export interface AuthenticatedPurgeInput {
  mode: PurgeMode;
  actorUserId: string;
  password: string;
  confirmPhrase: string;
}

export interface CliPurgeInput {
  mode: 'ADMIN_BUSINESS' | 'ADMIN_FACTORY';
  confirmToken: string;
}

export class PurgeService {
  private readonly deps: PurgeDependencies;
  private readonly now: () => number;
  private inProgress = false;

  constructor(deps: PurgeDependencies) {
    this.deps = deps;
    this.now = deps.now ?? (() => Date.now());
  }

  private async verifyDualCredentials(input: AuthenticatedPurgeInput): Promise<void> {
    if (!isValidPurgePhrase(input.mode, input.confirmPhrase)) {
      throw new AppError('PURGE_CONFIRMATION_INVALID');
    }
    const actor = await this.deps.db.findUserCredential(input.actorUserId);
    if (!actor) throw new AppError('UNAUTHORIZED');
    const passwordOk = await verifyPassword(input.password, actor.passwordHash);
    if (!passwordOk) throw new AppError('PURGE_CONFIRMATION_INVALID');
    if (input.mode !== 'USER_SELF' && actor.role !== 'ADMIN') {
      throw new AppError('ADMIN_ONLY', '仅管理员可执行全局销毁或恢复出厂操作。');
    }
  }

  async executeAuthenticatedPurge(input: AuthenticatedPurgeInput): Promise<PurgeResult> {
    await this.verifyDualCredentials(input);
    return this.runLockedPipeline(input.mode, input.actorUserId);
  }

  async executeCliPurge(input: CliPurgeInput): Promise<PurgeResult> {
    if (input.confirmToken.trim() !== 'DESTROY_ALL') {
      throw new AppError('PURGE_CONFIRMATION_INVALID', '请传入 --confirm=DESTROY_ALL 以确认服务器急救销毁。');
    }
    return this.runLockedPipeline(input.mode);
  }

  private async runLockedPipeline(mode: PurgeMode, userId?: string): Promise<PurgeResult> {
    if (this.inProgress) throw new AppError('PURGE_IN_PROGRESS');
    this.inProgress = true;
    const startedAt = this.now();
    try {
      const steps =
        mode === 'USER_SELF'
          ? await this.runUserPurgeSteps(userId ?? '')
          : await this.runGlobalPurgeSteps(mode);
      return {
        mode,
        executedAt: new Date(this.now()).toISOString(),
        durationMs: Math.max(0, this.now() - startedAt),
        steps,
        summaryZh: this.buildSummary(mode),
      };
    } finally {
      this.inProgress = false;
    }
  }

  private async runUserPurgeSteps(userId: string): Promise<PurgeExecutionStep[]> {
    const removedJobs = await this.deps.queue.removeUserJobs(userId);
    const removedObjects = await this.deps.storage.deletePrefix(`users/${userId}/`);
    const removedRows = await this.deps.db.purgeUserRecords(userId);
    const removedCache = await this.deps.cache.flushUserCache(userId);
    return [
      { step: 'STOP_QUEUES', status: 'COMPLETED', removedCount: removedJobs, detailZh: '已停止并移除当前账号排队任务。' },
      { step: 'PURGE_STORAGE', status: 'COMPLETED', removedCount: removedObjects, detailZh: '已物理清空当前账号对象存储文件。' },
      { step: 'TRUNCATE_DB', status: 'COMPLETED', removedCount: removedRows, detailZh: '已级联删除名下作品、生成图片与上传素材记录。' },
      { step: 'FLUSH_REDIS', status: 'COMPLETED', removedCount: removedCache, detailZh: '已清理当前账号缓存与进度通道。' },
    ];
  }

  private async runGlobalPurgeSteps(
    mode: 'ADMIN_BUSINESS' | 'ADMIN_FACTORY',
  ): Promise<PurgeExecutionStep[]> {
    const removedJobs = await this.deps.queue.drainAndObliterate();
    const removedObjects = await this.deps.storage.deletePrefix('users/');
    const removedRows =
      mode === 'ADMIN_FACTORY'
        ? await this.deps.db.truncateAllTablesAndResetFactory()
        : await this.deps.db.truncateBusinessTables();
    const removedCache = await this.deps.cache.flushAllNamespaceAndSessions();
    const steps: PurgeExecutionStep[] = [
      { step: 'STOP_QUEUES', status: 'COMPLETED', removedCount: removedJobs, detailZh: '已暂停并彻底清空 BullMQ 全部队列任务。' },
      { step: 'PURGE_STORAGE', status: 'COMPLETED', removedCount: removedObjects, detailZh: '已物理清空业务对象存储文件，无孤儿文件残留。' },
      {
        step: 'TRUNCATE_DB',
        status: 'COMPLETED',
        removedCount: removedRows,
        detailZh:
          mode === 'ADMIN_FACTORY'
            ? '已清空全库业务与账号表并重置系统初始化状态。'
            : '已截断全部业务数据表并保留管理员账号与系统模板。',
      },
      { step: 'FLUSH_REDIS', status: 'COMPLETED', removedCount: removedCache, detailZh: '已清空御三命名空间缓存并吊销全部在线会话。' },
    ];
    if (mode === 'ADMIN_FACTORY') {
      steps.push({ step: 'RESET_INIT', status: 'COMPLETED', detailZh: '系统已恢复至首次安装向导状态。' });
    }
    return steps;
  }

  private buildSummary(mode: PurgeMode): string {
    if (mode === 'USER_SELF') {
      return '您名下的所有作品、上传素材与生成图片/视频已彻底清空。';
    }
    if (mode === 'ADMIN_BUSINESS') {
      return '全平台业务数据已原子化销毁，管理员账号与系统默认模板已保留。';
    }
    return '系统已完成彻底恢复出厂设置，请重新进入首次安装向导完成初始化。';
  }
}
