export function invitationDestination(value: string | null): string | null {
  if (!value || !value.startsWith('/accept-invitation?') || value.startsWith('//')) return null;
  try {
    const url = new URL(value, window.location.origin);
    const token = url.searchParams.get('token')?.trim() ?? '';
    return url.origin === window.location.origin &&
      url.pathname === '/accept-invitation' &&
      token.length > 0
      ? url.pathname + url.search
      : null;
  } catch {
    return null;
  }
}

export function authenticationUrl(path: '/login' | '/register', destination: string): string {
  return `${path}?next=${encodeURIComponent(destination)}`;
}
