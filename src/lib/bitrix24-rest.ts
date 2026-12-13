import { db } from '@/lib/db';
import { splitTextChunks } from '@/lib/max-api';

/**
 * IMP-34-B24-1: клиент REST API Битрикс24 (исходящий вебхук).
 *
 * Схема вызова (apidocs.bitrix24.ru, проверено исследованием 34-A3):
 *   POST {portal}/rest/{userId}/{code}/{method}  тело — JSON
 *   ответ: { result, time } | ошибка: HTTP 4xx/5xx, тело { error, error_description }
 *   (error может быть пустой строкой — тогда кодом ошибки служит HTTP_<status>).
 *
 * Адрес вебхука — СЕКРЕТ (равнозначен паролю): хранится в Channel.token и никогда
 * не покидает сервер (для отображения — maskToken из '@/lib/mask').
 * Настройки канала лежат в Channel.meta (JSON, см. Bitrix24Meta ниже).
 *
 * Правила ошибок:
 *  - QUERY_LIMIT_EXCEEDED (503) → пауза ≥1 с, экспоненциальный backoff, ≤3 повторов;
 *  - OPERATION_TIME_LIMIT (429) → метод не вызывается 5 минут (карта host+method);
 *  - INVALID_CREDENTIALS / NO_AUTH_FOUND / insufficient_scope / ACCESS_DENIED (кроме
 *    отправки сообщений) → без повтора, канал получает
 *    lastStatus = 'Ошибка: проверьте вебхук и права (нужны imbot, crm, im)';
 *  - BOT_NOT_FOUND / BOT_OWNERSHIP_ERROR / BOT_TOKEN_NOT_SPECIFIED → без повтора,
 *    lastStatus = 'Нужна перерегистрация бота — переподключите канал';
 *  - HTTP 500 / сетевой сбой (status 0) → один повтор через 1,5 с;
 *  - ACCESS_DENIED на imbot.v2.Chat.Message.send (бота нет в чате) → пропускаем молча.
 * Ограничение скорости: ≤2 запроса/с на портал, всплеск 50, очередь последовательная.
 *
 * PII: в логах только идентификаторы и длины текстов, не содержимое сообщений.
 */

// ─── Типы ─────────────────────────────────────────────────────────────────────

/** IMP-34-B24-1: JSON канала Bitrix24 (Channel.meta) */
export interface Bitrix24Meta {
  /** Портал, например https://example.bitrix24.ru (без завершающего «/») */
  portal: string;
  /** ID пользователя, от имени которого работает исходящий вебхук */
  userId: string;
  /** Код исходящего вебхука */
  webhookCode: string;
  /** Секрет бота v2 (32 hex); пустая строка ⇒ бот зарегистрирован по v1 (imbot.register) */
  botToken: string;
  /** Уникальный код бота (botstudio_<channelId>_<rand4>) */
  botCode: string;
  botId?: number;
  botName?: string;
  /** fetch — события забирает poller (imbot.v2.Event.get); webhook — портал шлёт форму v1 */
  eventMode: 'fetch' | 'webhook';
  /** Курсор imbot.v2.Event.get (persist в Channel.meta после обработки батча) */
  eventOffset?: number;
  /** application_token исходящего вебхука портала (проверка формы v1) */
  applicationToken?: string;
  /** member_id портала (резервная проверка формы v1) */
  memberId?: string;
  /** Пользователь портала для уведомлений im.notify (и ASSIGNED_BY_ID лида) */
  notifyUserId?: number;
  /** ID источника лида (crm.status.list, ENTITY_ID=SOURCE) */
  sourceStatusId?: string;
}

export type B24Result<T = unknown> =
  | { ok: true; result: T; time?: unknown }
  | { ok: false; status: number; error: string; error_description?: string };

export type B24Scalar = string | number | boolean | null | undefined;

/** IMP-34-B24-1: событие imbot.v2.Event.get (в webhook-режиме все скаляры могут быть строками) */
export interface B24V2EventMessage {
  id?: B24Scalar;
  chatId?: B24Scalar;
  authorId?: B24Scalar;
  date?: B24Scalar;
  text?: B24Scalar;
  isSystem?: B24Scalar;
}

export interface B24V2EventChat {
  id?: B24Scalar;
  /** '27' — личный диалог (ID пользователя), 'chat527' — групповой чат/открытая линия */
  dialogId?: B24Scalar;
  type?: B24Scalar;
  name?: B24Scalar;
}

export interface B24V2EventUser {
  id?: B24Scalar;
  name?: B24Scalar;
  bot?: B24Scalar;
}

export interface B24V2EventData {
  bot?: { id?: B24Scalar; code?: B24Scalar };
  message?: B24V2EventMessage;
  chat?: B24V2EventChat;
  user?: B24V2EventUser;
}

