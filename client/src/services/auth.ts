import { clearAllCache } from '@/lib/cacheManager';
import { createSessionActivity } from './sessionInactivity';

const key = 'gowifi-dev-activity';
const activity = createSessionActivity(localStorage, key);
let stopWatching: (() => void) | undefined;

async function post(action: string, payload: object) {
  const response = await fetch('/api/auth/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || 'Falha na autenticação.');
  return result;
}

export async function signIn(email: string, password: string, newPassword?: string) {
  const result = await post('login', { email, password, newPassword });
  if (result.mustChange) return { mustChange: true };
  activity.clear();
  activity.authStorage.setItem(key, 'active');
  return { mustChange: false };
}

export function signOutUser() {
  stopWatching?.();
  stopWatching = undefined;
  activity.clear();
  clearAllCache();
  fetch('/api/auth/logout', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', keepalive: true,
  }).catch(() => console.warn('Não foi possível comunicar o encerramento da sessão.'));
  window.location.replace('/login');
}

export function watchSession() {
  if (!activity.authStorage.getItem(key)) {
    signOutUser();
    return;
  }
  stopWatching = activity.watch(signOutUser, () => {
    fetch('/api/auth/activity', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    }).then(response => {
      if (response.status === 401) signOutUser();
    }).catch(() => {});
  });
  return stopWatching;
}

export async function updatePasswordWithToken(password: string) {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
  await post('reset', { password, token });
  activity.clear();
  clearAllCache();
  window.history.replaceState(null, '', '/reset-password');
}
