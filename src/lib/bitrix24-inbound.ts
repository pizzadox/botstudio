import { db } from '@/lib/db';
import { processInbound } from '@/lib/webhook';
import { claimInboundKey } from '@/lib/inbound-dedupe';
import { createHash, timingSafeEqual } from 'crypto';
import {
  b24SendReplies,
  b24Typing,
  isB24V1Bot,
  type B24Scalar,
  type B24V2Event,
  type Bitrix24Meta,
} from '@/lib/bitrix24-rest';

/**
 * IMP-34-B24-12: обработка входящих сообщений Битрикс24.
 *
 * Два пути прихода события, один и тот же обработчик движка:
 *  - v2 / fetch: poller забирает события imbot.v2.Event.get (или портал присылает
 *    JSON на вебхук) → handleB24V2Message;
 *  - v1 / webhook: портал присылает форму application/x-www-form-urlencoded
 *    (исходящий вебхук ONIMBOTMESSAGEADD) → handleB24WebhookForm.
 *
 * Идентификация диалога: один человек = одно обращение (externalUserId = ID
 * пользователя портала). externalId диалога = dialogId ('27' — личный чат,
 * 'chat527' — групповой чат / открытая линия). processInbound обновляет
 * externalId у существующего диалога только для числовых id: «chatNNN»-диалоги
 * сохраняют externalId, полученный при создании. Поэтому:
 *  - новый диалог создаётся сразу с externalId = dialogId (processInbound делает
 *    так, когда у человека ещё нет диалога);
 *  - после успешной обработки мы сами обновляем externalId на актуальный
 *    нечисловой dialogId (fail-safe: при конфликте уникальности — групповой чат,
 *    где уже есть чужой диалог, — обновление молча пропускается). Иначе оператор,
 *    отвечая из инбокса (deliver.ts использует conversation.externalId), попал бы
 *    в старую сессию открытой линии.
 * Ограничение групповых чатов: unique(botId, source, externalId) допускает один
 * диалог на «chatNNN» — сообщения разных участников группового чата попадают в
 * диалог того, кто написал первым (ответы при этом уходят в сам чат).
 *
 * Защита от дублей: externalKey = `b24:<message.id>` (unique в БД) + in-memory
 * claim ПОСЛЕ успешной обработки (как в max-inbound.ts: при сбое ключ не
 * расходуется, повторная доставка обработается заново).
 *
 * PII: в логах только идентификаторы и длины, без текстов сообщений.
 */

/** Проверка формы v1: application_token всегда (timingSafeEqual), иначе member_id */
const formWarned = globalThis as unknown as { __b24FormWarned?: Set<string> };

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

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

async function markStatus(channelId: string, status: string): Promise<void> {
  await db.channel.update({ where: { id: channelId }, data: { lastStatus: status } }).catch(() => {});
}

// ─── BB-коды ──────────────────────────────────────────────────────────────────

/**
 * IMP-34-B24-13: убрать BB-коды из текста сообщения:
 *  - [USER=456]Имя[/USER] → '' (упоминание не является текстом команды);
 *  - [BR] → перевод строки;
 *  - прочие парные [TAG]…[/TAG] → внутренний текст (вложенные — по циклу);
 *  - одиночные остатки [TAG] / [TAG=…] убираются.
 */
export function stripBbCodes(src: string): string {
  if (!src) return '';
  let s = src.replace(/\[USER=\d+\][\s\S]*?\[\/USER\]/gi, '');
  s = s.replace(/\[BR\]/gi, '\n');
  let prev = '';
  let guard = 0;
  while (prev !== s && guard < 10) {
    prev = s;
    guard += 1;
    s = s.replace(/\[([A-Z_]+)(=[^\]]*)?\]((?:(?!\[\/\1\])[\s\S])*)\[\/\1\]/gi, '$3');
  }
  // одиночные остатки [TAG] / [TAG=…] / [/TAG] убираются
  s = s.replace(/\[\/?[A-Z_]+(=[^\]]*)?\]/gi, '');
  return s;
}

// ─── Форма v1 (PHP-нотация) ───────────────────────────────────────────────────

/** «a[b][c]» → ['a','b','c']; без скобок → null */
function splitPhpKey(key: string): string[] | null {
  const m = /^([^\[\]]+)((?:\[[^\[\]]*\])*)$/.exec(key);
  if (!m) return null;
  const parts = [m[1]];
  const re = /\[([^\[\]]*)\]/g;
  let mm: RegExpExecArray | null;
  while ((mm = re.exec(m[2])) !== null) parts.push(mm[1]);
  return parts;
}

/**
 * IMP-34-B24-14: разобрать тело application/x-www-form-urlencoded в PHP-нотации:
 *   data[PARAMS][MESSAGE]=текст  →  { data: { PARAMS: { MESSAGE: 'текст' } } }
 * Все значения — строки (как в PHP). Числовые индексы остаются ключами объекта.
 */
