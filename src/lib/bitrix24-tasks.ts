/**
 * Bitrix24: задачи, сотрудники и опознание клиента из CRM.
 *
 * Работает через исходящий вебхук портала (scope: task, user, crm) — подключение
 * хранится в модели B24Integration (уровень аккаунта студии). Использует тот же
 * REST-клиент и rate limiter, что и канал-интеграция (bitrix24-rest.ts).
 *
 * Поток:
 *   флоу-узел message с createTask → b24CreateTask → задача на ответственном
 *   (ID сотрудника портала) → запись B24Task (связка с диалогом/заявкой).
 *   Обратная связь — поллер (bitrix24-task-poller.ts): новые комментарии
 *   сотрудников и завершение задачи доставляются клиенту в чат диалога.
 *
 * Опознание клиента: вопрос с флагом lookupB24 после телефона ищет контакт в
 * CRM (crm.contact.list по PHONE) → переменные {{b24.contact_name}},
 * {{b24.company}} для дальнейших шагов сценария.
 */
import { db } from '@/lib/db';
import { createB24Client, type Bitrix24Meta } from '@/lib/bitrix24-rest';
import { stripBbCodes } from '@/lib/bitrix24-inbound';

// ─── Meta из записи интеграции ────────────────────────────────────────────────

type IntegrationRecord = {
  id: string;
  portal: string;
  restUserId: string;
  webhookCode: string;
};

/** Минимальный meta для REST-клиента (без бота — задачи/CRM не требуют imbot) */
export function integrationMeta(int: IntegrationRecord): Bitrix24Meta {
  return {
    portal: int.portal,
    userId: int.restUserId,
    webhookCode: int.webhookCode,
    botToken: '',
    botCode: '',
    eventMode: 'webhook',
  };
}

/** Активная интеграция владельца бота (первая по userId) */
export async function findIntegrationForBot(botId: string) {
  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: { userId: true },
  });
  if (!bot) return null;
  return db.b24Integration.findFirst({
    where: { userId: bot.userId, active: true },
    orderBy: { createdAt: 'asc' },
  });
}

// ─── Сотрудники (справочник ответственных) ────────────────────────────────────

export interface B24PortalUser {
  ID: string | number;
  NAME?: string;
  LAST_NAME?: string;
  SECOND_NAME?: string;
  WORK_POSITION?: string | null;
  ACTIVE?: boolean | string;
}

function fullName(u: B24PortalUser): string {
  return [u.LAST_NAME, u.NAME, u.SECOND_NAME].filter(Boolean).join(' ').trim() || `Пользователь ${u.ID}`;
}

/** Синхронизация справочника сотрудников из user.get (активные).
 *  ВАЖНО: user.get отдаёт максимум 50 записей за запрос — идём по страницам
 *  через параметр start, пока приходят непустые батчи. */
export async function b24SyncEmployees(int: IntegrationRecord): Promise<{
  ok: boolean;
  synced?: number;
  error?: string;
}> {
  const client = createB24Client(integrationMeta(int));
  const PAGE = 50;
  const users: B24PortalUser[] = [];
  for (let page = 0; page < 20; page++) {
    const res = await client.call<B24PortalUser[]>('user.get', {
      filter: { ACTIVE: true },
      select: ['ID', 'NAME', 'LAST_NAME', 'SECOND_NAME', 'WORK_POSITION'],
      start: page * PAGE,
    });
    if (!res.ok) return { ok: false, error: res.error_description ?? res.error };
    const batch = res.result ?? [];
    users.push(...batch);
    if (batch.length < PAGE) break;
  }

  let synced = 0;
  const portalIds: number[] = [];
  for (const u of users) {
    const b24UserId = Number(u.ID);
    if (!Number.isFinite(b24UserId)) continue;
    portalIds.push(b24UserId);
    const name = fullName(u);
    const position = (u.WORK_POSITION ?? '').toString().trim() || null;
    await db.b24Employee.upsert({
      where: { integrationId_b24UserId: { integrationId: int.id, b24UserId } },
      create: {
        integrationId: int.id,
        b24UserId,
        name,
        position,
        // закрепляем ключевых сотрудников сразу
        pinned: b24UserId === 42 || b24UserId === 182,
      },
      update: { name, position, active: true },
    });
    synced++;
  }

  // кто пропал с портала (уволен/деактивирован) — деактивируем локально
  await db.b24Employee.updateMany({
    where: { integrationId: int.id, b24UserId: { notIn: portalIds } },
    data: { active: false },
  });

  await db.b24Integration.update({
    where: { id: int.id },
    data: { lastSyncAt: new Date(), lastStatus: `OK: сотрудников синхронизировано — ${synced}` },
  });
  return { ok: true, synced };
}

