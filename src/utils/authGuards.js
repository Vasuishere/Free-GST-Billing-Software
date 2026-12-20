const beforeLogoutGuards = new Set();

export function registerBeforeLogout(guardFn) {
  if (typeof guardFn !== 'function') return () => {};
  beforeLogoutGuards.add(guardFn);
  return () => beforeLogoutGuards.delete(guardFn);
}

export async function runBeforeLogoutGuards() {
  for (const guard of [...beforeLogoutGuards]) {
    const allowed = await guard();
    if (!allowed) return false;
  }
  return true;
}
