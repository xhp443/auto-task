/**
 * 只执行一次，并缓存返回的 Promise
 */
export function lazyAsync<T>(run: () => Promise<T>) {
  let task: Promise<T> | undefined

  return () => (task ??= run())
}
