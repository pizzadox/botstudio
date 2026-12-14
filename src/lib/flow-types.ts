// ─── Типы визуальных сценариев (Flow) ────────────────────────────────────────

export type FlowNodeType =
  | 'start'
  | 'message'
  | 'question'
  | 'buttons'
  | 'condition'
  | 'ai'
  | 'http'
  | 'action'
  | 'delay'
  | 'handoff'
  | 'end';

// ─── Узел «Действие»: операции без кода (конструктор) ─────────────────────────
// Раньше запросы Bitrix24 (поиск контакта, задача), создание заявок/жалоб и
// записи в переменные были зашиты в движке на message/question-узлах. Теперь
// это явные операции узла «action»: сценарист добавляет/удаляет/меняет порядок
// прямо в конструкторе, а движок лишь исполняет список data.actions.

export type FlowActionOpType =
  | 'set_var'
  | 'b24_find_contact'
  | 'b24_upsert_contact'
  | 'b24_create_task'
  | 'create_order'
  | 'create_complaint';

export const FLOW_ACTION_LABELS: Record<FlowActionOpType, string> = {
  set_var: 'Записать переменную',
  b24_find_contact: 'B24: найти клиента по телефону',
  b24_upsert_contact: 'B24: создать/обновить контакт',
  b24_create_task: 'B24: создать задачу',
  create_order: 'Создать заявку',
  create_complaint: 'Зарегистрировать жалобу',
};

/**
 * Одна операция узла «Действие». Общие поля операций:
 *  - входные *Var — имя переменной или шаблон «{{city}}, {{street}}»;
 *  - выходные out*Var — куда записать результат (по умолчанию прежние
 *    имена {{task.id}}, {{order.number}} и т.д. — старые сценарии совместимы).
 */
export interface FlowActionOp {
  id: string;
  type: FlowActionOpType;
  /** set_var: имя переменной */
  name?: string;
  /** set_var: значение — шаблон с {{переменными}} */
  value?: string;
  /** b24_find_contact: телефон клиента (переменная/шаблон) */
  phoneVar?: string;
  /** b24_find_contact: куда записать имя клиента из CRM */
  outNameVar?: string;
  /** b24_find_contact: куда записать компанию */
  outCompanyVar?: string;
  /** b24_upsert_contact: имя (переменная/шаблон) */
  nameVar?: string;
  /** b24_upsert_contact: email (переменная/шаблон) */
  emailVar?: string;
  /** b24_create_task / create_order / create_complaint: общий набор */
  title?: string;
  description?: string;
  responsibleId?: number;
  responsibleVar?: string;
  priority?: 1 | 2 | 3;
  deadlineDays?: number;
  clientNameVar?: string;
  clientPhoneVar?: string;
  outIdVar?: string;
  outNumberVar?: string;
  outResponsibleVar?: string;
  outLinkVar?: string;
  outErrorVar?: string;
  /** create_order: тип заявки */
  orderType?: 'waste' | 'kgm' | 'other';
  cityVar?: string;
  addressVar?: string;
  sizeVar?: string;
  dateVar?: string;
  comment?: string;
  autoAssignCrew?: boolean;
  autoB24Lead?: boolean;
  /** create_complaint */
  complaintType?: 'no_pickup' | 'damaged' | 'overflow' | 'other';
  typeVar?: string;
  descriptionVar?: string;
  whenVar?: string;
}

export type ConditionOp =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'not_contains'
  | 'gt'
  | 'lt'
  | 'empty'
  | 'not_empty';

export interface FlowButton {
  id: string;
  text: string;
}

