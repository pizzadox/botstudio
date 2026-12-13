import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import {
  b24CreateOrUpdateLead,
  b24LeadStatusId,
  b24LeadUrl,
  parseBitrix24Meta,
} from '@/lib/bitrix24-rest'; // IMP-34-B24-06

type Params = { params: Promise<{ id: string; orderId: string }> };

/** Канал Битрикс24 бота (для ссылок на лиды берётся первый созданный) */
async function findB24Channel(botId: string, activeOnly: boolean) {
  return db.channel.findFirst({
    where: activeOnly ? { botId, type: 'bitrix24', active: true } : { botId, type: 'bitrix24' },
    orderBy: { createdAt: 'asc' },
    select: { id: true, meta: true },
  });
}

/**
 * IMP-34-B24-07: сборщик ссылок на карточку лида для списка заявок.
 * Meta канала Битрикс24 читается ОДИН раз на запрос (без N+1 по заявкам);
 * лида нет / канал удалён → ссылка null.
 */
export async function loadB24LeadUrlResolver(
  botId: string
): Promise<(leadId: number | null | undefined) => string | null> {
  const channel = await findB24Channel(botId, false);
  if (!channel) return () => null;
  const meta = parseBitrix24Meta(channel.meta);
  if (!meta.portal) return () => null;
  return (leadId) => (leadId != null ? b24LeadUrl(meta, leadId) : null);
}

/** IMP-34-B24-07: ссылка на лид для одиночной заявки (запрос канала — только если есть лид) */
export async function b24LeadUrlFor(botId: string, leadId: number | null | undefined): Promise<string | null> {
  if (leadId == null) return null;
  return (await loadB24LeadUrlResolver(botId))(leadId);
}

/**
 * IMP-34-B24-06: отправить заявку в CRM Битрикс24 (создать или обновить лид).
 * Успех: 200 {ok:true, order} + order.b24LeadUrl; сбой Битрикс24: 502 {ok:false, error, order}
 * (в заявку пишется b24Error); нет активного канала — 400.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const { id, orderId } = await params;
  try {
    const user = await getSessionUser(req);
    if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

    const bot = await db.bot.findUnique({ where: { id } });
    if (!bot || bot.userId !== user.id) {
      return NextResponse.json({ error: 'Бот не найден' }, { status: 404 });
    }
    const order = await db.order.findUnique({ where: { id: orderId } });
    if (!order || order.botId !== bot.id) {
      return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });
    }

    const channel = await findB24Channel(bot.id, true);
    if (!channel) {
      return NextResponse.json(
        { error: 'Подключите канал Битрикс24 в разделе «Каналы»' },
        { status: 400 }
      );
    }
    if (!rateLimit(`b24lead:${user.id}`, 30, 60_000)) {
      return NextResponse.json({ error: 'Слишком много отправок — повторите через минуту' }, { status: 429 });
    }
    const meta = parseBitrix24Meta(channel.meta);
    if (!meta.portal) {
      return NextResponse.json(
        { error: 'Настройки канала Битрикс24 повреждены — переподключите канал в разделе «Каналы»' },
        { status: 400 }
      );
    }

    // Повторная отправка обновляет существующий лид (b24LeadId), а не создаёт дубль
    const res = await b24CreateOrUpdateLead(
      meta,
      {
        id: order.id,
        number: order.number,
        type: order.type,
        clientName: order.clientName,
        phone: order.phone,
        city: order.city,
        address: order.address,
        size: order.size,
        wishDate: order.wishDate,
        comment: order.comment,
        status: order.status,
      },
      order.b24LeadId ?? undefined,
      channel.id
    );

    // Та же форма, что PATCH /orders/[orderId]: conversation + crew + messagesCount
    const include = {
      conversation: {
        select: { id: true, contact: true, source: true, externalUserId: true, needsOperator: true },
      },
      crew: { select: { id: true, name: true, phone: true } },
      _count: { select: { messages: true } },
    } as const;

    if (res.ok) {
      const updated = await db.order.update({
        where: { id: order.id },
        data: {
          b24LeadId: res.leadId,
          b24LeadStatus: b24LeadStatusId(order.status),
          b24SyncAt: new Date(),
          b24Error: null,
        },
        include,
      });
      const { _count, ...flat } = updated;
      const leadUrl = res.url || b24LeadUrl(meta, res.leadId);
      // leadUrl — и внутри order (форма PATCH/GET карточки, и там поле называется b24LeadUrl),
      // и сверху ответа (контракт фронта: {order, b24LeadUrl})
      return NextResponse.json({
        ok: true,
        order: { ...flat, messagesCount: _count.messages, b24LeadUrl: leadUrl },
        b24LeadUrl: leadUrl,
      });
    }

    const updated = await db.order.update({
      where: { id: order.id },
      data: { b24Error: res.error, b24SyncAt: new Date() },
      include,
    });
    const { _count, ...flat } = updated;
    return NextResponse.json(
      {
        ok: false,
        error: res.error,
        order: {
          ...flat,
          messagesCount: _count.messages,
          b24LeadUrl: updated.b24LeadId != null ? b24LeadUrl(meta, updated.b24LeadId) : null,
        },
      },
      { status: 502 }
    );
  } catch (err) {
    console.error('[b24 lead]', err);
    return NextResponse.json({ error: 'Не удалось отправить заявку в Битрикс24' }, { status: 500 });
  }
}