/** Поиск ответственного: по ID портала, по имени (точно/по подстроке) */
export async function resolveEmployee(int: IntegrationRecord, ref: string | number) {
  const intId = int.id;
  if (typeof ref === 'number') {
    return db.b24Employee.findUnique({
      where: { integrationId_b24UserId: { integrationId: intId, b24UserId: ref } },
    });
  }
  const s = String(ref).trim();
  if (/^\d+$/.test(s)) {
    const byId = await db.b24Employee.findUnique({
      where: { integrationId_b24UserId: { integrationId: intId, b24UserId: Number(s) } },
    });
    if (byId) return byId;
  }
  const lower = s.toLowerCase();
  const employees = await db.b24Employee.findMany({
    where: { integrationId: intId, active: true },
  });
  const exact = employees.find((e) => e.name.toLowerCase() === lower);
  if (exact) return exact;
  const partial = employees.find((e) => e.name.toLowerCase().includes(lower));
  return partial ?? null;
}

// ─── Задачи ───────────────────────────────────────────────────────────────────

export interface B24CreateTaskInput {
  title: string;
  description: string;
  responsibleId: number;
  responsibleName?: string;
  /** 1 — низкий, 2 — средний (по умолчанию), 3 — высокий */
  priority?: 1 | 2 | 3;
  /** Срок в днях от текущего момента */
  deadlineDays?: number;
  /** Имя клиента и телефон — добавляются в описание как контекст */
  clientName?: string | null;
  clientPhone?: string | null;
  /** Дополнительная строка контекста (например, источник диалога) */
  contextLine?: string | null;
}

export interface B24CreatedTask {
  ok: boolean;
  taskId?: number;
  taskUrl?: string;
  error?: string;
}

/** Создать задачу на портале: tasks.task.add */
export async function b24CreateTask(
  int: IntegrationRecord,
  input: B24CreateTaskInput
): Promise<B24CreatedTask> {
  const deadline = input.deadlineDays
    ? new Date(Date.now() + input.deadlineDays * 24 * 3600 * 1000).toISOString()
    : undefined;

  const lines: string[] = [];
  if (input.clientName || input.clientPhone) {
    lines.push(
      `[B]Клиент:[/B] ${input.clientName ?? '—'}${input.clientPhone ? `, тел. ${input.clientPhone}` : ''}`
    );
  }
  if (input.contextLine) lines.push(input.contextLine);
  lines.push(input.description);
  const description = lines.join('\n\n');

  const client = createB24Client(integrationMeta(int));
  const res = await client.call<{ task?: { id?: string | number } } | number>('tasks.task.add', {
    fields: {
      TITLE: input.title,
      DESCRIPTION: description,
      RESPONSIBLE_ID: input.responsibleId,
      PRIORITY: input.priority ?? 2,
      ...(deadline ? { DEADLINE: deadline } : {}),
      // создатель — владелец вебхука (портал проставляет сам)
    },
  });
  if (!res.ok) return { ok: false, error: res.error_description ?? res.error };

  const raw = res.result;
  const taskId = Number(typeof raw === 'object' && raw ? (raw as { task?: { id?: unknown } }).task?.id : raw);
  if (!Number.isFinite(taskId)) return { ok: false, error: 'портал вернул задачу без ID' };

  const taskUrl = `${int.portal}/company/personal/user/${input.responsibleId}/tasks/task/view/${taskId}/`;
  return { ok: true, taskId, taskUrl };
}

