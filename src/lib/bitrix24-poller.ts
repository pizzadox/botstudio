import { db } from '@/lib/db';
import { handleB24V2Message } from '@/lib/bitrix24-inbound';
import {
  b24ErrorMessage,
  createB24Client,
  isB24AuthError,
  isB24BotError,
  parseBitrix24Meta,
  serializeBitrix24Meta,
  type B24V2EventResult,
  type Bitrix24Meta,
} from '@/lib/bitrix24-rest';

/**
 * IMP-34-B24-17: фоновый приёмник событий чат-ботов Битрикс24 (fetch-режим).
 *
 * Структура повторяет src/lib/max-poller.ts: один процесс — один poller
 * (globalThis-флаг __b24Poller), список каналов синхронизируется каждые 5 секунд,
 * для каждого активного канала type='bitrix24' с eventMode='fetch' и botId
 * крутится собственный цикл опроса imbot.v2.Event.get (раз в 10 секунд).
 *
 * Курсор: Channel.meta.eventOffset. Читаем события с offset=eventOffset,
 * обрабатываем батч (каждое событие — в своём try/catch), затем сохраняем
 * nextOffset в Channel.meta. Падение процесса посреди батча приводит к повторной
 * обработке событий — дубли отсекаются по externalKey `b24:<message.id>`
 * (unique в БД). hasMore → следующий запрос сразу, без паузы.
 *
 * Каналы в webhook-режиме (eventMode='webhook', боты v1) не опрашиваются —
 * события приходит на /api/webhook/bitrix24/[secret].
 */

const SYNC_INTERVAL_MS = 5000;
const POLL_INTERVAL_MS = 10000;
const EVENT_LIMIT = 100;

/** Экспоненциальный backoff: delay = min(5000 * 2^n, cap) (как в max-poller) */
function backoffDelay(attempt: number, capMs: number): number {
  const n = Math.max(attempt - 1, 0);
  return Math.min(5000 * 2 ** n, capMs);
}

interface ChannelLoop {
  stopped: boolean;
  /** Первый успешный Event.get — снимаем статус ошибки с канала */
  connected: boolean;
}

interface PollerGlobal {
  started: boolean;
  loops: Map<string, ChannelLoop>;
}

const g = globalThis as unknown as { __b24Poller?: PollerGlobal };

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function startB24Poller(): void {
  if (g.__b24Poller?.started) return;
  g.__b24Poller = { started: true, loops: new Map() };
  console.log('[b24-poller] запущен');
  void syncLoop();
}

/** Канал подходит для опроса: активный bitrix24 с токеном, fetch-режимом и зарегистрированным ботом */
function isPollable(ch: { type: string; active: boolean; token: string | null; meta: string | null }): boolean {
  if (ch.type !== 'bitrix24' || !ch.active || !ch.token) return false;
  const meta = parseBitrix24Meta(ch.meta);
  return meta.eventMode === 'fetch' && meta.botId !== undefined && !!meta.botToken;
}

/** Главный цикл: синхронизирует набор каналов с циклами опроса. */
async function syncLoop(): Promise<void> {
  for (;;) {
    try {
      const channels = await db.channel.findMany({
        where: { type: 'bitrix24', active: true, token: { not: null } },
        select: { id: true, type: true, active: true, token: true, meta: true },
      });
      const pollable = channels.filter(isPollable);
      const loops = g.__b24Poller?.loops;
      if (loops) {
        for (const [id, loop] of loops) {
          if (!pollable.some((c) => c.id === id)) {
            loop.stopped = true;
            loops.delete(id);
            console.log('[b24-poller] канал остановлен:', id);
          }
        }
        for (const ch of pollable) {
          if (!loops.has(ch.id)) {
            const loop: ChannelLoop = { stopped: false, connected: false };
            loops.set(ch.id, loop);
            void channelLoop(ch.id, loop);
          }
        }
      }
    } catch (e) {
      console.error('[b24-poller] ошибка синхронизации каналов:', e);
    }
    await sleep(SYNC_INTERVAL_MS);
  }
}

