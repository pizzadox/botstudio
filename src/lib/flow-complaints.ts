import { db } from '@/lib/db';
import { parseWishDate } from '@/lib/wish-date';

/**
 * Помощники жалоб, общие для движка (flow-engine.ts) и операций узла
 * «Действие» (flow-actions.ts). Вынесены в отдельный модуль, чтобы
 * flow-actions не тянул за собой весь движок (циклический импорт).
 */

export type ComplaintType = 'no_pickup' | 'damaged' | 'overflow' | 'other';

export const COMPLAINT_TYPES = new Set<string>(['no_pickup', 'damaged', 'overflow', 'other']);

/** Ключевые слова типа жалобы: порядок важен (первое совпадение wins) */
const COMPLAINT_TYPE_PATTERNS: [RegExp, ComplaintType][] = [
  [/вывез|вывоз/, 'no_pickup'],
  [/поврежд|сломан|разбит/, 'damaged'],
  [/переполн/, 'overflow'],
];

/** Свободный текст (текст кнопки/ответ) → каноничный тип жалобы */
export function mapComplaintType(raw: string): ComplaintType {
  const s = (raw ?? '').toLowerCase();
  for (const [re, type] of COMPLAINT_TYPE_PATTERNS) {
    if (re.test(s)) return type;
  }
  return 'other';
}

/** whenVar — свободный текст («вчера», «24.10», «3 октября»).
 *  IMP-25-13: русские даты разбираются parseWishDate (импорт из wish-date.ts —
 *  цикла нет: wish-date самодостаточен и ничего не импортирует из движка);
 *  «вчера/позавчера» добавлены локально (в wish-date их нет — парсер заявок
 *  смотрит только вперёд). ISO/числовые даты — прежний new Date() fallback;
 *  нераспознанное → null, как раньше. */
export function parseComplaintWhen(raw: string): Date | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  const parsed = parseWishDate(v);
  if (parsed.matched && parsed.date) return parsed.date;
  // вчера/позавчера — по календарю Europe/Moscow (сервис Новгородской области,
  // как в wish-date; не зависит от TZ сервера)
  const lower = v.toLowerCase().replace(/ё/g, 'е');
  const m = /(?:^|[^\p{L}\p{N}])(позавчера|вчера)(?=$|[^\p{L}\p{N}])/u.exec(lower);
  if (m) {
    const offset = m[1] === 'позавчера' ? -2 : -1;
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Moscow',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const get = (t: string) => parseInt(parts.find((p) => p.type === t)?.value ?? '', 10);
    const d = new Date(Date.UTC(get('year'), get('month') - 1, get('day') + offset, 9, 0, 0));
    if (!Number.isNaN(d.getTime())) return d; // полдень московского дня в UTC (как в wish-date)
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Создание жалобы из сценария: number = max+1 по боту (ретрай на гонку
 * unique(botId, number) — как у заявок). Ошибки НЕ роняют движок (try/catch
 * в месте вызова).
 */
export async function createScenarioComplaint(input: {
  botId: string;
  conversationId?: string | null;
  type: string;
  description: string;
  happenedAt?: Date | null;
  contact?: string | null;
  // IMP-24-BE-04: адрес/координаты инцидента (сценарий, последняя заявка диалога или геокодинг)
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}) {
  const agg = await db.complaint.aggregate({
    where: { botId: input.botId },
    _max: { number: true },
  });
  const base = (agg._max.number ?? 0) + 1;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.complaint.create({
        data: {
          botId: input.botId,
          conversationId: input.conversationId ?? null,
          number: base + attempt,
          type: COMPLAINT_TYPES.has(input.type) ? input.type : 'other',
          status: 'new',
          description: input.description.trim().slice(0, 2000),
          happenedAt: input.happenedAt ?? null,
          contact: input.contact ?? null,
          // IMP-24-BE-04: гео-контекст жалобы
          address: input.address?.trim().slice(0, 300) || null,
          lat: input.lat ?? null,
          lng: input.lng ?? null,
          source: 'scenario',
        },
      });
    } catch (e) {
      const code = e && typeof e === 'object' && 'code' in e ? (e as { code?: string }).code : undefined;
      if (code === 'P2002' && attempt < 2) continue;
      throw e;
    }
  }
  throw new Error('complaint_number_race');
}