export interface B24V2Event {
  eventId?: B24Scalar;
  type?: B24Scalar;
  date?: B24Scalar;
  data?: B24V2EventData;
  [key: string]: unknown;
}

export interface B24V2EventResult {
  events?: B24V2Event[];
  nextOffset?: B24Scalar;
  hasMore?: B24Scalar;
}

export interface B24Client {
  readonly meta: Bitrix24Meta;
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<B24Result<T>>;
}

export interface B24OutButton {
  id: string;
  text: string;
}

export interface B24OutMessage {
  text: string;
  buttons?: B24OutButton[];
}

export type B24RegisterResult =
  | { ok: true; botId: number; eventMode: 'fetch' | 'webhook'; botName?: string }
  | { ok: false; error: string };

export type B24CheckResult =
  | { ok: true; userId: string; name: string }
  | { ok: false; error: string };

export interface B24LeadOrder {
  id: number | string;
  number: number;
  type: string;
  clientName?: string | null;
  phone?: string | null;
  city?: string | null;
  address?: string | null;
  size?: string | null;
  wishDate?: string | null;
  comment?: string | null;
  status: string;
}

export type B24LeadResult =
  | { ok: true; leadId: number; url: string }
  | { ok: false; error: string };

// ─── Утилиты приведения типов ─────────────────────────────────────────────────

function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

function bool(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 'Y' || v === 'y' || v === 'true';
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── meta: разбор / сериализация ──────────────────────────────────────────────

/**
 * IMP-34-B24-2: разобрать Channel.meta канала Bitrix24. Нечувствителен к типам
 * (числа, записанные строками, приводятся), некорректный JSON → пустые поля.
 * Чистая функция: serialize(parse(x)) детерминирован, секреты не логируются.
 */
export function parseBitrix24Meta(raw: string | null | undefined): Bitrix24Meta {
  let obj: Record<string, unknown> = {};
  if (raw && raw.trim() !== '') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>;
    } catch {
      obj = {};
    }
  }
  const m: Bitrix24Meta = {
    portal: str(obj.portal).trim().replace(/\/+$/, ''),
    userId: str(obj.userId).trim(),
    webhookCode: str(obj.webhookCode).trim(),
    botToken: str(obj.botToken).trim(),
    botCode: str(obj.botCode).trim(),
    eventMode: obj.eventMode === 'webhook' ? 'webhook' : 'fetch',
  };
  const botId = num(obj.botId);
  if (botId !== undefined) m.botId = botId;
  const botName = str(obj.botName).trim();
  if (botName) m.botName = botName;
  const eventOffset = num(obj.eventOffset);
  if (eventOffset !== undefined) m.eventOffset = eventOffset;
  const applicationToken = str(obj.applicationToken).trim();
  if (applicationToken) m.applicationToken = applicationToken;
  const memberId = str(obj.memberId).trim();
  if (memberId) m.memberId = memberId;
  const notifyUserId = num(obj.notifyUserId);
  if (notifyUserId !== undefined) m.notifyUserId = notifyUserId;
  const sourceStatusId = str(obj.sourceStatusId).trim();
  if (sourceStatusId) m.sourceStatusId = sourceStatusId;
  return m;
}

/** IMP-34-B24-2: сериализовать meta в JSON для Channel.meta (undefined-поля опускаются) */
export function serializeBitrix24Meta(m: Bitrix24Meta): string {
  const clean: Record<string, unknown> = {
    portal: m.portal,
    userId: str(m.userId),
    webhookCode: str(m.webhookCode),
    botToken: str(m.botToken),
    botCode: str(m.botCode),
    eventMode: m.eventMode === 'webhook' ? 'webhook' : 'fetch',
  };
  if (m.botId !== undefined && m.botId !== null) clean.botId = num(m.botId);
  if (m.botName) clean.botName = m.botName;
  if (m.eventOffset !== undefined && m.eventOffset !== null) clean.eventOffset = num(m.eventOffset);
  if (m.applicationToken) clean.applicationToken = m.applicationToken;
  if (m.memberId) clean.memberId = m.memberId;
  if (m.notifyUserId !== undefined && m.notifyUserId !== null) clean.notifyUserId = num(m.notifyUserId);
  if (m.sourceStatusId) clean.sourceStatusId = m.sourceStatusId;
  return JSON.stringify(clean);
}

/**
 * IMP-34-B24-3: разобрать полный адрес исходящего вебхука
 *   https://{portal}/rest/{userId}/{code}/  →  { portal, userId, webhookCode }
 * Завершающий «/» необязателен. Пустой http разрешён только для localhost
 * (локальный мок mini-services/b24-mock); для остальных хостов — только https,
 * чтобы секрет не уходил в открытом виде.
 */
