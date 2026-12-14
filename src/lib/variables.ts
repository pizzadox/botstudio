/**
 * Справочник переменных конструктора.
 *
 * Переменные вставляются в тексты узлов как {{имя}} и подставляются движком
 * при выполнении сценария. Источники:
 *  - системные (этот файл) — заполняются действиями (заявка, жалоба, задача B24,
 *    intake, CRM-опознание);
 *  - сценарий — variables вопросов (data.variable) и saveSelection кнопок;
 *  - служебные (__, не показываются).
 */

export interface VariableGroup {
  id: string;
  title: string;
  description: string;
  /** Префиксы/имена переменных группы (для генерации списка) */
  vars: Array<{ name: string; label: string }>;
}

export const SYSTEM_VARIABLE_GROUPS: VariableGroup[] = [
  {
    id: 'client',
    title: 'Клиент',
    description: 'Данные из intake (первое обращение) и опознания в CRM',
    vars: [
      { name: 'client.name', label: 'Имя клиента' },
      { name: 'client.phone', label: 'Телефон клиента' },
      { name: 'client.email', label: 'Почта клиента' },
      { name: 'b24.contact_name', label: 'Имя контакта CRM' },
      { name: 'b24.company', label: 'Компания из CRM' },
      { name: 'b24.contact_id', label: 'ID контакта Bitrix24' },
    ],
  },
  {
    id: 'order',
    title: 'Заявка',
    description: 'Заполняется блоком «Создать заявку»',
    vars: [
      { name: 'order.number', label: 'Номер заявки' },
      { name: 'order.id', label: 'ID заявки' },
      { name: 'order.type', label: 'Тип заявки' },
      { name: 'order.b24_lead', label: 'ID лида в Битрикс24 (автоотправка)' },
      { name: 'order.b24_error', label: 'Ошибка отправки в CRM (true/false)' },
      { name: 'order_error', label: 'Ошибка создания (true/false)' },
    ],
  },
  {
    id: 'complaint',
    title: 'Жалоба',
    description: 'Заполняется блоком «Зарегистрировать жалобу»',
    vars: [
      { name: 'complaint.number', label: 'Номер жалобы' },
      { name: 'complaint.id', label: 'ID жалобы' },
      { name: 'complaint.type', label: 'Тип жалобы' },
      { name: 'complaint_error', label: 'Ошибка создания (true/false)' },
    ],
  },
  {
    id: 'task',
    title: 'Задача Bitrix24',
    description: 'Заполняется блоком «Создать задачу Bitrix24»',
    vars: [
      { name: 'task.id', label: 'Номер задачи на портале' },
      { name: 'task.responsible', label: 'Ответственный' },
      { name: 'task.link', label: 'Ссылка на задачу' },
      { name: 'task_error', label: 'Ошибка создания (true/false)' },
    ],
  },
];
