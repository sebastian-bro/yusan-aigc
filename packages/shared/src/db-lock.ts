// FIFO per-client async mutex serializing concurrent SQLite write transactions without leaking memory.
const writeTails = new WeakMap<object, Promise<void>>();

export async function runSerializedDbWrite<T>(
  lockKey: object,
  task: () => Promise<T>,
): Promise<T> {
  const previous = writeTails.get(lockKey) ?? Promise.resolve();
  let releaseCurrent: () => void = () => undefined;
  const currentDone = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const nextTail = previous.then(() => currentDone);
  writeTails.set(lockKey, nextTail);

  await previous;
  try {
    return await task();
  } finally {
    releaseCurrent();
    if (writeTails.get(lockKey) === nextTail) {
      writeTails.delete(lockKey);
    }
  }
}
