/// <reference types="bun-types" />
/**
 * b24-mock — локальный мок REST API Битрикс24 (портал + чат-боты + CRM) для
 * разработки и тестов интеграции BotStudio ↔ Битрикс24 без реального портала.
 *
 * Запуск: cd mini-services/b24-mock && bun run dev   (http://localhost:3031)
 * Адрес вебхука для канала: http://localhost:3031/rest/1/mock/
 *
 * IMP-34-B24-21: REST-вызовы — POST /rest/:userId/:code/:method, код вебхука
 * всегда «mock» (иначе 401 INVALID_CREDENTIALS), тело JSON или
 * application/x-www-form-urlencoded; ответ { result, time } либо
 * { error, error_description } с HTTP 4xx/5xx — как у реального портала.
 *
 * Сервисные маршруты:
 *   POST /_event/queue      — добавить событие боту (для imbot.v2.Event.get):
 *                            { botId, text, dialogId:'27', userId:27, userName,
 *                              isSystem?:false, asStrings?:false (вебхук-режим) }
 *   POST /_event            — отправить подписанную форму v1 (ONIMBOTMESSAGEADD)
 *                            на вебхук BotStudio: { webhookUrl, applicationToken,
 *                            memberId, text, dialogId, userId, userName, messageId,
 *                            tamper?:true (испортить токен) } → { ok, status, body }
 *   GET  /_debug/state      — снимок состояния (боты, события, отправленные
 *                            сообщения, уведомления, лиды, журнал вызовов)
 *   POST /_reset            — сбросить состояние
 *   POST /_debug/limits?mode=429|503 — следующие 3 REST-вызова вернут ошибку
 *                            (429 OPERATION_TIME_LIMIT / 503 QUERY_LIMIT_EXCEEDED);
 *                            mode=none — снять
 *   GET  /                  — { ok:true, service:'b24-mock' }
 *
 * Особенности для тестов обработки ошибок:
 *   - dialogId «chat403» в Chat.Message.send → ACCESS_DENIED (бот не в чате);
 *   - im.notify с USER_ID ≤ 0 → result false (пользователь неактивен);
 *   - crm.lead.update/get с неизвестным id → 404 NOT_FOUND;
 *   - повторная регистрация с тем же code, но другим botToken →
 *     BOT_CODE_ALREADY_TAKEN.
 * В лог — только имя метода и ключи параметров (без значений).
 */

const PORT = 3031;
const WEBHOOK_CODE = 'mock';
const LIMITS_BURST = 3;

interface MockBot {
  id: number;
  code: string;
  token: string;
  name: string;
  type: string;
  eventMode: string;
  ownerId: number;
}

interface MockEvent {
  eventId: number;
  type: string;
  date: string;
  data: Record<string, unknown>;
}

