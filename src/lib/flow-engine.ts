import ZAI from 'z-ai-web-dev-sdk';
import { db } from '@/lib/db';
// IMP-24-BE-04: geocodeAddress/geocodeOrderAddress — геокодинг адреса жалобы;
// IMP-24-BE-02: parseWishDate — разбор желаемой даты подачи машины
import { createOrder, geocodeAddress, geocodeOrderAddress, geocodeVerify } from '@/lib/orders';
import { b24CreateTask, b24FindContactByPhone, b24UpsertContact, findIntegrationForBot, integrationMeta, resolveEmployee } from '@/lib/bitrix24-tasks';
import { b24CreateOrUpdateLead, b24LeadStatusId } from '@/lib/bitrix24-rest';
import { intakeSteps, intakeText, isValidEmail, type IntakeConfig } from '@/lib/intake';
import { parseWishDate } from '@/lib/wish-date';
import { inc } from '@/lib/metrics';
// IMP-30-01: дефолтный сценарий нового бота собирается фабрикой шаблонов
import { buildTemplateFlow } from '@/lib/flow-templates';
// Узел «Действие»: операции (B24/заявки/переменные) исполняет flow-actions;
// жалобные помощники — общие (движок + действия), живут в flow-complaints
import { runFlowActions } from '@/lib/flow-actions';
import {
  COMPLAINT_TYPES,
  createScenarioComplaint,
  mapComplaintType,
  parseComplaintWhen,
} from '@/lib/flow-complaints';
import type {
  ConditionOp,
  EngineMessage,
  EngineResult,
  EngineState,
  Flow,
  FlowNode,
} from '@/lib/flow-types';
// Команды бота (/start, /menu, /help, /reset …) — общий слой всех каналов;
// матчеры и справка живут в bot-commands, движок использует их для
// перехвата команд до сценария и в точках возобновления
import {
  botHelpText,
  isHelpCommand,
  isMainMenuCommand,
  isResetCommand,
  isStartCommand,
} from '@/lib/bot-commands';

export { isMainMenuCommand } from '@/lib/bot-commands';

const MAX_STEPS = 30;
const MEMORY_TAIL = 12;
/** BE22-14: общий бюджет выполнения сценария на один ввод (~25 с) */
const RUN_BUDGET_MS = 25_000;

// ─── ZAI-синглтон ────────────────────────────────────────────────────────────────
// ZAI.create() устанавливает соединение — раньше оно создавалось заново на каждый
// ИИ-вызов. Держим один общий промис на процесс (globalThis — переживает HMR);
// при ошибке создания сбрасываем, чтобы следующая попытка была честной.
const zaiGlobals = globalThis as unknown as {
  __zaiPromise?: Promise<Awaited<ReturnType<typeof ZAI.create>>>;
};
function getZai(): Promise<Awaited<ReturnType<typeof ZAI.create>>> {
  zaiGlobals.__zaiPromise ??= ZAI.create().catch((err) => {
    zaiGlobals.__zaiPromise = undefined; // разрешить повторную попытку
    throw err;
  });
  return zaiGlobals.__zaiPromise;
}

/**
 * Контекст движка: данные диалога, нужные для действий уровня приложения
 * (создание заявки с привязкой к клиенту).
 */
export interface EngineContext {
  botId?: string;
  conversationId?: string;
  externalUserId?: string | null;
  /** Настройки intake (сбор данных клиента при первом обращении) */
  intake?: IntakeConfig;
  /**
   * Предзаполненные данные клиента с сайта/мессенджера (например, телефон
   * залогиненного посетителя из URL виджета). При первом входе используются
   * до вопросов intake: телефон сразу сверяется с CRM Bitrix24 — совпадение
   * → данные контакта подтягиваются в переменные беседы.
   */
  prefill?: {
    phone?: string;
    name?: string;
    email?: string;
  };
}

/** «Пропустить» — принять ответ без проверки валидации */
export function isSkipWord(text: string): boolean {
  return /^(пропустить|пропускаю|skip)[.!]?\s*$/i.test(text.trim());
}

/**
 * Валидация телефона РФ: 10–11 цифр (можно с +7/8, скобками, дефисами).
 * Возвращает true, если телефон похож на настоящий.
 */
export function isValidPhone(input: string): boolean {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) return true;
  if (digits.length === 10) return true;
  return false;
}

/**
 * Проверка ответа на вопрос по data.validate.
 * Возвращает текст ошибки для переспрашивания или null, если ответ корректен.
 * «пропустить» обрабатывается вызывающим кодом.
 */
export async function validateAnswer(
  data: FlowNode['data'],
  input: string,
  vars: Record<string, string>
): Promise<string | null> {
  if (data.validate === 'phone') {
    if (isValidPhone(input)) return null;
    return (
      'Телефон выглядит некорректно 🙏 Введите номер в формате +7 900 123-45-67 (10–11 цифр) ' +
      'или напишите «пропустить».'
    );
  }

  if (data.validate === 'address') {
    const q = input.trim();
    if (q.length < 3) {
      return 'Уточните адрес подробнее: улица и номер дома (например: улица Гоголя, 5).';
    }
    // Город шагом раньше (выбор города обслуживания)
    const city = ['city', 'kgm_city']
      .map((k) => (vars[k] ?? '').trim())
      .find((c) => c.length > 0);

    // Строгий режим: только РФ + при известном городе проверяем, что найденный
    // объект действительно в этом городе (мусорные совпадения не проходят)
    const ok = city
      ? q.toLowerCase().includes(city.toLowerCase())
        ? await geocodeVerify(q, city)
        : await geocodeVerify(`${city}, ${q}`, city)
      : await geocodeVerify(q);

    if (ok) return null;
    return (
      'Не нашёл такой адрес на карте 🤔 Проверьте улицу и номер дома ' +
      '(можно с корпусом: улица Гоголя, 5к2). Либо напишите «пропустить», чтобы продолжить без проверки.'
    );
  }

  return null;
}

/**
 * Конфигурация ИИ-ассистента на уровне бота (Bot.aiConfig + база знаний).
 * Ассистент отвечает на свободные вопросы пользователя, когда сценарий
 * не может их обработать (текст вместо кнопки, сообщение вне сценария).
 */
export interface AiAssistantConfig {
  enabled: boolean;
  /** Личность и тон ассистента */
  prompt?: string;
  /** База знаний (склеенные записи бота) */
  knowledge?: string;
  /** Показывать меню повторно после ответа ассистента */
  reaskMenu?: boolean;
}

const ASSISTANT_SYSTEM_RULES = [
  'Ты — ИИ-ассистент внутри бота техподдержки.',
  'Отвечай на вопросы пользователя кратко, вежливо и на языке пользователя.',
  'Опирайся на базу знаний; если ответа там нет — честно скажи об этом и предложи переформулировать вопрос или позвать оператора.',
  'Не выдумывай факты, которых нет в базе знаний.',
  'Если пользователь явно просит живого человека/оператора или вопрос требует участия человека — ответь ровно одной строкой: OPERATOR_REQUEST',
].join(' ');

