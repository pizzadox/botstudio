import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import {
  handleB24V2Message,
  handleB24WebhookForm,
  parsePhpForm,
  verifyB24FormToken,
} from '@/lib/bitrix24-inbound';
import { parseBitrix24Meta, type B24V2Event } from '@/lib/bitrix24-rest';

type Params = { params: Promise<{ secret: string }> };

/**
 * IMP-34-B24-18: вебхук канала Битрикс24 — /api/webhook/bitrix24/<secret>.
 *
 * Основной приём сообщений — fetch-режим (poller, imbot.v2.Event.get), поэтому
 * вебхук используется:
 *  - порталами со старым REST (бот зарегистрирован по v1 через imbot.register):
 *    исходящий вебхук присылает форму application/x-www-form-urlencoded
 *    (event=ONIMBOTMESSAGEADD, data[PARAMS][MESSAGE]…, auth[application_token]);
 *    подписи нет — проверяем application_token (403 при несовпадении);
 *  - ручными тестами: JSON с событием imbot.v2 (ONIMBOTV2MESSAGEADD) или
 *    { events: [...] }.
 * Тело ≤256 КБ, rate limit 120 запросов/мин на канал. Всегда отвечаем 200 {ok:true}
 * быстро (обработка в try/catch) — портал не должен ретраить.
 */
const MAX_BODY_BYTES = 256 * 1024;

/** Привести JSON-тело к списку событий v2: массив | {events} | одно событие | «плоское» {message, chat, user} */
function normalizeV2Events(parsed: unknown): B24V2Event[] {
  if (Array.isArray(parsed)) return parsed.filter((e) => !!e && typeof e === 'object') as B24V2Event[];
  if (!parsed || typeof parsed !== 'object') return [];
  const obj = parsed as Record<string, unknown>;
  if (Array.isArray(obj.events)) {
    return obj.events.filter((e): e is B24V2Event => !!e && typeof e === 'object');
  }
  if (obj.data && typeof obj.data === 'object') return [obj as B24V2Event];
  if (obj.message && typeof obj.message === 'object' && obj.chat && typeof obj.chat === 'object') {
    const { message, chat, user, bot, ...rest } = obj;
    return [{ ...rest, data: { message, chat, user, bot } } as unknown as B24V2Event];
  }
  return [];
}

export async function POST(req: NextRequest, { params }: Params) {
  const { secret } = await params;
  const channel = await db.channel.findUnique({
    where: { secret },
    select: { id: true, type: true, meta: true },
  });
  if (!channel || channel.type !== 'bitrix24') {
    return NextResponse.json({ ok: false }, { status: 404 });
  }
  if (!rateLimit(`b24wh:${channel.id}`, 120, 60_000)) {
    return NextResponse.json({ ok: false, error: 'rate_limited' }, { status: 429 });
  }

  const declared = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: 'too_large' }, { status: 413 });
  }

  let body: string;
  try {
    body = await req.text();
  } catch (e) {
    console.error('[b24 webhook] не удалось прочитать тело:', e);
    return NextResponse.json({ ok: false, error: 'bad_body' }, { status: 400 });
  }
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: 'too_large' }, { status: 413 });
  }

  const meta = parseBitrix24Meta(channel.meta);
  const contentType = (req.headers.get('content-type') ?? '').toLowerCase();

  // Пустое тело (проверка адреса) — просто подтверждаем, что роут жив
  if (body.trim() === '') return NextResponse.json({ ok: true });

  try {
    if (contentType.includes('application/json')) {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(body);
      } catch {
        parsed = null;
      }
      for (const ev of normalizeV2Events(parsed)) {
        await handleB24V2Message(channel.id, meta, ev);
      }
    } else {
      // Форма v1 (исходящий вебхук портала), PHP-нотация a[b][c]
      const form = parsePhpForm(body);
      if (!verifyB24FormToken(meta, form, channel.id)) {
        console.warn('[b24 webhook] форма отклонена: application_token не совпал (канал', channel.id, ')');
        return NextResponse.json({ ok: false, error: 'invalid_token' }, { status: 403 });
      }
      await handleB24WebhookForm(channel.id, meta, form);
    }
  } catch (e) {
    console.error('[b24 webhook]', e);
  }

  return NextResponse.json({ ok: true });
}

/** Проверка адреса вебхука GET-запросом — подтверждаем, что роут жив. */
export async function GET() {
  return NextResponse.json({ ok: true });
}