export function parsePhpForm(input: string | URLSearchParams): Record<string, unknown> {
  const params = typeof input === 'string' ? new URLSearchParams(input) : input;
  const root: Record<string, unknown> = {};
  for (const [rawKey, value] of params) {
    const path = splitPhpKey(rawKey);
    if (!path) {
      root[rawKey] = value;
      continue;
    }
    let node: Record<string, unknown> = root;
    for (let i = 0; i < path.length; i++) {
      const key = path[i];
      if (i === path.length - 1) {
        node[key] = value;
        break;
      }
      const next = node[key];
      const nextRec = asRecord(next);
      if (nextRec) {
        node = nextRec;
      } else {
        const fresh: Record<string, unknown> = {};
        node[key] = fresh;
        node = fresh;
      }
    }
  }
  return root;
}

/** Плоский ключ PHP-нотации для пути: ['data','PARAMS'] → 'data[PARAMS]' */
function flatKey(path: string[]): string {
  return path[0] + path.slice(1).map((p) => `[${p}]`).join('');
}

/** Значение по пути ['data','PARAMS','MESSAGE'] — вложенно или плоским ключом data[PARAMS][MESSAGE] */
function pickFormValue(form: Record<string, unknown>, ...path: string[]): unknown {
  let node: unknown = form;
  for (const key of path) {
    const rec = asRecord(node);
    if (!rec) {
      node = undefined;
      break;
    }
    node = rec[key];
  }
  if (node !== undefined && node !== null) return node;
  return form[flatKey(path)];
}

function pickFormRecord(form: Record<string, unknown>, ...path: string[]): Record<string, unknown> {
  const nested = path.reduce<unknown>((acc, key) => asRecord(acc)?.[key], form);
  const rec = asRecord(nested);
  if (rec) return rec;
  const prefix = `${flatKey(path)}[`;
  const flat: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(form)) {
    if (k.startsWith(prefix) && k.endsWith(']')) flat[k.slice(prefix.length, -1)] = v;
  }
  return flat;
}

function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb);
}

/**
 * IMP-34-B24-14: проверка подписи формы v1. Подписи (hash) у исходящего вебхука
 * нет — сравниваем auth[application_token] с meta.applicationToken
 * (timingSafeEqual). Если applicationToken в канале не задан — принимаем только
 * при совпадении meta.memberId (или когда memberId тоже не задан) и один раз
 * предупреждаем в лог.
 */
export function verifyB24FormToken(
  meta: Bitrix24Meta,
  form: Record<string, unknown>,
  channelId?: string | null
): boolean {
  const auth = pickFormRecord(form, 'auth');
  const token = str(auth.application_token).trim();
  const memberId = str(auth.member_id).trim();
  if (meta.applicationToken) {
    return token.length > 0 && safeEqual(token, meta.applicationToken);
  }
  if (meta.memberId && memberId !== meta.memberId) return false;
  const key = channelId ?? meta.portal;
  if (!formWarned.__b24FormWarned) formWarned.__b24FormWarned = new Set();
  if (!formWarned.__b24FormWarned.has(key)) {
    formWarned.__b24FormWarned.add(key);
    console.warn(
      '[b24] канал',
      key,
      '— application_token не задан: форма v1 принята без проверки подписи (укажите токен исходящего вебхука в настройках канала)'
    );
  }
  return true;
}

// ─── Общая обработка ──────────────────────────────────────────────────────────

interface InboundContext {
  dialogId: string;
  externalUserId: string | undefined;
  text: string;
  contact: string | undefined;
  externalKey: string | undefined;
  messageLabel: string;
}

async function runEngineAndReply(channelId: string, meta: Bitrix24Meta, ctx: InboundContext): Promise<void> {
  const result = await processInbound(channelId, {
    externalId: ctx.dialogId,
    externalUserId: ctx.externalUserId,
    text: ctx.text.slice(0, 2000),
    contact: ctx.contact,
    externalKey: ctx.externalKey,
  });

  if (!result.ok) {
    if (result.error === 'bot_not_published') {
      await markStatus(channelId, 'Опубликуйте бота в конструкторе');
    }
    console.warn('[b24] сообщение пропущено (канал', channelId, '):', result.error);
    return;
  }

  // in-memory claim — только после успешной обработки (сбой не расходует ключ)
  if (ctx.externalKey) claimInboundKey(`${channelId}:${ctx.externalKey}`);
  if (result.duplicate) return; // уже отвечали на это сообщение

  await syncExternalId(result.conversationId, ctx.dialogId);
  await b24SendReplies(channelId, meta, ctx.dialogId, result.messages);
}

/**
 * IMP-34-B24-12: подтянуть externalId диалога до актуального нечислового dialogId
 * («chatNNN» — группа/открытая линия), чтобы операторские ответы уходили в ту
 * сессию, откуда клиент пишет сейчас. Числовые dialogId обновляет processInbound.
 */
async function syncExternalId(conversationId: string, dialogId: string): Promise<void> {
  if (/^\d+$/.test(dialogId)) return;
  try {
    await db.conversation.updateMany({
      where: { id: conversationId, externalId: { not: dialogId } },
      data: { externalId: dialogId },
    });
  } catch {
    // конфликт уникальности (чужой диалог в том же чате) — оставляем как есть
  }
}

// ─── Событие v2 ───────────────────────────────────────────────────────────────