// ─── Вспомогательные функции ─────────────────────────────────────────────────

export function emptyState(): EngineState {
  return {
    currentNodeId: null,
    waiting: 'none',
    vars: {},
    history: [],
  };
}

/** Подстановка переменных {{name}} в текст */
export function interpolate(
  text: string | undefined,
  vars: Record<string, string>,
  input?: string
): string {
  if (!text) return '';
  let out = text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, key: string) => {
    if (key === 'input' && input !== undefined) return input;
    const v = vars[key];
    return v !== undefined ? v : '';
  });
  // Приглаживаем пустые подстановки: «Завтра, » → «Завтра», «Боровичи,» → «Боровичи»
  out = out.replace(/,\s*,+/g, ', ');
  out = out.replace(/,\s*$/gm, '');
  return out;
}

// ─── Жалобы (IMP-23-BE-04) ───────────────────────────────────────────────────

// Жалобные помощники (COMPLAINT_TYPES, mapComplaintType, parseComplaintWhen,
// createScenarioComplaint) переехали в src/lib/flow-complaints.ts — они общие
// для движка и операций узла «Действие» (flow-actions.ts).

const VAR_RE = /\{\{\s*([\w.]+)\s*\}\}/g;

/** BE22-11: подстановка {{var}} в URL http-узла — значения проходят
 *  encodeURIComponent, кириллица/пробелы/& в переменных не ломают адрес. */
function interpolateUrl(
  text: string | undefined,
  vars: Record<string, string>,
  input?: string
): string {
  if (!text) return '';
  return text.replace(VAR_RE, (_m, key: string) => {
    const v = key === 'input' && input !== undefined ? input : (vars[key] ?? '');
    return encodeURIComponent(v);
  });
}

/** BE22-11: JSON-безопасная подстановка {{var}} в body http-узла —
 *  кавычки/бэкслеши/переводы строки экранируются, подстановка не может
 *  сломать структуру JSON или внедрить произвольные поля. */
function interpolateJson(
  text: string | undefined,
  vars: Record<string, string>,
  input?: string
): string {
  if (!text) return '';
  return text.replace(VAR_RE, (_m, key: string) => {
    const v = key === 'input' && input !== undefined ? input : (vars[key] ?? '');
    return JSON.stringify(v).slice(1, -1);
  });
}

/**
 * BE22-11 (SSRF): сценарии рисуют пользователи — http-узел не должен ходить
 * во внутреннюю сеть хостинга (метаданные облаков, админки на localhost и т.п.).
 */
function isPrivateHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h === '::1' || h === '::' || h === '0.0.0.0') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 127 || a === 10 || a === 0) return true; // loopback, приватные, 0.0.0.0/8
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true; // link-local (метаданные облаков)
  }
  return false;
}

function findNode(flow: Flow, id: string): FlowNode | null {
  return flow.nodes.find((n) => n.id === id) ?? null;
}

function findStart(flow: Flow): FlowNode | null {
  return flow.nodes.find((n) => n.type === 'start') ?? flow.nodes[0] ?? null;
}

function nextNode(flow: Flow, nodeId: string, handle?: string | null): FlowNode | null {
  const edge = flow.edges.find(
    (e) => e.source === nodeId && (handle ? (e.sourceHandle ?? '') === handle : true)
  );
  return edge ? findNode(flow, edge.target) : null;
}

function findMenuNode(flow: Flow, lastMenuId?: string): FlowNode | null {
  if (lastMenuId) {
    const n = findNode(flow, lastMenuId);
    if (n?.type === 'buttons') return n;
  }
  return flow.nodes.find((n) => n.type === 'buttons') ?? null;
}

/**
 * Главное меню сценария: первый узел «Кнопки» на пути от старта
 * (BFS), иначе — первый узел «Кнопки» в сценарии. Используется,
 * чтобы вернуть пользователя в меню (например, после закрытия обращения).
 */
export function findMainMenu(flow: Flow): FlowNode | null {
  const start = findStart(flow);
  if (start) {
    const visited = new Set<string>([start.id]);
    const queue: string[] = [start.id];
    while (queue.length) {
      const id = queue.shift() as string;
      const node = findNode(flow, id);
      if (!node) continue;
      if (node.type === 'buttons') return node;
      for (const e of flow.edges) {
        if (e.source === id && !visited.has(e.target)) {
          visited.add(e.target);
          queue.push(e.target);
        }
      }
    }
  }
  return flow.nodes.find((n) => n.type === 'buttons') ?? null;
}

function evalCondition(
  cond: FlowNode['data']['condition'],
  vars: Record<string, string>
): boolean {
  if (!cond) return false;
  const leftRaw = (cond.left ?? '').trim();
  const left = leftRaw.includes('{{')
    ? interpolate(leftRaw, vars)
    : (vars[leftRaw] ?? leftRaw);
  const rightRaw = cond.right ?? '';
  const right = rightRaw.includes('{{') ? interpolate(rightRaw, vars) : rightRaw;
  const op: ConditionOp = cond.op ?? 'eq';
  switch (op) {
    case 'eq':
      return left.trim().toLowerCase() === right.trim().toLowerCase();
    case 'neq':
      return left.trim().toLowerCase() !== right.trim().toLowerCase();
    case 'contains':
      return left.toLowerCase().includes(right.toLowerCase());
    case 'not_contains':
      return !left.toLowerCase().includes(right.toLowerCase());
    case 'gt':
      return parseFloat(left) > parseFloat(right);
    case 'lt':
      return parseFloat(left) < parseFloat(right);
    case 'empty':
      return left.trim() === '';
    case 'not_empty':
      return left.trim() !== '';
    default:
      return false;
  }
}

// ─── ИИ-навык: ответ нейросети с памятью диалога ─────────────────────────────

interface AiAskData {
  prompt?: string;
  knowledge?: string;
  useMemory?: boolean;
}

