import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { createB24Client, parseWebhookUrl, type Bitrix24Meta } from '@/lib/bitrix24-rest';

/** Публичное представление интеграции — без секрета вебхука */
function publicIntegration(int: {
  id: string;
  portal: string;
  restUserId: string;
  label: string | null;
  active: boolean;
  lastStatus: string | null;
  lastSyncAt: Date | null;
  createdAt: Date;
  webhookCode: string;
}) {
  return {
    id: int.id,
    portal: int.portal,
    restUserId: int.restUserId,
    label: int.label,
    active: int.active,
    lastStatus: int.lastStatus,
    lastSyncAt: int.lastSyncAt,
    createdAt: int.createdAt,
    // секрет не отдаём — только маску для узнавания
    webhookMask: int.webhookCode.slice(0, 4) + '••••',
    hasWebhook: int.webhookCode.length > 0,
  };
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const int = await db.b24Integration.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: 'asc' },
  });
  const [employeesCount, tasksCount, openTasks] = int
    ? await Promise.all([
        db.b24Employee.count({ where: { integrationId: int.id, active: true } }),
        db.b24Task.count({ where: { integrationId: int.id } }),
        db.b24Task.count({ where: { integrationId: int.id, status: { not: '5' } } }),
      ])
    : [0, 0, 0];

  return NextResponse.json({
    integration: int ? publicIntegration(int) : null,
    stats: { employees: employeesCount, tasks: tasksCount, openTasks },
  });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const body = await req.json().catch(() => null);
  const webhookUrl = String(body?.webhookUrl ?? '').trim();
  if (!webhookUrl) {
    return NextResponse.json({ error: 'Укажите URL вебхука Bitrix24' }, { status: 400 });
  }

  const parsed = parseWebhookUrl(webhookUrl);
  if (!parsed) {
    return NextResponse.json(
      { error: 'Некорректный URL вебхука. Формат: https://portal.bitrix24.ru/rest/ID/код/' },
      { status: 400 }
    );
  }

  // Проверка живости вебхука и прав: profile + scope (нужны task и user)
  const meta: Bitrix24Meta = {
    portal: parsed.portal,
    userId: parsed.userId,
    webhookCode: parsed.webhookCode,
    botToken: '',
    botCode: '',
    eventMode: 'webhook',
  };
  const client = createB24Client(meta);
  const profile = await client.call<{ ID?: string; NAME?: string; LAST_NAME?: string }>('profile');
  if (!profile.ok) {
    return NextResponse.json(
      { error: `Вебхук не отвечает: ${profile.error_description ?? profile.error}` },
      { status: 400 }
    );
  }
  const scopes = await client.call<string[]>('scope');
  const scopeList = scopes.ok ? (scopes.result ?? []) : [];
  const hasTask = scopeList.includes('task');
  const hasUser = scopeList.includes('user');
  if (!hasTask || !hasUser) {
    return NextResponse.json(
      {
        error: `У вебхука не хватает прав: нужны «Задачи» (task) и «Пользователи» (user). Текущие: ${scopeList.join(', ') || '—'}`,
      },
      { status: 400 }
    );
  }

  const integration = await db.b24Integration.upsert({
    where: { userId_portal: { userId: user.id, portal: parsed.portal } },
    create: {
      userId: user.id,
      portal: parsed.portal,
      restUserId: parsed.userId,
      webhookCode: parsed.webhookCode,
      label: body?.label ? String(body.label).slice(0, 100) : null,
      lastStatus: `OK: подключено как ${profile.result?.NAME ?? ''} ${profile.result?.LAST_NAME ?? ''} (id ${parsed.userId})`,
    },
    update: {
      restUserId: parsed.userId,
      webhookCode: parsed.webhookCode,
      active: true,
      lastStatus: `OK: подключено как ${profile.result?.NAME ?? ''} ${profile.result?.LAST_NAME ?? ''} (id ${parsed.userId})`,
    },
  });

  return NextResponse.json({ integration: publicIntegration(integration) });
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  await db.b24Integration.deleteMany({ where: { userId: user.id } });
  return NextResponse.json({ ok: true });
}
