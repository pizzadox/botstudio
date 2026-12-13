import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import {
  b24CheckWebhook,
  createB24Client,
  isB24V1Bot,
  parseBitrix24Meta,
  parseWebhookUrl,
  serializeBitrix24Meta,
} from '@/lib/bitrix24-rest'; // IMP-34-B24-03
// IMP-34-B24-03 (BE-34-20): санитайзер/хелперы Битрикс24 — единые для обоих канальных роутов
import {
  B24_BOT_UNREGISTERED,
  b24UserId,
  countB24Leads,
  readB24Meta,
  sanitizeChannel,
  type B24Meta,
} from '@/app/api/bots/[id]/channels/route';

type Params = { params: Promise<{ id: string }> };

/** Максимальная длина applicationToken (токен событий приложения Битрикс24) */
const B24_APP_TOKEN_MAX = 128;

export async function PUT(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const channel = await db.channel.findUnique({ where: { id }, include: { bot: true } });
  if (!channel || channel.bot.userId !== user.id) {
    return NextResponse.json({ error: 'Канал не найден' }, { status: 404 });
  }

  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    if (typeof body.title === 'string' && body.title.trim()) data.title = body.title.trim().slice(0, 120);

    // IMP-34-B24-03: настройки канала Битрикс24 живут в Channel.meta (JSON).
    // b24ApplicationToken — токен событий приложения (режим webhook),
    // b24NotifyUserId — кто на портале получает уведомления о заявках.
    const isB24 = channel.type === 'bitrix24';
    if (!isB24 && (body.b24ApplicationToken != null || body.b24NotifyUserId != null)) {
      return NextResponse.json(
        { error: 'Настройки Битрикс24 доступны только для канала типа «Битрикс24»' },
        { status: 400 }
      );
    }
    const meta: B24Meta | null = isB24 ? (readB24Meta(channel.meta) ?? parseBitrix24Meta('{}')) : null;
    let metaChanged = false;
    if (meta && body.b24ApplicationToken !== undefined) {
      const raw = body.b24ApplicationToken;
      if (raw === null || raw === '') {
        meta.applicationToken = undefined;
        metaChanged = true;
      } else if (typeof raw !== 'string' || !raw.trim() || raw.trim().length > B24_APP_TOKEN_MAX) {
        return NextResponse.json(
          { error: `b24ApplicationToken — строка до ${B24_APP_TOKEN_MAX} символов или null` },
          { status: 400 }
        );
      } else {
        meta.applicationToken = raw.trim();
        metaChanged = true;
      }
    }
    if (meta && body.b24NotifyUserId !== undefined) {
      const raw = body.b24NotifyUserId;
      if (raw === null) {
        meta.notifyUserId = undefined;
        metaChanged = true;
      } else if (typeof raw !== 'number' || !Number.isInteger(raw) || raw <= 0) {
        return NextResponse.json(
          { error: 'b24NotifyUserId — положительный целый id пользователя портала или null' },
          { status: 400 }
        );
      } else {
        meta.notifyUserId = raw;
        metaChanged = true;
      }
    }

    // Пустой/не переданный token = «не менять» (фронт не знает старого токена —
    // он никогда не покидает сервер), только непустая строка перезаписывает
    if (typeof body.token === 'string' && body.token.trim()) {
      const token = body.token.trim();
      if (!isB24) {
        data.token = token;
      } else if (token !== channel.token && meta) {
        // IMP-34-B24-03: новый URL вебхука = повторная проверка; ошибка → 400 без записи.
        // Бот зарегистрирован на прежнем вебхуке — botId сбрасывается, регистрация
        // повторяется кнопкой «Проверить» (POST /api/channels/[id]/test)
        const parsed = parseWebhookUrl(token);
        if (!parsed) {
          return NextResponse.json(
            { error: 'Укажите URL входящего вебхука Битрикс24 (https://…/rest/…/…/)' },
            { status: 400 }
          );
        }
        const check = await b24CheckWebhook(token).catch(
          (err: unknown): { ok: false; error: string } => ({
            ok: false,
            error: err instanceof Error && err.message ? err.message : String(err),
          })
        );
        if (!check.ok) {
          return NextResponse.json(
            { error: `Вебхук не найден — проверьте URL и права (imbot, crm, im): ${check.error}` },
            { status: 400 }
          );
        }
        data.token = token;
        const prevNotify = b24UserId(meta.userId);
        meta.portal = parsed.portal;
        meta.userId = parsed.userId;
        meta.webhookCode = parsed.webhookCode;
        // Автоматический получатель уведомлений следует за пользователем вебхука;
        // вручную заданный (b24NotifyUserId) не трогаем
        if (meta.notifyUserId === prevNotify) meta.notifyUserId = b24UserId(parsed.userId);
        meta.botId = undefined;
        meta.botName = undefined;
        metaChanged = true;
        data.lastStatus = `Вебхук обновлён: портал ${meta.portal}. ${B24_BOT_UNREGISTERED}`;
      }
    }
    if (meta && metaChanged) data.meta = serializeBitrix24Meta(meta);

    if (typeof body.phone === 'string') data.phone = body.phone.trim() || null;
    if (typeof body.active === 'boolean') data.active = body.active;

    const updated = await db.channel.update({ where: { id: channel.id }, data });
    const origin = new URL(req.url).origin;
    const leadsCount = updated.type === 'bitrix24' ? await countB24Leads(updated.botId) : 0;
    return NextResponse.json({ channel: sanitizeChannel(updated, origin, { leadsCount }) });
  } catch (err) {
    console.error('[channels PUT]', err);
    return NextResponse.json({ error: 'Не удалось обновить канал' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const channel = await db.channel.findUnique({ where: { id }, include: { bot: true } });
  if (!channel || channel.bot.userId !== user.id) {
    return NextResponse.json({ error: 'Канал не найден' }, { status: 404 });
  }

  // IMP-34-B24-04: зарегистрированного на портале бота снимаем best-effort (лимит 3 с,
  // ошибки Битрикс24 не мешают удалить канал) — иначе бот остаётся «висеть» в чатах.
  // Бот старого портала (v1, без botToken) снимается методом imbot.unregister.
  if (channel.type === 'bitrix24') {
    const meta = readB24Meta(channel.meta);
    if (meta?.botId != null) {
      const botId = meta.botId;
      const v1 = isB24V1Bot(meta);
      try {
        await Promise.race([
          createB24Client(meta)
            .call(
              v1 ? 'imbot.unregister' : 'imbot.v2.Bot.unregister',
              v1 ? { BOT_ID: botId } : { botId, botToken: meta.botToken }
            )
            .catch(() => null),
          new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 3000)),
        ]);
      } catch {
        // best effort: портал недоступен — канал всё равно удаляется
      }
    }
  }

  try {
    await db.channel.delete({ where: { id: channel.id } });
  } catch (err) {
    console.error('[channels DELETE]', err);
    return NextResponse.json({ error: 'Не удалось удалить канал' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