function scalarStr(v: B24Scalar | undefined): string {
  return v === undefined || v === null ? '' : String(v);
}

function scalarNum(v: B24Scalar | undefined): number | undefined {
  return num(v);
}

/**
 * IMP-34-B24-15: обработать событие imbot.v2 (ONIMBOTV2MESSAGEADD).
 * Скаляры события могут быть строками (webhook-режим) — приводим.
 * Пропускаем сообщения ботов и системные; текст очищается от BB-кодов.
 */
export async function handleB24V2Message(channelId: string, meta: Bitrix24Meta, ev: B24V2Event): Promise<void> {
  const data = ev?.data;
  const message = data?.message;
  const chat = data?.chat;
  const user = data?.user;
  if (!message || !chat) return;
  const type = scalarStr(ev.type).toUpperCase();
  if (type && !/MESSAGEADD$/.test(type)) return; // обновления/удаления и прочие события не обрабатываем
  if (bool(user?.bot)) return;
  if (bool(message.isSystem)) return;

  const text = stripBbCodes(scalarStr(message.text)).trim();
  if (!text) return;

  const dialogId = resolveDialogId(chat, message, user);
  if (!dialogId) return;

  const messageId = scalarStr(message.id).trim();
  const authorId = scalarNum(user?.id) ?? scalarNum(message.authorId);
  const ctx: InboundContext = {
    dialogId,
    externalUserId: authorId !== undefined ? String(authorId) : undefined,
    text,
    contact: scalarStr(user?.name).trim() || undefined,
    externalKey: messageId ? `b24:${messageId}` : undefined,
    messageLabel: messageId || '?',
  };

  // «бот печатает» пока движок готовит ответ (fire-and-forget, ошибки игнорируются)
  void b24Typing(meta, dialogId).catch(() => {});

  try {
    await runEngineAndReply(channelId, meta, ctx);
  } catch (e) {
    console.error('[b24] событие', ctx.messageLabel, 'не обработано (канал', channelId, '):', e);
  }
}

function resolveDialogId(chat: NonNullable<B24V2Event['data']>['chat'], message: NonNullable<B24V2Event['data']>['message'], user: NonNullable<B24V2Event['data']>['user']): string {
  const explicit = scalarStr(chat?.dialogId).trim();
  if (explicit) return explicit;
  const chatType = scalarStr(chat?.type).toLowerCase();
  const chatId = scalarNum(chat?.id) ?? scalarNum(message?.chatId);
  if (chatType === 'private') {
    return String(scalarNum(user?.id) ?? scalarNum(message?.authorId) ?? chatId ?? '');
  }
  if (chatId !== undefined) return `chat${chatId}`;
  return '';
}

// ─── Форма v1 (исходящий вебхук) ──────────────────────────────────────────────

/**
 * IMP-34-B24-16: обработать форму исходящего вебхука v1 (ONIMBOTMESSAGEADD):
 *   data[PARAMS][MESSAGE], [MESSAGE_ID], [DIALOG_ID], [FROM_USER_ID], [MESSAGE_TYPE],
 *   data[USER][ID], data[USER][NAME], auth[application_token], auth[member_id].
 * Сначала проверяем подпись (verifyB24FormToken), затем тот же путь, что и v2.
 * Ответ — через b24SendReplies (для v1-бота — imbot.message.add).
 */
export async function handleB24WebhookForm(
  channelId: string,
  meta: Bitrix24Meta,
  form: Record<string, unknown>
): Promise<void> {
  const event = str(pickFormValue(form, 'event')).toUpperCase();
  if (event && !/MESSAGEADD$/.test(event)) return;
  if (!verifyB24FormToken(meta, form, channelId)) {
    console.warn('[b24] форма v1 отклонена: application_token не совпал (канал', channelId, ')');
    return;
  }

  const params = pickFormRecord(form, 'data', 'PARAMS');
  const user = pickFormRecord(form, 'data', 'USER');
  const text = stripBbCodes(str(params.MESSAGE)).trim();
  if (!text) return;

  const fromUserId = num(params.FROM_USER_ID) ?? num(user.ID);
  // Битрикс24 присылает и сообщения самого бота — пропускаем их
  if (bool(user.BOT)) return;
  if (meta.botId !== undefined && fromUserId !== undefined && fromUserId === meta.botId) return;

  const dialogId = str(params.DIALOG_ID).trim() || (fromUserId !== undefined ? String(fromUserId) : '');
  if (!dialogId) return;
  const messageId = str(params.MESSAGE_ID).trim();

  const ctx: InboundContext = {
    dialogId,
    externalUserId: fromUserId !== undefined ? String(fromUserId) : undefined,
    text,
    contact: str(user.NAME).trim() || undefined,
    externalKey: messageId ? `b24:${messageId}` : undefined,
    messageLabel: messageId || '?',
  };

  if (!isB24V1Bot(meta)) void b24Typing(meta, dialogId).catch(() => {});

  try {
    await runEngineAndReply(channelId, meta, ctx);
  } catch (e) {
    console.error('[b24] форма v1: событие', ctx.messageLabel, 'не обработано (канал', channelId, '):', e);
  }
}