/** Свежий статус задачи (tasks.task.get): 2=ждёт выполнения, 3=в работе, 4=ждёт контроля, 5=завершена */
export async function b24GetTaskStatus(
  int: IntegrationRecord,
  taskId: number
): Promise<{ ok: boolean; status?: string; error?: string }> {
  const client = createB24Client(integrationMeta(int));
  const res = await client.call<{ task?: { status?: string | number } }>('tasks.task.get', {
    taskId,
  });
  if (!res.ok) return { ok: false, error: res.error_description ?? res.error };
  const status = res.result?.task?.status;
  return { ok: true, status: status !== undefined ? String(status) : undefined };
}

export interface B24TaskComment {
  id: number;
  authorId: number;
  authorName: string;
  date: string;
  text: string;
}

/** Комментарии задачи (task.commentitem.getlist) — ответ сотрудника клиенту */
export async function b24TaskComments(
  int: IntegrationRecord,
  taskId: number
): Promise<{ ok: boolean; comments?: B24TaskComment[]; error?: string }> {
  const client = createB24Client(integrationMeta(int));
  const res = await client.call<
    Array<{
      ID: string | number;
      AUTHOR_ID?: string | number;
      AUTHOR_NAME?: string;
      POST_DATE?: string;
      POST_MESSAGE?: string;
    }>
  >('task.commentitem.getlist', { TASKID: taskId });
  if (!res.ok) return { ok: false, error: res.error_description ?? res.error };
  const comments = (res.result ?? [])
    .map((c) => ({
      id: Number(c.ID),
      authorId: Number(c.AUTHOR_ID ?? 0),
      authorName: (c.AUTHOR_NAME ?? '').trim() || 'Сотрудник',
      date: c.POST_DATE ?? '',
      text: stripBbCodes(String(c.POST_MESSAGE ?? '')).trim(),
    }))
    .filter((c) => Number.isFinite(c.id) && c.text.length > 0)
    .sort((a, b) => a.id - b.id);
  return { ok: true, comments };
}

/** Добавить комментарий к задаче от имени интеграции (ответ клиента в задачу).
 *  Возвращает ID комментария — вызывающий код двигает курсор lastCommentId,
 *  чтобы поллер не доставил клиенту его же собственный текст. */
export async function b24AddTaskComment(
  int: IntegrationRecord,
  taskId: number,
  text: string
): Promise<{ ok: boolean; commentId?: number; error?: string }> {
  const client = createB24Client(integrationMeta(int));
  const res = await client.call<{ ID?: string | number } | number>('task.commentitem.add', {
    TASKID: taskId,
    FIELDS: { POST_MESSAGE: text },
  });
  if (!res.ok) return { ok: false, error: res.error_description ?? res.error };
  const raw = res.result;
  const commentId =
    typeof raw === 'object' && raw ? Number((raw as { ID?: unknown }).ID) : Number(raw);
  return { ok: true, commentId: Number.isFinite(commentId) ? commentId : undefined };
}

// ─── Опознание клиента из CRM ─────────────────────────────────────────────────

export interface B24ClientIdentity {
  contactId: number;
  name: string;
  phones: string[];
  emails: string[];
  companyId?: number;
  companyName?: string;
}

