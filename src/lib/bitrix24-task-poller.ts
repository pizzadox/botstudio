/**
 * Поллер задач Bitrix24 — обратная связь клиенту.
 *
 * Каждые TASK_POLL_MS для каждой активной интеграции проверяет задачи,
 * созданные из флоу (B24Task), у которых ещё есть что доставить:
 *   - новые комментарии сотрудников (task.commentitem.getlist) → сообщение
 *     клиенту в его диалог («💬 Ответ по задаче …»);
 *   - завершение задачи (статус 5) → однократное уведомление «✅ Задача … выполнена».
 *
 * Сообщение сохраняется в БД (role='bot', nodeId='__b24task') и доставляется
 * в канал диалога через deliverTextToConversation (веб-чат заберёт polling'ом,
 * Bitrix24/MAX/Telegram — через REST канала).
 *
 * Запуск: instrumentation.ts → startB24TaskPoller() (single-process на globalThis).
 */
import { db } from '@/lib/db';
import { deliverTextToConversation } from '@/lib/deliver';
import { b24GetTaskStatus, b24TaskComments } from '@/lib/bitrix24-tasks';

const TASK_POLL_MS = 60_000;
const MAX_TASKS_PER_CYCLE = 30;
const MAX_COMMENTS_DELIVER_PER_TASK = 5;

const g = globalThis as unknown as {
  __b24TaskPoller?: ReturnType<typeof setInterval>;
  __b24TaskPollerBusy?: boolean;
};

async function deliverTaskNotice(conversationId: string, text: string): Promise<void> {
  await db.message.create({
    data: { conversationId, role: 'bot', text, nodeId: '__b24task' },
  });
  await db.conversation.update({
    where: { id: conversationId },
    data: { updatedAt: new Date() },
  });
  // Ошибка доставки наружу не критична: в БД сообщение уже сохранено
  await deliverTextToConversation(conversationId, text).catch(() => {});
}

async function processTask(task: {
  id: string;
  taskId: number;
  title: string;
  status: string;
  lastCommentId: number;
  completionDelivered: boolean;
  integrationId: string;
  conversationId: string | null;
  integration: { id: string; portal: string; restUserId: string; webhookCode: string };
}): Promise<void> {
  const int = task.integration;
  const conversationId = task.conversationId;

  // 1. Комментарии сотрудника → клиенту
  const commentsRes = await b24TaskComments(int, task.taskId);
  if (!commentsRes.ok) {
    console.warn(`[b24-task-poller] комментарии задачи #${task.taskId}: ${commentsRes.error}`);
    return;
  }
  const fresh = (commentsRes.comments ?? []).filter((c) => c.id > task.lastCommentId);
  let lastCommentId = task.lastCommentId;
  if (fresh.length > 0 && conversationId) {
    for (const c of fresh.slice(0, MAX_COMMENTS_DELIVER_PER_TASK)) {
      const text = `💬 Ответ по задаче «${task.title}» (${c.authorName}):\n\n${c.text}`;
      await deliverTaskNotice(conversationId, text);
      lastCommentId = Math.max(lastCommentId, c.id);
    }
    // хвост (сверх лимита за цикл) достанем следующим проходом
    if (fresh.length > MAX_COMMENTS_DELIVER_PER_TASK) {
      lastCommentId = fresh[MAX_COMMENTS_DELIVER_PER_TASK - 1].id;
    }
  } else if (fresh.length > 0) {
    // диалога нет — просто двигаем курсор
    lastCommentId = fresh[fresh.length - 1].id;
  }

  // 2. Статус задачи: завершение → однократное уведомление
  const statusRes = await b24GetTaskStatus(int, task.taskId);
  const status = statusRes.ok ? (statusRes.status ?? task.status) : task.status;
  const completed = status === '5';
  const completionDelivered = task.completionDelivered || completed;
  if (completed && !task.completionDelivered && conversationId) {
    await deliverTaskNotice(conversationId, `✅ Задача «${task.title}» выполнена.`);
  }

  await db.b24Task.update({
    where: { id: task.id },
    data: {
      status,
      lastCommentId,
      completionDelivered,
      completedAt: completed ? new Date() : null,
    },
  });
}

async function cycle(): Promise<void> {
  if (g.__b24TaskPollerBusy) return;
  g.__b24TaskPollerBusy = true;
  try {
    const integrations = await db.b24Integration.findMany({ where: { active: true } });
    for (const int of integrations) {
      // задачи «в работе» (не завершено или завершение ещё не доставлено)
      const tasks = await db.b24Task.findMany({
        where: {
          integrationId: int.id,
          OR: [{ status: { not: '5' } }, { completionDelivered: false }],
        },
        orderBy: { updatedAt: 'asc' },
        take: MAX_TASKS_PER_CYCLE,
      });
      for (const t of tasks) {
        try {
          await processTask({
            id: t.id,
            taskId: t.taskId,
            title: t.title,
            status: t.status,
            lastCommentId: t.lastCommentId,
            completionDelivered: t.completionDelivered,
            integrationId: int.id,
            conversationId: t.conversationId,
            integration: int,
          });
        } catch (err) {
          console.error(`[b24-task-poller] задача #${t.taskId}:`, err);
        }
      }
    }
  } catch (err) {
    console.error('[b24-task-poller] цикл:', err);
  } finally {
    g.__b24TaskPollerBusy = false;
  }
}

export function startB24TaskPoller(): void {
  if (g.__b24TaskPoller) return;
  // первый проход — через 15 с после старта (не мешаем прогреву)
  const boot = setTimeout(() => void cycle(), 15_000);
  if (typeof boot.unref === 'function') boot.unref();
  g.__b24TaskPoller = setInterval(() => void cycle(), TASK_POLL_MS);
  if (typeof g.__b24TaskPoller.unref === 'function') g.__b24TaskPoller.unref();
  console.log('[b24-task-poller] запущен: проверка задач каждые 60 с');
}
