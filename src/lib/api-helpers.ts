/**
 * IMP-34-BE-09: общие помощники для API-роутов (гигиена вебхуков).
 *
 *  - readTextLimited / readJsonLimited — чтение тела с потолком размера
 *    (content-length + проверка фактической длины), чтобы публичные вебхуки
 *    не парсили неограниченные тела;
 *  - parseTake — разбор ?take=N с потолком (единая логика для всех роутов);
 *  - withLock — цепочка промисов по ключу (мьютекс на диалог) для роутов,
 *    которым нужен тот же принцип, что и у withConversationLock в webhook.ts.
 */

/** Тело запроса больше лимита (роут отвечает 413) */
export class BodyTooLargeError extends Error {
  /** строковый код — роуты проверяют `'code' in e` без зависимости от instanceof (HMR/бандлы) */
  readonly code = 'body_too_large';
  constructor() {
    super('Слишком большое тело');
    this.name = 'BodyTooLargeError';
  }
}

const DEFAULT_MAX_BYTES = 64 * 1024;

/**
 * Прочитать тело запроса как текст с потолком maxBytes.
 * Сначала смотрим content-length (дешёвая отсечка без чтения), затем
 * проверяем фактическую длину — заголовку доверять нельзя.
 * Бросает BodyTooLargeError ('Слишком большое тело').
 */
export async function readTextLimited(req: Request, maxBytes = DEFAULT_MAX_BYTES): Promise<string> {
  const declared = Number(req.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BodyTooLargeError();
  }
  const text = await req.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new BodyTooLargeError();
  }
  return text;
}

/**
 * Прочитать и разобрать JSON из тела запроса с потолком maxBytes.
 * Бросает BodyTooLargeError (→ 413) и SyntaxError на битом JSON (→ обработчик роута).
 */
export async function readJsonLimited(req: Request, maxBytes = DEFAULT_MAX_BYTES): Promise<unknown> {
  return JSON.parse(await readTextLimited(req, maxBytes)) as unknown;
}

/** Проверка «тело слишком большое» без instanceof (код ошибки в свойстве code) */
export function isBodyTooLarge(e: unknown): boolean {
  return e instanceof BodyTooLargeError || (!!e && typeof e === 'object' && 'code' in e && (e as { code?: unknown }).code === 'body_too_large');
}

/**
 * ?take=N: положительное целое не выше max, иначе fallback.
 * Заменяет копипасту «Number.isFinite(...) && > 0 ? Math.min(Math.floor(...), MAX) : ...» в роутах.
 */
export function parseTake(sp: URLSearchParams, fallback: number, max: number): number {
  const raw = Number(sp.get('take') ?? '');
  return Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), max) : fallback;
}

/**
 * IMP-34-BE-16: мьютекс по ключу на основе цепочки промисов.
 * Вызовы с одним ключом выполняются строго последовательно (каждый ждёт
 * завершения предыдущего); ошибки предыдущего звена не блокируют следующее.
 * Ключ удаляется из map, когда цепочка опустела. map передаётся вызывающим
 * кодом (module-level Map в роуте) — помощник сам ничего не хранит в globalThis.
 */
export function withLock<T>(map: Map<string, Promise<unknown>>, key: string, fn: () => Promise<T>): Promise<T> {
  const prev = map.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const stored = next.catch(() => {});
  map.set(key, stored);
  stored.finally(() => {
    if (map.get(key) === stored) map.delete(key);
  });
  return next;
}
