import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { processInbound } from '@/lib/webhook';
import { getFlowCached } from '@/lib/flow-cache';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { parseTake } from '@/lib/api-helpers'; // IMP-34-BE-09: единый разбор ?take
import { inc } from '@/lib/metrics';
import crypto from 'crypto';

/** Cap для ?take — защита от «выкачаем всю таблицу» */
const MAX_TAKE = 500;

/** Кнопки последнего блока меню — для кликабельных чипов в виджете */
function lastMenuButtons(botId: string, botUpdatedAt: Date, botFlow: string, messages: { id: string; role: string; nodeId: string | null }[]) {
  // IMP-25-REV-4: '__bot' — спец-маркер сервисных сообщений без узла (симметрия webhook.ts);
  // старые записи с '__bot' деградируют мягко — просто без чипов
  const lastBotWithNode = [...messages].reverse().find((m) => m.role === 'bot' && m.nodeId && m.nodeId !== '__operator' && m.nodeId !== '__bot');
  if (!lastBotWithNode) return { lastBotWithNodeId: undefined as string | undefined, buttons: undefined as { id: string; text: string }[] | undefined };
  try {
    const flow = getFlowCached(botId, botUpdatedAt, botFlow);
    const node = flow.nodes.find((n) => n.id === lastBotWithNode.nodeId);
    if (node?.type === 'buttons' && node.data.buttons?.length) {
      return { lastBotWithNodeId: lastBotWithNode.id, buttons: node.data.buttons };
    }
  } catch {
    return { lastBotWithNodeId: lastBotWithNode.id, buttons: undefined };
  }
  return { lastBotWithNodeId: lastBotWithNode.id, buttons: undefined };
}

type Params = { params: Promise<{ secret: string }> };