interface MockLead {
  id: number;
  fields: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

interface SentMessage {
  method: string;
  botId: number;
  dialogId: string;
  message: string;
  keyboard?: unknown;
  clientId?: string;
  messageId: number;
  at: string;
}

interface MockState {
  bots: Map<number, MockBot>;
  nextBotId: number;
  events: Map<number, MockEvent[]>;
  nextEventId: number;
  nextMessageId: number;
  sent: SentMessage[];
  notifies: { id: number; userId: number; type: string; message: string; at: string }[];
  typing: { botId: number; dialogId: string; at: string }[];
  leads: Map<number, MockLead>;
  nextLeadId: number;
  limits: { mode: '429' | '503' | null; remaining: number };
  calls: { method: string; keys: string[]; at: string }[];
}

function createState(): MockState {
  return {
    bots: new Map(),
    nextBotId: 1000,
    events: new Map(),
    nextEventId: 1,
    nextMessageId: 5000,
    sent: [],
    notifies: [],
    typing: [],
    leads: new Map(),
    nextLeadId: 3465,
    limits: { mode: null, remaining: 0 },
    calls: [],
  };
}

const state = createState();

// ─── Утилиты ─────────────────────────────────────────────────────────────────

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function ok(result: unknown): Response {
  return json({ result, time: { start: Date.now() / 1000, finish: Date.now() / 1000 + 0.01, duration: 0.01 } });
}

function fail(status: number, error: string, error_description?: string): Response {
  return json({ error, error_description }, status);
}

function nowIso(): string {
  return new Date().toISOString();
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** PHP-нотация «a[b][c]=v» → вложенный объект (все значения — строки) */
function parsePhpForm(body: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const [rawKey, value] of new URLSearchParams(body)) {
    const m = /^([^\[\]]+)((?:\[[^\[\]]*\])*)$/.exec(rawKey);
    if (!m) {
      root[rawKey] = value;
      continue;
    }
    const path = [m[1]];
    const re = /\[([^\[\]]*)\]/g;
    let mm: RegExpExecArray | null;
    while ((mm = re.exec(m[2])) !== null) path.push(mm[1]);
    let node = root;
    for (let i = 0; i < path.length; i++) {
      const key = path[i];
      if (i === path.length - 1) {
        node[key] = value;
        break;
      }
      const next = asRecord(node[key]);
      if (next) {
        node = next;
      } else {
        const fresh: Record<string, unknown> = {};
        node[key] = fresh;
        node = fresh;
      }
    }
  }
  return root;
}

async function readParams(req: Request): Promise<Record<string, unknown>> {
  const ct = (req.headers.get('content-type') ?? '').toLowerCase();
  const text = await req.text();
  if (text.trim() === '') return {};
  if (ct.includes('application/x-www-form-urlencoded')) return parsePhpForm(text);
  try {
    const parsed: unknown = JSON.parse(text);
    return asRecord(parsed) ?? {};
  } catch {
    return parsePhpForm(text);
  }
}

function param(params: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) {
    const v = params[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

/** Авторизация бота: BOT_NOT_FOUND / BOT_OWNERSHIP_ERROR */
function authBot(params: Record<string, unknown>): { bot: MockBot } | { response: Response } {
  const id = num(param(params, 'botId', 'BOT_ID'));
  const token = String(param(params, 'botToken', 'BOT_TOKEN') ?? '');
  if (id === undefined) return { response: fail(400, 'BOT_TOKEN_NOT_SPECIFIED', 'botId is required') };
  const bot = state.bots.get(id);
  if (!bot) return { response: fail(404, 'BOT_NOT_FOUND', `Bot #${id} not found`) };
  if (bot.token && bot.token !== token) return { response: fail(403, 'BOT_OWNERSHIP_ERROR', 'botToken does not match') };
  return { bot };
}

function logCall(method: string, params: Record<string, unknown>): void {
  const keys = Object.keys(params);
  console.log(`[b24-mock] REST ${method} params: ${keys.length ? keys.join(',') : '(none)'}`);
  if (state.calls.length < 500) state.calls.push({ method, keys, at: nowIso() });
}

// ─── REST-методы ─────────────────────────────────────────────────────────────

const LEAD_STATUSES = [
  { STATUS_ID: 'NEW', NAME: 'Не обработан' },
  { STATUS_ID: 'IN_PROCESS', NAME: 'В работе' },
  { STATUS_ID: 'PROCESSED', NAME: 'Обработан' },
  { STATUS_ID: 'JUNK', NAME: 'Брак' },
];

const SOURCES = [
  { STATUS_ID: 'WEB', NAME: 'Сайт' },
  { STATUS_ID: 'CALL', NAME: 'Звонок' },
  { STATUS_ID: 'CHAT', NAME: 'Чат' },
];

async function handleRest(req: Request, userId: string, code: string, method: string): Promise<Response> {
  if (code !== WEBHOOK_CODE) {
    return fail(401, 'INVALID_CREDENTIALS', 'Webhook not found or code is invalid');
  }
  const params = await readParams(req);
  logCall(method, params);

  // Имитация лимитов портала: следующие N вызовов возвращают ошибку
  if (state.limits.remaining > 0 && state.limits.mode) {
    const mode = state.limits.mode;
    state.limits.remaining -= 1;
    if (state.limits.remaining === 0) state.limits.mode = null;
    if (mode === '503') return fail(503, 'QUERY_LIMIT_EXCEEDED', 'Too many requests (mock)');
    return fail(429, 'OPERATION_TIME_LIMIT', 'Method is temporarily blocked (mock)');
  }

  switch (method) {
    case 'profile': {
      const id = Number(userId);
      return ok({
        ID: id,
        NAME: 'Тестовый',
        LAST_NAME: 'Пользователь',
        EMAIL: `user${id}@example.bitrix24.ru`,
        PERSONAL_GENDER: 'M',
        ACTIVE: true,
        ADMIN: true,
      });
    }

    case 'imbot.v2.Revision.get':
      return ok({ rest: 30, revision: 'mock-1.0', app: 'b24-mock' });

    case 'imbot.v2.Bot.register': {
      const fields = asRecord(params.fields) ?? {};
      const properties = asRecord(fields.properties) ?? {};
      const botToken = String(fields.botToken ?? '');
      const code = String(fields.code ?? '');
      if (!botToken) return fail(400, 'BOT_TOKEN_NOT_SPECIFIED', 'fields.botToken is required');
      if (!code) return fail(400, 'ERROR_REQUIRED_PARAMETER_MISSING', 'fields.code is required');
      for (const bot of state.bots.values()) {
        if (bot.code === code && bot.token !== botToken) {
          return fail(400, 'BOT_CODE_ALREADY_TAKEN', `Bot code "${code}" is already taken`);
        }
      }
      let bot = [...state.bots.values()].find((b) => b.code === code);
      if (!bot) {
        bot = {
          id: state.nextBotId++,
          code,
          token: botToken,
          name: String(properties.name ?? code),
          type: String(fields.type ?? 'bot'),
          eventMode: String(fields.eventMode ?? 'fetch'),
          ownerId: Number(userId),
        };
        state.bots.set(bot.id, bot);
      }
      return ok({
        bot: {
          id: bot.id,
          code: bot.code,
          name: bot.name,
          type: bot.type,
          eventMode: bot.eventMode,
          ownerId: bot.ownerId,
        },
      });
    }

    case 'imbot.v2.Bot.get': {
      const auth = authBot(params);
      if ('response' in auth) return auth.response;
      const bot = auth.bot;
      return ok({ bot: { id: bot.id, code: bot.code, name: bot.name, type: bot.type, eventMode: bot.eventMode } });
    }

    case 'imbot.v2.Bot.unregister': {
      const auth = authBot(params);
      if ('response' in auth) return auth.response;
      state.bots.delete(auth.bot.id);
      state.events.delete(auth.bot.id);
      return ok(true);
    }

    case 'imbot.v2.Event.get': {
      const auth = authBot(params);
      if ('response' in auth) return auth.response;
      const queue = state.events.get(auth.bot.id) ?? [];
      const offset = num(param(params, 'offset', 'OFFSET')) ?? 0;
      const limit = Math.min(Math.max(num(param(params, 'limit', 'LIMIT')) ?? 100, 1), 1000);
      const slice = queue.slice(offset, offset + limit);
      const nextOffset = offset + slice.length;
      return ok({ events: slice, nextOffset, hasMore: nextOffset < queue.length });
    }

    case 'imbot.v2.Chat.Message.send': {
      const auth = authBot(params);
      if ('response' in auth) return auth.response;
      const dialogId = String(param(params, 'dialogId', 'DIALOG_ID') ?? '');
      const fields = asRecord(params.fields) ?? {};
      const message = String(fields.message ?? params.message ?? '');
      if (message.trim() === '') return fail(400, 'EMPTY_MESSAGE', 'Message text is empty');
      // «chat403» — сценарий «бот не состоит в чате»
      if (dialogId === 'chat403') return fail(403, 'ACCESS_DENIED', 'Bot is not a member of the chat (mock)');
      const id = state.nextMessageId++;
      state.sent.push({
        method,
        botId: auth.bot.id,
        dialogId,
        message,
        keyboard: fields.keyboard,
        messageId: id,
        at: nowIso(),
      });
      return ok({ id });
    }

    case 'imbot.v2.Chat.InputAction.notify': {
      const auth = authBot(params);
      if ('response' in auth) return auth.response;
      state.typing.push({ botId: auth.bot.id, dialogId: String(param(params, 'dialogId', 'DIALOG_ID') ?? ''), at: nowIso() });
      return ok(true);
    }

    case 'im.notify': {
      const userIdTarget = num(param(params, 'USER_ID', 'userId')) ?? 0;
      const message = String(param(params, 'MESSAGE', 'message') ?? '');
      if (userIdTarget <= 0) return ok(false); // неактивный пользователь
      const id = state.nextMessageId++;
      state.notifies.push({
        id,
        userId: userIdTarget,
        type: String(params.TYPE ?? 'USER'),
        message,
        at: nowIso(),
      });
      return ok(id);
    }

    case 'imbot.register': {
      // v1-регистрация (старые порталы): бот без botToken, события — через исходящий вебхук
      const code = String(param(params, 'CODE', 'code') ?? '');
      if (!code) return fail(400, 'ERROR_REQUIRED_PARAMETER_MISSING', 'CODE is required');
      const properties = asRecord(params.PROPERTIES) ?? {};
      const name = String(properties.NAME ?? param(params, 'NAME', 'name') ?? code);
      let bot = [...state.bots.values()].find((b) => b.code === code && !b.token);
      if (!bot) {
        bot = {
          id: state.nextBotId++,
          code,
          token: '',
          name,
          type: 'B',
          eventMode: 'webhook',
          ownerId: Number(userId),
        };
        state.bots.set(bot.id, bot);
      }
      return ok(bot.id);
    }

    case 'imbot.message.add':
    case 'im.message.add': {
      const auth = authBot({ botId: param(params, 'BOT_ID', 'botId'), botToken: '' });
      if ('response' in auth) return auth.response;
      const dialogId = String(param(params, 'DIALOG_ID', 'dialogId') ?? '');
      const message = String(param(params, 'MESSAGE', 'message') ?? '');
      if (message.trim() === '') return fail(400, 'EMPTY_MESSAGE', 'Message text is empty');
      if (dialogId === 'chat403') return fail(403, 'ACCESS_DENIED', 'Bot is not a member of the chat (mock)');
      const id = state.nextMessageId++;
      state.sent.push({
        method,
        botId: auth.bot.id,
        dialogId,
        message,
        keyboard: params.KEYBOARD,
        clientId: params.CLIENT_ID !== undefined ? String(params.CLIENT_ID) : undefined,
        messageId: id,
        at: nowIso(),
      });
      return ok(id);
    }

    case 'crm.lead.add': {
      const fields = asRecord(params.fields) ?? {};
      const id = state.nextLeadId++;
      state.leads.set(id, { id, fields, createdAt: nowIso(), updatedAt: nowIso() });
      return ok(id);
    }

    case 'crm.lead.get': {
      const id = num(param(params, 'id', 'ID'));
      const lead = id !== undefined ? state.leads.get(id) : undefined;
      if (!lead) return fail(404, 'NOT_FOUND', 'Lead is not found');
      return ok({ ID: lead.id, DATE_CREATE: lead.createdAt, ...lead.fields });
    }

    case 'crm.lead.update': {
      const id = num(param(params, 'id', 'ID'));
      const lead = id !== undefined ? state.leads.get(id) : undefined;
      if (!lead) return fail(404, 'NOT_FOUND', 'Lead is not found');
      Object.assign(lead.fields, asRecord(params.fields) ?? {});
      lead.updatedAt = nowIso();
      return ok(true);
    }

    case 'crm.status.list': {
      const filter = asRecord(params.filter) ?? {};
      const entity = String(filter.ENTITY_ID ?? params.ENTITY_ID ?? 'STATUS').toUpperCase();
      return ok(entity === 'SOURCE' ? SOURCES : LEAD_STATUSES);
    }

    default:
      return fail(404, 'ERROR_METHOD_NOT_FOUND', `Method "${method}" is not supported by b24-mock`);
  }
}

// ─── Сервисные маршруты ──────────────────────────────────────────────────────

function stringifyScalars(v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (typeof v === 'object') {
    if (Array.isArray(v)) return v.map(stringifyScalars);
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = stringifyScalars(val);
    return out;
  }
  return String(v);
}

/** POST /_event/queue — событие для imbot.v2.Event.get */
function queueEvent(body: Record<string, unknown>): Response {
  const botId = num(body.botId);
  if (botId === undefined || !state.bots.has(botId)) {
    return fail(404, 'BOT_NOT_FOUND', 'Register the bot first (imbot.v2.Bot.register) or pass a known botId');
  }
  const dialogId = String(body.dialogId ?? '27');
  const userId = (num(body.userId) ?? Number(dialogId.replace(/^chat/, ''))) || 27;
  const isChat = dialogId.startsWith('chat');
  const chatId = isChat ? Number(dialogId.slice(4)) : userId;
  const messageId = state.nextMessageId++;
  const date = nowIso();
  const event: MockEvent = {
    eventId: state.nextEventId++,
    type: String(body.type ?? 'ONIMBOTV2MESSAGEADD'),
    date,
    data: {
      bot: { id: botId, code: state.bots.get(botId)!.code },
      message: {
        id: messageId,
        chatId,
        authorId: userId,
        date,
        text: String(body.text ?? ''),
        isSystem: body.isSystem === true || body.isSystem === 'true',
      },
      chat: isChat
        ? { id: chatId, dialogId, type: 'lines', name: 'Открытая линия (mock)' }
        : { id: userId, dialogId, type: 'private' },
      user: {
        id: userId,
        name: String(body.userName ?? `Пользователь ${userId}`),
        bot: body.userIsBot === true || body.userIsBot === 'true',
      },
    },
  };
  const normalized = body.asStrings === true ? (stringifyScalars(event) as unknown as MockEvent) : event;
  const queue = state.events.get(botId) ?? [];
  queue.push(normalized);
  state.events.set(botId, queue);
  return json({ ok: true, event: normalized, queued: queue.length });
}

/** POST /_event — отправить подписанную форму v1 на вебхук BotStudio */
async function sendV1Webhook(body: Record<string, unknown>): Promise<Response> {
  const webhookUrl = String(body.webhookUrl ?? '');
  if (!webhookUrl) return fail(400, 'webhookUrl is required');
  const dialogId = String(body.dialogId ?? '27');
  const userId = String(body.userId ?? '27');
  const messageId = String(body.messageId ?? state.nextMessageId++);
  const token = body.tamper === true ? 'tampered-token' : String(body.applicationToken ?? '');
  const form = new URLSearchParams();
  form.set('event', String(body.event ?? 'ONIMBOTMESSAGEADD'));
  form.set('event_handler_id', String(body.eventHandlerId ?? '1'));
  form.set('ts', String(Math.floor(Date.now() / 1000)));
  form.set('data[PARAMS][MESSAGE]', String(body.text ?? ''));
  form.set('data[PARAMS][MESSAGE_ID]', messageId);
  form.set('data[PARAMS][DIALOG_ID]', dialogId);
  form.set('data[PARAMS][FROM_USER_ID]', userId);
  form.set('data[PARAMS][TO_USER_ID]', '0');
  form.set('data[PARAMS][MESSAGE_TYPE]', dialogId.startsWith('chat') ? 'C' : 'P');
  form.set('data[USER][ID]', userId);
  form.set('data[USER][NAME]', String(body.userName ?? `Пользователь ${userId}`));
  form.set('data[USER][BOT]', body.userIsBot === true ? 'Y' : 'N');
  form.set('auth[application_token]', token);
  form.set('auth[member_id]', String(body.memberId ?? 'mock-member-1'));
  form.set('auth[domain]', 'localhost:3031');
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    return json({ ok: res.ok, status: res.status, body: text, messageId });
  } catch (e) {
    return json({ ok: false, status: 0, error: e instanceof Error ? e.message : 'fetch error', messageId });
  }
}

function debugState(): Record<string, unknown> {
  return {
    bots: [...state.bots.values()].map((b) => ({ ...b })),
    botsV1: [...state.bots.values()].filter((b) => !b.token).length,
    events: Object.fromEntries([...state.events.entries()].map(([k, v]) => [String(k), v])),
    sent: state.sent,
    typing: state.typing,
    notifies: state.notifies,
    leads: [...state.leads.values()].map((l) => ({ id: l.id, ...l.fields })),
    limits: state.limits,
    calls: state.calls.slice(-100),
    counters: { nextBotId: state.nextBotId, nextEventId: state.nextEventId, nextMessageId: state.nextMessageId, nextLeadId: state.nextLeadId },
  };
}

// ─── Сервер ──────────────────────────────────────────────────────────────────

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      // POST /rest/:userId/:code/:method
      const rest = /^\/rest\/(\d+)\/([^/]+)\/(.+)$/.exec(path);
      if (rest && req.method === 'POST') {
        return await handleRest(req, rest[1], rest[2], rest[3]);
      }

      if (path === '/' && req.method === 'GET') {
        return json({ ok: true, service: 'b24-mock', port: PORT, webhookUrl: `http://localhost:${PORT}/rest/1/${WEBHOOK_CODE}/` });
      }

      if (path === '/_event/queue' && req.method === 'POST') {
        return queueEvent(asRecord(await req.json().catch(() => ({}))) ?? {});
      }

      if (path === '/_event' && req.method === 'POST') {
        return await sendV1Webhook(asRecord(await req.json().catch(() => ({}))) ?? {});
      }

      if (path === '/_debug/state' && req.method === 'GET') {
        return json(debugState());
      }

      if (path === '/_reset' && req.method === 'POST') {
        Object.assign(state, createState());
        return json({ ok: true });
      }

      if (path === '/_debug/limits' && req.method === 'POST') {
        const mode = url.searchParams.get('mode');
        if (mode === '429' || mode === '503') {
          state.limits = { mode, remaining: LIMITS_BURST };
        } else {
          state.limits = { mode: null, remaining: 0 };
        }
        console.log('[b24-mock] limits:', state.limits);
        return json({ ok: true, limits: state.limits });
      }

      if (rest) {
        return fail(405, 'METHOD_NOT_ALLOWED', 'Use POST for REST calls');
      }

      return json({ error: 'NOT_FOUND', error_description: `Unknown route ${req.method} ${path}` }, 404);
    } catch (e) {
      console.error('[b24-mock] ошибка обработки запроса:', e);
      return fail(500, 'INTERNAL_ERROR', e instanceof Error ? e.message : 'internal error');
    }
  },
});

console.log(`[b24-mock] запущен: http://localhost:${server.port}/ (вебхук: /rest/1/${WEBHOOK_CODE}/)`);
