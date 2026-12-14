# 5-a — UI: справочник переменных в конструкторе + настройка intake (сбор данных клиента)

Агент: frontend (5-a). Дата: 2026-12-14.

## Что сделано

### Часть 1. Справочник переменных + пикер вставки

- **`src/components/studio/variable-picker.tsx`** (новый):
  - `buildFlowVariableGroup(flowNodes)` — «Переменные сценария»: question → `data.variable`
    (подпись = label узла или «Вопрос»), buttons → `data.saveSelection` (подпись «Выбор меню»);
    дубликаты имён схлопываются; пустая группа не показывается.
  - `VariableCatalog` — общий список: поиск (Input + иконка Search), сгруппированные элементы
    (`{{имя}}` в `font-mono text-xs` + серая подпись), `max-h-72` (dense, для Popover) /
    `max-h-[60vh]` (для Sheet), пустое состояние «Ничего не найдено».
  - `VariablePicker` (default export) — Popover с триггером `{{ Переменные` (Braces, h-6 —
    как строка Label); клик по элементу → `onInsert('{{имя}}')` + закрытие.
- **`src/components/studio/node-inspector.tsx`**:
  - новый пропс `flowNodes: FlowNode[]`;
  - пикер в строке Label у полей: «Текст сообщения/вопроса» (insp-text), «Название задачи»
    и «Описание задачи» (createTask). Вставка — в конец значения: `onChange({ text: (d.text ?? '') + tpl })`
    и аналогично для createTask.title/description. lookupB24 не тронут.
- **`src/components/studio/editor-view.tsx`**:
  - `flowNodes = useMemo(() => nodes.map(n => n.data.node))` — прокинут в оба NodeInspector
    (десктоп-колонка и мобильный Sheet);
  - кнопка «Переменные» (Braces) в шапке рядом с «Тест» → Sheet (side="right", sm:max-w-md)
    со справочником: пояснение сверху, тот же `VariableCatalog`, блок «Примеры»;
    клик по переменной в Sheet копирует `{{имя}}` в буфер (toast; fallback-тост без буфера).

### Часть 2. Intake (сбор данных клиента) — вью Bitrix24

- **`src/app/api/bots/route.ts`** — select + ответ дополнены `intakeConfig` (JSON-строка);
  sanitizeBot как функции там нет — поле добавлено в inline-маппинг ответа.
- **`src/app/api/bots/[id]/route.ts`** — `sanitizeBot` возвращает `intakeConfig` (эхо PUT).
- **`src/lib/studio-types.ts`** — `BotListItem.intakeConfig?: string | null`.
- **`src/components/studio/b24-view.tsx`**:
  - пропсы `bot?: B24IntakeBot` (`{ id, name, intakeConfig? }`) и `onIntakeSaved?`;
  - секция «Сбор данных клиента» после «Подключения»: без бота — подсказка «Выберите бота
    на дашборде»; с ботом — `IntakeCard`: Switch «Собирать данные при первом обращении»,
    при включении — свитчи «Спрашивать имя/телефон/почту», «Требовать телефон» (disabled
    без телефона), «Создавать контакт в Bitrix24» (grid 1→2 колонки), collapsible «Тексты бота»
    (4 Textarea, placeholder = DEFAULT_INTAKE_TEXTS), кнопка «Сохранить» (PUT, busy- state,
    toast). Автосохранения нет — только кнопка. Загрузка: `parseIntakeConfig` (safe JSON.parse
    с дефолтами), форма пересинхронизируется при смене бота/конфига.
- **`src/components/studio/app-root.tsx`** — `b24Bot` memo (+intakeConfig) и `onIntakeSaved`
  (обновляет currentBot, чтобы конфиг пережил переход между разделами); прокинуто в B24View.

## Проверка

- `bunx tsc --noEmit` — чисто; `bun run lint` — 0 errors (38 предупреждений — существовавшие
  до задачи паттерны про «unnecessary dependency: toast»).
- Dev-сервер перезапущен (stale Prisma client после генерации — `db:push` добавил колонку
  intakeConfig и перегенерировал клиент). GET/PUT round-trip проверен curl:
  `GET /api/bots` отдаёт `intakeConfig`, `PUT` нормализует и отвечает эхом.
