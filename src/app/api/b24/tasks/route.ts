import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { parseTake } from '@/lib/api-helpers';

const STATUS_LABELS: Record<string, string> = {
  '1': 'Новая',
  '2': 'Ждёт выполнения',
  '3': 'В работе',
  '4': 'Ждёт контроля',
  '5': 'Завершена',
  '6': 'Отложена',
  '7': 'Отклонена',
};

/** Список задач, созданных из флоу (с именем бота и диалогом) */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const int = await db.b24Integration.findFirst({
    where: { userId: user.id, active: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!int) return NextResponse.json({ tasks: [] });

  const take = parseTake(req.nextUrl.searchParams, 30, 100);
  const tasks = await db.b24Task.findMany({
    where: { integrationId: int.id },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      id: true,
      taskId: true,
      title: true,
      status: true,
      responsibleUserId: true,
      responsibleName: true,
      taskUrl: true,
      completionDelivered: true,
      createdAt: true,
      conversationId: true,
      bot: { select: { name: true } },
    },
  });

  return NextResponse.json({
    tasks: tasks.map((t) => ({
      ...t,
      statusLabel: STATUS_LABELS[t.status] ?? t.status,
      botName: t.bot?.name ?? null,
    })),
  });
}
