/**
 * Команды бота — общий слой для всех каналов (веб-виджет, MAX, Bitrix24,
 * тест-чат студии). Работают в любом режиме диалога: перехватываются до
 * основного сценария, поэтому пользователь всегда может вернуться в меню,
 * позвать оператора или начать заново.
 *
 * Поддержка двуязычных алиасов: /start и /старт, /menu и /меню и т.п.
 * Текстовые фразы («мои заявки», «позвать оператора») сохранены — на них
 * завязаны постоянные кнопки навигации в мессенджерах.
 */

export interface BotCommandInfo {
  /** Сама команда (со слешем) — то, что вводит пользователь */
  cmd: string;
  /** Короткое описание для справки /help и подсказок в виджете */
  title: string;
}

/** Реестр команд: порядок = порядок в справке и подсказках */
export const BOT_COMMANDS: BotCommandInfo[] = [
  { cmd: '/start', title: 'начать заново — приветствие и главное меню' },
  { cmd: '/menu', title: 'главное меню' },
  { cmd: '/help', title: 'что умеет бот и список команд' },
  { cmd: '/orders', title: 'мои заявки' },
  { cmd: '/operator', title: 'позвать живого оператора' },
  { cmd: '/reset', title: 'сбросить диалог и начать заново' },
];

/** /start — перезапуск сценария с начала (данные клиента сохраняются) */
export function isStartCommand(text: string): boolean {
  return /^\/(start|старт|начать)[.!]?\s*$|^(старт|начать)\s*$/i.test(text.trim());
}

/** Главное меню: кнопка «🏠 Главное меню», /menu, /меню */
export function isMainMenuCommand(text: string): boolean {
  return (
    /^(🏠\s*)?в главное меню[.!]?\s*$|^(🏠\s*)?главное меню[.!]?\s*$/i.test(text.trim()) ||
    /^\/(menu|меню)[.!]?\s*$/i.test(text.trim())
  );
}

/** /help — справка по командам */
export function isHelpCommand(text: string): boolean {
  return /^\/(help|помощь)[.!]?\s*$|^(помощь|справка)[.!]?\s*$/i.test(text.trim());
}

/**
 * /reset — полный сброс диалога: переменные, история, позиция в сценарии,
 * собранные данные клиента. После сброса intake (если включен) спросит всё
 * заново — начиная с приветствия. Единственная команда, работающая и после
 * передачи диалога оператору: пользователь явно просит бота вернуться.
 */
export function isResetCommand(text: string): boolean {
  return /^\/(reset|сброс)[.!]?\s*$|^сбросить диалог[.!]?\s*$/i.test(text.trim());
}

/** «📦 Мои заявки», /orders */
export function isOrdersCommand(text: string): boolean {
  return (
    /^(📦\s*)?мои заявки[.!]?\s*$/i.test(text.trim()) ||
    /^\/(orders|заявки)[.!]?\s*$/i.test(text.trim())
  );
}

/** «🎧 Позвать оператора», /operator */
export function isOperatorCommand(text: string): boolean {
  return (
    /^(🎧\s*)?позвать оператора[.!]?\s*$/i.test(text.trim()) ||
    /^\/(operator|оператор)[.!]?\s*$/i.test(text.trim())
  );
}

/** «💬 Свободный чат», /chat */
export function isFreeChatCommand(text: string): boolean {
  return (
    /^(💬\s*)?(свободный чат|просто чат|обычный чат)[.!]?\s*$/i.test(text.trim()) ||
    /^\/(chat|чат)[.!]?\s*$/i.test(text.trim())
  );
}

/** Текст справки /help — единый для всех каналов */
export function botHelpText(): string {
  const lines = ['🤖 Команды бота:', ''];
  for (const c of BOT_COMMANDS) lines.push(`• ${c.cmd} — ${c.title}`);
  lines.push('');
  lines.push('Или просто напишите вопрос текстом — бот ответит.');
  return lines.join('\n');
}
