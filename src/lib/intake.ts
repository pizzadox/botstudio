/**
 * Сбор данных клиента при первом обращении (intake).
 *
 * До запуска основного сценария бот спрашивает имя, телефон и (опционально)
 * почту. Телефон сверяется с CRM Bitrix24: при совпадении данные подтягиваются
 * из контакта портала; при отсутствии — контакт создаётся. Дальнейшая работа
 * (заявки, жалобы, задачи) ведётся в рамках этого клиента: данные попадают
 * в описание задач и заявок, а диалог остаётся связанным с контактом CRM.
 *
 * Конфиг хранится в Bot.intakeConfig (JSON), состояние диалога — в
 * EngineState.vars (служебные ключи __intake_*) и полях Conversation.
 */

export interface IntakeTexts {
  /** Приветствие перед первым вопросом (структура опроса: приветствие → имя → телефон → почта) */
  greeting?: string;
  /** Вопрос имени */
  name?: string;
  /** Вопрос телефона */
  phone?: string;
  /** Вопрос почты */
  email?: string;
  /** Финальная фраза после сбора данных */
  thanks?: string;
}

export interface IntakeConfig {
  enabled: boolean;
  askName: boolean;
  askPhone: boolean;
  askEmail: boolean;
  /** false — телефон можно пропустить словом «пропустить» */
  requirePhone: boolean;
  /** Создавать/обновлять контакт CRM Bitrix24 по собранным данным */
  createContact: boolean;
  /** Переопределённые тексты бота (пустые — дефолтные) */
  texts: IntakeTexts;
}

export const DEFAULT_INTAKE_TEXTS: Required<IntakeTexts> = {
  greeting:
    'Здравствуйте! 👋 Рады видеть вас. Чтобы быстрее помочь, зададим пару вопросов.',
  name: 'Как к вам можно обращаться? Напишите, пожалуйста, имя и фамилию.',
  phone: 'Спасибо! Напишите номер телефона — по нему мы найдём вас в базе.',
  email: 'Укажите электронную почту для ответов (или напишите «пропустить»).',
  thanks: 'Данные сохранены. Теперь по вашему вопросу:',
};

export function parseIntakeConfig(raw: string | null | undefined): IntakeConfig {
  const defaults: IntakeConfig = {
    enabled: false,
    askName: true,
    askPhone: true,
    askEmail: false,
    requirePhone: true,
    createContact: true,
    texts: {},
  };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<IntakeConfig> | null;
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      enabled: parsed.enabled === true,
      askName: parsed.askName !== false,
      askPhone: parsed.askPhone !== false,
      askEmail: parsed.askEmail === true,
      requirePhone: parsed.requirePhone !== false,
      createContact: parsed.createContact !== false,
      texts: {
        greeting: typeof parsed.texts?.greeting === 'string' ? parsed.texts.greeting : undefined,
        name: typeof parsed.texts?.name === 'string' ? parsed.texts.name : undefined,
        phone: typeof parsed.texts?.phone === 'string' ? parsed.texts.phone : undefined,
        email: typeof parsed.texts?.email === 'string' ? parsed.texts.email : undefined,
        thanks: typeof parsed.texts?.thanks === 'string' ? parsed.texts.thanks : undefined,
      },
    };
  } catch {
    return defaults;
  }
}

export function intakeText(config: IntakeConfig, key: keyof IntakeTexts): string {
  const custom = config.texts[key];
  return custom && custom.trim() ? custom : DEFAULT_INTAKE_TEXTS[key];
}

/** Шаги intake в порядке опроса */
export function intakeSteps(config: IntakeConfig): Array<'name' | 'phone' | 'email'> {
  const steps: Array<'name' | 'phone' | 'email'> = [];
  if (config.askName) steps.push('name');
  if (config.askPhone) steps.push('phone');
  if (config.askEmail) steps.push('email');
  return steps;
}

/** Простой формат почты: локальная часть @ домен с точкой */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}
