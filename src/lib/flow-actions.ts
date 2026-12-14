import { db } from '@/lib/db';
// Операции узла «Действие» исполняют ту же логику, что раньше была зашита
// в движке на message/question-узлах: создание заявок/жалоб, задачи Bitrix24,
// поиск/обновление контакта CRM, запись переменных. Движок лишь передаёт
// список data.actions сюда — конфигурация живёт в сценарии (конструктор).
import { interpolate } from '@/lib/flow-engine';
import type { EngineState, FlowActionOp } from '@/lib/flow-types';
import { createOrder, geocodeAddress, geocodeOrderAddress } from '@/lib/orders';
import {
  b24CreateTask,
  b24FindContactByPhone,
  b24UpsertContact,
  findIntegrationForBot,
  integrationMeta,
  resolveEmployee,
} from '@/lib/bitrix24-tasks';
import { b24CreateOrUpdateLead, b24LeadStatusId } from '@/lib/bitrix24-rest';
import { parseWishDate } from '@/lib/wish-date';
import {
  createScenarioComplaint,
  mapComplaintType,
  parseComplaintWhen,
} from '@/lib/flow-complaints';

/** Контекст выполнения (часть EngineContext) */
export interface FlowActionContext {
  botId?: string;
  conversationId?: string;
  externalUserId?: string | null;
}

/**
 * Значение var-поля операции: имя переменной («phone») или шаблон
 * «{{city}}, {{street}}» — как у полей message-узлов (единая семантика).
 */
function pickVar(v: string | undefined, vars: Record<string, string>): string {
  if (!v || !v.trim()) return '';
  if (v.includes('{{')) return interpolate(v, vars).trim();
  return (vars[v.trim()] ?? '').trim();
}

/** Данные клиента диалога — фолбэки для операций (телефон/имя из intake) */
async function loadConversation(ctx: FlowActionContext) {
  if (!ctx.conversationId) return null;
  return db.conversation.findUnique({
    where: { id: ctx.conversationId },
    select: { contact: true, clientPhone: true, clientEmail: true, b24ContactId: true },
  });
}

const isGuestContact = (c: string) => !c || c.toLowerCase() === 'гость сайта';

/**
 * Исполнить операции узла «Действие» по порядку. Ошибка одной операции
 * не прерывает сценарий: пишется флаг ошибки (out*Var/_error), остальные
 * операции и текст узла выполняются как обычно.
 *
 * @param nodeText текст узла (фолбэк описания жалобы, как у message-узла)
 */
