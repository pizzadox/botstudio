import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import { tryParseMytkoConfig, mytkoSyncOrder, getFreshToken, getAreaCodesCached, getAreasCached, serializeMytkoConfig } from '@/lib/mytko';
import { b24LeadUrlFor } from '../bitrix24/route'; // IMP-34-B24-07

type Params = { params: Promise<{ id: string; orderId: string }> };

/**
 * Синхронизация заявки с MyTKO «Чистая логистика»:
 * проверяем токен (логин/пароль), получаем отчёты водителей и ищем факт вывоза
 * по адресу заявки. Результат пишется в заявку (mytkoStatus / mytkoInfo / mytkoError)
 * и показывается бейджем во всех разделах.
 */
// IMP-29-B2: обёртка try/catch — сбой внешнего API/БД отдаёт JSON 500 вместо plain-text
export async function POST(req: NextRequest, ctx: Params) {
  try {
    return await mytkoSync(req, ctx);
  } catch (err) {
    console.error('[mytko sync]', err);
    return NextResponse.json({ error: 'Не удалось синхронизировать заявку с MyTKO' }, { status: 500 });
  }
}

async function mytkoSync(req: NextRequest, { params }: Params) {
  const { id, orderId } = await params;
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  // IMP-34-BE-18: синхронизация — десятки запросов к внешнему API; не больше 10 в минуту на пользователя
  if (!rateLimit(`mytko-sync:${user.id}`, 10, 60_000)) {
    return NextResponse.json({ error: 'Слишком много попыток синхронизации, подождите минуту' }, { status: 429 });
  }

  const bot = await db.bot.findUnique({ where: { id } });
  if (!bot || bot.userId !== user.id) {
    return NextResponse.json({ error: 'Бот не найден' }, { status: 404 });
  }

  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order || order.botId !== bot.id) {
    return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });
  }

  // hotfix op-map-mytko-secret: если пароль не расшифровывается (потерян APP_SECRET) —
  // понятная 400 с текстом, а не молчаливый 500 синхронизации
  const { cfg, authError } = tryParseMytkoConfig(bot.mytkoConfig);
  if (authError) {
    return NextResponse.json({ error: authError }, { status: 400 });
  }
  if (!cfg.enabled) {
    return NextResponse.json({ error: 'Интеграция MyTKO выключена в разделе «Каналы»' }, { status: 400 });
  }

  // IMP-34-BE-18: коды КП — узкий список вместо всего реестра (~11k кодов → десятки
  // запросов GraphQL на клик): известен код КП заявки — только он (+ ручные коды);
  // известен город — реестр, префильтрованный по адресу КП (как resolveAreaCodes в
  // роуте mytko), пусто после фильтра — полный реестр; иначе — полный реестр (кэш 5 мин)
  const manualCodes = (cfg.lkCodes ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  let areaCodes: string[];
  if (order.areaLkCode) {
    areaCodes = [...new Set([order.areaLkCode, ...manualCodes])];
  } else {
    let registryCodes: string[] | null = null;
    if (order.city) {
      const needle = order.city.toLowerCase();
      const byCity = (await getAreasCached(bot.id))
        .filter((a) => (a.address ?? '').toLowerCase().includes(needle))
        .map((a) => a.lkCode);
      if (byCity.length > 0) registryCodes = byCity;
    }
    registryCodes ??= await getAreaCodesCached(bot.id);
    areaCodes = [...new Set([...registryCodes, ...manualCodes])];
  }

  const res = await mytkoSyncOrder(
    cfg,
    {
      city: order.city,
      address: order.address,
      createdAt: order.createdAt,
      areaLkCode: order.areaLkCode, // IMP-34-BE-06: известный код КП — матч только по коду
    },
    areaCodes
  );

  // Авто-реавторизация могла обновить истёкший токен — сохраняем его в конфиг бота,
  // чтобы следующие запросы не начинались с протухшего токена
  if (cfg.enabled && cfg.apiUrl) {
    const fresh = getFreshToken(cfg.apiUrl, cfg.username);
    if (fresh && fresh !== cfg.token) {
      cfg.token = fresh;
      cfg.tokenIssuedAt = new Date().toISOString();
      // serializeMytkoConfig: пароль шифруется (enc:v1:), а не пишется plaintext'ом (волна 21)
      await db.bot.update({ where: { id: bot.id }, data: { mytkoConfig: serializeMytkoConfig(cfg) } });
    }
  }

  // IMP-25-01: тот же include, что в PATCH /orders/[orderId] — фронт заменяет order
  // ЦЕЛИКОМ (setOrder(d.order)), и плоский ответ затирал полный DTO карточки:
  // пропадали «Открыть диалог» (conversation), экипаж/tel и счётчик сообщений.
  const updated = await db.order.update({
    where: { id: order.id },
    data: {
      mytkoStatus: res.status,
      mytkoSyncAt: new Date(),
      mytkoInfo: res.info,
      mytkoError: res.error,
    },
    include: {
      conversation: {
        select: { id: true, contact: true, source: true, externalUserId: true, needsOperator: true },
      },
      crew: { select: { id: true, name: true, phone: true } },
      _count: { select: { messages: true } },
    },
  });
  // messagesCount — плоское поле, как в PATCH карточки (внутренняя форма _count наружу не отдаётся)
  const { _count, ...flat } = updated;
  // IMP-34-B24-07: b24LeadUrl — та же форма, что в PATCH /orders/[orderId]
  const orderDto = { ...flat, messagesCount: _count.messages, b24LeadUrl: await b24LeadUrlFor(bot.id, updated.b24LeadId) };
  return NextResponse.json({ ok: res.ok, order: orderDto });
}
