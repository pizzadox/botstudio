import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';

/** Список сотрудников портала — для выбора ответственного в конструкторе */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const int = await db.b24Integration.findFirst({
    where: { userId: user.id, active: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!int) return NextResponse.json({ employees: [] });

  const employees = await db.b24Employee.findMany({
    where: { integrationId: int.id, active: true },
    orderBy: [{ pinned: 'desc' }, { name: 'asc' }],
    select: {
      b24UserId: true,
      name: true,
      position: true,
      pinned: true,
    },
  });
  return NextResponse.json({ employees });
}

/** Закрепить/открепить сотрудника в палитре конструктора */
export async function PUT(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const int = await db.b24Integration.findFirst({
    where: { userId: user.id, active: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!int) {
    return NextResponse.json({ error: 'Интеграция Bitrix24 не подключена' }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const b24UserId = Number(body?.b24UserId);
  const pinned = body?.pinned === true;
  if (!Number.isFinite(b24UserId)) {
    return NextResponse.json({ error: 'b24UserId обязателен' }, { status: 400 });
  }
  await db.b24Employee.updateMany({
    where: { integrationId: int.id, b24UserId },
    data: { pinned },
  });
  return NextResponse.json({ ok: true });
}
