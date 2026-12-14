import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
// Шаблоны сценариев (IMP-30-01/30-02): применение к СУЩЕСТВУЮЩЕМУ боту
import { buildTemplateFlow, isFlowTemplateId } from '@/lib/flow-templates';
import { normalizeFlow } from '@/lib/flow-validate';

type Params = { params: Promise<{ id: string }> };

/**
 * «Использовать шаблон и сохранить»: заменяет сценарий существующего бота
 * выбранным шаблоном. Клиент конструктора после успеха перезагружает сценарий
 * (новый updatedAt — кэш движка протухает сам, CAS-версия обновляется).
 */
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  try {
    const user = await getSessionUser(req);
    if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

    const bot = await db.bot.findUnique({ where: { id } });
    if (!bot || bot.userId !== user.id) {
      return NextResponse.json({ error: 'Бот не найден' }, { status: 404 });
    }

    if (!rateLimit(`tpl:${user.id}`, 10, 60_000)) {
      return NextResponse.json({ error: 'Слишком часто — подождите минуту' }, { status: 429 });
    }

    const body = (await req.json().catch(() => ({}))) as { templateId?: unknown };
    const templateId = isFlowTemplateId(body.templateId) ? body.templateId : null;
    if (!templateId) {
      return NextResponse.json({ error: 'Неизвестный шаблон' }, { status: 400 });
    }

    // Тот же конвейер, что при создании бота: фабрика → normalizeFlow → Bot.flow
    const built = buildTemplateFlow(templateId);
    const v = normalizeFlow(built);
    if (!v.ok) {
      return NextResponse.json({ error: v.error }, { status: 500 });
    }

    const updated = await db.bot.update({
      where: { id: bot.id },
      data: { flow: v.flow },
      select: { id: true, updatedAt: true },
    });
    return NextResponse.json({ ok: true, bot: { id: updated.id, updatedAt: updated.updatedAt } });
  } catch (err) {
    console.error('[bots template]', err);
    return NextResponse.json({ error: 'Не удалось применить шаблон' }, { status: 500 });
  }
}