/** Поиск контакта CRM по телефону; перебираем форматы +7…, 8…, 10 цифр */
export async function b24FindContactByPhone(
  int: IntegrationRecord,
  rawPhone: string
): Promise<B24ClientIdentity | null> {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const variants = new Set<string>();
  if (digits.length === 11) {
    variants.add(`+${digits}`);
    variants.add(`8${digits.slice(1)}`);
    variants.add(digits.slice(1));
  } else {
    variants.add(`+7${digits}`);
    variants.add(`8${digits}`);
    variants.add(digits);
  }

  const client = createB24Client(integrationMeta(int));
  for (const phone of variants) {
    const res = await client.call<
      Array<{
        ID: string | number;
        NAME?: string;
        LAST_NAME?: string | null;
        COMPANY_ID?: string | number;
        PHONE?: Array<{ VALUE?: string }>;
        EMAIL?: Array<{ VALUE?: string }>;
      }>
    >('crm.contact.list', {
      filter: { PHONE: phone },
      select: ['ID', 'NAME', 'LAST_NAME', 'COMPANY_ID', 'PHONE', 'EMAIL'],
      start: 0,
    });
    if (!res.ok) continue;
    const c = (res.result ?? [])[0];
    if (!c) continue;
    const name = [c.NAME, c.LAST_NAME].filter(Boolean).join(' ').trim() || 'Клиент CRM';
    let companyName: string | undefined;
    const companyId = Number(c.COMPANY_ID) || undefined;
    if (companyId) {
      const comp = await client.call<{ TITLE?: string }>('crm.company.get', { id: companyId });
      if (comp.ok) companyName = comp.result?.TITLE;
    }
    return {
      contactId: Number(c.ID),
      name,
      phones: (c.PHONE ?? []).map((p) => p.VALUE ?? '').filter(Boolean),
      emails: (c.EMAIL ?? []).map((e) => e.VALUE ?? '').filter(Boolean),
      companyId,
      companyName,
    };
  }
  return null;
}

/** Создать или обновить контакт CRM по данным intake.
 *  existingId — обновляем известный контакт; иначе ищем по телефону,
 *  при отсутствии — создаём новый. Возвращает ID контакта портала. */
export async function b24UpsertContact(
  int: IntegrationRecord,
  data: { name?: string | null; phone?: string | null; email?: string | null; existingId?: number | null }
): Promise<{ ok: boolean; contactId?: number; created?: boolean; error?: string }> {
  const client = createB24Client(integrationMeta(int));
  const name = (data.name ?? '').trim();
  const phone = (data.phone ?? '').trim();
  const email = (data.email ?? '').trim();

  // 1. Известный контакт — дополняем (не затираем пустым)
  if (data.existingId) {
    const fields: Record<string, unknown> = {};
    if (name) fields.NAME = name;
    if (phone) fields.PHONE = [{ VALUE: phone }];
    if (email) fields.EMAIL = [{ VALUE: email }];
    if (Object.keys(fields).length > 0) {
      const res = await client.call('crm.contact.update', { id: data.existingId, fields });
      if (!res.ok) return { ok: false, error: res.error_description ?? res.error };
    }
    return { ok: true, contactId: data.existingId, created: false };
  }

  // 2. Поиск по телефону — совпадение → подтягиваем/дополняем
  if (phone) {
    const found = await b24FindContactByPhone(int, phone);
    if (found) {
      const fields: Record<string, unknown> = {};
      if (name) fields.NAME = name;
      if (email) fields.EMAIL = [{ VALUE: email }];
      if (Object.keys(fields).length > 0) {
        await client.call('crm.contact.update', { id: found.contactId, fields });
      }
      return { ok: true, contactId: found.contactId, created: false };
    }
  }

  // 3. Новый контакт
  const fields: Record<string, unknown> = {};
  if (name) fields.NAME = name;
  if (phone) fields.PHONE = [{ VALUE: phone }];
  if (email) fields.EMAIL = [{ VALUE: email }];
  const res = await client.call<number>('crm.contact.add', { fields });
  if (!res.ok) return { ok: false, error: res.error_description ?? res.error };
  const contactId = Number(res.result);
  return Number.isFinite(contactId)
    ? { ok: true, contactId, created: true }
    : { ok: false, error: 'портал не вернул ID контакта' };
}
