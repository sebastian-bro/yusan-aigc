// Offline unit tests for PurgeService dual verification and exact 4-step/5-step execution order.
import { describe, expect, it } from 'vitest';
import { PURGE_CONFIRM_PHRASES } from '@yusan/shared';
import { parseOpsPurgeArgs } from '../src/cli/ops-purge-args.js';
import { hashPassword } from '../src/services/password.js';
import { PurgeService, type PurgeDependencies } from '../src/services/purge.service.js';

function createPurgeHarness(userHash: string, adminHash: string) {
  const trace: string[] = [];
  const deps: PurgeDependencies = {
    db: {
      findUserCredential: async (id) => {
        if (id === 'u_user') return { id, role: 'USER', passwordHash: userHash };
        if (id === 'u_admin') return { id, role: 'ADMIN', passwordHash: adminHash };
        return null;
      },
      purgeUserRecords: async (userId) => {
        trace.push(`DB:PURGE_USER:${userId}`);
        return 12;
      },
      truncateBusinessTables: async () => {
        trace.push('DB:TRUNCATE_BUSINESS');
        return 25;
      },
      truncateAllTablesAndResetFactory: async () => {
        trace.push('DB:TRUNCATE_FACTORY');
        return 10;
      },
    },
    queue: {
      removeUserJobs: async (userId) => {
        trace.push(`QUEUE:REMOVE_USER:${userId}`);
        return 2;
      },
      drainAndObliterate: async () => {
        trace.push('QUEUE:DRAIN_ALL');
        return 9;
      },
    },
    storage: {
      deletePrefix: async (prefix) => {
        trace.push(`STORAGE:DELETE:${prefix}`);
        return 7;
      },
    },
    cache: {
      flushUserCache: async (userId) => {
        trace.push(`REDIS:FLUSH_USER:${userId}`);
        return 4;
      },
      flushAllNamespaceAndSessions: async () => {
        trace.push('REDIS:FLUSH_ALL');
        return 30;
      },
    },
  };
  return { trace, service: new PurgeService(deps) };
}

describe('PurgeService', () => {
  it('rejects mismatched password, wrong confirm phrase, and non-admin global purge with zero side effects', async () => {
    const userHash = await hashPassword('UserPass123!');
    const adminHash = await hashPassword('AdminPass123!');
    const { trace, service } = createPurgeHarness(userHash, adminHash);

    await expect(
      service.executeAuthenticatedPurge({
        mode: 'USER_SELF',
        actorUserId: 'u_user',
        password: 'WrongPassword!',
        confirmPhrase: PURGE_CONFIRM_PHRASES.USER_SELF,
      }),
    ).rejects.toMatchObject({ code: 'PURGE_CONFIRMATION_INVALID' });

    await expect(
      service.executeAuthenticatedPurge({
        mode: 'ADMIN_BUSINESS',
        actorUserId: 'u_admin',
        password: 'AdminPass123!',
        confirmPhrase: '错误口令',
      }),
    ).rejects.toMatchObject({ code: 'PURGE_CONFIRMATION_INVALID' });

    await expect(
      service.executeAuthenticatedPurge({
        mode: 'ADMIN_FACTORY',
        actorUserId: 'u_user',
        password: 'UserPass123!',
        confirmPhrase: PURGE_CONFIRM_PHRASES.ADMIN_FACTORY,
      }),
    ).rejects.toMatchObject({ code: 'ADMIN_ONLY' });

    expect(trace).toEqual([]);
  });

  it('executes exact 4-step order for USER_SELF under users/<id>/', async () => {
    const userHash = await hashPassword('UserPass123!');
    const adminHash = await hashPassword('AdminPass123!');
    const { trace, service } = createPurgeHarness(userHash, adminHash);

    const result = await service.executeAuthenticatedPurge({
      mode: 'USER_SELF',
      actorUserId: 'u_user',
      password: 'UserPass123!',
      confirmPhrase: PURGE_CONFIRM_PHRASES.USER_SELF,
    });

    expect(trace).toEqual([
      'QUEUE:REMOVE_USER:u_user',
      'STORAGE:DELETE:users/u_user/',
      'DB:PURGE_USER:u_user',
      'REDIS:FLUSH_USER:u_user',
    ]);
    expect(result.steps.map((s) => s.step)).toEqual([
      'STOP_QUEUES',
      'PURGE_STORAGE',
      'TRUNCATE_DB',
      'FLUSH_REDIS',
    ]);
  });

  it('executes exact 4-step order for ADMIN_BUSINESS and 5-step order for ADMIN_FACTORY', async () => {
    const userHash = await hashPassword('UserPass123!');
    const adminHash = await hashPassword('AdminPass123!');
    const business = createPurgeHarness(userHash, adminHash);

    const bizRes = await business.service.executeAuthenticatedPurge({
      mode: 'ADMIN_BUSINESS',
      actorUserId: 'u_admin',
      password: 'AdminPass123!',
      confirmPhrase: PURGE_CONFIRM_PHRASES.ADMIN_BUSINESS,
    });
    expect(business.trace).toEqual([
      'QUEUE:DRAIN_ALL',
      'STORAGE:DELETE:users/',
      'DB:TRUNCATE_BUSINESS',
      'REDIS:FLUSH_ALL',
    ]);
    expect(bizRes.steps.map((s) => s.step)).toEqual([
      'STOP_QUEUES',
      'PURGE_STORAGE',
      'TRUNCATE_DB',
      'FLUSH_REDIS',
    ]);

    const factory = createPurgeHarness(userHash, adminHash);
    const facRes = await factory.service.executeAuthenticatedPurge({
      mode: 'ADMIN_FACTORY',
      actorUserId: 'u_admin',
      password: 'AdminPass123!',
      confirmPhrase: PURGE_CONFIRM_PHRASES.ADMIN_FACTORY,
    });
    expect(factory.trace).toEqual([
      'QUEUE:DRAIN_ALL',
      'STORAGE:DELETE:users/',
      'DB:TRUNCATE_FACTORY',
      'REDIS:FLUSH_ALL',
    ]);
    expect(facRes.steps.map((s) => s.step)).toEqual([
      'STOP_QUEUES',
      'PURGE_STORAGE',
      'TRUNCATE_DB',
      'FLUSH_REDIS',
      'RESET_INIT',
    ]);
  });

  it('validates emergency CLI purge flags and confirm token', async () => {
    const userHash = await hashPassword('UserPass123!');
    const adminHash = await hashPassword('AdminPass123!');
    const { trace, service } = createPurgeHarness(userHash, adminHash);

    expect(parseOpsPurgeArgs(['--mode=factory', '--confirm=DESTROY_ALL'])).toEqual({
      mode: 'ADMIN_FACTORY',
      confirmToken: 'DESTROY_ALL',
    });

    await expect(
      service.executeCliPurge({ mode: 'ADMIN_BUSINESS', confirmToken: 'NOPE' }),
    ).rejects.toMatchObject({ code: 'PURGE_CONFIRMATION_INVALID' });

    const res = await service.executeCliPurge({
      mode: 'ADMIN_BUSINESS',
      confirmToken: 'DESTROY_ALL',
    });
    expect(res.mode).toBe('ADMIN_BUSINESS');
    expect(trace).toHaveLength(4);
  });
});