async function runAI(
  data: AiAskData,
  state: EngineState,
  lastInput: string,
  extraSystem?: string
): Promise<string> {
  const zai = await getZai();

  const sysParts: string[] = [];
  sysParts.push(
    data.prompt?.trim() ||
      'Ты — вежливый бот техподдержки. Отвечай кратко, по делу и на языке пользователя.'
  );
  if (extraSystem?.trim()) {
    sysParts.push(extraSystem.trim());
  }
  if (data.knowledge?.trim()) {
    sysParts.push(`База знаний компании:\n${data.knowledge.trim()}`);
  }
  const varLines = Object.entries(state.vars)
    .filter(([k]) => !k.startsWith('__'))
    .map(([k, v]) => `${k}: ${v}`);
  if (varLines.length) {
    sysParts.push(`Известные данные о пользователе:\n${varLines.join('\n')}`);
  }

  const messages: { role: 'assistant' | 'user'; content: string }[] = [
    { role: 'assistant', content: sysParts.join('\n\n') },
  ];

  if (data.useMemory !== false) {
    for (const h of state.history.slice(-MEMORY_TAIL)) {
      messages.push({
        role: h.role === 'user' ? 'user' : 'assistant',
        content: h.text,
      });
    }
  }
  if (lastInput) {
    messages.push({ role: 'user', content: lastInput });
  } else if (messages.length === 1) {
    messages.push({ role: 'user', content: 'Привет' });
  }

  // IMP-BE21-02: SDK не принимает signal — таймаут через Promise.race (45 с).
  // На таймауте/ошибке выбрасываем исключение — существующие catch показывают
  // fallback-текст (AI-узел сценария, свободный чат, assistantFallback).
  let aiTimer: ReturnType<typeof setTimeout> | undefined;
  let completion: Awaited<ReturnType<typeof zai.chat.completions.create>>;
  try {
    completion = await Promise.race([
      zai.chat.completions.create({
        messages,
        thinking: { type: 'disabled' },
      }),
      new Promise<never>((_, reject) => {
        aiTimer = setTimeout(() => reject(new Error('AI timeout: ответ ИИ не получен за 45 с')), 45_000);
        // таймер не должен удерживать процесс при завершении
        if (typeof aiTimer.unref === 'function') aiTimer.unref();
      }),
    ]);
  } catch (e) {
    // метрика: зависший/неуспешный ИИ-вызов (22-BE2 metrics)
    if (e instanceof Error && e.message.startsWith('AI timeout')) inc('aiTimeouts');
    throw e;
  } finally {
    // очищаем таймер, чтобы не течь (иначе гонка «ответ пришёл последним» держит handle)
    if (aiTimer) clearTimeout(aiTimer);
  }
  const content = completion.choices[0]?.message?.content;
  return content && content.trim().length > 0
    ? content
    : 'Извините, я не смог сформулировать ответ. Попробуйте перефразировать вопрос.';
}

/** Ответ ИИ-ассистента на свободный вопрос (используется и режимом «Свободный чат») */
export async function askAssistant(
  assistant: AiAssistantConfig,
  state: EngineState,
  userText: string
): Promise<string | null> {
  try {
    const raw = await runAI(
      { prompt: assistant.prompt, knowledge: assistant.knowledge, useMemory: true },
      state,
      userText,
      ASSISTANT_SYSTEM_RULES
    );
    return raw && raw.trim().length > 0 ? raw : null;
  } catch (err) {
    console.error('[flow-engine] askAssistant error:', err);
    return null;
  }
}

// ─── Оркестратор: главный цикл выполнения сценария ───────────────────────────

