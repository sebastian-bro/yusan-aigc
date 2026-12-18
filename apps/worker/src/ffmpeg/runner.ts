// Safe child_process.spawn FFmpeg executor with timeout enforcement and temp-dir cleanup.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildConcatArgs,
  buildCoverArgs,
  buildPostProdArgs,
  type ConcatOptions,
  type CoverExtractOptions,
  type PostProdOptions,
} from './command-builder.js';

const MAX_STDERR_CHARS = 8192;

export interface FfmpegRunOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  cwd?: string;
}

export interface FfmpegRunResult {
  args: readonly string[];
  stderr: string;
  durationMs: number;
}

export interface FfmpegExecutor {
  run(args: readonly string[], options?: FfmpegRunOptions): Promise<FfmpegRunResult>;
  extractCover(options: CoverExtractOptions, runOptions?: FfmpegRunOptions): Promise<FfmpegRunResult>;
  concatShots(options: ConcatOptions, runOptions?: FfmpegRunOptions): Promise<FfmpegRunResult>;
  postProduce(options: PostProdOptions, runOptions?: FfmpegRunOptions): Promise<FfmpegRunResult>;
  withTempWorkspace<T>(prefix: string, task: (dir: string) => Promise<T>): Promise<T>;
}

export interface SpawnFfmpegRunnerOptions {
  ffmpegPath?: string;
  defaultTimeoutMs?: number;
}

function appendBounded(current: string, chunk: string): string {
  const combined = current + chunk;
  if (combined.length <= MAX_STDERR_CHARS) {
    return combined;
  }
  return combined.slice(combined.length - MAX_STDERR_CHARS);
}

function terminateChild(proc: ReturnType<typeof spawn>): void {
  proc.kill('SIGTERM');
  const hardKill = setTimeout(() => {
    if (!proc.killed) {
      proc.kill('SIGKILL');
    }
  }, 3000);
  hardKill.unref();
}

function handleProcessClose(
  code: number | null,
  timedOut: boolean,
  timeoutMs: number,
  stderr: string,
  finish: (err?: Error) => void,
): void {
  if (timedOut) {
    finish(new Error(`FFmpeg execution timed out after ${timeoutMs}ms`));
  } else if (code !== 0) {
    finish(new Error(`FFmpeg exited with code ${String(code)}: ${stderr.trim()}`));
  } else {
    finish();
  }
}

function executeFfmpegProcess(
  binaryPath: string,
  args: readonly string[],
  timeoutMs: number,
  options: FfmpegRunOptions,
): Promise<FfmpegRunResult> {
  const startedAt = Date.now();
  return new Promise<FfmpegRunResult>((resolve, reject) => {
    const proc = spawn(binaryPath, [...args], { shell: false, cwd: options.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const finish = (err?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve({ args, stderr, durationMs: Math.max(0, Date.now() - startedAt) });
    };
    const onAbort = (): void => {
      terminateChild(proc);
      finish(new Error('FFmpeg execution aborted'));
    };
    const timer = setTimeout(() => {
      timedOut = true;
      terminateChild(proc);
    }, timeoutMs);
    timer.unref();
    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    options.signal?.addEventListener('abort', onAbort, { once: true });
    proc.stderr.on('data', (chunk: Buffer) => { stderr = appendBounded(stderr, chunk.toString('utf8')); });
    proc.on('error', (err: Error) => finish(new Error(`Failed to spawn FFmpeg binary: ${err.message}`)));
    proc.on('close', (code: number | null) => handleProcessClose(code, timedOut, timeoutMs, stderr, finish));
  });
}

export class SpawnFfmpegRunner implements FfmpegExecutor {
  private readonly ffmpegPath: string;
  private readonly defaultTimeoutMs: number;

  constructor(options: SpawnFfmpegRunnerOptions = {}) {
    this.ffmpegPath = options.ffmpegPath ?? 'ffmpeg';
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 180_000;
  }

  run(args: readonly string[], options: FfmpegRunOptions = {}): Promise<FfmpegRunResult> {
    const timeoutMs = Math.max(1000, options.timeoutMs ?? this.defaultTimeoutMs);
    return executeFfmpegProcess(this.ffmpegPath, args, timeoutMs, options);
  }

  extractCover(options: CoverExtractOptions, runOptions?: FfmpegRunOptions): Promise<FfmpegRunResult> {
    return this.run(buildCoverArgs(options), runOptions);
  }

  concatShots(options: ConcatOptions, runOptions?: FfmpegRunOptions): Promise<FfmpegRunResult> {
    return this.run(buildConcatArgs(options), runOptions);
  }

  postProduce(options: PostProdOptions, runOptions?: FfmpegRunOptions): Promise<FfmpegRunResult> {
    return this.run(buildPostProdArgs(options), runOptions);
  }

  async withTempWorkspace<T>(prefix: string, task: (dir: string) => Promise<T>): Promise<T> {
    const safePrefix = prefix.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'yusan';
    const dir = await mkdtemp(join(tmpdir(), `${safePrefix}-`));
    try {
      return await task(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
