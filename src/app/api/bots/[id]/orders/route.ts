import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { createOrder, geocodeAddress, geocodeOrderAddress } from '@/lib/orders'; // IMP-23-BE-06
import { parseWishDate } from '@/lib/wish-date'; // IMP-24-BE-12: pickupAt из wishDate
import { tryParseMytkoConfig } from '@/lib/mytko'; // hotfix op-map-mytko-secret
import { loadB24LeadUrlResolver } from './[orderId]/bitrix24/route'; // IMP-34-B24-07

type Params = { params: Promise<{ id: string }> };

/** Cap для ?take — защита от «выкачаем всю таблицу» (IMP-BE21-21) */
const MAX_TAKE = 500;

/** Список заявок бота — карта, активные, архив. ?take=N (дефолт 500, cap 500). */
export async function GET(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const bot = await db.bot.findUnique({ where: { id } });
  if (!bot || bot.userId !== user.id) {
    return NextResponse.json({ error: 'Бот не найден' }, { status: 404 });
  }

  // Список заявок: select всех скаляров (нужны для карты/карточек/поиска) +
  // только нужные поля диалога; ?take (дефолт 500) — растущий список не «тянем» целиком.
  // Порядок прежний: createdAt desc (новые сверху).
  const takeParam = Number(req.nextUrl.searchParams.get('take') ?? '');
  const take =
    Number.isFinite(takeParam) && takeParam > 0 ? Math.min(Math.floor(takeParam), MAX_TAKE) : 500;
  const [ordersRaw, parsedMytko, total] = await Promise.all([
    db.order.findMany({
      where: { botId: id },
      select: {
        id: true,
        botId: true,
        conversationId: true,
        externalUserId: true,
        number: true,
        type: true,
        clientName: true,
        phone: true,
        city: true,
        address: true,
        size: true,
        wishDate: true,
        comment: true,
        status: true,
        assignee: true,
        // IMP-24-BE-08: экипаж + КП + разобранная дата подачи машины
        crewId: true,
        crew: { select: { id: true, name: true, phone: true } },
        areaLkCode: true,
        areaAddress: true,
        pickupAt: true,
        lat: true,
        lng: true,
        geoSource: true,
        mytkoStatus: true,
        mytkoSyncAt: true,
        mytkoInfo: true,
        mytkoError: true,
        // IMP-34-B24-07: лид Битрикс24 (ссылка на карточку строится ниже, один канал на запрос)
        b24LeadId: true,
        b24LeadStatus: true,
        b24SyncAt: true,
        b24Error: true,
        createdAt: true,
        updatedAt: true,
        completedAt: true,
        conversation: { select: { contact: true, source: true, externalUserId: true } },
        _count: { select: { messages: true } },
      },
      orderBy: { createdAt: 'desc' },
      take,
    }),
    Promise.resolve(tryParseMytkoConfig(bot.mytkoConfig)),
    // IMP-25-04: общее число заявок бота (не зависит от take) — фронт покажет «показаны N из M»
    db.order.count({ where: { botId: id } }),
  ]);

  // IMP-34-B24-07: meta канала Битрикс24 читается один раз на запрос (без N+1 по заявкам)
  // и только если хоть у одной заявки есть лид
  const b24LeadUrl = ordersRaw.some((o) => o.b24LeadId != null) ? await loadB24LeadUrlResolver(id) : () => null;
  // messagesCount — аддитивное поле для чипа «N сообщ.» в списке (форма _count сохранена)
  const orders = ordersRaw.map((o) => ({
    ...o,
    messagesCount: o._count.messages,
    b24LeadUrl: b24LeadUrl(o.b24LeadId),
  }));

  return NextResponse.json({
    orders,
    mytkoEnabled: parsedMytko.cfg.enabled,
    total,
    // hotfix op-map-mytko-secret: пароль MyTKO не расшифровывается (потерян APP_SECRET) —
    // список заявок и карта РАБОТАЮТ, фронт показывает баннер «введите пароль заново»
    mytkoAuthError: parsedMytko.authError,
  });
}

/** Создать заявку вручную (оператор из ЛК) */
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
    const address = String(body.address ?? '').trim().slice(0, 300) || null;
    const city = String(body.city ?? '').trim().slice(0, 120) || null; // IMP-23-BE-06

    // IMP-26-02: lat/lng — валидация диапазонов (семантика эталона IMP-25-09/REV-8
    // у жалоб: тот же текст ошибки и 400). undefined/null — точки нет (в заявке
    // запишется null); нечисловое/NaN/вне диапазона — 400.
    const latValid =
      body.lat === undefined ||
      body.lat === null ||
      (typeof body.lat === 'number' && Number.isFinite(body.lat) && body.lat >= -90 && body.lat <= 90);
    const lngValid =
      body.lng === undefined ||
      body.lng === null ||
      (typeof body.lng === 'number' && Number.isFinite(body.lng) && body.lng >= -180 && body.lng <= 180);
    if (!latValid || !lngValid) {
      return NextResponse.json(
        { error: 'lat/lng — числа (lat −90…90, lng −180…180) или null' },
        { status: 400 }
      );
    }

    let lat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? body.lat : null;
    let lng = typeof body.lng === 'number' && Number.isFinite(body.lng) ? body.lng : null;
    let geoSource: string | null = lat != null && lng != null ? 'manual' : null;
    if (lat == null && lng == null && address) {
      // IMP-23-BE-06: форма оператора собирает адрес через composeAddress на фронте,
      // но страховка на бэкенде: город подставляется, если его нет в адресе
      const geo = await geocodeAddress(geocodeOrderAddress(city, address));
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
        geoSource = 'geocode';
      }
    }

    const order = await createOrder({
      botId: id,
      type: ['waste', 'kgm', 'other'].includes(body.type) ? body.type : 'other',
      clientName: String(body.clientName ?? '').trim().slice(0, 120) || null,
      phone: String(body.phone ?? '').trim().slice(0, 40) || null,
      city,
      address,
      size: String(body.size ?? '').trim().slice(0, 200) || null,
      // IMP-24-BE-12: wishDate унифицирован к 60 символам + сразу разобранная pickupAt
      wishDate: String(body.wishDate ?? '').trim().slice(0, 60) || null,
      pickupAt: parseWishDate(String(body.wishDate ?? '')).date,
      comment: String(body.comment ?? '').trim().slice(0, 1000) || null,
      lat,
      lng,
      geoSource,
    });

    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    console.error('[orders create]', err);
    return NextResponse.json({ error: 'Не удалось создать заявку' }, { status: 500 });
  }
}