/** Цикл опроса imbot.v2.Event.get для одного канала. */
async function channelLoop(channelId: string, loop: ChannelLoop): Promise<void> {
  console.log('[b24-poller] канал запущен:', channelId);
  let errorCount = 0;
  let authErrorCount = 0;

  while (!loop.stopped) {
    try {
      const ch = await db.channel.findUnique({ where: { id: channelId } });
      if (!ch || !ch.active || ch.type !== 'bitrix24' || !ch.token) break;
      const meta = parseBitrix24Meta(ch.meta);
      if (meta.eventMode !== 'fetch' || meta.botId === undefined || !meta.botToken) break;

      const client = createB24Client(meta, channelId);
      const params: Record<string, unknown> = {
        botId: meta.botId,
        botToken: meta.botToken,
        limit: EVENT_LIMIT,
      };
      if (meta.eventOffset !== undefined) params.offset = meta.eventOffset;

      const res = await client.call<B24V2EventResult>('imbot.v2.Event.get', params);
      if (!res.ok) {
        if (isB24BotError(res) || isB24AuthError(res)) {
          // права/бот: статус канала уже записан клиентом; ждём до 5 минут,
          // чтобы не долбить API, пока пользователь не исправит настройки
          authErrorCount += 1;
          const delay = backoffDelay(authErrorCount, 300000);
          if (authErrorCount <= 3 || authErrorCount % 10 === 0) {
            console.warn(
              '[b24-poller] канал',
              channelId,
              '—',
              res.error,
              `| повтор через ${Math.round(delay / 1000)}с`
            );
          }
          await sleep(delay);
          continue;
        }
        errorCount += 1;
        const delay = backoffDelay(errorCount, 120000);
        if (errorCount <= 3 || errorCount % 20 === 0) {
          console.error(
            '[b24-poller] канал',
            channelId,
            '—',
            b24ErrorMessage(res),
            `| повтор через ${Math.round(delay / 1000)}с`
          );
        }
        if (errorCount === 3) {
          // устойчивый сбой связи — показываем в статусе канала (не чаще, чем после 3 промахов подряд)
          await db.channel
            .update({
              where: { id: channelId },
              data: { lastStatus: `Ошибка соединения с Битрикс24: ${b24ErrorMessage(res).slice(0, 120)}` },
            })
            .catch(() => {});
        }
        await sleep(delay);
        continue;
      }

      errorCount = 0;
      authErrorCount = 0;

      const events = Array.isArray(res.result?.events) ? res.result.events : [];
      const nextOffset = toNum(res.result?.nextOffset);
      for (const ev of events) {
        try {
          await handleB24V2Message(channelId, meta, ev);
        } catch (e) {
          console.error('[b24-poller] событие не обработано (канал', channelId, '):', e);
        }
      }

      // Курсор — после обработки батча; перечитываем свежий meta, чтобы не затереть
      // изменения настроек канала, сделанные пользователем во время обработки
      if (nextOffset !== undefined && nextOffset !== meta.eventOffset) {
        await persistEventOffset(channelId, nextOffset);
        meta.eventOffset = nextOffset;
      }

      if (!loop.connected) {
        loop.connected = true;
        await markConnected(channelId);
      }

      // Есть ещё события — забираем сразу; иначе ждём очередной тик
      if (boolValue(res.result?.hasMore) && nextOffset !== undefined && nextOffset !== params.offset) {
        continue;
      }
      await sleep(POLL_INTERVAL_MS);
    } catch (e) {
      errorCount += 1;
      const delay = backoffDelay(errorCount, 120000);
      console.error(
        '[b24-poller] канал',
        channelId,
        '— непредвиденная ошибка:',
        e,
        `| повтор через ${Math.round(delay / 1000)}с`
      );
      await sleep(delay);
    }
  }

  loop.stopped = true;
  g.__b24Poller?.loops.delete(channelId);
  console.log('[b24-poller] канал завершён:', channelId);
}

async function persistEventOffset(channelId: string, offset: number): Promise<void> {
  const ch = await db.channel.findUnique({ where: { id: channelId }, select: { meta: true } });
  const fresh: Bitrix24Meta = parseBitrix24Meta(ch?.meta);
  fresh.eventOffset = offset;
  await db.channel
    .update({ where: { id: channelId }, data: { meta: serializeBitrix24Meta(fresh) } })
    .catch((e: unknown) => console.error('[b24-poller] не сохранил eventOffset (канал', channelId, '):', e));
}

async function markConnected(channelId: string): Promise<void> {
  await db.channel
    .update({ where: { id: channelId }, data: { lastStatus: 'OK: получаю сообщения из Битрикс24' } })
    .catch(() => {});
}

function toNum(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

function boolValue(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'Y';
}
