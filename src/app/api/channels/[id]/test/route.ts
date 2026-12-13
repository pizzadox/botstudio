import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import type { Channel } from '@prisma/client';
import {
  b24CheckWebhook,
  b24ErrorMessage,
  b24RegisterBot,
  createB24Client,
  isB24V1Bot,
  parseBitrix24Meta,
  parseWebhookUrl,
  serializeBitrix24Meta,
} from '@/lib/bitrix24-rest'; // IMP-34-B24-05
import {
  B24_BOT_UNREGISTERED,
  countB24Leads,
  errText,
  readB24Meta,
  sanitizeChannel,
} from '@/app/api/bots/[id]/channels/route'; // IMP-34-B24-05 (BE-34-20)

type Params = { params: Promise<{ id: string }> };

type ChannelWithBot = Channel & { bot: { name: string } };

/** Ответ imbot.v2.Bot.get: { bot: { id, code, eventMode, … }, users: […] } */
type BotGetResult = { bot?: { id?: unknown; eventMode?: unknown } } | null;

/**
 * IMP-34-B24-05: «Проверить» канал Битрикс24 (POST /api/channels/[id]/test).
 *  1) проверяем входящий вебхук (profile);
 *  2) бот не зарегистрирован — регистрируем (imbot.v2.Bot.register, для старых
 *     порталов — imbot.register);
 *  3) бот зарегистрирован — подтверждаем, что он есть на портале (imbot.v2.Bot.get;
 *     бот старого портала без botToken не проверяется — там метода v2 нет). Если
 *     записи бота на портале нет (удалён вручную) — регистрируем заново.
 * Результат всегда пишется в Channel.lastStatus. Ошибка проверки — 200 + ok:false
 * (фронт показывает message как toast). Для остальных типов каналов проверка
 * пока не реализована → 400.
 */
async function testBitrix24(channel: ChannelWithBot, req: NextRequest) {
  const origin = new URL(req.url).origin;
  const respond = async (
    data: { lastStatus?: string; meta?: string },
    result: { ok: boolean; message: string }
  ) => {
    const updated = await db.channel.update({ where: { id: channel.id }, data });
    return NextResponse.json({
      ...result,
      channel: sanitizeChannel(updated, origin, { leadsCount: await countB24Leads(channel.botId) }),
    });
  };

  if (!channel.token) {
    const message = 'Вебхук не указан — укажите URL входящего вебхука Битрикс24';
    return respond({ lastStatus: message }, { ok: false, message });
  }

  const check = await b24CheckWebhook(channel.token).catch(
    (err: unknown): { ok: false; error: string } => ({ ok: false, error: errText(err) })
  );
  if (!check.ok) {
    const message = `Вебхук не найден — проверьте URL и права (imbot, crm, im): ${check.error}`;
    return respond({ lastStatus: message }, { ok: false, message });
  }

  const meta = readB24Meta(channel.meta) ?? parseBitrix24Meta('{}');
  // Портал/пользователь/код вебхука — из сохранённого URL (самовосстановление
  // после ручных правок БД). botToken/botCode не трогаем: пустой botToken означает
  // бота старого портала (v1), коды генерирует сама регистрация
  const parsed = parseWebhookUrl(channel.token);
  if (parsed) {
    meta.portal = parsed.portal;
    meta.userId = parsed.userId;
    meta.webhookCode = parsed.webhookCode;
  }

  // Вебхук другого пользователя портала — не ошибка, но предупреждаем в статусе
  const warn =
    check.userId !== meta.userId
      ? `Внимание: вебхук выпущен на пользователя ${check.userId}, а в URL указан ${meta.userId}`
      : null;
  const status = (main: string, notes: string[] = []) => [main, ...(warn ? [warn] : []), ...notes].join('. ');
  const okMessage = (notes: string[] = []) =>
    status(`OK: портал ${meta.portal}, бот «${meta.botName ?? channel.bot.name}» (id ${meta.botId})`, notes);
  const register = () =>
    b24RegisterBot(meta, channel.bot.name, channel.id).catch(
      (err: unknown): { ok: false; error: string } => ({ ok: false, error: errText(err) })
    );

  if (meta.botId == null) {
    const reg = await register();
    if (reg.ok) {
      const message = okMessage();
      return respond({ meta: serializeBitrix24Meta(meta), lastStatus: message }, { ok: true, message });
    }
    return respond(
      { meta: serializeBitrix24Meta(meta), lastStatus: status(B24_BOT_UNREGISTERED) },
      { ok: false, message: `Бот не зарегистрирован: ${reg.error}` }
    );
  }

  if (!isB24V1Bot(meta)) {
    // Бот зарегистрирован по v2 — подтверждаем его наличие на портале тем же botToken
    const got = await createB24Client(meta, channel.id)
      .call<BotGetResult>('imbot.v2.Bot.get', { botId: meta.botId, botToken: meta.botToken })
      .catch(() => null);
    if (got?.ok) {
      // Режим доставки событий — как на портале (webhook, если у бота задан обработчик)
      const mode = got.result?.bot?.eventMode;
      if (mode === 'webhook' || mode === 'fetch') meta.eventMode = mode;
      const message = okMessage();
      return respond({ meta: serializeBitrix24Meta(meta), lastStatus: message }, { ok: true, message });
    }
    // Записи бота на портале нет (или портал недоступен) — перерегистрируем под тем же botCode
    const reason = got ? b24ErrorMessage(got) : 'портал не ответил';
    const reg = await register();
    if (reg.ok) {
      const message = okMessage(['Бот зарегистрирован заново']);
      return respond({ meta: serializeBitrix24Meta(meta), lastStatus: message }, { ok: true, message });
    }
    return respond(
      { meta: serializeBitrix24Meta(meta), lastStatus: status(B24_BOT_UNREGISTERED) },
      { ok: false, message: `Бот не найден на портале (${reason}); перерегистрация не удалась: ${reg.error}` }
    );
  }

  // Бот старого портала (v1): метода imbot.v2.Bot.get нет — считаем регистрацию
  // подтверждённой, раз вебхук работает
  const message = okMessage(['режим webhook']);
  return respond({ lastStatus: message }, { ok: true, message });
}

export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 });

  const channel = await db.channel.findUnique({ where: { id }, include: { bot: true } });
  if (!channel || channel.bot.userId !== user.id) {
    return NextResponse.json({ error: 'Канал не найден' }, { status: 404 });
  }

  // IMP-34-B24-05: проверка реализована для Битрикс24; для прочих типов — 400
  if (channel.type !== 'bitrix24') {
    return NextResponse.json({ error: 'Проверка для этого типа канала недоступна' }, { status: 400 });
  }
  if (!rateLimit(`b24test:${user.id}`, 20, 60_000)) {
    return NextResponse.json({ error: 'Слишком много проверок — повторите через минуту' }, { status: 429 });
  }

  try {
    return await testBitrix24(channel, req);
  } catch (err) {
    console.error('[channels test]', err);
    return NextResponse.json({ error: 'Не удалось проверить канал' }, { status: 500 });
  }
}