const WEBHOOK_URL_RE = /^(https:\/\/[^/\s?#]+)\/rest\/(\d+)\/([A-Za-z0-9]+)\/?$/;
const WEBHOOK_URL_LOCAL_RE = /^(http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?)\/rest\/(\d+)\/([A-Za-z0-9]+)\/?$/;

export function parseWebhookUrl(url: string | null | undefined): { portal: string; userId: string; webhookCode: string } | null {
  const s = (url ?? '').trim().replace(/\/+$/, '');
  const m = WEBHOOK_URL_RE.exec(s) ?? WEBHOOK_URL_LOCAL_RE.exec(s);
  if (!m) return null;
  return { portal: m[1], userId: m[2], webhookCode: m[3] };
}

/** Секрет бота: 32 hex-символа (≤40 символов — лимит BOT_TOKEN) */
export function newB24BotToken(): string {
  return randomHex(16);
}

/** Код бота: botstudio_<channelId>_<rand4> (для повторной регистрации после BOT_CODE_ALREADY_TAKEN) */
export function newB24BotCode(channelId?: string | null): string {
  const id = (channelId ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24) || randomHex(4);
  return `botstudio_${id}_${randomHex(2)}`;
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ─── Rate limiter (≤2 запроса/с на портал, всплеск 50, последовательная очередь) ──

interface HostRate {
  tokens: number;
  last: number;
  chain: Promise<void>;
}

interface B24Globals {
  __b24Rate?: Map<string, HostRate>;
  /** host|method → до какого времени (мс) метод не вызывать (OPERATION_TIME_LIMIT) */
  __b24MethodBlock?: Map<string, number>;
  /** host|method → метод отсутствует на портале (ERROR_METHOD_NOT_FOUND) — не вызываем повторно */
  __b24MethodMissing?: Set<string>;
  /** channelId → последний записанный lastStatus (не пишем одно и то же повторно) */
  __b24StatusCache?: Map<string, string>;
}

const g = globalThis as unknown as B24Globals;

const RATE_PER_SEC = 2;
const BURST = 50;

function hostOf(portal: string): string {
  try {
    return new URL(portal).host;
  } catch {
    return portal;
  }
}

function acquireToken(host: string): Promise<void> {
  if (!g.__b24Rate) g.__b24Rate = new Map();
  const map = g.__b24Rate;
  let st = map.get(host);
  if (!st) {
    st = { tokens: BURST, last: Date.now(), chain: Promise.resolve() };
    map.set(host, st);
  }
  const state = st;
  // IMP-34-B24-4: очередь последовательная — запросы отправляются в порядке прихода
  const run = state.chain.then(async () => {
    for (;;) {
      const now = Date.now();
      state.tokens = Math.min(BURST, state.tokens + ((now - state.last) / 1000) * RATE_PER_SEC);
      state.last = now;
      if (state.tokens >= 1) {
        state.tokens -= 1;
        return;
      }
      await sleep(Math.ceil(((1 - state.tokens) / RATE_PER_SEC) * 1000));
    }
  });
  state.chain = run.catch(() => {});
  return run;
}

// ─── Классификация ошибок ─────────────────────────────────────────────────────

const AUTH_ERRORS = new Set(['INVALID_CREDENTIALS', 'NO_AUTH_FOUND', 'insufficient_scope', 'ACCESS_DENIED']);
const BOT_ERRORS = new Set(['BOT_NOT_FOUND', 'BOT_OWNERSHIP_ERROR', 'BOT_TOKEN_NOT_SPECIFIED']);
const SEND_METHODS = new Set(['imbot.v2.Chat.Message.send', 'imbot.message.add', 'im.message.add']);

export const B24_STATUS_AUTH = 'Ошибка: проверьте вебхук и права (нужны imbot, crm, im)';
export const B24_STATUS_BOT = 'Нужна перерегистрация бота — переподключите канал';

type B24Failure = Extract<B24Result, { ok: false }>;

/** IMP-34-B24-5: ACCESS_DENIED на отправке сообщения = бота нет в чате → молча пропускаем */
export function isB24SilentSendError(res: B24Failure, method?: string): boolean {
  const m = method ?? '';
  return res.error === 'ACCESS_DENIED' && (m === '' || SEND_METHODS.has(m));
}

/** IMP-34-B24-5: ошибка прав/авторизации вебхука (без повтора) */
export function isB24AuthError(res: B24Failure, method?: string): boolean {
  if (!AUTH_ERRORS.has(res.error)) return false;
  if (res.error === 'ACCESS_DENIED' && method && SEND_METHODS.has(method)) return false;
  return true;
}

/** IMP-34-B24-5: бот не зарегистрирован / чужой / без токена (без повтора) */
export function isB24BotError(res: B24Failure): boolean {
  return BOT_ERRORS.has(res.error);
}

export function isB24MethodNotFound(res: B24Failure): boolean {
  return res.error === 'ERROR_METHOD_NOT_FOUND' || res.error === 'METHOD_NOT_FOUND';
}

/** Текст lastStatus канала для ошибки (null — статус менять не нужно) */
export function b24StatusForError(res: B24Failure, method?: string): string | null {
  if (isB24SilentSendError(res, method)) return null;
  if (isB24BotError(res)) return B24_STATUS_BOT;
  if (isB24AuthError(res, method)) return B24_STATUS_AUTH;
  return null;
}

/** Человекочитаемое описание ошибки (для API-ответов и lastStatus) */
export function b24ErrorMessage(res: B24Failure): string {
  const status = b24StatusForError(res);
  if (status) return status;
  const code = res.error || `HTTP ${res.status}`;
  return res.error_description ? `${code}: ${res.error_description}` : code;
}

async function setChannelStatus(channelId: string | null | undefined, status: string | null): Promise<void> {
  if (!channelId || !status) return;
  if (!g.__b24StatusCache) g.__b24StatusCache = new Map();
  if (g.__b24StatusCache.get(channelId) === status) return;
  g.__b24StatusCache.set(channelId, status);
  await db.channel.update({ where: { id: channelId }, data: { lastStatus: status } }).catch(() => {});
}

/** Записать lastStatus канала, если ошибка классифицируется (права/бот) */
export async function applyB24ErrorStatus(channelId: string | null | undefined, res: B24Failure, method?: string): Promise<void> {
  await setChannelStatus(channelId, b24StatusForError(res, method));
}

// ─── Клиент ───────────────────────────────────────────────────────────────────

async function rawCall<T>(
  meta: Bitrix24Meta,
  method: string,
  params: Record<string, unknown> | undefined
): Promise<B24Result<T>> {
  await acquireToken(hostOf(meta.portal));
  const url = `${meta.portal}/rest/${meta.userId}/${meta.webhookCode}/${method}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(params ?? {}),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const obj = json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
    // error может быть пустой строкой — тогда кодом служит HTTP_<status>
    const hasError = obj !== null && 'error' in obj && obj.error !== undefined && obj.error !== null;
    if (hasError || !res.ok) {
      const code = obj && typeof obj.error === 'string' && obj.error !== '' ? obj.error : `HTTP_${res.status}`;
      const description = obj && typeof obj.error_description === 'string' ? obj.error_description : undefined;
      return { ok: false, status: res.status, error: code, error_description: description };
    }
    if (!obj) {
      return {
        ok: false,
        status: res.status,
        error: 'INVALID_RESPONSE',
        error_description: 'Битрикс24 вернул не-JSON',
      };
    }
    return { ok: true, result: obj.result as T, time: obj.time };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      error: 'NETWORK_ERROR',
      error_description: e instanceof Error ? e.message : 'сетевая ошибка',
    };
  }
}

/**
 * IMP-34-B24-6: клиент REST Битрикс24 для канала. call() применяет rate limiter,
 * повторы (QUERY_LIMIT_EXCEEDED / 500 / сеть), блокировку метода на 5 минут
 * (OPERATION_TIME_LIMIT). Если передан channelId — записывает lastStatus при
 * ошибках прав/бота.
 */
export function createB24Client(meta: Bitrix24Meta, channelId?: string | null): B24Client {
  const host = hostOf(meta.portal);

  return {
    meta,
    async call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<B24Result<T>> {
      const blockKey = `${host}|${method}`;
      const blockedUntil = g.__b24MethodBlock?.get(blockKey);
      if (blockedUntil !== undefined && blockedUntil > Date.now()) {
        return {
          ok: false,
          status: 429,
          error: 'OPERATION_TIME_LIMIT',
          error_description: `метод ${method} приостановлен до ${new Date(blockedUntil).toISOString()}`,
        };
      }

      let retries = 0;
      for (;;) {
        const res = await rawCall<T>(meta, method, params);
        if (res.ok) return res;

        // OPERATION_TIME_LIMIT: не вызываем метод 5 минут
        if (res.error === 'OPERATION_TIME_LIMIT') {
          if (!g.__b24MethodBlock) g.__b24MethodBlock = new Map();
          g.__b24MethodBlock.set(blockKey, Date.now() + 5 * 60 * 1000);
          return res;
        }

        // QUERY_LIMIT_EXCEEDED: ≥1 с, экспоненциально, максимум 3 повтора
        if (res.error === 'QUERY_LIMIT_EXCEEDED') {
          if (retries >= 3) return res;
          retries += 1;
          await sleep(1000 * 2 ** (retries - 1));
          continue;
        }

        if (isB24MethodNotFound(res)) {
          if (!g.__b24MethodMissing) g.__b24MethodMissing = new Set();
          g.__b24MethodMissing.add(blockKey);
          return res;
        }

        // права/бот: без повтора
        if (isB24BotError(res) || isB24AuthError(res, method)) {
          await applyB24ErrorStatus(channelId, res, method);
          return res;
        }

        // HTTP 5xx / сеть: один повтор через 1,5 с
        if (res.status === 0 || res.status >= 500) {
          if (retries >= 1) return res;
          retries += 1;
          await sleep(1500);
          continue;
        }

        return res;
      }
    },
  };
}

/** Метод отсутствует на портале (узнали по ERROR_METHOD_NOT_FOUND) — не пытаться повторно */
export function isB24MethodMissingOnHost(meta: Bitrix24Meta, method: string): boolean {
  return !!g.__b24MethodMissing?.has(`${hostOf(meta.portal)}|${method}`);
}

// ─── Регистрация бота ─────────────────────────────────────────────────────────

async function persistMeta(channelId: string | null | undefined, meta: Bitrix24Meta): Promise<void> {
  if (!channelId) return;
  await db.channel.update({ where: { id: channelId }, data: { meta: serializeBitrix24Meta(meta) } }).catch(() => {});
}

/**
 * IMP-34-B24-7: регистрация чат-бота на портале.
 * Сначала v2 (imbot.v2.Bot.register, eventMode='fetch' — события забирает poller),
 * при ERROR_METHOD_NOT_FOUND от imbot.v2.Revision.get (старый портал) — v1
 * (imbot.register, eventMode='webhook' — портал шлёт форму на наш вебхук).
 *
 * Обновляет переданный объект meta (botId / botName / eventMode / botCode / botToken);
 * при переданном channelId сохраняет meta в Channel.meta. BOT_CODE_ALREADY_TAKEN →
 * новый код botstudio_<channelId>_<rand4> и одна повторная попытка.
 */
export async function b24RegisterBot(
  meta: Bitrix24Meta,
  botName: string,
  channelId?: string | null
): Promise<B24RegisterResult> {
  const name = botName.trim() || 'BotStudio';
  if (!meta.botToken) meta.botToken = newB24BotToken();
  if (!meta.botCode) meta.botCode = newB24BotCode(channelId);
  const client = createB24Client(meta, channelId);

  const rev = await client.call('imbot.v2.Revision.get');
  const v2Supported = rev.ok || !isB24MethodNotFound(rev);

  if (v2Supported) {
    let code = meta.botCode;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await client.call<unknown>('imbot.v2.Bot.register', {
        fields: {
          code,
          botToken: meta.botToken,
          properties: { name, workPosition: 'Чат-бот BotStudio' },
          type: 'bot',
          eventMode: 'fetch',
        },
      });
      if (res.ok) {
        // результат — { bot: { id } } (допускаем плоские id / число для совместимости)
        const envelope =
          res.result && typeof res.result === 'object'
            ? (res.result as { bot?: unknown; id?: unknown })
            : ({} as { bot?: unknown; id?: unknown });
        const bot = envelope.bot && typeof envelope.bot === 'object' ? (envelope.bot as { id?: unknown }) : null;
        const id = num(bot?.id) ?? num(envelope.bot) ?? num(envelope.id) ?? num(res.result);
        if (id === undefined) return { ok: false, error: 'Битрикс24 не вернул идентификатор бота' };
        meta.botCode = code;
        meta.botId = id;
        meta.botName = name;
        meta.eventMode = 'fetch';
        await persistMeta(channelId, meta);
        console.log('[b24] бот зарегистрирован (v2): id', id, 'портал', meta.portal);
        return { ok: true, botId: id, eventMode: 'fetch', botName: name };
      }
      if (res.error === 'BOT_CODE_ALREADY_TAKEN' && attempt === 0) {
        code = newB24BotCode(channelId);
        continue;
      }
      if (isB24MethodNotFound(res)) break; // старый портал → v1
      return { ok: false, error: b24ErrorMessage(res) };
    }
  }

  return registerB24BotV1(meta, name, channelId);
}

/**
 * IMP-34-B24-7: резервная регистрация по v1 (imbot.register) для старых порталов.
 * Бот работает в webhook-режиме: портал присылает исходящий вебхук
 * (ONIMBOTMESSAGEADD) на /api/webhook/bitrix24/<secret>, ответы уходят через
 * imbot.message.add. botToken очищается — по его отсутствию код выбирает v1-методы.
 */
export async function registerB24BotV1(
  meta: Bitrix24Meta,
  botName: string,
  channelId?: string | null
): Promise<B24RegisterResult> {
  const name = botName.trim() || 'BotStudio';
  if (!meta.botCode) meta.botCode = newB24BotCode(channelId);
  const client = createB24Client(meta, channelId);
  const res = await client.call<unknown>('imbot.register', {
    CODE: meta.botCode,
    NAME: name,
    TYPE: 'B',
    CLIENT_ID: meta.botCode,
    PROPERTIES: { NAME: name },
  });
  if (!res.ok) return { ok: false, error: b24ErrorMessage(res) };
  const id = num(res.result);
  if (id === undefined) return { ok: false, error: 'Битрикс24 не вернул идентификатор бота' };
  meta.botId = id;
  meta.botName = name;
  meta.eventMode = 'webhook';
  meta.botToken = '';
  await persistMeta(channelId, meta);
  console.log('[b24] бот зарегистрирован (v1): id', id, 'портал', meta.portal);
  return { ok: true, botId: id, eventMode: 'webhook', botName: name };
}

// ─── Проверка вебхука ─────────────────────────────────────────────────────────

/** IMP-34-B24-8: проверить исходящий вебхук (метод profile) → ID и имя пользователя */
export async function b24CheckWebhook(url: string): Promise<B24CheckResult> {
  const parsed = parseWebhookUrl(url);
  if (!parsed) {
    return {
      ok: false,
      error: 'Некорректный адрес вебхука — ожидается https://портал/rest/ID/КОД/',
    };
  }
  const meta = parseBitrix24Meta(
    serializeBitrix24Meta({
      portal: parsed.portal,
      userId: parsed.userId,
      webhookCode: parsed.webhookCode,
      botToken: '',
      botCode: '',
      eventMode: 'fetch',
    })
  );
  const res = await createB24Client(meta).call<{ ID?: unknown; NAME?: unknown; LAST_NAME?: unknown }>('profile');
  if (!res.ok) return { ok: false, error: b24ErrorMessage(res) };
  const r = res.result && typeof res.result === 'object' ? res.result : {};
  const id = num(r.ID);
  const name = [str(r.NAME), str(r.LAST_NAME)].filter(Boolean).join(' ').trim();
  return { ok: true, userId: id !== undefined ? String(id) : parsed.userId, name: name || 'Пользователь Битрикс24' };
}

// ─── Отправка сообщений ───────────────────────────────────────────────────────

/** Лимит одного сообщения чата (страховка от лимита Битрикс24 ~4–5 КБ на запрос) */
const B24_CHUNK_LIMIT = 4000;
/** Пауза между отправками в один диалог */
const B24_SEND_DELAY_MS = 600;
/** Максимум кнопок в одном ряду клавиатуры Битрикс24 */
const B24_MAX_BUTTONS = 10;

/** Бот зарегистрирован по v1 (нет botToken) ⇒ для отправки используем imbot.message.add */
export function isB24V1Bot(meta: Bitrix24Meta): boolean {
  return !meta.botToken;
}

/**
 * IMP-34-B24-9: клавиатура Битрикс24 — один ряд, ≤10 кнопок. Нажатие присылает
 * ACTION_VALUE как обычное сообщение пользователя (движок матчит текст кнопки,
 * как callback payload в MAX).
 */
export function b24Keyboard(botId: number, buttons: B24OutButton[] | undefined): Record<string, unknown> | undefined {
  if (!buttons?.length) return undefined;
  return {
    BOT_ID: botId,
    BUTTONS: [
      buttons.slice(0, B24_MAX_BUTTONS).map((b) => ({
        TEXT: b.text,
        ACTION: 'SEND',
        ACTION_VALUE: b.text,
      })),
    ],
  };
}

/**
 * IMP-34-B24-9: «бот печатает» (imbot.v2.Chat.InputAction.notify) — fire-and-forget.
 * Если метод не поддерживается порталом, больше не вызывается. Ошибки игнорируются.
 */
export async function b24Typing(meta: Bitrix24Meta, dialogId: string): Promise<void> {
  if (!meta.botId || isB24V1Bot(meta)) return;
  if (isB24MethodMissingOnHost(meta, 'imbot.v2.Chat.InputAction.notify')) return;
  const client = createB24Client(meta);
  const res = await client.call('imbot.v2.Chat.InputAction.notify', {
    botId: meta.botId,
    botToken: meta.botToken,
    dialogId,
  });
  if (!res.ok && isB24MethodNotFound(res)) {
    if (!g.__b24MethodMissing) g.__b24MethodMissing = new Set();
    g.__b24MethodMissing.add(`${hostOf(meta.portal)}|imbot.v2.Chat.InputAction.notify`);
  }
}

/**
 * IMP-34-B24-9: отправить ответы бота в диалог Битрикс24.
 *  - текст длиннее 4000 симв. режется на чанки (splitTextChunks), клавиатура —
 *    только у последнего чанка, между отправками пауза 600 мс;
 *  - v2: imbot.v2.Chat.Message.send; v1-бот (без botToken): imbot.message.add;
 *  - ACCESS_DENIED (бот не в чате) пропускается молча; другие ошибки записываются
 *    в Channel.lastStatus (при ошибке прав/бота — стандартный текст).
 * Возвращает true, если все сообщения отправлены.
 */
export async function b24SendReplies(
  channelId: string,
  meta: Bitrix24Meta,
  dialogId: string,
  messages: B24OutMessage[]
): Promise<boolean> {
  if (!messages.length) return true;
  if (!meta.botId) {
    await setChannelStatus(channelId, B24_STATUS_BOT);
    return false;
  }
  const client = createB24Client(meta, channelId);
  const v1 = isB24V1Bot(meta);
  const sendMethod = v1 ? 'imbot.message.add' : 'imbot.v2.Chat.Message.send';
  let ok = true;
  let sent = 0;
  let totalChars = 0;
  let first = true;
  const stamp = Date.now().toString(36);

  for (let mi = 0; mi < messages.length; mi++) {
    const m = messages[mi];
    const rawText = typeof m.text === 'string' ? m.text : '';
    const chunks = rawText.trim() === '' ? [' '] : splitTextChunks(rawText, B24_CHUNK_LIMIT);
    for (let ci = 0; ci < chunks.length; ci++) {
      const isLastChunk = ci === chunks.length - 1;
      const keyboard = isLastChunk ? b24Keyboard(meta.botId, m.buttons) : undefined;
      if (!first) await sleep(B24_SEND_DELAY_MS);
      first = false;
      const res = v1
        ? await client.call<{ id?: unknown }>(sendMethod, {
            BOT_ID: meta.botId,
            DIALOG_ID: dialogId,
            MESSAGE: chunks[ci],
            ...(keyboard ? { KEYBOARD: keyboard } : {}),
            CLIENT_ID: `${meta.botCode}:${stamp}:${mi}:${ci}`,
          })
        : await client.call<{ id?: unknown }>(sendMethod, {
            botId: meta.botId,
            botToken: meta.botToken,
            dialogId,
            fields: { message: chunks[ci], ...(keyboard ? { keyboard } : {}) },
          });
      if (!res.ok) {
        ok = false;
        if (isB24SilentSendError(res, sendMethod)) continue; // бота нет в чате — молча
        console.warn(`[b24] не отправлено в диалог ${dialogId}: ${res.error || res.status}`);
        await setChannelStatus(channelId, b24StatusForError(res, sendMethod) ?? `Ошибка отправки: ${b24ErrorMessage(res)}`);
        break;
      }
      sent += 1;
      totalChars += chunks[ci].length;
    }
  }
  if (ok) console.log(`[b24] отправлено в диалог ${dialogId}: ${sent} сообщ., ${totalChars} симв.`);
  return ok;
}

// ─── Уведомления ──────────────────────────────────────────────────────────────

/**
 * IMP-34-B24-10: личное уведомление пользователю портала (im.notify).
 * message — BB-code ([B]…[/B], [URL=…]…[/URL]). Тексты в лог не попадают.
 */
export async function b24Notify(
  meta: Bitrix24Meta,
  userId: number | string,
  message: string
): Promise<{ ok: boolean; error?: string }> {
  const id = num(userId);
  if (id === undefined) return { ok: false, error: 'Некорректный ID пользователя' };
  if (!message.trim()) return { ok: false, error: 'Пустое уведомление' };
  const res = await createB24Client(meta).call<unknown>('im.notify', {
    USER_ID: id,
    TYPE: 'USER',
    MESSAGE: message,
  });
  if (!res.ok) return { ok: false, error: b24ErrorMessage(res) };
  // false — пользователь неактивен (уволчен), уведомление не доставлено
  if (res.result === false || res.result === 'false') {
    return { ok: false, error: 'Пользователь портала неактивен — уведомление не доставлено' };
  }
  console.log('[b24] уведомление пользователю', id, ':', message.length, 'симв.');
  return { ok: true };
}

// ─── Лиды CRM ─────────────────────────────────────────────────────────────────

/** Статус заявки BotStudio → STATUS_ID лида */
export const B24_LEAD_STATUS_BY_ORDER: Record<string, string> = {
  new: 'NEW',
  assigned: 'IN_PROCESS',
  in_progress: 'IN_PROCESS',
  completed: 'PROCESSED',
  cancelled: 'JUNK',
};

const ORDER_TYPE_LABELS_B24: Record<string, string> = {
  waste: 'Вывоз отходов',
  kgm: 'Вывоз КГМ',
  other: 'Другое',
};

export function b24LeadStatusId(orderStatus: string): string {
  return B24_LEAD_STATUS_BY_ORDER[orderStatus] ?? 'NEW';
}

/** IMP-34-B24-11: адрес карточки лида в портале */
export function b24LeadUrl(meta: Bitrix24Meta, id: number | string): string {
  return `${meta.portal}/crm/lead/details/${id}/`;
}

const ORDER_STATUS_LABELS_B24: Record<string, string> = {
  new: 'Новая',
  assigned: 'Назначена',
  in_progress: 'В работе',
  completed: 'Выполнена',
  cancelled: 'Отменена',
};

function leadFields(meta: Bitrix24Meta, order: B24LeadOrder): Record<string, unknown> {
  const typeLabel = ORDER_TYPE_LABELS_B24[order.type] ?? 'Заявка';
  const parts = (order.clientName ?? '').trim().split(/\s+/).filter(Boolean);
  const comments: string[] = [
    `[B]Заявка №${order.number} — ${typeLabel}[/B]`,
    `Статус: ${ORDER_STATUS_LABELS_B24[order.status] ?? order.status}`,
  ];
  if (order.clientName) comments.push(`Клиент: ${order.clientName}`);
  if (order.phone) comments.push(`Телефон: ${order.phone}`);
  if (order.city) comments.push(`Город: ${order.city}`);
  if (order.address) comments.push(`Адрес: ${order.address}`);
  if (order.size) comments.push(`Состав/объём: ${order.size}`);
  if (order.wishDate) comments.push(`Желаемая дата подачи: ${order.wishDate}`);
  if (order.comment) comments.push(`Комментарий: ${order.comment}`);
  comments.push('Источник: чат-бот BotStudio');

  const fields: Record<string, unknown> = {
    TITLE: `Заявка №${order.number} — ${typeLabel}`,
    PHONE: order.phone ? [{ VALUE: order.phone, VALUE_TYPE: 'MOBILE' }] : [],
    ADDRESS: order.address ?? '',
    ADDRESS_CITY: order.city ?? '',
    COMMENTS: comments.join('\n'),
    STATUS_ID: b24LeadStatusId(order.status),
    CURRENCY_ID: 'RUB',
    OPPORTUNITY: 0,
    OPENED: 'Y',
    ORIGINATOR_ID: 'botstudio',
    ORIGIN_ID: String(order.id),
  };
  if (parts[0]) fields.NAME = parts[0];
  if (parts.length > 1) fields.LAST_NAME = parts.slice(1).join(' ');
  if (meta.notifyUserId !== undefined) fields.ASSIGNED_BY_ID = meta.notifyUserId;
  if (meta.sourceStatusId) fields.SOURCE_ID = meta.sourceStatusId;
  return fields;
}

/**
 * IMP-34-B24-11: создать или обновить лид по заявке.
 *  - existingLeadId → crm.lead.update (если лид удалён в CRM — создаётся новый);
 *  - иначе crm.lead.add (params REGISTER_SONET_EVENT=Y), ORIGIN_ID = order.id.
 * Статусы: new→NEW, assigned/in_progress→IN_PROCESS, completed→PROCESSED,
 * cancelled→JUNK. Поле ORIGIN_ID (ID заявки) остаётся неизменным при обновлении.
 * Вызывающий код сохраняет leadId / статус / ошибку в Order (b24LeadId и т.д.).
 */
export async function b24CreateOrUpdateLead(
  meta: Bitrix24Meta,
  order: B24LeadOrder,
  existingLeadId?: number | null,
  channelId?: string | null
): Promise<B24LeadResult> {
  const client = createB24Client(meta, channelId);
  const fields = leadFields(meta, order);

  if (existingLeadId) {
    const up = await client.call('crm.lead.update', { id: existingLeadId, fields });
    if (up.ok) return { ok: true, leadId: existingLeadId, url: b24LeadUrl(meta, existingLeadId) };
    const notFound = up.status === 404 || /NOT_FOUND/i.test(up.error);
    if (!notFound) return { ok: false, error: b24ErrorMessage(up) };
    console.warn('[b24] лид', existingLeadId, 'не найден в CRM — создаётся новый');
  }

  const add = await client.call<unknown>('crm.lead.add', {
    fields,
    params: { REGISTER_SONET_EVENT: 'Y' },
  });
  if (!add.ok) return { ok: false, error: b24ErrorMessage(add) };
  const id = num(add.result);
  if (id === undefined) return { ok: false, error: 'Битрикс24 не вернул идентификатор лида' };
  console.log('[b24] лид создан:', id, '(заявка №' + order.number + ')');
  return { ok: true, leadId: id, url: b24LeadUrl(meta, id) };
}
