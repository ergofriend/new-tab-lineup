// Browser APIs can finish out of order and generally cannot be aborted.
// Check the returned predicate after awaiting a read, before applying its result.
export function createRequestGuard() {
  let version = 0;
  return {
    begin() {
      const request = ++version;
      return () => request === version;
    },
    invalidate() {
      version++;
    },
  };
}
