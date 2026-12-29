const INACTIVITY_TIMEOUT = 60 * 60 * 1000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'click', 'scroll', 'touchstart', 'wheel'];

export function createSessionActivity(storage: Storage, sessionKey: string) {
  const activityKey = sessionKey + '-last-activity';

  function remainingTime() {
    const lastActivity = Number(storage.getItem(activityKey));
    const elapsed = Date.now() - lastActivity;
    if (!Number.isFinite(lastActivity) || lastActivity <= 0 || elapsed < 0 || !storage.getItem(sessionKey)) return 0;
    return Math.max(0, INACTIVITY_TIMEOUT - elapsed);
  }

  function clear() {
    storage.removeItem(sessionKey);
    storage.removeItem(activityKey);
  }

  // Only an activity marker is kept locally. The session cookie is HttpOnly.
  const authStorage = {
    getItem(key: string) {
      if (key === sessionKey && !remainingTime()) {
        clear();
        return null;
      }
      return storage.getItem(key);
    },
    setItem(key: string, value: string) {
      // Only the first save starts the clock. Token refreshes must preserve it.
      if (key === sessionKey && !storage.getItem(sessionKey)) {
        storage.setItem(activityKey, String(Date.now()));
      }
      storage.setItem(key, value);
    },
    removeItem(key: string) {
      if (key === sessionKey) clear();
      else storage.removeItem(key);
    },
  };

  function watch(onExpire: () => void, onActivity?: () => void) {
    let lastSent = 0;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    // Other tabs share the same deadline. Recheck it when a timer fires or the page resumes.
    function check() {
      if (stopped) return;
      clearTimeout(timer);
      const remaining = remainingTime();
      if (!remaining) {
        stop();
        onExpire();
        return;
      }
      timer = setTimeout(check, remaining);
    }

    function recordActivity(event: Event) {
      if (!event.isTrusted || document.hidden) return;
      if (!remainingTime()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        check();
        return;
      }
      storage.setItem(activityKey, String(Date.now()));
      if (onActivity && Date.now() - lastSent >= 30000) {
        lastSent = Date.now();
        onActivity();
      }
    }

    function onStorage(event: StorageEvent) {
      if (event.key === activityKey || event.key === sessionKey || event.key === null) check();
    }

    function stop() {
      stopped = true;
      clearTimeout(timer);
      ACTIVITY_EVENTS.forEach(event => document.removeEventListener(event, recordActivity, true));
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('storage', onStorage);
    }

    ACTIVITY_EVENTS.forEach(event => document.addEventListener(event, recordActivity, true));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    window.addEventListener('focus', check);
    window.addEventListener('storage', onStorage);
    check();
    return stop;
  }

  return { authStorage, watch, clear, hasSession: () => Boolean(storage.getItem(sessionKey)) };
}
