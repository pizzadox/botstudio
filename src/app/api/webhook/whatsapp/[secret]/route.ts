import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { db } from '@/lib/db';
import { processInbound } from '@/lib/webhook';
import { rateLimit } from '@/lib/rate-limit';
import { isBodyTooLarge, readTextLimited } from '@/lib/api-helpers';

type Params = { params: Promise<{ secret: string }> };

/**
 * Вебхук для WhatsApp Cloud API (Meta).
 * Поддерживает формат Meta (entry→changes→value→messages) и простой JSON {from, text}
 * (последний — только с ?key=<secret канала>, см. ниже).
 *
 * IMP-34-BE-04 (гигиена публичного вебхука):
 *  - тело ≤ 64 КБ (content-length + фактическая длина), иначе 413;
 *  - rate-limit 60/мин на канал;
 *  - если пришёл заголовок x-hub-signature-256 — проверяем HMAC-SHA256
 *    (ключ — channel.secret, данные — сырое тело), несовпадение → 403;
 *  - простой формат {from, text} принимается ТОЛЬКО при
 *    ?key=<channel.secret> — иначе игнорируем (200), как и любое не распознанное тело;
 *  - ответы бота (result.replies) уходят через локальный хелпер с таймаутом 8 с;
 *    ответы оператора доставляет deliver.ts.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const { secret } = await params;
  const channel = await db.channel.findUnique({ where: { secret } });
  if (!channel || channel.type !== 'whatsapp') {
    return NextResponse.json({ ok: false }, { status: 404 });
  }

  // IMP-34-BE-04: лимит на канал — публичный URL, дешевле отсечь поток сразу
  if (!rateLimit(`wa:${channel.id}`, 60, 60_000)) {
    return NextResponse.json({ ok: false, error: 'Слишком много запросов' }, { status: 429 });
  }

  // IMP-34-BE-04: сырое тело нужно для HMAC — размер проверяем до разбора JSON
  let raw: string;
  try {
    raw = await readTextLimited(req);
  } catch (e) {
    if (isBodyTooLarge(e)) {
      return NextResponse.json({ ok: false, error: 'Слишком большое тело' }, { status: 413 });
    }
    throw e;
  }

  // IMP-34-BE-04: подпись Meta X-Hub-Signature-256: «sha256=<hex HMAC>».
  // Заголовка нет — не проверяем (канал мог быть настроен без подписи).
  const signature = req.headers.get('x-hub-signature-256');
  if (signature && !verifyHubSignature(raw, channel.secret, signature)) {
    return NextResponse.json({ ok: false, error: 'Подпись не совпадает' }, { status: 403 });
  }

  try {
    const body = JSON.parse(raw) as {
      entry?: Array<{ changes?: Array<{ value?: Record<string, unknown> }> }>;
      from?: unknown;
      text?: unknown;
      name?: unknown;
    };

    // Формат WhatsApp Cloud API
    const value = body?.entry?.[0]?.changes?.[0]?.value as
      | {
          messages?: Array<{ id?: string; from?: string; text?: { body?: string } }>;
          contacts?: Array<{ profile?: { name?: string } }>;
        }
      | undefined;
    const waMessage = value?.messages?.[0];
    let from: string | undefined = waMessage?.from;
    let text: string | undefined = waMessage?.text?.body;
    let contact: string | undefined =
      value?.contacts?.[0]?.profile?.name ?? waMessage?.from;

    // Простой формат {from, text} — только с ключом канала в query (IMP-34-BE-04):
    // без него любой, кто знает secret URL, мог бы писать в диалоги от чужого имени
    if (!from && body?.from) {
      if (req.nextUrl.searchParams.get('key') !== channel.secret) {
        return NextResponse.json({ ok: true });
      }
      from = String(body.from);
      text = String(body.text ?? '');
      contact = typeof body.name === 'string' ? body.name : undefined;
    }

    if (from && text) {
      const result = await processInbound(channel.id, {
        externalId: String(from),
        // IMP-34-BE-04: человек + ключ сообщения — как в Telegram/MAX:
        // повторная доставка того же wamid не порождает второй ответ
        externalUserId: from,
        externalKey: waMessage?.id,
        text: text.slice(0, 2000),
        contact,
      });

      // Отправка ответов бота через WhatsApp Cloud API (phone = Phone Number ID);
      // нет токена/phone — пропускаем (ответы остаются в диалоге для оператора)
      if (result.ok && channel.token && channel.phone) {
        for (const reply of result.replies) {
          await sendWhatsAppText(channel.token, channel.phone, from, reply);
        }
      }
    }
  } catch (err) {
    console.error('[whatsapp webhook]', err);
  }

  return NextResponse.json({ ok: true });
}

/** IMP-34-BE-04: отправка текста в WhatsApp Cloud API, таймаут 8 с; ошибки только в лог */
async function sendWhatsAppText(token: string, phoneId: string, to: string, text: string): Promise<void> {
  try {
    const res = await fetch(`https://graph.facebook.com/v19.0/${phoneId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: text },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error('[whatsapp send] HTTP', res.status);
  } catch (e) {
    console.error('[whatsapp send]', e);
  }
}

/**
 * IMP-34-BE-04: проверка «sha256=<hex>» от HMAC-SHA256(raw, secret).
 * Сравнение — timingSafeEqual по байтам (длины разные — сразу false).
 */
function verifyHubSignature(raw: string, secret: string, header: string): boolean {
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(header, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
