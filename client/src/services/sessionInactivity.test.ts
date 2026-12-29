import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSessionActivity } from './sessionInactivity';

const hour = 60 * 60 * 1000;
const key = 'gowifi-dev-activity';
const activityKey = key + '-last-activity';
const storage = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
} as unknown as Storage;

const redirect = vi.fn();
const requests = vi.fn(async (url: string) => {
  if (url.endsWith('/login')) return Response.json({ user: { id: 'test-user' } });
  return new Response(null, { status: 204 });
});

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
  storage.clear();
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, visibilityState: 'visible' }));
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    location: { href: 'https://example.org/', replace: redirect },
    localStorage,
  }));
  vi.stubGlobal('fetch', requests);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function click() {
  const event = new Event('click', { cancelable: true });
  Object.defineProperty(event, 'isTrusted', { value: true });
  return document.dispatchEvent(event);
}

describe('Sessão por inatividade', () => {
  it('encerra a sessão e volta ao login após uma hora sem atividade', async () => {
    const { signIn, watchSession } = await import('./auth');
    await signIn('test@example.org', 'password');
    watchSession();
    await vi.advanceTimersByTimeAsync(hour - 1);
    expect(redirect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(redirect).toHaveBeenCalledWith('/login');
    expect(storage.has(key)).toBe(false);
    expect(storage.has(activityKey)).toBe(false);
    expect(requests).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ keepalive: true }));
  });

  it('descarta a sessão ao reabrir cinco dias depois', async () => {
    localStorage.setItem(key, 'active');
    localStorage.setItem(activityKey, String(Date.now() - 5 * 24 * hour));
    const { watchSession } = await import('./auth');
    watchSession();
    expect(redirect).toHaveBeenCalledWith('/login');
    expect(storage.has(key)).toBe(false);
  });

  it('mantém o prazo original ao recarregar e renovar o token', () => {
    const { authStorage } = createSessionActivity(localStorage, key);
    authStorage.setItem(key, 'session');
    vi.advanceTimersByTime(hour - 1);
    const restored = createSessionActivity(localStorage, key);
    expect(restored.authStorage.getItem(key)).toBe('session');
    restored.authStorage.setItem(key, 'refreshed');
    vi.advanceTimersByTime(1);
    expect(restored.authStorage.getItem(key)).toBeNull();
  });

  it('reinicia a contagem com um clique, inclusive para outra aba', () => {
    const activity = createSessionActivity(localStorage, key);
    activity.authStorage.setItem(key, 'session');
    const expire = vi.fn();
    const stop = activity.watch(expire);
    vi.advanceTimersByTime(hour / 2);
    click();
    stop();
    createSessionActivity(localStorage, key).watch(expire);
    vi.advanceTimersByTime(hour - 1);
    expect(expire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(expire).toHaveBeenCalledOnce();
  });

  it.each(['pageshow', 'focus', 'visibilitychange', 'click'])('verifica o prazo após suspensão com %s', event => {
    const activity = createSessionActivity(localStorage, key);
    activity.authStorage.setItem(key, 'session');
    const expire = vi.fn();
    activity.watch(expire);
    vi.setSystemTime(Date.now() + hour);
    if (event === 'click') expect(click()).toBe(false);
    else if (event === 'visibilitychange') document.dispatchEvent(new Event(event));
    else window.dispatchEvent(new Event(event));
    expect(expire).toHaveBeenCalledOnce();
  });

  it.each([null, 'invalid', 'Infinity'])('rejeita uma sessão com registro de atividade %s', timestamp => {
    localStorage.setItem(key, 'session');
    if (timestamp) localStorage.setItem(activityKey, timestamp);
    expect(createSessionActivity(localStorage, key).authStorage.getItem(key)).toBeNull();
  });
});