export async function runEngine(
  flow: Flow,
  input: string | null,
  prevState: EngineState | null,
  assistant?: AiAssistantConfig,
  ctx?: EngineContext
): Promise<EngineResult> {
  const state: EngineState = prevState
    ? {
        currentNodeId: prevState.currentNodeId ?? null,
        waiting: prevState.waiting ?? 'none',
        vars: { ...prevState.vars },
        history: [...(prevState.history ?? [])].slice(-MEMORY_TAIL * 2),
      }
    : emptyState();

  const messages: EngineMessage[] = [];

  // ─── Команды /reset и /help: перехватываются ДО intake и сценария ────────
  // /reset — полный сброс диалога: чистые переменные/история/позиция. Дальше
  // движок продолжает как при первом входе: intake (если включен) спросит
  // данные заново, начиная с приветствия; сценарий стартует с начала.
  // Реплика команды в историю памяти не пишется — это не ответ пользователя.
  if (input && isResetCommand(input)) {
    state.vars = {};
    state.history = [];
    state.waiting = 'none';
    state.currentNodeId = null;
    // дальше — как первый вход: input=null, ниже lastInput станет ''
    input = null;
  }

  // /help — справка по командам. Состояние не трогаем: пользователь смотрит
  // подсказку и продолжает с того же места (вопрос/меню остаются активными).
  if (input && isHelpCommand(input)) {
    const helpText = botHelpText();
    messages.push({ text: helpText, nodeId: '__help' });
    state.history.push({ role: 'bot', text: helpText });
    return { messages, state, needsOperator: state.vars['__operator'] === 'true' };
  }

  let needsOperator = state.vars['__operator'] === 'true';
  let lastInput = input ?? '';
  let current: FlowNode | null = null;

  const assistantEnabled = assistant?.enabled === true;

  /**
   * Ответ ИИ-ассистента на свободный вопрос (вне сценария).
   * После ответа возвращает пользователя в меню, чтобы навигация
   * по сценарию продолжала работать.
   */
  const assistantFallback = async (userText: string, menuNode?: FlowNode): Promise<void> => {
    let answer: string | null = null;
    try {
      const raw = await runAI(
        { prompt: assistant?.prompt, knowledge: assistant?.knowledge, useMemory: true },
        state,
        userText,
        ASSISTANT_SYSTEM_RULES
      );
      answer = raw && raw.trim().length > 0 ? raw : null;
    } catch (err) {
      console.error('[flow-engine] AI assistant error:', err);
    }

    // ИИ недоступен — вежливо сообщаем, пользователь может повторить вопрос
    if (!answer) {
      const errText =
        'Извините, сервис ИИ временно недоступен. Попробуйте задать вопрос ещё раз через минуту.';
      messages.push({ text: errText, nodeId: 'assistant' });
      state.history.push({ role: 'bot', text: errText });
      state.waiting = 'none';
      state.currentNodeId = null;
      return;
    }

    // Пользователь просит живого оператора — передаём диалог
    if (answer.toUpperCase().includes('OPERATOR_REQUEST')) {
      state.vars['__operator'] = 'true';
      needsOperator = true;
      const text = 'Соединяю вас с живым оператором, оставайтесь на линии 🙌';
      messages.push({ text, nodeId: 'assistant' });
      state.history.push({ role: 'bot', text });
      state.waiting = 'none';
      state.currentNodeId = null;
      return;
    }

    messages.push({ text: answer, nodeId: 'assistant' });
    state.history.push({ role: 'bot', text: answer });

    // Возвращаем меню, чтобы можно было продолжить навигацию по сценарию
    const menu = menuNode ?? findMenuNode(flow, state.vars['__last_menu']);
    if (menu) {
      if (assistant?.reaskMenu !== false) {
        const menuText = interpolate(menu.data.text, state.vars) || 'Выберите вариант:';
        messages.push({
          text: menuText,
          nodeId: menu.id,
          buttons: menu.data.buttons ?? [],
        });
        state.history.push({ role: 'bot', text: menuText });
      }
      state.waiting = 'buttons';
      state.currentNodeId = menu.id;
    } else {
      state.waiting = 'none';
      state.currentNodeId = null;
    }
  };

  // ─── Prefill: данные клиента с сайта → опознание в CRM до сценария ────────
  // Виджет может передать телефон/имя/почту посетителя (например, залогиненного
  // клиента сайта, /w/<secret>?phone=+7...). При первом входе телефон сразу
  // сверяется с CRM Bitrix24: совпадение → имя/компания/почта подтягиваются
  // в переменные беседы ({{b24.contact_name}}, {{client.name}} и т.д.).
  // Работает и при выключенном intake; повторно для диалога не выполняется.
  const prefill = ctx?.prefill;
  if (prefill && state.vars['__prefill_done'] !== '1') {
    state.vars['__prefill_done'] = '1';
    if (prefill.name && !state.vars['client.name']) {
      state.vars['client.name'] = prefill.name.slice(0, 100);
    }
    if (prefill.email && isValidEmail(prefill.email) && !state.vars['client.email']) {
      state.vars['client.email'] = prefill.email;
    }
    if (prefill.phone && isValidPhone(prefill.phone)) {
      state.vars['client.phone'] = prefill.phone;
      if (ctx.botId) {
        try {
          const integration = await findIntegrationForBot(ctx.botId);
          if (integration) {
            const contact = await b24FindContactByPhone(integration, prefill.phone);
            if (contact) {
              state.vars['b24.contact_name'] = contact.name;
              state.vars['b24.company'] = contact.companyName ?? '';
              state.vars['b24.contact_id'] = String(contact.contactId);
              if (contact.name) state.vars['client.name'] = contact.name;
              if (contact.emails[0]) state.vars['client.email'] = contact.emails[0];
              console.log(
                `[flow-engine] prefill: клиент опознан в CRM по телефону (${contact.name}, #${contact.contactId})`
              );
            } else {
              state.vars['b24.contact_name'] = '';
              state.vars['b24.company'] = '';
            }
          }
        } catch (err) {
          console.error('[flow-engine] prefill CRM lookup error:', err);
        }
      }
    }
  }

  // ─── Intake: сбор данных клиента при первом обращении ───────────────────────
  // До основного сценария спрашиваем имя/телефон/почту. Телефон сверяется с CRM
  // Bitrix24 (совпадение → данные подтягиваются из контакта), при отсутствии —
  // контакт создаётся. Диалог связывается с контактом CRM (Conversation.b24ContactId).
  if (ctx?.intake?.enabled && state.vars['__intake_done'] !== '1') {
    const intake = ctx.intake;
    const allSteps = intakeSteps(intake);
    // Шаги, ответы на которые уже известны (prefill с сайта / опознание в CRM),
    // не спрашиваем — intake продолжает с первого незаполненного.
    const filled = (step: 'name' | 'phone' | 'email') => !!state.vars[`client.${step}`]?.trim();
    const steps = allSteps.filter((s) => !filled(s));
    // Завершение intake: контакт B24 + запись данных в диалог + благодарность.
    // Общий путь: и после последнего ответа, и когда всё уже известно заранее.
    const completeIntake = async (): Promise<void> => {
      state.vars['__intake_done'] = '1';
      if (intake.createContact && ctx.botId) {
        try {
          const integration = await findIntegrationForBot(ctx.botId);
          if (integration) {
            const up = await b24UpsertContact(integration, {
              name: state.vars['client.name'] || null,
              phone: state.vars['client.phone'] || null,
              email: state.vars['client.email'] || null,
              existingId: state.vars['b24.contact_id'] ? Number(state.vars['b24.contact_id']) : null,
            });
            if (up.ok && up.contactId) state.vars['b24.contact_id'] = String(up.contactId);
          }
        } catch (err) {
          console.error('[flow-engine] intake contact upsert error:', err);
        }
      }
      if (ctx.conversationId) {
        try {
          await db.conversation.update({
            where: { id: ctx.conversationId },
            data: {
              ...(state.vars['client.name']
                ? { contact: state.vars['client.name'].slice(0, 200) }
                : {}),
              clientPhone: state.vars['client.phone'] || null,
              clientEmail: state.vars['client.email'] || null,
              b24ContactId: state.vars['b24.contact_id']
                ? Number(state.vars['b24.contact_id'])
                : null,
              intakeAt: new Date(),
            },
          });
        } catch {
          // запись диалога не критична для сценария
        }
      }
      const thanks = intakeText(intake, 'thanks');
      messages.push({ text: thanks, nodeId: '__intake' });
      state.history.push({ role: 'bot', text: thanks });
      // ответ потреблён — запускаем основной сценарий с начала
      lastInput = '';
      state.waiting = 'none';
      state.currentNodeId = null;
      current = findStart(flow);
      if (current && current.type === 'start') {
        current = nextNode(flow, current.id);
      }
    };
    if (steps.length === 0) {
      if (allSteps.length === 0) {
        state.vars['__intake_done'] = '1';
      } else {
        // Все данные уже известны (prefill с сайта / опознание в CRM) —
        // завершаем intake сразу, без вопросов. Приветствие при этом
        // показываем ОБЯЗАТЕЛЬНО: вход в бота всегда начинается с
        // приветствия, затем благодарность и основной сценарий
        // (раньше эта ветка начинала диалог сразу с «Данные сохранены»).
        const greeting = intakeText(intake, 'greeting').trim();
        if (greeting) {
          messages.push({ text: greeting, nodeId: '__intake' });
          state.history.push({ role: 'bot', text: greeting });
        }
        await completeIntake();
      }
    } else {
      // ФИКС-INTAKE-IDX: __intake_idx — индекс в ПОЛНОМ списке шагов allSteps.
      // Раньше индекс хранился по фильтрованному списку steps, который сжимается
      // по мере заполнения (имя отвечено → steps сместился) — ответ на телефон
      // попадал в валидатор почты (off-by-one).
      let idx = Number(state.vars['__intake_idx'] ?? '-1');
      if (!Number.isFinite(idx)) idx = -1;
      // переспрашивание при неверном формате
      const reask = (text: string): EngineResult => {
        messages.push({ text, nodeId: '__intake' });
        state.history.push({ role: 'bot', text });
        state.waiting = 'input';
        state.currentNodeId = '__intake';
        return { messages, state, needsOperator };
      };
      // вопрос шага (по имени — устойчиво к сжатию фильтрованного списка)
      const askStep = (step: 'name' | 'phone' | 'email'): EngineResult => {
        state.vars['__intake_idx'] = String(allSteps.indexOf(step));
        const prompt = intakeText(intake, step);
        messages.push({ text: prompt, nodeId: '__intake' });
        state.history.push({ role: 'bot', text: prompt });
        state.waiting = 'input';
        state.currentNodeId = '__intake';
        return { messages, state, needsOperator };
      };

      if (idx === -1) {
        // старт intake — СНАЧАЛА приветствие, затем первый вопрос (структура
        // опроса: приветствие → имя → телефон → почта). Служебный триггер
        // ('/start' при автовключении чата) и пустой ввод в историю памяти
        // не пишем — это не реплика пользователя.
        if (input && !isStartCommand(input)) {
          state.history.push({ role: 'user', text: input });
        }
        const greeting = intakeText(intake, 'greeting').trim();
        if (greeting) {
          messages.push({ text: greeting, nodeId: '__intake' });
          state.history.push({ role: 'bot', text: greeting });
        }
        return askStep(steps[0]!);
      }

      // Текущий шаг: если указатель ссылается на уже заполненный шаг (данные
      // подтянулись из CRM, пока ждали ответа) — двигаемся к первому
      // незаполненному после него; в этой ветке steps непуст, поэтому
      // fallback на первый незаполненный всегда валиден
      const step: 'name' | 'phone' | 'email' =
        allSteps[idx] && !filled(allSteps[idx]!)
          ? allSteps[idx]!
          : (steps.find((s) => allSteps.indexOf(s) > idx) ?? steps[0]!);
      const raw = (input ?? '').trim();
      // /start или «Главное меню» во время опроса — команда не сохраняется
      // как ответ: начинаем intake заново, с приветствия и первого вопроса
      if (isStartCommand(raw) || isMainMenuCommand(raw)) {
        state.history.push({ role: 'user', text: raw });
        const greeting = intakeText(intake, 'greeting').trim();
        if (greeting) {
          messages.push({ text: greeting, nodeId: '__intake' });
          state.history.push({ role: 'bot', text: greeting });
        }
        return askStep(steps[0]!);
      }
      const optional = step === 'email' || (step === 'phone' && !intake.requirePhone);

      if (!(optional && isSkipWord(raw))) {
        if (step === 'name') {
          if (raw.length < 2 || raw.length > 100) {
            return reask('Напишите имя и фамилию (от 2 символов), чтобы мы знали, как к вам обращаться.');
          }
          state.vars['client.name'] = raw;
        } else if (step === 'phone') {
          if (!isValidPhone(raw)) {
            return reask(
              'Телефон выглядит некорректно 🙏 Введите номер в формате +7 900 123-45-67 (10–11 цифр) или напишите «пропустить».'
            );
          }
          state.vars['client.phone'] = raw;
          // сверка с CRM Bitrix24: совпадение → подтягиваем данные контакта
          const integration = ctx.botId ? await findIntegrationForBot(ctx.botId) : null;
          if (integration) {
            try {
              const contact = await b24FindContactByPhone(integration, raw);
              if (contact) {
                state.vars['b24.contact_name'] = contact.name;
                state.vars['b24.company'] = contact.companyName ?? '';
                state.vars['b24.contact_id'] = String(contact.contactId);
                if (contact.name) state.vars['client.name'] = contact.name;
                if (contact.emails[0]) state.vars['client.email'] = contact.emails[0];
              }
            } catch (err) {
              console.error('[flow-engine] intake CRM lookup error:', err);
            }
          }
        } else if (step === 'email') {
          if (!isValidEmail(raw)) {
            return reask('Почта выглядит некорректно. Пример: name@company.ru — или напишите «пропустить».');
          }
          state.vars['client.email'] = raw;
        }
      }

      state.history.push({ role: 'user', text: raw });
      // следующий шаг — первый незаполненный ПОСЛЕ текущего (почта,
      // подтянутая из CRM, пропускается автоматически)
      const nextStep = steps.find((s) => allSteps.indexOf(s) > allSteps.indexOf(step));

      if (nextStep) {
        return askStep(nextStep);
      }

      // последний шаг отвечен — завершение intake (общий путь completeIntake)
      await completeIntake();
    }
  }

  // 1. Возобновление: если движок ждал ввода/кнопки
  if (input && state.waiting !== 'none' && state.currentNodeId) {
    const node = findNode(flow, state.currentNodeId);
    if (node?.type === 'question') {
      // Команды «🏠 Главное меню» и /start работают и вместо ответа на вопрос —
      // сценарий начинается заново (intake-гейт, если включен, сработает выше)
      if (isMainMenuCommand(input) || isStartCommand(input)) {
        state.history.push({ role: 'user', text: input });
        state.waiting = 'none';
        lastInput = '';
        current = findStart(flow);
        if (current && current.type === 'start') {
          current = nextNode(flow, current.id);
        }
      } else if (isSkipWord(input) && node.data.validate) {
        // «пропустить» — принимаем ответ без проверки (пустая переменная)
        const v = node.data.variable?.trim() || 'answer';
        if (!state.vars[v]) state.vars[v] = '';
        state.history.push({ role: 'user', text: input });
        state.waiting = 'none';
        lastInput = '';
        current = nextNode(flow, node.id);
      } else {
        // Автопроверка ответа (телефон/адрес): при ошибке переспрашиваем
        const err = await validateAnswer(node.data, input, state.vars);
        if (err) {
          state.history.push({ role: 'user', text: input });
          state.history.push({ role: 'bot', text: err });
          messages.push({ text: err, nodeId: node.id });
          state.waiting = 'input';
          state.currentNodeId = node.id;
          return { messages, state, needsOperator };
        }
        const v = node.data.variable?.trim() || 'answer';
        state.vars[v] = input;
        // Опознание клиента из CRM Bitrix24: после сохранения телефона ищем контакт
        // (crm.contact.list по PHONE) → {{b24.contact_name}} и {{b24.company}}.
        // Ошибка/таймаут не ломает сценарий — переменные просто останутся пустыми.
        if (node.data.lookupB24 && ctx?.botId) {
          try {
            const integration = await findIntegrationForBot(ctx.botId);
            if (integration) {
              const contact = await b24FindContactByPhone(integration, input);
              if (contact) {
                state.vars['b24.contact_name'] = contact.name;
                state.vars['b24.company'] = contact.companyName ?? '';
                if (ctx.conversationId) {
                  await db.conversation.update({
                    where: { id: ctx.conversationId },
                    data: { contact: contact.name.slice(0, 200) },
                  });
                }
                console.log(`[flow-engine] клиент опознан в CRM: ${contact.name} (#${contact.contactId})`);
              } else {
                state.vars['b24.contact_name'] = '';
                state.vars['b24.company'] = '';
              }
            }
          } catch (err) {
            console.error('[flow-engine] lookupB24 error:', err);
          }
        }
        state.history.push({ role: 'user', text: input });
        state.waiting = 'none';
        lastInput = '';
        current = nextNode(flow, node.id);
      }
    } else if (node?.type === 'buttons') {
      state.history.push({ role: 'user', text: input });
      const btn = (node.data.buttons ?? []).find(
        (b) => b.text.trim().toLowerCase() === input.trim().toLowerCase()
      );
      state.waiting = 'none';
      lastInput = '';
      if (btn) {
        // Выбор из меню можно сохранить в переменную (напр. объём контейнера)
        if (node.data.saveSelection) {
          state.vars[node.data.saveSelection] = btn.text;
        }
        current = nextNode(flow, node.id, btn.id);
      } else if (isMainMenuCommand(input) || isStartCommand(input)) {
        // «🏠 Главное меню» или /start в любом месте диалога — начать заново
        current = findStart(flow);
        if (current && current.type === 'start') {
          current = nextNode(flow, current.id);
        }
      } else if (assistantEnabled) {
        // Свободный текст вместо кнопки — отвечает ИИ-ассистент,
        // затем пользователю снова показывается это же меню
        await assistantFallback(input, node);
        return { messages, state, needsOperator };
      } else {
        // Нет совпадения — переспрашиваем
        const text = interpolate(node.data.text, state.vars) || 'Выберите вариант:';
        messages.push({ text, nodeId: node.id, buttons: node.data.buttons ?? [] });
        state.waiting = 'buttons';
        state.currentNodeId = node.id;
        state.history.push({ role: 'bot', text });
        return { messages, state, needsOperator };
      }
    } else {
      state.waiting = 'none';
      current = findStart(flow);
    }
  }

  // 2. Старт нового диалога (или продолжение после ожидания)
  if (!current) {
    if (state.waiting !== 'none') {
      // Ждём ввода, но его не пришло — ничего не делаем
      return { messages, state, needsOperator };
    }
    if (input) {
      state.history.push({ role: 'user', text: input });
    }
    // Диалог уже передан оператору — бот молчит, пишет только человек-оператор
    if (needsOperator) {
      return { messages, state, needsOperator };
    }
    // ИИ-ассистент: свободный вопрос пользователя (в т.ч. первое сообщение);
    // /start всегда запускает сценарий с приветствия — детерминированный вход
    if (assistantEnabled && input && !isStartCommand(input)) {
      await assistantFallback(input);
      return { messages, state, needsOperator };
    }
    current = findStart(flow);
    if (current && current.type === 'start') {
      current = nextNode(flow, current.id);
    }
  }

  // 3. Главный цикл traversal'а
  let steps = 0;
  const startedAt = Date.now(); // BE22-14: общий бюджет времени
  while (current && steps < MAX_STEPS) {
    if (Date.now() - startedAt > RUN_BUDGET_MS) {
      // BE22-14: досрочный выход с fallback-сообщением — сценарий с цепочкой
      // долгих узлов (ИИ, delay) не должен держать вебхук минутами.
      console.warn('[flow-engine] бюджет времени исчерпан', {
        botId: ctx?.botId,
        conversationId: ctx?.conversationId,
        steps,
      });
      const budgetText = 'Обработка заняла слишком много времени. Попробуйте ещё раз.';
      messages.push({ text: budgetText, nodeId: '__budget' });
      state.history.push({ role: 'bot', text: budgetText });
      state.waiting = 'none';
      state.currentNodeId = null;
      break;
    }
    steps++;
    const node = current;
    switch (node.type) {
      case 'start': {
        current = nextNode(flow, node.id);
        break;
      }
      case 'message': {
        // IMP-23-BE-04: выбор переменной вынесен — общий для createOrder и createComplaint
        // Значение переменной; «{{city}}, {{street}}» — подстановка шаблона
        const pick = (v?: string) => {
          if (!v || !v.trim()) return '';
          if (v.includes('{{')) return interpolate(v, state.vars).trim();
          return (state.vars[v.trim()] ?? '').trim();
        };
        // IMP-24-BE-03: диалог загружается ОДИН раз на узел — контакт нужен
        // и заявке (fallback clientName), и жалобе (contact для связи)
        const conversation =
          (node.data.createOrder || node.data.createComplaint || node.data.createTask) &&
          ctx?.conversationId
            ? await db.conversation.findUnique({
                where: { id: ctx.conversationId },
                select: { contact: true, clientPhone: true, clientEmail: true, b24ContactId: true },
              })
            : null;
        // IMP-25-13: контакт диалога может быть плейсхолдером («Гость сайта» —
        // так веб-виджет подписывает гостей) или пустым — настоящее имя,
        // названное в nameVar, сохраняется в диалог и попадает в заявку/жалобу
        let effectiveContact = (conversation?.contact ?? '').trim();
        const isGuestContact = (c: string) => !c || c.toLowerCase() === 'гость сайта';
        // Узел с флагом «Создать заявку»: номер попадает в {{order.number}}
        if (node.data.createOrder && ctx?.botId) {
          try {
            const cfg = node.data.createOrder;
            // IMP-24-BE-02: желаемая дата разбирается ДО интерполяции текста узла —
            // {{date}} в ответе клиенту покажет «23.10.2026, пятница, до 12:00»,
            // а не сырой ввод («завтра»)
            const rawWish = pick(cfg.dateVar);
            const parsedWish = parseWishDate(rawWish);
            if (parsedWish.matched && cfg.dateVar?.trim()) {
              // dateVar может быть именем переменной или шаблоном «{{when}}»;
              // IMP-24-REV-6: пишем только если в шаблоне ровно ОДИН плейсхолдер —
              // иначе human-дата попала бы в первую переменную сложного шаблона
              const matches = cfg.dateVar.includes('{{')
                ? Array.from(cfg.dateVar.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g))
                : [];
              const varName =
                matches.length === 1 ? matches[0][1] : matches.length === 0 ? cfg.dateVar.trim() : '';
              if (varName) state.vars[varName] = parsedWish.human;
            }
            // IMP-24-BE-03: имя клиента — из переменной; пусто → контакт диалога.
            // IMP-25-13: имя из nameVar сохраняем и в контакт диалога, если там
            // был плейсхолдер «Гость сайта»/пусто — оператор видит настоящего клиента
            const nameFromVar = pick(cfg.nameVar);
            if (nameFromVar && ctx.conversationId && isGuestContact(effectiveContact)) {
              try {
                await db.conversation.update({
                  where: { id: ctx.conversationId },
                  data: { contact: nameFromVar.slice(0, 200) },
                });
                effectiveContact = nameFromVar;
              } catch {
                // контакт не критичен — не роняем создание заявки
              }
            }
            const order = await createOrder({
              botId: ctx.botId,
              conversationId: ctx.conversationId,
              externalUserId: ctx.externalUserId ?? null,
              type: cfg.type ?? 'waste',
              clientName: nameFromVar || effectiveContact || null,
              // телефон из переменной; пусто — телефон клиента из intake
              phone: pick(cfg.phoneVar) || conversation?.clientPhone || null,
              city: pick(cfg.cityVar) || null,
              address: pick(cfg.addressVar) || null,
              size: pick(cfg.sizeVar) || null,
              // IMP-24-BE-02: распознанная дата — human-строка, нераспознанная — как есть
              wishDate: (parsedWish.matched ? parsedWish.human : rawWish) || null,
              // IMP-24-BE-02: разобранная дата подачи машины → отдельное поле
              pickupAt: parsedWish.date,
              comment: cfg.comment ? interpolate(cfg.comment, state.vars) : null,
              // IMP-27-05: автоназначение экипажа по городу заявки (opt-in,
              // undefined → false; разрешение экипажа — внутри createOrder)
              autoAssignCrew: cfg.autoAssignCrew === true,
            });
            state.vars['order.number'] = String(order.number);
            state.vars['order.id'] = order.id;
            state.vars['order.type'] = order.type;
            state.vars['order_error'] = 'false'; // IMP-25-13: успех — флаг сброшен
            console.log(`[flow-engine] заявка №${order.number} создана (${order.type})`);

            // Автопередача заявки в CRM Bitrix24 лидом (opt-in createOrder.autoB24Lead).
            // Не блокирует сценарий: сбой → {{order.b24_error}}='true', {{order.b24_lead}}='';
            // успех → {{order.b24_lead}} = ID лида и результат пишется в Order (b24LeadId…).
            if (cfg.autoB24Lead === true) {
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
                    state.vars['order.b24_lead'] = String(lead.leadId);
                    state.vars['order.b24_error'] = 'false';
                    await db.order.update({
                      where: { id: order.id },
                      data: {
                        b24LeadId: lead.leadId,
                        b24LeadStatus: b24LeadStatusId(order.status),
                        b24SyncAt: new Date(),
                        b24Error: null,
                      },
                    });
                    console.log(`[flow-engine] заявка №${order.number} → лид B24 ${lead.leadId}`);
                  } else {
                    state.vars['order.b24_lead'] = '';
                    state.vars['order.b24_error'] = 'true';
                    await db.order
                      .update({ where: { id: order.id }, data: { b24Error: lead.error, b24SyncAt: new Date() } })
                      .catch(() => undefined);
                    console.error('[flow-engine] авто-лид B24 не создан:', lead.error);
                  }
                } else {
                  state.vars['order.b24_lead'] = '';
                  state.vars['order.b24_error'] = 'true';
                  console.warn('[flow-engine] autoB24Lead: интеграция B24 не подключена');
                }
              } catch (err) {
                console.error('[flow-engine] autoB24Lead error:', err);
                state.vars['order.b24_lead'] = '';
                state.vars['order.b24_error'] = 'true';
              }
            }
          } catch (err) {
            console.error('[flow-engine] createOrder error:', err);
            state.vars['order.number'] = '—';
            // IMP-25-13: флаг ошибки — сценарист может завести условие на извинение
            // ({{order_error}} == 'true'); тексты клиенту не менялись
            state.vars['order_error'] = 'true';
          }
        }
        // IMP-23-BE-04: параллельная ветка «Зарегистрировать жалобу» —
        // соседство с createOrder допустимо (создаются оба). Номер → {{complaint.number}}.
        if (node.data.createComplaint && ctx?.botId) {
          try {
            const cc = node.data.createComplaint;
            // Описание: переменная descriptionVar; пусто — текст узла (с {{переменными}})
            let description = cc.descriptionVar ? pick(cc.descriptionVar) : '';
            if (!description.trim()) {
              description = interpolate(node.data.text, state.vars, lastInput || undefined);
            }
            // Тип: фиксированный cfg.type; typeVar — маппинг по ключевым словам
            let type = cc.type && COMPLAINT_TYPES.has(cc.type) ? cc.type : 'other';
            if (cc.typeVar?.trim()) {
              const rawType = pick(cc.typeVar);
              if (rawType) type = mapComplaintType(rawType);
            }
            // IMP-24-BE-04: адрес инцидента — addressVar; пусто → адрес последней
            // заявки этого диалога (контекст «не вывезли» не теряет место)
            let address = (cc.addressVar ? pick(cc.addressVar) : '').trim().slice(0, 300);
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
            // Адрес есть, координат нет — геокодинг (cityVar уточняет запрос).
            // Ошибка/таймаут Nominatim НЕ блокируют создание жалобы — точку
            // позже поставит оператор; ждём не дольше штатного таймаута функции.
            if (address && lat == null && lng == null) {
              try {
                const geo = await geocodeAddress(geocodeOrderAddress(pick(cc.cityVar), address));
                if (geo) {
                  lat = geo.lat;
                  lng = geo.lng;
                }
              } catch {
                // жалоба сохраняется без координат
              }
            }
            // Контакт — из диалога (webhook пишет contact при наличии) или имя,
            // сохранённое из nameVar (IMP-25-13)
            const complaint = await createScenarioComplaint({
              botId: ctx.botId,
              conversationId: ctx.conversationId,
              type,
              description,
              happenedAt: parseComplaintWhen(pick(cc.whenVar)),
              contact: effectiveContact || null,
              // IMP-24-BE-04: гео-контекст жалобы
              address: address || null,
              lat,
              lng,
            });
            state.vars['complaint.number'] = String(complaint.number);
            state.vars['complaint.id'] = complaint.id;
            state.vars['complaint.type'] = complaint.type;
            state.vars['complaint_error'] = 'false'; // IMP-25-13: успех — флаг сброшен
            console.log(`[flow-engine] жалоба №${complaint.number} создана (${complaint.type})`);
          } catch (err) {
            // Ошибка создания жалобы не должна ломать сценарий — сообщение уходит как обычно
            console.error('[flow-engine] createComplaint error:', err);
            // IMP-23-REV-3 (reviewer MINOR-3): fallback как у createOrder — иначе
            // {{complaint.number}} в тексте узла интерполируется в пустую строку
            state.vars['complaint.number'] = '—';
            // IMP-25-13: флаг ошибки — сценарист может завести условие на извинение
            state.vars['complaint_error'] = 'true';
          }
        }
        // Задача Bitrix24: ответственному из справочника сотрудников портала.
        // Создаётся перед показом текста узла → в тексте доступны {{task.id}},
        // {{task.responsible}}, {{task.link}}. Связка с диалогом — для обратной
        // связи (комментарии и завершение уходят клиенту в чат через поллер).
        if (node.data.createTask && ctx?.botId) {
          try {
            const ct = node.data.createTask;
            const integration = await findIntegrationForBot(ctx.botId);
            if (!integration) {
              throw new Error('интеграция Bitrix24 не подключена');
            }
            // Ответственный: ID из конфигурации или переменная (имя/ID сотрудника)
            let employee =
              ct.responsibleId !== undefined
                ? await resolveEmployee(integration, ct.responsibleId)
                : null;
            if (!employee && ct.responsibleVar?.trim()) {
              const ref = pick(ct.responsibleVar);
              if (ref) employee = await resolveEmployee(integration, ref);
            }
            if (!employee) {
              throw new Error('ответственный не найден в справочнике сотрудников');
            }
            const created = await b24CreateTask(integration, {
              title: ct.title ? interpolate(ct.title, state.vars) : 'Задача от бота',
              description: ct.description ? interpolate(ct.description, state.vars) : '',
              responsibleId: employee.b24UserId,
              responsibleName: employee.name,
              priority: ct.priority ?? 2,
              deadlineDays: ct.deadlineDays,
              // данные клиента: из переменных узла, иначе — из intake диалога
              clientName: ct.clientNameVar ? pick(ct.clientNameVar) || effectiveContact : effectiveContact,
              clientPhone: ct.clientPhoneVar ? pick(ct.clientPhoneVar) : (conversation?.clientPhone ?? null),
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
                title: ct.title ? interpolate(ct.title, state.vars) : 'Задача от бота',
                responsibleUserId: employee.b24UserId,
                responsibleName: employee.name,
                botId: ctx.botId,
                conversationId: ctx.conversationId ?? null,
                orderId: state.vars['order.id'] || null,
                taskUrl: created.taskUrl ?? null,
              },
            });
            state.vars['task.id'] = String(created.taskId);
            state.vars['task.responsible'] = employee.name;
            state.vars['task.link'] = created.taskUrl ?? '';
            state.vars['task_error'] = 'false';
            console.log(`[flow-engine] задача B24 #${created.taskId} создана на ${employee.name}`);
          } catch (err) {
            // Ошибка не должна ломать сценарий — сообщение уходит как обычно
            console.error('[flow-engine] createTask error:', err);
            state.vars['task.id'] = '—';
            state.vars['task.responsible'] = '';
            state.vars['task.link'] = '';
            state.vars['task_error'] = 'true';
          }
        }
        const text = interpolate(node.data.text, state.vars, lastInput || undefined);
        if (text.trim()) {
          messages.push({ text, nodeId: node.id });
          state.history.push({ role: 'bot', text });
        }
        lastInput = '';
        current = nextNode(flow, node.id);
        break;
      }
      case 'question': {
        const text = interpolate(node.data.text, state.vars, lastInput || undefined);
        if (text.trim()) {
          messages.push({ text, nodeId: node.id });
          state.history.push({ role: 'bot', text });
        }
        state.waiting = 'input';
        state.currentNodeId = node.id;
        current = null;
        break;
      }
      case 'buttons': {
        const text = interpolate(node.data.text, state.vars, lastInput || undefined);
        if (text.trim()) {
          messages.push({
            text,
            nodeId: node.id,
            buttons: node.data.buttons ?? [],
          });
          state.history.push({ role: 'bot', text });
        }
        // Запоминаем последнее меню — ассистент вернёт к нему после ответа
        state.vars['__last_menu'] = node.id;
        state.waiting = 'buttons';
        state.currentNodeId = node.id;
        current = null;
        break;
      }
      case 'condition': {
        const ok = evalCondition(node.data.condition, state.vars);
        current = nextNode(flow, node.id, ok ? 'yes' : 'no');
        break;
      }
      case 'ai': {
        try {
          // AI-узел дополняется общей базой знаний ассистента бота
          const d = { ...node.data };
          if (assistantEnabled && d.useBotKnowledge !== false && assistant?.knowledge?.trim()) {
            d.knowledge = d.knowledge?.trim()
              ? `${d.knowledge.trim()}\n\n${assistant.knowledge.trim()}`
              : assistant.knowledge;
          }
          const raw = await runAI(d, state, lastInput);
          const text = interpolate(raw, state.vars);
          messages.push({ text, nodeId: node.id });
          state.history.push({ role: 'bot', text });
        } catch (err) {
          console.error('[flow-engine] AI node error:', err);
          const fallback =
            'Извините, сервис ИИ временно недоступен. Попробуйте ещё раз через минуту.';
          messages.push({ text: fallback, nodeId: node.id });
          state.history.push({ role: 'bot', text: fallback });
        }
        lastInput = '';
        current = nextNode(flow, node.id);
        break;
      }
      case 'http': {
        // BE22-11: подстановки в URL кодируются, приватные хосты запрещены —
        // при запрете/невалидном URL узел не падает, а выставляет
        // __http_status='error' (сценарий обрабатывает это условием)
        const url = interpolateUrl(node.data.url, state.vars, lastInput || undefined);
        if (url.trim()) {
          let allowed = false;
          try {
            const parsed = new URL(url);
            if (isPrivateHostname(parsed.hostname)) {
              console.warn(
                '[flow-engine] http-узел: внешний вызов на приватный адрес запрещён:',
                parsed.hostname,
                { botId: ctx?.botId, conversationId: ctx?.conversationId }
              );
              state.vars['__http_status'] = 'error';
            } else {
              allowed = true;
            }
          } catch {
            state.vars['__http_status'] = 'error';
          }
          if (allowed) {
            try {
              const method = (node.data.method || 'GET').toUpperCase();
              const init: RequestInit = { method };
              if (method !== 'GET' && node.data.body) {
                init.body = interpolateJson(node.data.body, state.vars, lastInput || undefined);
                init.headers = { 'Content-Type': 'application/json' };
              }
              const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
              state.vars['__http_status'] = String(res.status);
            } catch {
              state.vars['__http_status'] = 'error';
            }
          }
        }
        lastInput = '';
        current = nextNode(flow, node.id);
        break;
      }
      case 'action': {
        // Узел «Действие»: операции (запросы B24, заявки/жалобы, запись
        // переменных) исполняются из конфигурации сценария — без кода.
        // После операций узел может показать необязательный текст (в нём
        // доступны результаты: {{task.id}}, {{order.number}} и т.д.).
        const ops = node.data.actions ?? [];
        if (ops.length > 0) {
          await runFlowActions(ops, state, ctx ?? {}, node.data.text);
        }
        const text = interpolate(node.data.text ?? '', state.vars, lastInput || undefined);
        if (text.trim()) {
          messages.push({ text, nodeId: node.id });
          state.history.push({ role: 'bot', text });
        }
        lastInput = '';
        current = nextNode(flow, node.id);
        break;
      }
      case 'delay': {
        const sec = Math.min(Math.max(node.data.seconds ?? 1, 0), 3);
        if (sec > 0) await new Promise((r) => setTimeout(r, sec * 1000));
        current = nextNode(flow, node.id);
        break;
      }
      case 'handoff': {
        state.vars['__operator'] = 'true';
        needsOperator = true;
        const text =
          interpolate(node.data.text, state.vars, lastInput || undefined) ||
          'Соединяю вас с живым оператором, оставайтесь на линии 🙌';
        if (text.trim()) {
          messages.push({ text, nodeId: node.id });
          state.history.push({ role: 'bot', text });
        }
        lastInput = '';
        current = nextNode(flow, node.id);
        break;
      }
      case 'end':
      default: {
        state.waiting = 'none';
        state.currentNodeId = null;
        current = null;
        break;
      }
    }
  }

  if (steps >= MAX_STEPS) {
    // BE22-14: причина «бот замолчал» должна быть видна в логах
    console.warn('[flow-engine] MAX_STEPS исчерпан', {
      botId: ctx?.botId,
      conversationId: ctx?.conversationId,
      steps,
    });
    state.waiting = 'none';
    state.currentNodeId = null;
  }

  return { messages, state, needsOperator };
}

// ─── Шаблон сценария по умолчанию для нового бота ────────────────────────────
// IMP-30-01: шаблоны переехали в flow-templates.ts (волна 30) — там реестр
// FLOW_TEMPLATES и фабрики universal/tko/booking/faq/empty. Экспорт defaultFlow
// сохранён для обратной совместимости: контент прежнего defaultFlow живёт в
// шаблоне 'universal' без изменений.

export function defaultFlow(): Flow {
  return buildTemplateFlow('universal');
}
