// Клиентский helper для запросов к API.
//
// Аутентификация двойная:
//  1) cookie bstudio_session (обычный режим);
//  2) Bearer-токен в localStorage (когда cookie заблокированы —
//     например, приложение открыто в iframe с запретом сторонних cookie).

const TOKEN_KEY = 'bstudio_token';

export function getAuthToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // localStorage недоступен — останется только cookie
  }
}

export function clearAuthToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

/** Таймаут запроса по умолчанию (IMP-34-FE-28) */
const DEFAULT_TIMEOUT_MS = 30_000;

export async function api<T>(
  url: string,
  options?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  // IMP-34-FE-28: таймаут по умолчанию 30с — зависший fetch больше не держит
  // кнопку «Сохраняю…» вечностью. signal вызывающего приоритетнее: тогда
  // таймаут не подмешивается (иначе abort «чужого» сигнала был бы неотличим от таймаута).
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: callerSignal, ...rest } = options ?? {};
  let timeoutSignal: AbortSignal | undefined;
  if (!callerSignal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    timeoutSignal = AbortSignal.timeout(timeoutMs);
  }
  const signal = callerSignal ?? timeoutSignal;

  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((rest.headers as Record<string, string>) ?? {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(url, { ...rest, headers, signal });
  } catch (e) {
    // IMP-34-FE-28: таймаут — это не HTTP-статус, поэтому status: 0 (сеть/abort);
    // имя AbortError сохраняем, чтобы вызывающий код мог отличить отмену от прочих сбоев
    if (e instanceof Error && e.name === 'AbortError') {
      throw Object.assign(new Error('Превышено время ожидания ответа'), {
        status: 0,
        name: 'AbortError',
      });
    }
    throw e;
  }

  // Потеряли авторизацию не на форме входа — сбрасываем токен и уводим на экран входа.
  // IMP-34-FE-28: исключение — ТОЛЬКО login/register (там 401 = «неверный пароль»,
  // а не потеря сессии). /api/auth/me и /api/auth/password 401 обрабатывают как
  // остальные маршруты: токен очищается, слушатель bstudio:unauthorized показывает экран входа.
  if (res.status === 401 && !url.startsWith('/api/auth/login') && !url.startsWith('/api/auth/register')) {
    clearAuthToken();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('bstudio:unauthorized'));
    }
  }

  let data: unknown = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    const msg =
      (data as { error?: string })?.error ||
      `Ошибка запроса (${res.status})`;
    // IMP-FE22-15: status — аддитивно (DemoChat отличает 429 от прочих сбоев)
    throw Object.assign(new Error(msg), { status: res.status });
  }
  return data as T;
}