export interface FlowNodeData {
  label?: string;
  text?: string;
  variable?: string;
  /**
   * Узел «Действие»: список операций (запросы B24, заявки, запись переменных),
   * исполняемых по порядку перед показом необязательного text. Настраивается
   * в конструкторе (инспектор узла) — см. FlowActionOp.
   */
  actions?: FlowActionOp[];
  /**
   * Автопроверка ответа на вопрос:
   *  phone — телефон РФ (10–11 цифр); address — адрес существует (геокодинг).
   *  При ошибке бот переспрашивает; «пропустить» принимает ответ без проверки.
   */
  validate?: 'phone' | 'address';
  buttons?: FlowButton[];
  /** Сохранить текст выбранной кнопки в переменную (выбор из меню) */
  saveSelection?: string;
  condition?: {
    left: string;
    op: ConditionOp;
    right: string;
  };
  prompt?: string;
  knowledge?: string;
  useMemory?: boolean;
  /** Дополнять базу знаний узла общей базой знаний ИИ-ассистента бота */
  useBotKnowledge?: boolean;
  url?: string;
  method?: string;
  body?: string;
  seconds?: number;
  /** Создать заявку перед показом сообщения (номер → {{order.number}}) */
  createOrder?: {
    type?: 'waste' | 'kgm' | 'other';
    /** Переменная с именем клиента */
    nameVar?: string;
    phoneVar?: string;
    /** Переменная с городом (выбор города обслуживания) */
    cityVar?: string;
    /**
     * Переменная с адресом или шаблон «{{city}}, {{street}}» —
     * полный адрес нужен для точного геокодинга на карте.
     */
    addressVar?: string;
    /** Объём контейнера / состав предметов */
    sizeVar?: string;
    dateVar?: string;
    /** Статичный комментарий (может содержать {{переменные}}) */
    comment?: string;
    /**
     * IMP-27-05: автоназначить активный экипаж по городу заявки
     * (opt-in, undefined = false). Матч точный по normalizeCityName —
     * правила 1:1 с POST /crews/auto-assign; экипаж не найден →
     * заявка создаётся без экипажа (тихий фейл).
     */
    autoAssignCrew?: boolean;
    /**
     * Автопередача заявки в CRM Bitrix24 лидом (opt-in, undefined = false).
     * Используется интеграция B24 уровня аккаунта (crm.lead.add, ORIGIN_ID = ID заявки).
     * После отправки: {{order.b24_lead}} = ID лида (или '' при сбое) и
     * {{order.b24_error}} = 'false'/'true' — сценарий может ветвиться условием.
     * Ошибка не прерывает сценарий; заявка в любом случае сохраняется локально.
     */
    autoB24Lead?: boolean;
  };
  /**
   * IMP-23-BE-04: зарегистрировать жалобу перед показом сообщения
   * (номер → {{complaint.number}}). Может соседствовать с createOrder —
   * в этом случае создаются и заявка, и жалоба.
   */
  createComplaint?: {
    /** Фиксированный тип, если не задан typeVar */
    type?: 'no_pickup' | 'damaged' | 'overflow' | 'other';
    /**
     * Переменная с типом проблемы (например, из меню кнопок c saveSelection).
     * Значение мапится по ключевым словам:
     *  «вывез|вывоз» → no_pickup, «поврежд|сломан|разбит» → damaged,
     *  «переполн» → overflow, иначе other.
     */
    typeVar?: string;
    /** Переменная с описанием (пусто — берётся текст узла) */
    descriptionVar?: string;
    /** Переменная с датой/временем происшествия (свободный текст) */
    whenVar?: string;
    /**
     * IMP-24-BE-05: переменная с адресом инцидента (пусто/нет — берётся адрес
     * последней заявки этого диалога, чтобы «не вывезли» не потеряло место).
     */
    addressVar?: string;
    /** IMP-24-BE-05: переменная с городом — уточняет геокодинг адреса жалобы */
    cityVar?: string;
  };
  /**
   * Создать задачу Bitrix24 перед показом сообщения (интеграция B24 уровня
   * аккаунта). Ответственный — сотрудник портала (справочник B24Employee).
   * После создания: {{task.id}}, {{task.responsible}}, {{task.link}} — можно
   * использовать в тексте узла («Задачу взял {{task.responsible}}»).
   * Обратная связь (комментарии/завершение) приходит клиенту в чат через поллер.
   */
  createTask?: {
    /** Ответственный: ID сотрудника портала */
    responsibleId?: number;
    /** Либо переменная с именем/ID ответственного (для выбора отделом) */
    responsibleVar?: string;
    /** Заголовок задачи — шаблон с {{переменными}} */
    title?: string;
    /** Описание — шаблон с {{переменными}} */
    description?: string;
    /** 1 — низкий, 2 — средний, 3 — высокий */
    priority?: 1 | 2 | 3;
    /** Срок в днях */
    deadlineDays?: number;
    /** Имя клиента (переменная или шаблон) — попадает в описание задачи */
    clientNameVar?: string;
    /** Телефон клиента (переменная или шаблон) */
    clientPhoneVar?: string;
  };
  /**
   * Опознание клиента из Bitrix24 CRM: после ответа на вопрос-телефон ищем
   * контакт в CRM (crm.contact.list по PHONE) и заполняем переменные
   * {{b24.contact_name}} и {{b24.company}} для следующих шагов сценария.
   */
  lookupB24?: boolean;
}

