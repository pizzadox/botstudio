import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { b24SyncEmployees } from '@/lib/bitrix24-tasks';

/** Синхронизация справочника сотрудников портала (user.get → B24Employee) */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const int = await db.b24Integration.findFirst({
    where: { userId: user.id, active: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!int) {
    return NextResponse.json({ error: 'Интеграция Bitrix24 не подключена' }, { status: 400 });
  }

  const res = await b24SyncEmployees(int);
  if (!res.ok) {
    return NextResponse.json({ error: res.error ?? 'Не удалось синхронизировать' }, { status: 502 });
  }
  return NextResponse.json({ ok: true, synced: res.synced });
}
