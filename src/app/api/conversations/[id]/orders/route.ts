import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { tryParseMytkoConfig } from '@/lib/mytko'; // hotfix op-map-mytko-secret
import { loadB24LeadUrlResolver } from '@/app/api/bots/[id]/orders/[orderId]/bitrix24/route'; // IMP-34-B24-07

type Params = { params: Promise<{ id: string }> };

/**
 * Заявки, связанные с диалогом: созданные в нём (conversationId)
 * или оставленные этим же клиентом в боте (externalUserId).
 */
// IMP-29-B2: обёртка try/catch — сбой БД отдаёт JSON 500 вместо plain-text
export async function GET(req: NextRequest, ctx: Params) {
  try {
    return await conversationOrders(req, ctx);
  } catch (err) {
    console.error('[conversation orders]', err);
    return NextResponse.json({ error: 'Не удалось получить заявки диалога' }, { status: 500 });
  }
}

async function conversationOrders(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const conversation = await db.conversation.findUnique({ where: { id } });
  if (!conversation) return NextResponse.json({ error: 'Диалог не найден' }, { status: 404 });

  const bot = await db.bot.findUnique({ where: { id: conversation.botId } });
  if (!bot || bot.userId !== user.id) {
    return NextResponse.json({ error: 'Диалог не найден' }, { status: 404 });
  }

  const orders = await db.order.findMany({
    where: {
      botId: bot.id,
      OR: [{ conversationId: conversation.id }, { externalUserId: conversation.externalUserId ?? '__none__' }],
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      number: true,
      type: true,
      status: true,
      address: true,
      city: true,
      size: true,
      wishDate: true,
      clientName: true,
      phone: true,
      assignee: true,
      mytkoStatus: true,
      mytkoInfo: true,
      mytkoSyncAt: true,
      // IMP-34-B24-07: лид Битрикс24 (ссылка на карточку строится ниже, один канал на запрос)
      b24LeadId: true,
      b24LeadStatus: true,
      b24SyncAt: true,
      b24Error: true,
      createdAt: true,
    },
  });

  // IMP-34-B24-07: meta канала Битрикс24 читается один раз (без N+1), только если есть лиды
  const b24LeadUrl = orders.some((o) => o.b24LeadId != null) ? await loadB24LeadUrlResolver(bot.id) : () => null;

  return NextResponse.json({
    orders: orders.map((o) => ({ ...o, b24LeadUrl: b24LeadUrl(o.b24LeadId) })),
    mytkoEnabled: tryParseMytkoConfig(bot.mytkoConfig).cfg.enabled, // hotfix op-map-mytko-secret: не падаем на потере APP_SECRET
  });
}
