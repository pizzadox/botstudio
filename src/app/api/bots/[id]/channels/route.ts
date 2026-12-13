import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { maskToken, webhookUrlFor } from '@/lib/mask';
import {
  b24CheckWebhook,
  b24RegisterBot,
  newB24BotCode,
  newB24BotToken,
  parseBitrix24Meta,
  parseWebhookUrl,
  serializeBitrix24Meta,
} from '@/lib/bitrix24-rest'; // IMP-34-B24-01
import type { Channel } from '@prisma/client';

type Params = { params: Promise<{ id: string }> };

const VALID_TYPES = ['telegram', 'whatsapp', 'max', 'web', 'bitrix24']; // IMP-34-B24-01

/** IMP-34-B24-01: тип meta канала Битрикс24 (без импорта типа из lib — берём из парсера) */
export type B24Meta = ReturnType<typeof parseBitrix24Meta>;

/** IMP-34-B24-01: ошибки внешних вызовов → строка для lastStatus / ответа 400 */
export function errText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : String(err);
}

/** IMP-34-B24-01: userId из URL вебхука → числый id пользователя портала (NaN не пишем) */
export function b24UserId(userId: string): number | undefined {
  const n = Number(userId);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/** IMP-34-B24-01: meta канала без исключений (битый JSON → null, канал не «роняет» список) */
export function readB24Meta(raw: string | null | undefined): B24Meta | null {
  try {
    return parseBitrix24Meta(raw);
  } catch {
    return null;
  }
}

/** IMP-34-B24-02: число заявок бота, отправленных в CRM (для бейджа канала) */
export async function countB24Leads(botId: string): Promise<number> {
  return db.order.count({ where: { botId, b24LeadId: { not: null } } });
}

/** Текст статуса «бот не зарегистрирован» — единый для create/PUT/test */
export const B24_BOT_UNREGISTERED = 'Бот не зарегистрирован — нажмите «Проверить»';

/** IMP-34-B24-02: публичный блок настроек Битрикс24 (botToken/код вебхука не отдаются) */
function b24Public(ch: Channel, leadsCount: number) {
  const meta = readB24Meta(ch.meta);
  return {
    portal: meta?.portal ?? '',
    botRegistered: meta?.botId != null,
    botName: meta?.botName ?? null,
    eventMode: meta?.eventMode ?? ('fetch' as const),
    notifyUserId: meta?.notifyUserId ?? null,
    leadsCount,
  };
}

/**
 * Санитайзер канала: token не покидает сервер (IMP-BE21-01) —
 * фронт получает tokenMasked/hasToken и готовый webhookUrl.
 * IMP-34-B24-02 (BE-34-20): ЕДИНЫЙ санитайзер для /api/bots/[id]/channels
 * и /api/channels/[id] — для bitrix24 добавляется публичный блок b24
 * (portal/бот/режим событий; botToken и код вебхука наружу не отдаются).
 */
export function sanitizeChannel(ch: Channel, origin: string, opts: { leadsCount?: number } = {}) {
  return {
    id: ch.id,
    botId: ch.botId,
    type: ch.type,
    title: ch.title,
    tokenMasked: maskToken(ch.token),
    hasToken: !!ch.token,
    phone: ch.phone,
    secret: ch.secret,
    webhookUrl: webhookUrlFor(origin, ch.type, ch.secret),
    b24: ch.type === 'bitrix24' ? b24Public(ch, opts.leadsCount ?? 0) : null,
    active: ch.active,
    lastStatus: ch.lastStatus,
    createdAt: ch.createdAt,
  };
}

export async function GET(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const bot = await db.bot.findUnique({ where: { id } });
  if (!bot || bot.userId !== user.id) {
    return NextResponse.json({ error: 'Бот не найден' }, { status: 404 });
  }

  const origin = new URL(req.url).origin;
  const channels = await db.channel.findMany({ where: { botId: id }, orderBy: { createdAt: 'asc' } });
  // IMP-34-B24-02: лиды считаются одним запросом на список, а не на каждый канал
  const leadsCount = channels.some((ch) => ch.type === 'bitrix24') ? await countB24Leads(id) : 0;
  return NextResponse.json({
    channels: channels.map((ch) => sanitizeChannel(ch, origin, { leadsCount })),
  });
}

/**
 * IMP-34-B24-01: подключение канала Битрикс24.
 * token = URL входящего вебхука. Канал создаётся ПЕРВЫМ (id нужен для botCode),
 * затем проверяется вебхук (не прошел — канал удаляется, 400) и регистрируется
 * бот (неудача не блокирует: бот регистрируется повторно кнопкой «Проверить»).
 */
async function createBitrix24Channel(
  bot: { id: string; name: string },
  req: NextRequest,
  title: string | null,
  token: string | null
) {
  const origin = new URL(req.url).origin;
  const url = token ?? '';
  const parsed = parseWebhookUrl(url);
  if (!parsed) {
    return NextResponse.json(
      { error: 'Укажите URL входящего вебхука Битрикс24 (https://…/rest/…/…/)' },
      { status: 400 }
    );
  }

  const channel = await db.channel.create({
    data: { botId: bot.id, type: 'bitrix24', title: title ?? 'Битрикс24', token: url },
  });

  const meta: B24Meta = {
    portal: parsed.portal,
    userId: parsed.userId,
    webhookCode: parsed.webhookCode,
    botToken: newB24BotToken(),
    botCode: newB24BotCode(channel.id),
    eventMode: 'fetch',
  };
  meta.notifyUserId = b24UserId(parsed.userId);

  const check = await b24CheckWebhook(url).catch(
    (err: unknown): { ok: false; error: string } => ({ ok: false, error: errText(err) })
  );
  if (!check.ok) {
    await db.channel.delete({ where: { id: channel.id } }).catch(() => {});
    return NextResponse.json(
      { error: `Вебхук не найден — проверьте URL и права (imbot, crm, im): ${check.error}` },
      { status: 400 }
    );
  }

  const notes: string[] = [];
  // Вебхук другого пользователя портала — не ошибка (права могут быть делегированы),
  // но предупреживаем в статусе канала
  if (check.userId !== meta.userId) {
    notes.push(`Внимание: вебхук выпущен на пользователя ${check.userId}, а в URL указан ${meta.userId}`);
  }

  const reg = await b24RegisterBot(meta, bot.name, channel.id).catch(
    (err: unknown): { ok: false; error: string } => ({ ok: false, error: errText(err) })
  );
  const main =
    reg.ok
      ? `OK: портал ${meta.portal}, бот «${meta.botName ?? reg.botName}» (id ${reg.botId})`
      : B24_BOT_UNREGISTERED;
  if (!reg.ok) console.warn(`[b24 channel ${channel.id}] бот не зарегистрирован: ${reg.error}`);

  const updated = await db.channel.update({
    where: { id: channel.id },
    data: { meta: serializeBitrix24Meta(meta), lastStatus: [main, ...notes].join('. ') },
  });
  return NextResponse.json({ channel: sanitizeChannel(updated, origin, { leadsCount: 0 }) });
}

export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const bot = await db.bot.findUnique({ where: { id } });
  if (!bot || bot.userId !== user.id) {
    return NextResponse.json({ error: 'Бот не найден' }, { status: 404 });
  }

  try {
    const body = await req.json();
    const type = String(body.type ?? '');
    if (!VALID_TYPES.includes(type)) {
      return NextResponse.json({ error: 'Неизвестный тип канала' }, { status: 400 });
    }
    const title = String(body.title ?? '').trim().slice(0, 120) || null;
    const token = String(body.token ?? '').trim() || null;
    const phone = String(body.phone ?? '').trim() || null;

    if ((type === 'telegram' || type === 'max') && !token) {
      return NextResponse.json({ error: 'Укажите токен бота' }, { status: 400 });
    }

    // IMP-34-B24-01: у Битрикс24 своя ветка — проверка вебхука + регистрация бота
    if (type === 'bitrix24') {
      return createBitrix24Channel(bot, req, title, token);
    }

    const defaults: Record<string, string> = {
      telegram: 'Telegram-бот',
      whatsapp: 'WhatsApp',
      max: 'MAX-бот',
      web: 'Демо-чат сайта',
      bitrix24: 'Битрикс24',
    };

    const channel = await db.channel.create({
      data: {
        botId: bot.id,
        type,
        title: title ?? defaults[type],
        token,
        phone,
      },
    });
    const origin = new URL(req.url).origin;
    return NextResponse.json({ channel: sanitizeChannel(channel, origin) });
  } catch (err) {
    console.error('[channels POST]', err);
    return NextResponse.json({ error: 'Не удалось создать канал' }, { status: 500 });
  }
}