export async function runFlowActions(
  actions: FlowActionOp[],
  state: EngineState,
  ctx: FlowActionContext,
  nodeText?: string
): Promise<void> {
  const vars = state.vars;

  // Диалог грузим один раз на узел — нужен нескольким операциям
  let conv: Awaited<ReturnType<typeof loadConversation>> = null;
  const conversation = async () => {
    if (conv === null) conv = await loadConversation(ctx);
    return conv;
  };

  for (const op of actions) {
    try {
      switch (op.type) {
        // ── Записать переменную (шаблон интерполируется текущими значениями) ──
        case 'set_var': {
          const name = op.name?.trim();
          if (name) vars[name] = interpolate(op.value ?? '', vars);
          break;
        }

        // ── B24: найти клиента по телефону ────────────────────────────────────
        case 'b24_find_contact': {
          const phone = pickVar(op.phoneVar ?? 'client.phone', vars);
          const nameVar = op.outNameVar?.trim() || 'b24.contact_name';
          const companyVar = op.outCompanyVar?.trim() || 'b24.company';
          const idVar = op.outIdVar?.trim() || 'b24.contact_id';
          const errVar = op.outErrorVar?.trim() || 'b24.lookup_error';
          if (!ctx.botId) {
            vars[errVar] = 'true';
            break;
          }
          const integration = await findIntegrationForBot(ctx.botId);
          if (!integration) {
            vars[errVar] = 'true';
            break;
          }
          const contact = phone ? await b24FindContactByPhone(integration, phone) : null;
          if (contact) {
            vars[nameVar] = contact.name;
            vars[companyVar] = contact.companyName ?? '';
            vars[idVar] = String(contact.contactId);
            // имя/почту клиента дополняем, если ещё не известны (intake/предзаполнение)
            if (contact.name && !vars['client.name']) vars['client.name'] = contact.name;
            if (contact.emails[0] && !vars['client.email']) vars['client.email'] = contact.emails[0];
            vars[errVar] = 'false';
            // связка диалога с контактом CRM — для обратной связи
            if (ctx.conversationId) {
              await db.conversation
                .update({
                  where: { id: ctx.conversationId },
                  data: {
                    b24ContactId: contact.contactId,
                    ...(contact.name && isGuestContact('')
                      ? {}
                      : contact.name
                        ? { contact: contact.name.slice(0, 200) }
                        : {}),
                  },
                })
                .catch(() => undefined);
            }
            console.log(`[flow-action] клиент опознан в CRM: ${contact.name} (#${contact.contactId})`);
          } else {
            vars[nameVar] = '';
            vars[companyVar] = '';
            vars[errVar] = 'true';
          }
          break;
        }

        // ── B24: создать/обновить контакт ────────────────────────────────────
        case 'b24_upsert_contact': {
          const idVar = op.outIdVar?.trim() || 'b24.contact_id';
          const errVar = op.outErrorVar?.trim() || 'b24.contact_error';
          if (!ctx.botId) {
            vars[errVar] = 'true';
            break;
          }
          const integration = await findIntegrationForBot(ctx.botId);
          if (!integration) {
            vars[errVar] = 'true';
            break;
          }
          const existingId = Number(vars[idVar]) || null;
          const up = await b24UpsertContact(integration, {
            name: pickVar(op.nameVar ?? 'client.name', vars) || null,
            phone: pickVar(op.phoneVar ?? 'client.phone', vars) || null,
            email: pickVar(op.emailVar ?? 'client.email', vars) || null,
            existingId,
          });
          if (up.ok && up.contactId) {
            vars[idVar] = String(up.contactId);
            vars[errVar] = 'false';
            if (ctx.conversationId) {
              await db.conversation
                .update({ where: { id: ctx.conversationId }, data: { b24ContactId: up.contactId } })
                .catch(() => undefined);
            }
          } else {
            vars[errVar] = 'true';
          }
          break;
        }

        // ── B24: создать задачу ──────────────────────────────────────────────
        case 'b24_create_task': {
          const idVar = op.outIdVar?.trim() || 'task.id';
          const respVar = op.outResponsibleVar?.trim() || 'task.responsible';
          const linkVar = op.outLinkVar?.trim() || 'task.link';
          const errVar = op.outErrorVar?.trim() || 'task_error';
          if (!ctx.botId) {
            vars[idVar] = '—';
            vars[errVar] = 'true';
            break;
          }
          const integration = await findIntegrationForBot(ctx.botId);
          if (!integration) throw new Error('интеграция Bitrix24 не подключена');
          // Ответственный: ID из конфигурации или переменная (имя/ID сотрудника)
          let employee =
            op.responsibleId !== undefined ? await resolveEmployee(integration, op.responsibleId) : null;
          if (!employee && op.responsibleVar?.trim()) {
            const ref = pickVar(op.responsibleVar, vars);
            if (ref) employee = await resolveEmployee(integration, ref);
          }
          if (!employee) throw new Error('ответственный не найден в справочнике сотрудников');
          const conv = await conversation();
          const effectiveContact = (conv?.contact ?? '').trim();
          const created = await b24CreateTask(integration, {
            title: op.title ? interpolate(op.title, vars) : 'Задача от бота',
            description: op.description ? interpolate(op.description, vars) : '',
            responsibleId: employee.b24UserId,
            responsibleName: employee.name,
            priority: op.priority ?? 2,
            deadlineDays: op.deadlineDays,
            clientName: op.clientNameVar ? pickVar(op.clientNameVar, vars) || effectiveContact : effectiveContact,
            clientPhone: op.clientPhoneVar
              ? pickVar(op.clientPhoneVar, vars)
              : (conv?.clientPhone ?? null),
            contextLine: ctx.conversationId
              ? `Диалог в студии: /inbox?conversation=${ctx.conversationId}`
              : null,
          });
          if (!created.ok || !created.taskId) {
            throw new Error(created.error ?? 'портал не вернул ID задачи');
          }
          await db.b24Task.create({
            data: {
              integrationId: integration.id,
              taskId: created.taskId,
              title: op.title ? interpolate(op.title, vars) : 'Задача от бота',
              responsibleUserId: employee.b24UserId,
              responsibleName: employee.name,
              botId: ctx.botId,
              conversationId: ctx.conversationId ?? null,
              orderId: vars['order.id'] || null,
              taskUrl: created.taskUrl ?? null,
            },
          });
          vars[idVar] = String(created.taskId);
          vars[respVar] = employee.name;
          vars[linkVar] = created.taskUrl ?? '';
          vars[errVar] = 'false';
          console.log(`[flow-action] задача B24 #${created.taskId} создана на ${employee.name}`);
          break;
        }

        // ── Создать заявку ──────────────────────────────────────────────────
        case 'create_order': {
          const numVar = op.outNumberVar?.trim() || 'order.number';
          const idVar = op.outIdVar?.trim() || 'order.id';
          const errVar = op.outErrorVar?.trim() || 'order_error';
          if (!ctx.botId) {
            vars[numVar] = '—';
            vars[errVar] = 'true';
            break;
          }
          const conv = await conversation();
          let effectiveContact = (conv?.contact ?? '').trim();
          // желаемая дата: «завтра» → human-строка до интерполяции текста
          const rawWish = pickVar(op.dateVar, vars);
          const parsedWish = parseWishDate(rawWish);
          if (parsedWish.matched && op.dateVar?.trim()) {
            const matches = op.dateVar.includes('{{')
              ? Array.from(op.dateVar.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g))
              : [];
            const varName =
              matches.length === 1 ? matches[0][1] : matches.length === 0 ? op.dateVar.trim() : '';
            if (varName) vars[varName] = parsedWish.human;
          }
          const nameFromVar = pickVar(op.clientNameVar ?? 'client.name', vars);
          if (nameFromVar && ctx.conversationId && isGuestContact(effectiveContact)) {
            await db.conversation
              .update({ where: { id: ctx.conversationId }, data: { contact: nameFromVar.slice(0, 200) } })
              .catch(() => undefined);
            effectiveContact = nameFromVar;
          }
          const order = await createOrder({
            botId: ctx.botId,
            conversationId: ctx.conversationId,
            externalUserId: ctx.externalUserId ?? null,
            type: op.orderType ?? 'waste',
            clientName: nameFromVar || effectiveContact || null,
            phone: pickVar(op.clientPhoneVar ?? 'client.phone', vars) || conv?.clientPhone || null,
            city: pickVar(op.cityVar, vars) || null,
            address: pickVar(op.addressVar, vars) || null,
            size: pickVar(op.sizeVar, vars) || null,
            wishDate: (parsedWish.matched ? parsedWish.human : rawWish) || null,
            pickupAt: parsedWish.date,
            comment: op.comment ? interpolate(op.comment, vars) : null,
            autoAssignCrew: op.autoAssignCrew === true,
          });
          vars[numVar] = String(order.number);
          vars[idVar] = order.id;
          vars['order.type'] = order.type;
          vars[errVar] = 'false';
          console.log(`[flow-action] заявка №${order.number} создана (${order.type})`);

          // Автопередача лидом в CRM Bitrix24 (opt-in)
          if (op.autoB24Lead === true) {
            const leadVar = op.outIdVar === undefined ? 'order.b24_lead' : `${numVar}.b24_lead`;
            try {
              const integration = await findIntegrationForBot(ctx.botId);
              if (integration) {
                const lead = await b24CreateOrUpdateLead(integrationMeta(integration), {
                  id: order.id,
                  number: order.number,
                  type: order.type,
                  clientName: order.clientName,
                  phone: order.phone,
                  city: order.city,
                  address: order.address,
                  size: order.size,
                  wishDate: order.wishDate,
                  comment: order.comment,
                  status: order.status,
                });
                if (lead.ok) {
                  vars[leadVar] = String(lead.leadId);
                  vars['order.b24_error'] = 'false';
                  await db.order.update({
                    where: { id: order.id },
                    data: {
                      b24LeadId: lead.leadId,
                      b24LeadStatus: b24LeadStatusId(order.status),
                      b24SyncAt: new Date(),
                      b24Error: null,
                    },
                  });
                } else {
                  vars[leadVar] = '';
                  vars['order.b24_error'] = 'true';
                  await db.order
                    .update({ where: { id: order.id }, data: { b24Error: lead.error, b24SyncAt: new Date() } })
                    .catch(() => undefined);
                }
              } else {
                vars[leadVar] = '';
                vars['order.b24_error'] = 'true';
              }
            } catch {
              vars[leadVar] = '';
              vars['order.b24_error'] = 'true';
            }
          }
          break;
        }

        // ── Зарегистрировать жалобу ──────────────────────────────────────────
        case 'create_complaint': {
          const numVar = op.outNumberVar?.trim() || 'complaint.number';
          const idVar = op.outIdVar?.trim() || 'complaint.id';
          const errVar = op.outErrorVar?.trim() || 'complaint_error';
          if (!ctx.botId) {
            vars[numVar] = '—';
            vars[errVar] = 'true';
            break;
          }
          // Описание: переменная; пусто — текст узла (с {{переменными}})
          let description = pickVar(op.descriptionVar, vars);
          if (!description.trim()) {
            description = interpolate(nodeText ?? '', vars);
          }
          let type =
            op.complaintType && ['no_pickup', 'damaged', 'overflow', 'other'].includes(op.complaintType)
              ? op.complaintType
              : 'other';
          if (op.typeVar?.trim()) {
            const rawType = pickVar(op.typeVar, vars);
            if (rawType) type = mapComplaintType(rawType);
          }
          let address = pickVar(op.addressVar, vars).slice(0, 300);
          let lat: number | null = null;
          let lng: number | null = null;
          if (!address) {
            const lastOrder = ctx.conversationId
              ? await db.order.findFirst({
                  where: { conversationId: ctx.conversationId, address: { not: null } },
                  orderBy: { createdAt: 'desc' },
                  select: { address: true, lat: true, lng: true },
                })
              : null;
            if (lastOrder?.address) {
              address = lastOrder.address;
              lat = lastOrder.lat;
              lng = lastOrder.lng;
            }
          }
          if (address && lat == null && lng == null) {
            try {
              const geo = await geocodeAddress(geocodeOrderAddress(pickVar(op.cityVar, vars), address));
              if (geo) {
                lat = geo.lat;
                lng = geo.lng;
              }
            } catch {
              // жалоба сохраняется без координат
            }
          }
          const conv = await conversation();
          const complaint = await createScenarioComplaint({
            botId: ctx.botId,
            conversationId: ctx.conversationId,
            type,
            description,
            happenedAt: parseComplaintWhen(pickVar(op.whenVar, vars)),
            contact: (conv?.contact ?? '').trim() || null,
            address: address || null,
            lat,
            lng,
          });
          vars[numVar] = String(complaint.number);
          vars[idVar] = complaint.id;
          vars['complaint.type'] = complaint.type;
          vars[errVar] = 'false';
          console.log(`[flow-action] жалоба №${complaint.number} создана (${complaint.type})`);
          break;
        }
      }
    } catch (err) {
      // Ошибка операции не роняет сценарий: флаг ошибки + пустые результаты
      console.error(`[flow-action] операция ${op.type} упала:`, err);
      const errVar =
        op.outErrorVar?.trim() ||
        ({
          b24_create_task: 'task_error',
          create_order: 'order_error',
          create_complaint: 'complaint_error',
          b24_find_contact: 'b24.lookup_error',
          b24_upsert_contact: 'b24.contact_error',
        } as const)[op.type];
      if (errVar) vars[errVar] = 'true';
      if (op.type === 'b24_create_task') {
        vars[op.outIdVar?.trim() || 'task.id'] = '—';
        vars[op.outResponsibleVar?.trim() || 'task.responsible'] = '';
        vars[op.outLinkVar?.trim() || 'task.link'] = '';
      }
      if (op.type === 'create_order') vars[op.outNumberVar?.trim() || 'order.number'] = '—';
      if (op.type === 'create_complaint') vars[op.outNumberVar?.trim() || 'complaint.number'] = '—';
    }
  }
}