export interface FlowNode {
  id: string;
  type: FlowNodeType;
  position: { x: number; y: number };
  data: FlowNodeData;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface Flow {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

// ─── Состояние движка (память диалога) ───────────────────────────────────────

export interface EngineHistoryItem {
  role: 'user' | 'bot';
  text: string;
}

export interface EngineState {
  currentNodeId: string | null;
  waiting: 'none' | 'input' | 'buttons';
  vars: Record<string, string>;
  history: EngineHistoryItem[];
}

export interface EngineMessage {
  text: string;
  nodeId: string;
  buttons?: FlowButton[];
}

export interface EngineResult {
  messages: EngineMessage[];
  state: EngineState;
  needsOperator: boolean;
}

// ─── Метаданные типов узлов (для палитры и редактора) ────────────────────────

export const NODE_META: Record<
  FlowNodeType,
  { title: string; description: string; color: string; bg: string }
> = {
  start: {
    title: 'Старт',
    description: 'Точка входа — любое входящее сообщение',
    color: 'text-emerald-600',
    bg: 'bg-emerald-100',
  },
  message: {
    title: 'Сообщение',
    description: 'Отправить текст пользователю',
    color: 'text-teal-600',
    bg: 'bg-teal-100',
  },
  question: {
    title: 'Вопрос',
    description: 'Задать вопрос и сохранить ответ в переменную',
    color: 'text-cyan-600',
    bg: 'bg-cyan-100',
  },
  buttons: {
    title: 'Кнопки',
    description: 'Меню с вариантами ответа',
    color: 'text-amber-600',
    bg: 'bg-amber-100',
  },
  condition: {
    title: 'Условие',
    description: 'Ветвление по переменной',
    color: 'text-orange-600',
    bg: 'bg-orange-100',
  },
  ai: {
    title: 'ИИ-ответ',
    description: 'Ответ от нейросети с памятью и базой знаний',
    color: 'text-violet-600',
    bg: 'bg-violet-100',
  },
  http: {
    title: 'HTTP-запрос',
    description: 'Вызвать внешний API / вебхук',
    color: 'text-fuchsia-600',
    bg: 'bg-fuchsia-100',
  },
  action: {
    title: 'Действие',
    description: 'Запросы Bitrix24, заявки и запись переменных — без кода',
    color: 'text-lime-700',
    bg: 'bg-lime-100',
  },
  delay: {
    title: 'Пауза',
    description: 'Подождать несколько секунд',
    color: 'text-slate-600',
    bg: 'bg-slate-200',
  },
  handoff: {
    title: 'Оператор',
    description: 'Передать диалог живому оператору',
    color: 'text-rose-600',
    bg: 'bg-rose-100',
  },
  end: {
    title: 'Конец',
    description: 'Завершить сценарий',
    color: 'text-slate-600',
    bg: 'bg-slate-200',
  },
};

export const CONDITION_OP_LABELS: Record<ConditionOp, string> = {
  eq: 'равно',
  neq: 'не равно',
  contains: 'содержит',
  not_contains: 'не содержит',
  gt: 'больше',
  lt: 'меньше',
  empty: 'пусто',
  not_empty: 'не пусто',
};