/** GET-ответы демо-эндпоинта никогда не кэшируются (IMP-BE21-11) */
function noStoreJson(body: unknown, status = 200) {
  const res = NextResponse.json(body, { status });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

/**
 * Публичный API демо-чата (веб-виджет для сайта).
 * POST { text, conversationId? } → { conversationId, messages }
 * POST { start: true } → приветствие бота сразу при открытии чата (без реплики
 *   пользователя; движок прогоняет '/start' — приветствие + intake-вопросы)
 * GET  ?conversationId=X        → { messages }  (polling новых сообщений, включая ответы оператора)
 */
export async function POST(req: NextRequest, { params }: Params) {
  const { secret } = await params;
  const channel = await db.channel.findUnique({ where: { secret }, include: { bot: true } });
  if (!channel || channel.type !== 'web') {
    return NextResponse.json({ error: 'Канал не найден' }, { status: 404 });
  }

  // IMP-BE21-10: защита демо-эндпоинта — 20 сообщений с одного ip в минуту
  if (!rateLimit(`demo:${clientIp(req)}`, 20, 60_000)) {
    return NextResponse.json({ error: 'Слишком много сообщений' }, { status: 429 });
  }

  try {
    const body = await req.json();
    // Системный триггер старта: виджет открыли — бот здоровается сам
    const isStart = body.start === true;
    const text = String(body.text ?? '').trim().slice(0, 2000);
    if (!text && !isStart) return NextResponse.json({ error: 'Пустое сообщение' }, { status: 400 });

    const conversationId = body.conversationId ? String(body.conversationId) : undefined;

    // IMP-BE21-10: не больше 10 сообщений в один диалог в минуту (антиспам в виджете)
    if (conversationId && !rateLimit(`democonv:${conversationId}`, 10, 60_000)) {
      return NextResponse.json({ error: 'Слишком часто, подождите минуту' }, { status: 429 });
    }

    // Стабильный id посетителя (localStorage виджета): один гость = одно обращение,
    // даже если localStorage с conversationId был потерян
    const visitorId = body.visitorId ? String(body.visitorId).slice(0, 64) : undefined;
    const externalUserId = visitorId ? `web:${visitorId}` : undefined;

    // Prefill: сайт может передать данные посетителя (телефон/имя/почту —
    // например, залогиненного клиента). При первом входе движок использует
    // телефон для опознания в CRM Bitrix24 до вопросов intake. Нормализация
    // не нужна: isValidPhone в движке принимает 10–11 цифр, поиск в B24
    // сам перебирает варианты +7/8/10 цифр.
    const rawPhone = typeof body.phone === 'string' ? body.phone : '';
    const digits = rawPhone.replace(/\D/g, '');
    const prefillPhone =
      digits.length === 10 || digits.length === 11 ? rawPhone.trim().slice(0, 20) : undefined;
    const prefillName =
      typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 100) : undefined;
    const prefillEmail =
      typeof body.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
        ? body.email.trim().slice(0, 120)
        : undefined;

    const result = await processInbound(channel.id, {
      conversationId,
      externalId: conversationId ?? externalUserId ?? crypto.randomBytes(12).toString('hex'),
      externalUserId,
      text: isStart ? '/start' : text,
      contact: 'Гость сайта',
      trigger: isStart,
      prefillPhone,
      prefillName,
      prefillEmail,
    });

    if (!result.ok) {
      const map: Record<string, string> = {
        bot_not_published: 'Бот ещё не опубликован. Включите «Опубликован» в конструкторе.',
        channel_inactive: 'Канал отключён.',
      };
      return NextResponse.json({ error: map[result.error] ?? 'Ошибка обработки' }, { status: 409 });
    }

    const messages = (
      await db.message.findMany({
        where: { conversationId: result.conversationId },
        orderBy: { createdAt: 'desc' },
        take: parseTake(req.nextUrl.searchParams, 100, MAX_TAKE),
      })
    ).reverse();

    const { lastBotWithNodeId, buttons } = lastMenuButtons(
      channel.botId,
      channel.bot.updatedAt,
      channel.bot.flow,
      messages
    );

    return NextResponse.json({
      conversationId: result.conversationId,
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        buttons: m.id === lastBotWithNodeId ? buttons : undefined,
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    console.error('[demo webhook]', err);
    return NextResponse.json({ error: 'Ошибка сервера' }, { status: 500 });
  }
}

export async function GET(req: NextRequest, { params }: Params) {
  const { secret } = await params;

  // IMP-BE22-17: polling GET тоже дорогой — не больше 60 опросов с одного ip в минуту
  // IMP-34-BE-02: с conversationId лимит по диалогу (120/мин) — виджет с несколькими
  // вкладками/NAT-ированными клиентами не выбивает общий ip-бакет; без conversationId —
  // прежний ip-ключ 60/мин
  const conversationId = req.nextUrl.searchParams.get('conversationId');
  const gateOk = conversationId
    ? rateLimit(`demog:${conversationId}`, 120, 60_000)
    : rateLimit(`demog:${clientIp(req)}`, 60, 60_000);
  if (!gateOk) {
    inc('rateLimited');
    return noStoreJson({ error: 'Слишком много запросов' }, 429);
  }

  const channel = await db.channel.findUnique({ where: { secret }, include: { bot: true } });
  if (!channel || channel.type !== 'web') {
    return noStoreJson({ error: 'Канал не найден' }, 404);
  }

  if (!conversationId) return noStoreJson({ messages: [] });

  const conversation = await db.conversation.findFirst({
    where: { id: conversationId, botId: channel.botId, source: 'web' },
  });
  if (!conversation) return noStoreJson({ messages: [] });

  // IMP-29-B2: параметр after (клиент виджета шлёт его с самого первого дня —
  // id последнего известного ему сообщения) теперь работает: отдаём только
  // хвост с момента якоря. gte, а не gt — сообщения в той же миллисекунде не
  // теряются (клиент дедуплицирует по id). Неизвестный якорь (optimistic
  // 'u…' id или сброс истории) → фильтра нет, отдаём последние take как раньше.
  const afterId = req.nextUrl.searchParams.get('after');
  const where: { conversationId: string; createdAt?: { gte: Date } } = {
    conversationId: conversation.id,
  };
  if (afterId) {
    const anchor = await db.message.findUnique({
      where: { id: afterId },
      select: { createdAt: true },
    });
    if (anchor) where.createdAt = { gte: anchor.createdAt };
  }

  const messages = (
    await db.message.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: parseTake(req.nextUrl.searchParams, 100, MAX_TAKE),
    })
  ).reverse();

  const { lastBotWithNodeId, buttons } = lastMenuButtons(
    channel.botId,
    channel.bot.updatedAt,
    channel.bot.flow,
    messages
  );

  // IMP-BE21-11: публичный polling-ответ — no-store, чтобы прокси не кэшировали
  return noStoreJson({
    messages: messages.map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text,
      buttons: m.id === lastBotWithNodeId ? buttons : undefined,
      createdAt: m.createdAt,
    })),
  });
}
