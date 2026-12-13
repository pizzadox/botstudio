# Реестр улучшений BotStudio — волна 20 (2026-10-08)

Источник: глубокий аудит перформанса (бэкенд) и UX (фронтенд). Статусы: ⬜ план / 🔄 в работе / ✅ готово / ⏭ отложено.

## A. Бэкенд и данные (агент 20-BE)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-B01 | Починить корни ~50 tsc-ошибок: `webhook.ts` `let conversation: Conversation \| null`, `orders.ts` `let order: Order \| null`, `normalizeApiUrl(input?: string)` | ✅ |
| IMP-B02 | Индексы Prisma: Message(conversationId,createdAt); Conversation(botId,updatedAt)+(botId,status); Order(botId,createdAt)+(conversationId); Channel(botId); Bot(userId,updatedAt); убрать дублирующий MytkoArea(botId) | ✅ |
| IMP-B03 | db.ts: SQL-лог только в dev + включить WAL для SQLite | ✅ |
| IMP-B04 | GET сообщений (диалог / заявка / демо): параметр `?take=N`, фикс бага «отдаются самые старые» (desc+reverse) | ✅ |
| IMP-B05 | Списковые select: инбокс без `state`, заявки select+take, clientOrders take 20 | ✅ |
| IMP-B06 | Кэш горячего пути: assistantConfig (TTL 60с, инвалидация в ai PUT), JSON.parse(flow) по botId+updatedAt, ZAI-синглтон | ✅ |
| IMP-B07 | Nominatim: очередь 1 rps, in-flight дедуп промисов, LRU вместо полного clear() | ✅ |
| IMP-B08 | Promise.all в последовательных await (bots/[id], conversations/[id], operator, order-messages) | ✅ |
| IMP-B09 | scrypt → async (promisify) в auth.ts | ✅ |
| IMP-B10 | Очистка `__maxOperatorNotes` по TTL/размеру | ✅ |
| IMP-B11 | Периодическая чистка протухших сессий (instrumentation, раз в час) | ✅ |
| IMP-B12 | Кэш списка areaCodes per-bot TTL 5 мин (вместо 11k findMany на каждый sync) | ✅ |
| IMP-B13 | tsc: исключить download/ из tsconfig; убрать ignoreBuildErrors если src чист | ✅ |
| IMP-B14 | MyTKO sync-areas: защита от параллельного запуска (lock-флаг) | ✅ |
| IMP-B15 | bulk upsert КП одним INSERT..ON CONFLICT; префильтр кодов отчётов по городу | ⏭ (риск, отдельная волна) |

## B. Инбокс и чаты (агент 20-FE1)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-F01 | Умный автоскролл: только когда пользователь у дна переписки | ✅ |
| IMP-F02 | Optimistic отправка: пузырь «отправляется», при ошибке текст не теряется + «Повторить» | ✅ |
| IMP-F03 | Поллинг сообщений `take=50` + дедуп-слияние по id вместо полной перезагрузки 200 | ✅ |
| IMP-F04 | ↑/↓ навигация по списку диалогов (клавиатура) | ✅ |
| IMP-F05 | timeAgo с `title` = полная дата/время | ✅ |
| IMP-F06 | useDeferredValue для поиска | ✅ |
| IMP-F07 | Сохранение фильтра/поиска инбокса в localStorage | ✅ |
| IMP-F08 | Пауза поллинга на document.hidden + индикатор «обновлено N с назад» + баннер после 3 сбоев | ✅ |
| IMP-F09 | memo строк диалогов | ✅ |

## C. Заявки и карта (агент 20-FE2)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-F10 | Дифф маркеров карты (add/remove/setLngLat/класс selected) вместо пересоздания; selectedId вне зависимостей | ✅ |
| IMP-F11 | Чат заявки: take=50 + слияние, умный автоскролл, optimistic отправка | ✅ |
| IMP-F12 | memo OrderRow + useMemo filtered() | ✅ |
| IMP-F13 | Кнопки копирования: номер заявки, телефон, координаты, ID клиента | ✅ |
| IMP-F14 | Сохранение вкладки/фильтров/поиска заявок в localStorage | ✅ |
| IMP-F15 | Пауза поллинга на hidden + индикатор свежести | ✅ |
| IMP-F16 | Скелетон загрузки карточки заявки | ✅ |
| IMP-F17 | Нативный checkbox → shadcn Checkbox + aria-label | ✅ |
| IMP-F18 | Не сломать spiderfy (44px, Task 18) — регресс-проверка | ✅ |

## D. Конструктор (агент 20-FE3)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-F19 | Ctrl/Cmd+S — форс-сохранение сценария | ✅ |
| IMP-F20 | Esc закрывает инспектор/тест-чат | ✅ |
| IMP-F21 | beforeunload-guard при несохранённых правках | ✅ |
| IMP-F22 | memo(FlowCard) — канвас 65 узлов не перерисовывается на каждый символ | ✅ |
| IMP-F23 | setSaveState без дублей (guard уже-unsaved) — меньше ре-рендеров при drag | ✅ |
| IMP-F24 | MiniMap nodeColor — вынести константу | ✅ |
| IMP-F25 | Скелетон загрузки канваса вместо Loader2 | ✅ |
| IMP-F26 | rounded-xl консистентность палитры | ✅ (проверено: чипы-кнопки палитры — rounded-lg по конвенции, не трогал) |

## E. Оболочка, дашборд, каналы, ИИ (агент 20-FE4)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-F27 | AlertDialog подтверждения: удаление канала / бота / записи БЗ | ✅ |
| IMP-F28 | error.tsx — error boundary с «Попробовать снова» (без белого экрана) | ✅ |
| IMP-F29 | Тёмная тема: next-themes ThemeProvider + тумблер в shell (dark-классы уже написаны, но были недостижимы!) | ✅ |
| IMP-F30 | Ctrl/Cmd+K палитра команд (переход по разделам + переключение бота, cmdk уже установлен) | ✅ |
| IMP-F31 | Таблица отчётов MyTKO: slice(0,100) + «показать все» | ✅ |
| IMP-F32 | Пауза notifications-поллинга на hidden | ✅ |
| IMP-F33 | Единые h1: text-lg sm:text-2xl font-bold tracking-tight во всех view | ✅ |
| IMP-F34 | Фикс formatDetection в Viewport (layout.tsx) | ✅ |

## G. Память проекта
- docs/UI-CONVENTIONS.md — дизайн-система и правила кода для будущих агентов
- docs/IMPROVEMENTS.md — этот реестр (обновлять статусы)
- worklog.md — журнал работ по задачам

---

# Реестр улучшений BotStudio — волна 21 (2026-10-08)

Источник: второй аудит (2 Explore-агента: 24 FE- + 26 BE-находок). Все пункты выполнены 4 параллельными агентами (21-BE1, 21-BE2, 21-FE1, 21-FE2).

## A. Безопасность API (агент 21-BE1)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-BE21-01 | Маскирование секретов: GET/PUT bots/[id] — mytkoConfig вырезан (→ mytko:{enabled,hasToken}), каналы token → tokenMasked+hasToken+webhookUrl; санитайзеры во всех роутах каналов; PUT «пустой token = не менять» больше не затирает токен | ✅ |
| IMP-BE21-03 | НОВЫЙ POST /api/channels/[id]/test: max (maxGetMe) / telegram (getMe) / whatsapp (graph.me) / web; lastStatus пишется; кнопка «Проверить» наконец работает | ✅ |
| IMP-BE21-04 | Rate-limit login (5/15мин по ip+username) и register (5/15мин по ip) → 429 | ✅ |
| IMP-BE21-07 | register: P2002 → 409 «Логин занят» (был 500) | ✅ |
| IMP-BE21-11 | Cache-Control: no-store на поллинг-GET: notifications, conversations/[id], orders messages, demo | ✅ |
| IMP-BE21-10 | Demo webhook rate-limit: 20/мин per-IP + 10/мин per-conversation → 429 | ✅ |
| IMP-BE21-22 | Индекс Session(expiresAt) для часовой чистки | ✅ |
| IMP-BE21-19 | notifications: botNames через Map вместо find | ✅ |
| IMP-BE21-21 | Пагинация ?take (cap 500) в bots/[id]/conversations и orders | ✅ |
| IMP-BE21-12 | Лимиты длин: name 120 / description 500 / channel title 120 | ✅ |

## B. Надёжность и MyTKO (агент 21-BE2)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-BE21-02 | Таймаут ИИ-вызова 45с (Promise.race, unref, clearTimeout) → существующие fallback-тексты | ✅ |
| IMP-BE21-13 | persistFreshToken в finally — свежий токен MyTKO больше не теряется при неуспехе | ✅ |
| IMP-BE21-08 | MyTKO: отчёты — чанки параллельно (concurrency 3), таймаут 90→35с, префильтр кодов по городу (getAreasCached + resolveAreaCodes, фолбэк полный реестр); sync-areas — bulk INSERT..ON CONFLICT чанками 400 (проверено на копии БД: 850 строк, повторный апдейт, null'ы) | ✅ |
| IMP-BE21-09 | Шифрование пароля MyTKO AES-256-GCM (APP_SECRET в .env.local, enc:v1:, plaintext-совместимость, живой тест цепочки) | ✅ |
| IMP-BE21-05 | Demo-guard: conversationId принимается только от web-каналов (channel.type==='web' или source='web'); чужой ID → «как без ID», инъекции в MAX/Telegram-диалоги невозможны (живой тест) | ✅ |
| IMP-BE21-06 | simulate: валидация state (≤32КБ, history slice(-50), vars ≤4КБ) → 400; messages через createMany | ✅ |
| IMP-BE21-14 | webhook persistBotMessages: createMany одним запросом | ✅ |
| IMP-BE21-24 | close: (message.create + deliver) пары в Promise.all | ✅ |
| IMP-BE21-25 | orders.ts: unref у гео-таймеров | ✅ |
| IMP-BE21-23 | inbound-dedupe: sweep не чаще раза в минуту | ✅ |
| (фикс) | orders/[orderId]/mytko: serializeMytkoConfig вместо JSON.stringify (пароль не возвращается в БД plaintext'ом) | ✅ |

## C. Редактор флоу (агент 21-FE1)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-FE21-01 | Защита от затирания сценария: loadError-state + LoadErrorCard («Повторить»), loadedRef false при сбое, гварды saveNow/handleNodesChange/addNode, палитры скрыты | ✅ |
| IMP-FE21-03 | Undo удаления блока: снапшот nodes/edges (оба пути: кнопка и Delete-клавиша), тост с ToastAction «Отменить» 5с, восстановление + выбор узла | ✅ |
| IMP-FE21-04 | togglePublish: await saveNow() при unsaved/saving, сбой → публикация прервана | ✅ |
| IMP-FE21-13 | Инспектор: clamp(0,3)+inputMode для паузы; мягкая live-валидация JSON http-блока | ✅ |
| IMP-FE21-20 | maxLength 4000 + счётчики на textarea инспектора (amber >90%) | ✅ |
| IMP-FE21-07 | Тест-чат: поллинг пауза на document.hidden (паттерн волны 20) | ✅ |
| IMP-FE21-08 | Тест-чат: runIdRef-поколения — старые ответы не догоняют новую генерацию | ✅ |
| IMP-FE21-16 | Пузыри бота тест-чата → конвенция (border bg-card rounded-br-md) | ✅ |
| IMP-FE21-21 | Палитра: min-h-11 (44px тач) на чипах | ✅ |

## D. Оболочка, каналы, формы (агент 21-FE2)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-FE21-02 | Мобильное «Ещё»-меню (MoreVertical): тема (RadioGroup light/dark), «Палитра команд» (prop onOpenPalette), «Выйти»; logout убран из мобильного хедера | ✅ |
| IMP-FE21-06 | Persist view+botId в localStorage (bstudio.view/bstudio.botId), восстановление одним GET /api/bots, очистка при logout | ✅ |
| IMP-FE21-05 | Палитра: перезапрос ботов при каждом открытии | ✅ |
| IMP-FE21-24 | Notifications: 3 сбоя подряд → разовый тост «Нет связи», сброс при успехе | ✅ |
| IMP-FE21-10 | form+Enter+autofocus: создание/переименование бота, канал, запись БЗ; busy-кнопки | ✅ |
| IMP-FE21-11 | Login: autofocus, клиентская валидация пароля (minLength/pattern), сброс ошибки при смене вкладки, eye-toggle с aria-pressed | ✅ |
| IMP-FE21-09 | «Проверить» канала: testBusyId → Loader2+disabled на проверяемой карточке | ✅ |
| IMP-FE21-14 | Webhook URL с сервера (ch.webhookUrl) + tokenMasked вместо token | ✅ |
| IMP-FE21-12 | MytkoCard: inline-Alert при сбое загрузки с «Повторить», hasPassword только после успешного save, скелетон вместо null | ✅ |
| IMP-FE21-23 | DemoChat через api() + системное сообщение при сбое, aria-label input | ✅ |
| IMP-FE21-17 | Таблица отчётов MyTKO в overflow-x-auto | ✅ |
| IMP-FE21-15 | Empty-states унифицированы h-12 w-12 rounded-xl | ✅ |
| IMP-FE21-18 | Eye-toggle: tabIndex убран, focus-visible ring | ✅ |
| IMP-FE21-19 | Dashboard: role="button" убран, явная кнопка на имени бота | ✅ |
| IMP-FE21-20 | Счётчики prompt (4000) и БЗ (20000) в ai-assistant | ✅ |
| IMP-FE21-22 | createBot: один запрос (POST отдаёт {id,name}), сразу onOpenBot | ✅ |

## Итог волны 21
- 45 улучшений выполнено (BE1: 10, BE2: 11, FE1: 9, FE2: 16 — с учётом фикса сериализации).
- Критичные: защита от затирания сценария (data loss), рабочий «Проверить» канал, маскирование всех секретов в API, шифрование пароля MyTKO, защита демо-виджета от инъекций в чужие диалоги.
- tsc: 0; lint: 0; browser-верификация: см. worklog Task 21.

---

# Реестр улучшений BotStudio — волна 22 (2026-10-08)

Источник: третий аудит (2 Explore-агента: 25 FE- + 20 BE-находок). Реализовано 4 агентами (22-BE1, 22-BE2, 22-FE1, 22-FE2) + интегратор (метрики).

## A. Движок и мессенджеры (агент 22-BE1)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-BE22-01 | Crash-safety: try/catch вокруг runEngine (fallback клиенту, состояние сохраняется), нормализация битого flow в кэше, per-update try/catch в MAX-poller (батч не теряется) | ✅ |
| IMP-BE22-02 | src/lib/flow-validate.ts normalizeFlow: whitelist типов, text ≤4000, buttons ≤20, ≤500 узлов, ≤1МБ; подключён в PUT bots/[id] (400 на мусор) | ✅ |
| IMP-BE22-03 | Чанкование сообщений: MAX ≤3900 (кнопки в последний чанк), Telegram ≤4000, sendReplies без обрыва | ✅ |
| IMP-BE22-04 | Telegram: callback_query → текст кнопки движку, дедуп update_id, inline_keyboard, callback_data ≤64 байт (длинные — текстовой подсказкой) | ✅ |
| IMP-BE22-05 | Экспоненциальный backoff long-polling (5с·2^n, cap 2мин; 401 — 5мин) | ✅ |
| IMP-BE22-10 | Ретрай доставки ×1 (сеть/5xx) | ✅ |
| IMP-BE22-13 | PII-логи убраны (длина + chatId) | ✅ |
| IMP-BE22-14 | Бюджет runEngine 25с → вежливый fallback; warn при MAX_STEPS | ✅ |
| IMP-BE22-15/16 | getMe-ретрай раз в 30 циклов; claim ПОСЛЕ обработки (unique externalKey страхует) | ✅ |
| IMP-BE22-19 | Нормализация полей заявки из сценария (slice/phone) | ✅ |
| IMP-BE22-11 | http-узел: encodeURIComponent, JSON-escape, запрет приватных хостов (SSRF) | ✅ |

## B. API-возможности (агент 22-BE2)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-BE22-06 | POST /api/auth/password: смена пароля (verify, ≥6, другие сессии инвалидируются, rate-limit) | ✅ |
| IMP-BE22-07 | GET /api/bots/[id]/orders/export: CSV с BOM, фильтры status/from/to | ✅ |
| IMP-BE22-08 | GET /api/health {ok, uptime, db, metrics} + src/lib/metrics.ts (6 счётчиков на globalThis) | ✅ |
| IMP-BE22-09 | Матрица переходов статусов (финальные без force → 400), completedAt не затирается; POST orders/bulk | ✅ |
| IMP-BE22-12 | Conversation.pinnedAt + POST .../pin; закреплённые сверху; джоба чистки пустых web-диалогов 7д (instrumentation) | ✅ |
| IMP-BE22-17 | Demo GET rate-limit 60/мин | ✅ |
| IMP-BE22-20 | clientIp: XFF только при TRUST_PROXY=1 | ✅ |
| IMP-BE22-21 | bots GET: ordersCount + channelStatuses (типы готовы) | ✅ |
| (метрики) | Интегратор: inc() подключены в webhook (inbound/inboundErrors), flow-engine (aiTimeouts), deliver (deliveries/deliveryFailures), auth (rateLimited) | ✅ |

## C. Заявки и инбокс (агент 22-FE1)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-FE22-01 | Быстрые чипы статуса «Взять в работу»/«Выполнить» (+disabled при saving) | ✅ |
| IMP-FE22-02 | Мини-таймлайн статусов (Создана→Обновлена→Выполнена) | ✅ |
| IMP-FE22-03 | Фильтры дат «Сегодня/7 дней/Всё» (persist) | ✅ |
| IMP-FE22-04 | «Скопировать заявку» целиком | ✅ |
| IMP-FE22-05 | «Открыть диалог» из карточки (CustomEvent → инбокс) | ✅ |
| IMP-FE22-06 | Скелетон чата заявки вместо ложного пустого состояния | ✅ |
| IMP-FE22-07 | AlertDialog удаления заявки | ✅ |
| IMP-FE22-08/09 | memo lng; h1 конвенция | ✅ |
| IMP-FE22-10 | Поля disabled при saving; открытие созданной заявки; «Экспорт CSV» | ✅ |
| IMP-FE22-24 | Черновики per-диалог (persist) + Textarea Enter/Shift+Enter | ✅ |
| IMP-FE22-25 | Меню «…» строки: закрепить, копировать контакт/переписку, закрыть обращение (любой открытый) | ✅ |

## D. Виджет, профиль, глобал (агент 22-FE2)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-FE22-17 | Публичный виджет /w/[secret] (standalone HTML, launcher, safe-area, мобайл dvh) + «Код для сайта» (iframe-сниппет) | ✅ |
| IMP-FE22-14/15/16/18 | «Бот печатает…», 429 → cooldown 60с, скелетон+приветствие, статус шапки по 409, тач-чипы, aria-live, поллинг-пауза | ✅ |
| IMP-FE22-23 | Профиль: кнопка имени + «Ещё»-меню, Dialog смены пароля (API BE2) | ✅ |
| IMP-FE22-19 | Skip-link + focus-visible-сетка в globals.css | ✅ |
| IMP-FE22-20 | overflow-wrap:anywhere в пузырях + prefers-reduced-motion | ✅ |
| IMP-FE22-21 | Обзор-панель дашборда: кликабельные «Новых заявок»/«Требуют внимания», бейдж каналов, ordersCount | ✅ |
| IMP-FE22-11/12/13 | flow-node: индикация «Не настроен», подписи да/нет, «+N» кнопок, без дублей заголовка | ✅ |

## Итог волны 22
- 47 улучшений (BE1: 12, BE2: 10+метрики, FE1: 12, FE2: 11).
- tsc 0; lint 0; /api/health, /w/[secret], demo-вебхук, движок — проверены живьём; browser-верификация — worklog Task 22.

# Волна 23 — жалобы, реестр КП, кластеры карты, гео-фикс, скиллы+chat.md

Запросы пользователя: скиллы из awesome-openclaw-skills + постоянный chat.md; вкладка для жалоб; фикс «после открытия точки все точки увеличиваются»; кластеризация близких точек с раскрытием по клику; исправить неверную точку геолокации; справочник реестра КП; как использовать /w/[secret]. Плюс обязательный параллельный Reviewer-агент.

## A. Жалобы/обращения (агент 23-BE + 23-FE-TABS)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-23-BE-01 | Модель Complaint (type/status/description/happenedAt/contact/source, unique(botId,number), индексы) | ✅ |
| IMP-23-BE-02 | API: GET/POST /api/bots/[id]/complaints (курсор, фильтры, counts) + PATCH/DELETE [complaintId] | ✅ |
| IMP-23-BE-03 | notifications: + complaints (новые обращения) → бейдж вкладки | ✅ |
| IMP-23-BE-04 | Движок: data.createComplaint (typeVar по ключевым словам, {{complaint.number}}, ошибки не роняют сценарий) + flow-validate | ✅ |
| IMP-23-BE-05 | Сценарий «Экосити»: n_cmp_menu saveSelection cmp_type + n_cmp_done createComplaint → жалобы регистрируются автоматически | ✅ |
| IMP-23-TAB-01..02 | ViewKey 'complaints'|'areas', лейблы/бейджи, NAV + «Ещё»-меню (секция «Разделы»), палитра, persist | ✅ |
| IMP-23-TAB-03 | Вкладка «Обращения»: чипы статусов со счётчиками, тип-фильтр, карточки (line-clamp, source/тип/статус), ручное добавление, оптимистичный PATCH, «Открыть диалог», poll 8с, скелетоны/ошибка/пусто | ✅ |

## B. Карта (агент 23-FE-MAP)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-23-MAP-01 | Фикс zoom-храповика: клик по списку — панорама без зума; «Показать на карте» — подъём только с <12 до 13; сброс stale focus | ✅ |
| IMP-23-MAP-02 | Кластеризация supercluster: пилюли с числом (a11y), клик → expansion-zoom до раздельных точек, дифф по cluster_id | ✅ |
| IMP-23-MAP-03 | Первый fitBounds по видимым точкам (один раз, maxZoom 13, сброс при смене бота) | ✅ |
| IMP-23-MAP-04 | Spiderfy на 'moveend' (без дрожания), легенда «N — кластер» | ✅ |

## C. Гео и реестр КП (агент 23-BE + 23-FE-TABS)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-23-BE-06 | Гео: geocodeOrderAddress (город+адрес, без дублей), force-обход кэша для перепроверки, viewbox Новгородской обл. (1-й проход) | ✅ |
| IMP-23-BE-07 | reverseGeocode: чистка префиксов «(городской|муниципальный) округ» из любого источника | ✅ |
| IMP-23-BE-08 | Заявка №7: адрес очищен, точка подтверждена Nominatim (дом на Студенческой — верная) | ✅ |
| IMP-23-BE-10 | GET /api/bots/[id]/mytko/areas: пагинация, поиск q, город-фильтр, total/pages/areasSyncedAt (10 952 КП) | ✅ |
| IMP-23-TAB-04 | Вкладка «Реестр КП»: статистика, поиск (debounce), город, пагинация, OSM-ссылки, CTA синка с busy-прогрессом | ✅ |
| IMP-23-TAB-05/06 | «Код для сайта»: 4 шага инструкции; docs/WIDGET.md (secret, лимиты, FAQ) | ✅ |

## D. Скиллы и процесс (интегратор)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-23-INT-01 | chat.md — постоянный протокол: читать перед КАЖДЫМ запросом (скиллы→когда применять, конвейер ОРКЕСТРАТОРА, чек-лист) | ✅ |
| IMP-23-INT-02 | Установлены скиллы: code-review, agent-team-orchestration, superpowers-systematic-debugging, react-best-practices (+86 в библиотеке) | ✅ |
| IMP-23-REV-1..6 | Фиксы ревьюера: P2002-ретрай POST, no-op геокода без адреса, fallback complaint.number, maxLength 2000, lucide-иконки, прогресс пагинации реестра | ✅ |
| IMP-23-INT-03 | Чистка тест-артефактов агентов (v23map, заявки-№9, «Тест 22-FE2»), восстановление пароля pizzadox | ✅ |

## Итог волны 23
- 28 улучшений (BE: 10, FE-MAP: 5, FE-TABS: 7, интегратор+reviewer: 6).
- tsc 0; lint 0; dev.log чист; browser-верификация: обе вкладки, CRUD жалоб, поиск/пагинация реестра, кластеры карты, фикс зума, /w/[secret] 200, мобайл 390px, тёмная тема.

---

# Реестр улучшений BotStudio — волна 24 (2026-10-08)

Тема: **КП ↔ карта ↔ заявки/жалобы, экипажи, клиент, дата вместо «завтра»**. Оркестрация по chat.md: аудит (2 Explore) → инфраструктура интегратора → 3 исполнителя параллельно (24-BE, 24-FE1, 24-FE2) → Reviewer параллельно (24-REV) → фиксы → верификация.

## A. Бэкенд (агент 24-BE)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-24-BE-01 | wish-date.ts: парсер «сегодня/завтра/послезавтра/через N дней/дни недели/dd.mm/дд месяц» → дата (TZ Europe/Moscow) + human-строка с днём недели и сохранением «до 12:00» | ✅ |
| IMP-24-BE-02 | Движок: разбор даты ДО интерполяции ответа — {{date}} клиенту показывает «09.10.2026, пятница, до 12:00», wishDate + pickupAt пишутся в заявку | ✅ |
| IMP-24-BE-03 | Движок: clientName fallback = контакт диалога (сценарий без имени больше не теряет клиента) | ✅ |
| IMP-24-BE-04 | Движок: жалоба получает гео — addressVar → последняя заявка диалога → геокодинг; ошибки Nominatim не блокируют создание | ✅ |
| IMP-24-BE-05 | flow-types: createComplaint.addressVar/cityVar | ✅ |
| IMP-24-BE-06 | area-match.ts: haversineM + matchAreasFor (координаты ≤250 м + пересечение адресных токенов, score, byCoord/byAddress) | ✅ |
| IMP-24-BE-07..16 | crews API (GET/POST/PATCH/DELETE, владелец-скоуп, ordersCount); areas ?bbox= (карта КП, cap 1000) и ?near=&radius= (расстояния); PATCH заявки: crewId/areaLkCode (валидация принадлежности, снапшот areaAddress, pickupAt из wishDate); GET заявки/списка: crew/areaLkCode/areaAddress/pickupAt; area-match роуты для заявки и жалобы; PATCH жалобы: address (+геокод)/areaLkCode; POST жалобы: address | ✅ |

## B. Фронт «Заявки» (агент 24-FE1)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-24-FE1-01 | Карточка клиента редактируемая: имя/телефон (onBlur → PATCH, null-очистка) | ✅ |
| IMP-24-FE1-02 | Экипаж: Select в карточке + CrewsManagerDialog (создание, инлайн-редактирование, Switch активности, удаление с подтверждением, ordersCount); бейджи экипажа и КП в списке заявок | ✅ |
| IMP-24-FE1-03 | Чип «Забор: пт, 09.10.2026» из pickupAt (дата вместо слов) | ✅ |
| IMP-24-FE1-04 | Саджест «Совместить с КП»: до 3 кандидатов с дистанцией/основанием, «Совместить»/«Не сейчас», привязанный бейдж + «Отвязать» | ✅ |
| IMP-24-FE1-05 | Слой КП на карте: тумблер «Показать КП» (по умолч. выкл), bbox-подгрузка с debounce 600мс, свои DOM-маркеры-ромбы (diff по lkCode, не мешают кластерам волны 23), счётчик, легенда, KpDialog (адрес, координаты, OSM, «Совместить с заявкой №N») | ✅ |

## C. Фронт «Обращения» (агент 24-FE2)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-24-FE2-01 | Мета-строка: адрес (MapPin) + координаты + бейдж «КП {код}» | ✅ |
| IMP-24-FE2-02 | Секция «Совместить с КП»: candidates с дистанцией/основанием, привязка/отвязка, «КП рядом…» с ретраем и aria-live | ✅ |
| IMP-24-FE2-03 | Inline-редактор адреса (Enter, сохранение → геокодинг на бэке) | ✅ |
| IMP-24-FE2-04 | Общий patchComplaint с оптимистикой и откатом; POST вручную — поле адреса | ✅ |

## D. Сценарий «Экосити» и ревью (интегратор)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-24-INT-01 | Сценарий: вопрос «Как вас зовут?» в ветках waste/kgm (nameVar), вопрос адреса площадки в ветке жалоб (addressVar) — 71→74 узла | ✅ |
| IMP-24-REV-1 | PATCH заявки возвращает conversation/crew/messagesCount (как GET) — карточка не теряет блоки после сохранения | ✅ |
| IMP-24-REV-2 | Null-семантика очистки clientName/phone/city (заявки) и phone/notes (экипажи) | ✅ |
| IMP-24-REV-3/6 | Cap radius 2000 в area-match; writeback даты только при ровно одном плейсхолдере шаблона | ✅ |
| IMP-24-REV-5/7 | Abort KP-слоя при unmount/смене бота; AbortController в «КП рядом…» жалоб | ✅ |
| ⏭ Бэклог 25 | REV-4 (кэш токенов area-match), REV-8 (ручные координаты жалобы) | ⏭ |

## Итог волны 24
- 24 улучшения (BE: 16, FE1: 5, FE2: 4, сценарий+ревью-фиксы: сверх).
- tsc 0; lint 0; dev.log 0 ошибок; browser-верификация (pizzadox-сессия): слой КП 10 757 точек + KpDialog, привязка заявки №7 к КП 53901362, чип «Забор: пт, 09.10.2026», экипаж создан и назначен, жалоба с адресом совмещена с КП, мобайл 390px + тёмная тема.

---

# Волна 25 (2026-10-09): дожим качества волны 24 + инбокс-жалобы + виджет-кнопки + производительность КП

Контекст: после восстановления БД из снапшота (платформенный сброс) — аудит 3×Explore-агентами; закрыты долги REV-4/REV-8 из волны 24 и найдены новые major-баги. 4 параллельных агента (BE1/BE2/FE1/FE2) + параллельный Reviewer. tsc 0; lint 0.

## A. Бэкенд «заявки/экипажи/даты» (агент 25-BE1)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-25-01 | sync-роут MyTKO возвращает полный DTO (crew/conversation/messagesCount) — карточка не «худеет» после синка | ✅ |
| IMP-25-02 | wish-date: явный год после месяца («3 октября 2026» = 03.10.2026, а не 2027!); + «через N дней/неделю/2 недели/месяц/сутки»; «29 февраля 2028» | ✅ |
| IMP-25-03 | CSV-экспорт: +5 колонок (дата забора, экипаж+тел, КП код/адрес); гвард CSV-инъекций (= + - @ Tab); все даты в Europe/Moscow | ✅ |
| IMP-25-04 | GET /orders → total (для честного баннера «показаны N из M») | ✅ |
| IMP-25-05 | bulk-роут принял crewId (null = снять) с валидацией принадлежности | ✅ |
| IMP-25-06 | PATCH заявки принял pickupAt (ISO / YYYY-MM-DD → полдень MSK); валидация 2027-02-29 → 400 | ✅ |
| IMP-25-07 | normalizePhone экспортирована и в PATCH заявки, и в POST/PATCH экипажей; city-лимит 120 везде | ✅ |
| IMP-25-08 | GET /crews → activeOrders (не финальные статусы) рядом с ordersCount | ✅ |

## B. Бэкенд «жалобы/движок/webhook/КП» (агент 25-BE2)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-25-09 (REV-8) | PATCH жалобы: geocode:true (перегеокод), ручные lat/lng (±90/±180), автоперегеокод при смене адреса с существующей точкой | ✅ |
| IMP-25-10 (REV-4) | Кэш токенизации КП (WeakMap-индекс lower+tokens) — area-match больше не токенизирует 11k адресов на каждый запрос | ✅ |
| IMP-25-11 | Виджет видит кнопки: persist пишет РЕАЛЬНЫЙ nodeId узла ('__bot' — только для сервисных сообщений); demo GET находит узел и отдаёт buttons | ✅ |
| IMP-25-12 | Close-race: finish() не переоткрывает диалог, закрытый во время работы движка | ✅ |
| IMP-25-13 | Движок: contact из nameVar (вместо «Гость сайта»), error-флаги order_error/complaint_error для условий сценария, parseComplaintWhen через parseWishDate (русские даты в happenedAt) | ✅ |
| IMP-25-14 | Эскалация: PATCH жалобы {orderId} с валидацией «заявка этого бота» | ✅ |
| IMP-25-15 | notifications → newComplaints (топ-5, форма как newOrders) | ✅ |
| IMP-25-16 | GET /complaints?conversationId= (панель «жалобы клиента» инбокса) | ✅ |
| IMP-25-17 | areas bbox: cap 2500 + ?sort=dist (дистанция до центра рамки); count из кэша | ✅ |

## C. Фронт «Заявки» (агент 25-FE1)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-25-18 | КП-слой: supercluster-кластеры КП (ромбы с числом, клик → expansion-zoom), DOM только для одиночных; zoom-gate 11: ниже — «Приблизьте карту», чип «КП: N» честный (+sort=dist → «ближайшие к центру кадра») | ✅ |
| IMP-25-19 | KpDialog: «Перелететь к КП», «Совмещена с этой заявкой» + «Отвязать», confirm при перезаписи; подсветка привязанной КП зелёным кольцом; чип ошибки загрузки с «Повторить»; kpEnabled persist | ✅ |
| IMP-25-20 | Массовые операции: чекбоксы строк, bulk-бар (статус/экипаж/применить), AlertDialog на финальные статусы, тост с итогом | ✅ |
| IMP-25-21 | Фильтр «Экипаж» + поиск по имени экипажа/КП; total-баннер при total > 500 | ✅ |
| IMP-25-22 | date-input «Когда забрать» (пишет pickupAt), превью «Дата не распознана» под wishDate; тосты с причиной ошибки; formatDateRu в MSK | ✅ |

## D. Фронт «Жалобы/инбокс/инспектор» (агент 25-FE2)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-25-23 | Merge-пагинация жалоб: поллинг больше не схлопывает догруженные страницы (+ hard-load каждый 10-й тик — чистка фильтров) | ✅ |
| IMP-25-24 | Тихие фейлы patchComplaint → тосты с причиной | ✅ |
| IMP-25-25 | «Перегеокодировать» (PATCH geocode:true) + координаты с копированием + хинт «точка пересчитана» | ✅ |
| IMP-25-26 | «Создать заявку из жалобы»: POST с префиллом → PATCH orderId → чип «Заявка №N» (+ событие bstudio:open-orders) | ✅ |
| IMP-25-27 | Инбокс: «Создать жалобу» в меню строки; панель «Жалобы клиента»; controlled «Исполнитель» | ✅ |
| IMP-25-28 | Инспектор: редактор createComplaint (тип/typeVar/descriptionVar/whenVar/addressVar/cityVar) + nameVar/cityVar у createOrder; flow-validate валидирует новые поля | ✅ |
| IMP-25-29 | Тост «Новая жалоба №N» из notifications (кликабельный → вкладка жалоб) | ✅ |

## E. Инфра и ревью (интегратор + 25-REV)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-25-INT-01 | dev.sh health-check: ожидание ЛЮБОГО HTTP-ответа (первый 500 холодной компиляции больше не убивает сервер) | ✅ |
| IMP-25-INT-02 | Схема: Complaint.orderId (эскалация); ComplaintDto.orderId, CrewDto.activeOrders; Экосити доведён до 74/128 в живой БД | ✅ |
| IMP-25-REV-1 | Тост bulk читает crewUpdated («Экипаж назначен заявок: N» для crew-only пачки) | ✅ |
| IMP-25-REV-2 | Hard-load жалоб каждый 10-й тик поллинга | ✅ |
| IMP-25-REV-3 | «29 февраля»/«29.02» без года → ближайший високосный (fallback year+1) | ✅ |
| IMP-25-REV-4 | Меню после «Закрыть обращение» — с реальным nodeId (чипы в виджете) + фильтр '__bot' в lastMenuButtons | ✅ |
| IMP-25-REV-5а | Атомарный гвард переоткрытия (updateMany where status='open'; закрытые до сообщения штатно переоткрываются) | ✅ |
| IMP-25-REV-6 | normalizePhone('+')/('+abc') → null | ✅ |
| IMP-25-REV-7 | Сброс bulk-выделения при смене поиска/фильтров | ✅ |
| IMP-25-REV-8 | CSV-экспорт уважает type/crew-фильтры (?type=, ?crew=none, ?crewId=) | ✅ |
| ⏭ Бэклог 26 | REV-5б (аддитивный closed-флаг, не доставлять реплики после закрытия), ручные lat/lng заявок с валидацией диапазонов, экспорт с курсором, «Показать на карте» из реестра КП, виртуализация реестра, автоназначение экипажа по городу | ⏭ |

## Итог волны 25
- 33 IMP (BE: 17, FE: 12, инфра+ревью: 8 — без дублей) + восстановление БД из снапшота и доведение сценария Экосити до 74/128.
- Reviewer: 0 critical / 0 major / 8 minor — все 8 закрыты в этой же волне.
- Браузерная верификация: КП-слой (zoom-gate → кластеры «КП: 13» → KpDialog «Перелететь»), bulk «Экипаж назначен заявок: 2», фильтр экипажа, date-input → pickupAt 09:00Z в БД, превью «Дата не распознана», перегеокод жалобы («Точка обновлена: 58.53674, 31.29573»), эскалация «Заявка №9 создана из жалобы» (+ orderId в БД), «Жалоба №2 создана» из инбокса, панель «Жалобы клиента», виджет: buttons снова приходят, инспектор createComplaint со всеми полями, мобайл 390px dark — noHScroll:true.

---

# Волна 26 (2026-10-09) — закрытие бэклога: REV-5б, гео-гигиена, автоназначение экипажей, фокус КП из реестра

Контекст: бэклог волны 25 (REV-5б, lat/lng заявок, «экспорт с курсором», «Показать на карте» из реестра КП, виртуализация реестра, автоназначение по городу). Конвейер chat.md: аудит 2×Explore (точные точки вставки) → 3 параллельных батча (BE/FE1/FE2) + параллельный Reviewer → 5 находок minor закрыты интегратором → браузерная верификация. Установлены 7 новых скиллов clawhub (self-improving, ontology, evolver, elite-longterm-memory, proactive-agent-lite v2, agent-team-orchestration v2, productivity) и добавлены в chat.md.

## A. Бэкенд (26-BE)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-26-01 | REV-5б: Conversation.closedAt — close-роут ставит, persistBotMessages ДО createMany отбрасывает реплики бота при «закрыли в полёте», reopen (новое сообщение посетителя) сбрасывает в null; сообщения оператора не тронуты | ✅ |
| IMP-26-02 | lat/lng заявок: валидация ±90/±180 в POST и PATCH (текст/статус бит-в-бит с жалобами); null = снять точку; lat=999/lng=500 → 400 | ✅ |
| IMP-26-03 | Экспорт: батчи по 500 с курсором id (tiebreaker createdAt desc+id desc), кап 5000, rateLimit csv:5/мин → 429, X-Truncated только при реальном усечении (peek) | ✅ |
| IMP-26-04 | Crew.city: приём в POST/PATCH (trim ≤120, null очистка), CrewDto.city в обоих toDto | ✅ |
| IMP-26-05 | POST /crews/auto-assign {dryRun default TRUE, onlyUnassigned default true} → план/unmatched; матч ТОЧНЫЙ по normalizeCityName (ё→е, lower, срез «городской|муниципальный округ»); $transaction updateMany; кап 2000 (peek+X-Truncated); assigned = реальные count | ✅ |
| IMP-26-09 | normalizeCityName + stripCityPrefix в orders.ts (переиспользован в reverseGeocode — поведение идентично) | ✅ |

## B. Фронт (26-FE1 + 26-FE2)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-26-06 | «Показать на карте» из реестра КП: bstudio:kp-focus {area: AreaItem} → app-root (state kpFocus, setView orders) → OrdersView (tab=map + KpDialog сразу + тик) → OrdersMap (форс kpEnabled + easeTo zoom 16, tickRef горит только после ready; без координат — только диалог) | ✅ |
| IMP-26-07 | CrewsManagerDialog: Select «Город» у экипажа (SERVICE_CITIES, PATCH {city}); кнопка «Автоназначить по городам» → dryRun → AlertDialog-план (Экипаж→Город→N + amber-блок unmatched + «назначенные не изменяются») → Применить → тост «Назначено: N · Не сопоставлено: M» + onApplied (loadCrews+load); пустой план → тост без диалога | ✅ |
| IMP-26-08 | Реестр КП: KpFocusButton (MapPin, teal+dark, тач 44px, disabled+aria-disabled без координат «Нет координат — покажите по ссылке OSM») у строки таблицы и мобильной карточки | ✅ |
| IMP-26-09b | Merge-пагинация реестра: «Показать ещё» take=100, дедуп по lkCode, честный футер «Загружено N из total», кап отрисовки 500 + role=note «показаны первые 500 — уточните поиск»; виртуализация признана избыточной (серверная пагинация 50 строк/стр.) | ✅ |
| IMP-26-10 | AbortController-гигиена load() реестра (abort перед fetch, finally только у актуальной загрузки, AbortError тихий, cleanup unmount) + ref-гвард double-click «Показать ещё» | ✅ |

## C. Ревью (26-REV, параллельно) + фиксы интегратора
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-26-REV-1 | X-Truncated auto-assign: peek take CAP+1 (ровно 2000 кандидатов — не усечение) | ✅ |
| IMP-26-REV-2 | План/unmatched показывают СЫРОЙ город (первый встретившийся), матч — по нормализованному; комментарий CrewAutoAssignPlanItem обновлён | ✅ |
| IMP-26-REV-3 | Футер реестра «Загружено N из M» вместо «Показано» (согласован с капом отрисовки) | ✅ |
| IMP-26-REV-4 | Сброс kpFocusTick/kpFocusTarget при уходе с вкладки карты — возврат на карту больше не перелетает к последней КП | ✅ |
| IMP-26-REV-6 | Фокус КП гасит autoFit (autoFitDoneRef=true) — easeTo зума 16 больше не перебивается fitBounds по всей области на свежем ремоунте | ✅ |
| — | MINOR-5 (info): residual TOCTOU ~1 DB-раундтрип между проверкой и createMany — вне рамок, окно миллисекундное (было ~25 c) | 📝 |

## Итог волны 26
- 15 IMP (BE: 6, FE: 4, ревью/фиксы: 5) + 7 скиллов clawhub в chat.md.
- Reviewer: 0 critical / 0 major / 5 minor — MINOR-1..4 закрыты, MINOR-5 задокументирован. Попутно закрыт «экспорт с курсором» честной батчевой пагинацией (курсор как API-фича признан избыточным: SQLite, 9 заявок, кап 5000).
- Браузерная верификация: автоназначение (план «Тест В25 → городской округ Великий Новгород → 1» → Применить → crewId в БД; пустой план → без диалога), фокус КП (реестр → карта заявок, KpDialog открыт, слой форс-включён «КП: 15», камера на Дубецкой ул. зум 16), MINOR-4 (возврат на карту без повторного перелёта), «Показать ещё» 100→200, экспорт ?type=waste (6 строк) и диапазон дат (9 строк), lat/lng 999/500 → 400 (POST и PATCH), валидная точка сохранена (manual), rate-limit 5/мин → 429, closedAt: close → установлен, inbound → reopen + closedAt=null + меню доставлено, мобайл 390px dark: noHScroll:true, легенда/чипы с dark-парами.
- ⏭ Бэклог 27: TOCTOU-транзакция persist (MINOR-5), X-Truncated в UI экспорта (заголовок не показывается пользователю), сортировка кликами по заголовкам реестра, экспорт CSV реестра КП, автоназначение при создании заявки сценарием (opt-in поле в инспекторе createOrder), reverse-prompting практики (proactive-agent-lite v2) в планировании волн.

---

# Волна 27 (2026-10-09) — бэклог 26→27: TOCTOU-транзакция, сортировка/экспорт реестра КП, автоназначение сценарием

Контекст: бэклог волны 26 (MINOR-5 persist-TOCTOU, X-Truncated в UI, сортировка реестра, CSV-экспорт КП, автоназначение при создании заявки сценарием). Конвейер chat.md: аудит 2×Explore (27-A1 движок/сценарии, 27-A2 реестр/UI) → инфра (csvCell → src/lib/csv.ts) → 4 параллельных батча (BE1/BE2/FE1/FE2) + параллельный Reviewer → 3 minor закрыты интегратором → браузерная верификация.

## A. Бэкенд
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-27-01 | persistBotMessages: перечитка fresh-статуса + createMany в интерактивной db.$transaction (maxWait 2000/timeout 5000, tx.* внутри, closedInFlight → сброс после коммита); P2034 fail-closed (целевое, задокументировано); REV-5б-семантика и 15 call sites целы — окно MINOR-5 закрыто | ✅ |
| IMP-27-03 | GET mytko/areas: серверная сортировка ?sort={address,lkCode}&dir={asc,desc} (белые списки, невалид → дефолт, парс ПОСЛЕ near/bbox — sort=dist не конфликтует); null-address последними в обеих dir, тайбрейк byLk всегда asc (детерминизм «Показать ещё»); эхо sort/dir в мете list-ответа | ✅ |
| IMP-27-04 | НОВЫЙ GET mytko/areas/export: CSV реестра КП из кэша (один массив ~11k), q/city-фильтры как list, rateLimit areas-csv:5/мин (отдельный бакет), кап 12000 (ровно — не усечение) + X-Truncated: 1, csvCell из lib/csv, BOM+\r\n, filename kp-registry-YYYYMMDD.csv | ✅ |

## B. Движок и сценарии
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-27-05 | Автоназначение экипажа при создании заявки сценарием (opt-in): flow-types autoAssignCrew?: boolean, flow-validate (не-boolean → fail, undefined валиден), flow-engine проброс === true; orders.ts: findActiveCrewByCity (active, city not null, name asc, точный матч по normalizeCityName — 1:1 с auto-assign роутом) + подбор ДО INSERT (crewId сразу в create — окна «заявка без экипажа» нет); тихий фейл (нет экипажа → заявка без экипажа + console.warn); инспектор: Switch «Экипаж автоматически» (проверено E2E: заявка №10 → экипаж «Тест В25» назначен автоматически) | ✅ |

## C. Фронт
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-27-02 | exportCsv заявок: X-Truncated → тост «Выгружены последние 5000 заявок — сужьте фильтры» (destructive), 429 → «Слишком много выгрузок — подождите минуту»; ФИКС stale-closure: typeFilter/crewFilter в deps useCallback (экспорт после смены фильтра больше не отдаёт старый набор) | ✅ |
| IMP-27-03-UI | Реестр КП: кликабельные заголовки «Код КП»/«Адрес» (SortableTh: aria-sort ascending/descending, иконки ArrowUpDown/ArrowUp/ArrowDown, тач ≥44px, MIN-1 aria-label описывает действие toggle), смена сортировки → setPage(1) replace, «Показать ещё» продолжает сортировку; эхо-синк с fallback | ✅ |
| IMP-27-04-UI | Кнопка «CSV» в шапке реестра (Download/Loader2, тач ≥44px, disabled exporting||syncing, MIN-2 симметрия на «Обновить реестр»), raw fetch с q/city-фильтрами, тосты успех/429/X-Truncated «Выгружены первые 12000 площадок» | ✅ |
| Инфра | csvCell вынесен в src/lib/csv.ts (байт-в-байт прежний гвард IMP-25-03), orders/export импортирует — контракт BOM/X-Truncated/429/Content-Disposition не изменился | ✅ |

## D. Ревью (27-REV, параллельно) + фиксы интегратора
| ID | Улучшение | Статус |
|----|-----------|--------|
| — | 0 critical / 0 major / 3 minor (.wave27/REV.report.md); zones/tsc/lint/dev.log зелёные | ✅ |
| MIN-1 | aria-label активной колонки описывает ДЕЙСТВИЕ после клика (toggle dir), не состояние | ✅ |
| MIN-2 | «Обновить реестр» disabled={exporting || syncing} — симметрия с CSV | ✅ |
| MIN-3 | Снапшот БД закоммичен по практике волны 26 | ✅ |
| N-1 (info) | Каждая bot-реплика теперь в транзакции (+1 обёртка) — контролировать inboundErrors в /api/health | 📝 |
| N-2 (info) | Экспорт КП v1: sort/dir не принимаются, updatedAt/status нет (нет в select кэша) — осознанные упрощения | 📝 |

## Итог волны 27
- 9 IMP (бэк 3, движок 1, фронт 3, инфра 1, ревью-фиксы 2) + закрыт MINOR-5 волны 26.
- Браузерная верификация: сортировка lkCode asc/desc (53900000→53900002 / 53910951→53910949), address desc, aria-sort, «Показать ещё» 100→200 с сохранением сортировки и дедупом; экспорт КП (тост, BOM, q-фильтр 372 строки, filename, no-store), rate-limit 429 на 6-й вызов + тост; экспорт заявок ?type=waste=6 строк (контракт не изменился); автоназначение E2E: свитч в инспекторе → сохранение в БД → диалог тест-чата (город/адрес/имя/дата/телефон) → заявка №10 с экипажем «Тест В25» (точный матч normalizeCityName, один INSERT); транзакционный persist живым входящим через demo-webhook (user+2 bot в БД, dev.log чист); мобайл 390px dark noHScroll:true (CSV h=44), десктоп light — таблица/иконки/кнопки.
- ⏭ Бэклог 28: duplicate-key warning «web» на дашборде (2 web-канала у бота — ключ по type), рефакторинг crews/auto-assign на findActiveCrewByCity, updatedAt в select кэша КП (сортировка по дате + колонка в CSV), «2 Issues» — React Flow dev-warning (косметика), reverse-prompting практики (proactive-agent-lite v2) в планировании волн.

# Волна 28 (2026-10-12) — полный редизайн «Emerald Glass»: бело-зелёная тема, стеклянные поверхности, уведомления, адаптив

Запрос пользователя: «полная переработка шаблона, стиля, вёрстки; бело-зелёный фон с прозрачностью, всплывающие уведомления, адаптация под разные устройства; использовать дизайнера». Конвейер: аудит (2 Explore) → дизайн-система (frontend-styling-expert 28-DS) → 4 параллельных батча (28-FEA…FED) → Reviewer (28-REV) → интеграция → agent-browser верификация (десктоп+390px, light+dark) → фиксы.

## A. Дизайн-система (28-DS)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-28-01 | Токены озеленены: light primary oklch(0.535 0.145 163.225) (контраст с белым 4.64:1 AA), тёмная тема из ахроматичной стала зелёно-графитовой (hue 165, chroma 0.018–0.03), primary в dark — яркий зелёный (8.02:1) | ✅ |
| IMP-28-02 | Декоративный фон body::before — фиксированные зелёные градиентные пятна (light/dark), виден сквозь всё приложение | ✅ |
| IMP-28-03 | Glass-утилиты @utility: glass / glass-strong / glass-hover на CSS-переменных --glass-* (light 62%/86% белого, dark 7%/12%, blur 12/20px + saturate) | ✅ |
| IMP-28-04 | Тосты: варианты success/warning/info с иконками (CheckCircle2/AlertTriangle/Info/XCircle), tint-кружок + цветная полоска 3px, стеклянный фон; ToastProvider duration=5000 по умолчанию (был Infinity — тосты висели вечно) | ✅ |
| IMP-28-05 | Стеклянные примитивы: Card (rounded-2xl), Dialog/Sheet (+зелёный оверлей), DropdownMenu/Select/Command, Table thead/hover, Button outline/ghost, Input/Textarea — единая точка массового эффекта для всех view | ✅ |
| IMP-28-06 | Зелёные скроллбары, themeColor под новый фон, docs/design-system-w28.md — гайд для батчей (токены, правила, шаблоны до→после) | ✅ |

## B. Батчи по view (28-FEA…FED)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-28-07 | Хром: сайдбар/мобильный хедер — glass-strong, корень прозрачный, лоадер — стеклянный, логин — витринное стекло, дашборд — tint-чипы и glass-hover карточки | ✅ |
| IMP-28-08 | Редактор: стеклянные хедер/палитра/инспектор/статус-бар, узлы bg-card/85 БЕЗ blur (перф drag), тест-чат — стеклянные пузыри бота (юзер bg-primary сохранён) | ✅ |
| IMP-28-09 | Каналы/ИИ-ассистент: стеклянные вложения, статус-чипы bg-*-500/10-15 вместо пастельных -100, amber-алерты — tint-стекло | ✅ |
| IMP-28-10 | Инбокс/жалобы/КП: стеклянная колонка списка, пузыри (юзер — primary-tint), ComplaintCard glass+glass-hover, таблица КП — glass-панель с зелёным thead, счётчик чипов bg-black/10 (контраст 5.28:1) | ✅ |
| IMP-28-11 | Заявки: хедер/фильтр-бар glass-strong, OrderRow glass+glass-hover (memo цел), 8 оверлеев карты — glass-strong (+dark:bg-background/95 — карта OpenFreeMap всегда светлая), без-гео панель — primary-tint; trailing-«!» для тинтов поверх glass-шорткатов | ✅ |
| IMP-28-12 | Виджет /w: ребрендинг hex — поверхности #0e241a (зелёно-графит), фокус #059669, гармонизация #e6f2ec/#d2e7db/#e9f4ee; пузыри/дот #4ade80 сохранены | ✅ |

## C. Reviewer (28-REV) и интеграция
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-28-13 | P1: порядок -webkit-backdrop-filter → backdrop-filter в @utility (lightningcss дедуплицирует пару и оставляет последнюю декларацию — в Firefox blur не работал) | ✅ |
| IMP-28-14 | P1: --primary-foreground light → oklch(1 0 0) — контраст 4.64:1 (было 4.44 на oklch 0.985) | ✅ |
| IMP-28-15 | FIX: удаление выбранного бота не сбрасывало currentBot — инбокс/редактор поллили /api/bots/<удалённый>/… (404-цикл), сайдбар показывал «призрака»; refreshBots теперь сверяет id по списку, сбрасывает выбор, уводит на дашборд, синхронизирует rename | ✅ |
| IMP-28-16 | Архив битых untracked-файлов эксперимента «tickets» (модели Ticket нет, 16 tsc-ошибок) → .archive/w28-tickets-leftover/ | ✅ |
| IMP-28-17 | Инцидент: dev-сервер жил на удалённом inode пустой БД (файл подменён при живом процессе) — перезапуск на реальный db/custom.db, пароль demo сброшен к demo123, фантомная копия сохранена в /tmp | ✅ |

P2-бэклог (IMP-28-XX): обёртки инспектора/тест-чата editor-view без фона; blur-фри вариант сотен стеклянных строк реестра КП; dragstart на glass-hover чипах палитры; leading/trailing-«!» унификация; mode-only chmod-диффы вне зон.

Верификация: agent-browser — вход demo/demo123, дашборд, конструктор (канвас 9 узлов), заявки+карта (glass-оверлеи), инбокс (диалоги), обращения, реестр КП, тосты (создание/удаление бота, автозакрытие 5с), AlertDialog удаления, виджет /w (новый hex); десктоп 1440 + мобайл 390px; light+dark. tsc=0, lint=0, dev.log чист, консоль браузера чиста.

---

# Волна 29 — Senior-аудит, адаптив экранов, честные бейджи уведомлений

Дата: 2026-10-12 · Коммит: wave 29 · Верификация: agent-browser 1280/1600/390/375, light+dark, консоль чиста, tsc=0, lint=0

## A. Аудит (29-A1/A2/A3, research-only, 3 агента)
| ID | Находка | Статус |
|----|---------|--------|
| AUD-29-1 | Адаптив: 18 дефектов — диалоги без max-h/скролла, тач-таргеты 24–37px (orders/inbox/ai-assistant/channels/editor/dashboard/login), viewportFit:'cover' отсутствует, CardFooter без flex-wrap, iOS-зум на text-[11px] | ✅ закрыты |
| AUD-29-2 | Бейджи сайдбара = статусные COUNT'ы (open/new), связи «просмотрено → сайдбар» не существовало: /api/notifications не читал operatorReadAt | ✅ закрыто |
| AUD-29-3 | P1: виджет/DemoChat — optimistic-пузырь не откатывался при ошибке + count-поллинг ломал ленту после сбоя; 12 API-роутов без try/catch; double-submit; остатки P2-бэклога w28 | ✅ закрыты |

## B. Батчи (29-B1 адаптив, 29-B2 логика) + Reviewer (APPROVE, P0/P1/P2=0)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-29-01 | Тач-батч h-11 sm:h-* по orders (хедер/чипы дат/гео-кнопки/копии/TabsList), inbox (селект статуса, «Исполнитель», чипы/поиск/«Назад»), ai-assistant (8 мест), editor/test-chat/node-inspector (кресты Sheet), dashboard («Меню бота»), channels (back/копия), login (глаз-тоггл) | ✅ |
| IMP-29-02 | Диалоги «Добавить обращение» и «Код для сайта» — max-h-[92dvh] overflow-y-auto (форма доступна в ландшафте/с клавиатурой) | ✅ |
| IMP-29-03 | viewport export viewportFit:'cover' — safe-area insets ожили в браузерном Safari | ✅ |
| IMP-29-04 | RENDER_CAP=200 в списке заявок (было до 500 стеклянных строк = сотни backdrop-filter) + подпись «Показаны первые N» | ✅ |
| IMP-29-05 | Double-submit ref-гварды: inbox sendReply/retryReply, orders OrderChat, NotificationsWatcher in-flight | ✅ |
| IMP-29-06 | Бейдж «Входящие» → unreadConvs (непрочитанные открытые диалоги всех ботов), totals+типы+app-root; openConvs сохранён | ✅ |
| IMP-29-07 | Виджет/DemoChat: откат optimistic-пузыря при 429/!ok/catch; поллинг merge-по-id вместо сравнения длин; after-курсор demo-GET (gte + клиентский дедуп); SECRET encodeURIComponent; bs-input 16px (iOS-зум) | ✅ |
| IMP-29-08 | try/catch на 13 API-хендлерах (JSON 500 вместо plain-text; 401/404 коды сохранены); удалён hello-world /api/route.ts; since-клэмп сервером | ✅ |
| IMP-29-09 | P2-бэклог w28: glass-обёртки инспектора/тест-чата editor-view (P2-1), trailing-«!» dashboard (P2-4), dark-пары точек MyTKO (P2-6) | ✅ |
| IMP-29-10 | shell.tsx: иконки мобильной навигации 44×44 (расчёт влезания 375px: 369px) | ✅ |

## C. Интеграционные находки верификации (поверх батчей)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-29-11 | P0-ФИКС БЕЙДЖЕЙ: Prisma @updatedAt вычисляется позже явного new Date() в том же update (мс-перекос) → `updatedAt > operatorReadAt` всегда истинно, запись о прочтении перезаряжала «непрочитанность» (бейдж не пропадал, чип «новое» в инбоксе не сбрасывался — пре-существующий баг). Новая семантика: непрочитанность = есть сообщения новее operatorReadAt (notifications: groupBy max(createdAt); инбокс: last.createdAt). Подтверждено браузерно: 2→1→0 при чтении, возврат при новом сообщении виджета | ✅ |
| IMP-29-12 | Виджет: sendBtn оставался disabled навсегда после первой отправки (снимался только 429-циклом; Enter блокирован) — refreshInput учитывает текст/sending/cooldown + input-слушатель; pending-пузырь приглушён opacity .6 | ✅ |
| IMP-29-13 | P1: список инбокса на мобиле 1625px при вьюпорте 390 — Radix ScrollArea (viewport+wrapper display:table inline) раздувается до min-content nowrap-превью; тап по строке промахивался. Фикс: block-оверрайд viewport на этом ScrollArea (ui-примитив не тронут), строка 388px, тап работает | ✅ |
| IMP-29-14 | Селекты «Все типы»/«Фильтр по экипажу»/«Статус заявки»: data-[size=default]:h-9 примитива бьёт plain h-11 (специфичность) — оверрайд data-[size=default]:h-11 sm:…:h-9/h-7; TabsList заявок h-[52px] sm:h-9; Label чекбокса h-11 | ✅ |
| IMP-29-15 | Пуш волн 26–28 (cf30cb2..94e8fc9) по токену пользователя | ✅ |

Уроки волны: (1) колонка↔колонка через @updatedAt поле ненадёжна (мс-перекос записи) — сравнивать с бизнес-данными (последнее сообщение); (2) Radix ScrollArea display:table — для вертикальных truncate-списков нужен block-оверрайд; (3) data-[size] варианты shadcn выше plain h-* по специфичности; (4) agent-browser stale-refs между поллами имитируют «некликабельность» — перепроверять elementFromPoint.

---

# Волна 32 (2026-10-20) — бэклог-чистка: даты реестра КП, палитра без blur, закрытие «2 Issues»

Запрос: «продолжай» → подъём бэклога волн 27–28. Конвейер: аудит (2 Explore) → 2 батча + Reviewer → интеграция → agent-browser верификация (десктоп+390px, light+dark) → коммит. Коммит: wave 32.

## A. Аудит (32-A1/A2, research-only)
| ID | Находка | Статус |
|----|---------|--------|
| AUD-32-1 | КП-цепочка: updatedAt в схеме/БД есть (волна синка — одна дата на все 10 952 строки), но не отдаётся в кэш/API/CSV; сортировка только address|lkCode; ловушка эхо-маппинга areas-view (:307 схлопывает неизвестный sort в address) | ✅ закрыта |
| AUD-32-2 | «2 Issues» — НЕ React Flow: бейдж считают только console.error (исторический дубль web-каналов, закрыт волной 31); blur чипов палитры несёт utility glass (постоянный backdrop-filter), glass-hover чист (transform+shadow) | ✅ закрыта без диффа |

## B. Батчи (32-B1 бэк / 32-B2 фронт) + Reviewer (32-REV: ГОТОВ, P0=0, P1=0)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-32-01 | mytko.ts: MytkoArea.updatedAt?: Date (optional — GraphQL-путь без дат), getAreasCached: select/маппинг += updatedAt | ✅ |
| IMP-32-02 | areas API: SORT_KEYS += 'updatedAt'; компаратор — nulls last в ОБЕИХ dir, тайбрейк lkCode asc; list-items += updatedAt ISO|null; near/bbox/sort=dist не тронуты | ✅ |
| IMP-32-03 | CSV-экспорт КП: колонка «Обновлено» (последняя), fmtDateRu dd.MM.yyyy HH:mm Europe/Moscow, null → '', общий csvCell | ✅ |
| IMP-32-04 | studio-types: AreaItem.updatedAt?: string \| null | ✅ |
| IMP-32-05 | areas-view: SortKey += 'updatedAt', эхо-фикс (самооткат сортировки устранён), SortableTh «Обновлено» с title о семантике синка, fmtUpdatedAt null→«—», мобильные карточки «Обновлено: …» | ✅ |
| IMP-32-06 | node-palette: glass снят у 9+9 drag-чипов → border bg-card/85 dark:bg-card/90 (прецедент узлов) — −18 постоянных blur-слоёв, предсказуемый drag image; glass-hover сохранён | ✅ |

Верификация: реестр КП — колонка с датой синка, sort=updatedAt asc/desc (сеть 200, эхо не откатывается), CSV ?q=Батецкий 372 строки с колонкой; редактор — чипы backdropFilter:none/min-h-44/draggable, HTML5-драг 71→72 узла; мобайл 390px dark noHScroll=true; tsc=0, lint=0; скриншоты .verify/w32-*.png.

Инцидент (закрыт): при E2E-проверке драга клик по «первому узлу Сообщение» удалил настоящий n_greet Экосити (автосейв успел записать). Восстановлено хирургически из снапшота 12:23 (дифф extra/lost → PUT через API → немедленный reload редактора) — 71/125, стабильно. Уроки: globalThis-кэш переживает HMR (рестарт после правок кэшей); при drag-тестах кликать только в созданный узел.

⏭ Бэклог: aria-label семантики даты (P2-1 REV, осознанно отложено), reverse-prompting в планировании волн.

---

# Волна 33 (2026-10-21) — a11y-массаж + перф длинных списков (blur-фри, memo, одна ветка реестра)

Запрос: «продолжай» → АУДИТ (33-A1 a11y по 16 studio-файлам + виджет; 33-A2 перф массовых blur-поверхностей) → 3 имплементатора (33-B1 orders, 33-B2 editor/dashboard/shell/ui, 33-B3 complaints/areas/inbox) → 33-REV (P0=0, P1=0) → 33-INT (интеграция + восстановление после 5-го вайпа платформы + верификация) → коммит.

## A. A11y (аудит 33-A1: базовый слой хорош с волны 29, массовый долг — «видимая метка не связана с полем», ~36 мест в 2 файлах)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-33-01 | node-inspector.tsx: 21 aria-label = дословный текст видимой Label (2 Switch, 4 SelectTrigger, 15 Input: createOrder ×6, createComplaint ×5, кнопки/переменная/условие/оператор/сравнение/метод) — WCAG 1.3.1/3.3.2/4.1.2; 13 эталонных htmlFor+id связей не тронуты | ✅ |
| IMP-33-02 | orders-view.tsx: 18 aria-label (инспектор заявки 7, диалог «Новая заявка» 10 — включая динамическую ветку «Другой…»: «Название города»/«Улица и дом», фильтр типа 1) | ✅ |
| IMP-33-03 | Маркер заявки на карте получил aria-label «Заявка №N на карте» (orders-view, единственный безымянный createElement-button); rename-диалог дашборда — DialogDescription sr-only (Radix DescriptionWarning закрыт) | ✅ |
| IMP-33-04 | ui/dialog.tsx + ui/sheet.tsx: sr-only «Close» → «Закрыть» (SR в ru-интерфейсе) | ✅ |
| IMP-33-05 | Live-регионы: saveIndicator редактора role="status"+polite (десктоп/мобильный — mutually exclusive); мобильная навигация: aria-label «{раздел}, новых: {N}» при count>0 (хелпер navAriaLabel; бейдж визуально капится «99+», в SR уходит точное число — задокументировано) | ✅ |

## B. Перф (аудит 33-A2: blur осмыслен только на единичных поверхностях над насыщенным фоном; в плотных списках под стеклом — мягкий градиент body::before, blur визуально ≈ bg-card/85, цена — композитный слой на элемент)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-33-06 | Строки заявок OrderRow: glass → border bg-card/85 dark:bg-card/90 (glass-hover/hover-тинты сохранены, цветные рамки статусов с «!» живы — базовый border-width вернулся) — −200 blur(12px) на списочном табе | ✅ |
| IMP-33-07 | Карточки обращений: blur снят (рост списка НЕ ограничен — «Показать ещё» + merge-поллинг) + changeStatus → useCallback, инлайн-стрелка onStatusChange убрана → memo карточек снова работает (перерисовка только реально изменившихся) | ✅ |
| IMP-33-08 | Мобильные карточки реестра КП: blur снят — −до 500 слоёв на слабейшем GPU (P2 волны 28 «blur-фри вариант сотен строк» закрыт; десктопные tr уже были чисты) | ✅ |
| IMP-33-09 | Бот-пузырь инбокса: glass → border bg-card/85 dark:bg-card/90 (симметрично user-пузырю; история без капа — сняты сотни blur в длинных диалогах) | ✅ |
| IMP-33-10 | Реестр КП: ветки таблица/карточки вынесены в AreasTable/AreasCards, matchMedia('(min-width:768px)') рендерит ТОЛЬКО активную ветку (null при SSR — обе с прежней CSS-разводкой) — ≈1000 → ≈500 элементов на ввод символа в поиск | ✅ |

## C. Инцидент 33-INT: 5-й вайп платформы
- Платформа пересобрала песочницу: .env.local очищен (GITHUB_TOKEN утрачен), github-token.bak утрачен, git-история разошлась (локально UUID-автокоммит 001b0f3 vs origin с волнами 30–32).
- Сработала защита: db-empty-guard восстановил БД из снапшота (n_greet/Экосити цел), APP_SECRET ре-синкнулся из трекнутого app-secret.bak, история поднята с origin.
- Хирургия: backup/uuid-001b0f3 → reset origin/main → checkout гит-трекнутых снапшотов, удалённых вайпом → удалены воскресшие при вайпе файлы сломанного tickets-эксперимента (ломали tsc) и 12 empty-bak джанка.
- Решение по P2-4 (33-REV): ОТКЛОНЕНО — db/snapshots/ остаются гит-трекнутыми (durable-бэкапы, единственная защита от вайпов; подтверждено 5-м инцидентом). .gitignore: + db/custom.db.empty-bak-*.
- ⚠ Пользователю: MyTKO требует реавторизации (пароль), пуш волны ждёт новый PAT.

Верификация 33-INT: tsc=0, lint=0, dev.log чист; agent-browser — десктоп light (дашборд/заявки+диалог/обращения/реестр/инбокс+диалог/редактор+инспектор), десктоп dark, мобайл 390 dark+light; a11y-дерево подтверждает IMP-33-01/02/04/05b и role=status; hscroll=false на 390px; консоль/errors = 0. Скриншоты .verify/v33-*.png.

⏭ Бэклог: P2-1 33-REV (уникальные имена кнопочных инпутов инспектора), P2-3 (preserve-identity complaints при merge-поллинге), RENDER_CAP для обращений, aria-label семантики даты (P2-1 32-REV).

---

# Волна 34 (2026-12-13) — полное ревью, дизайн-полиш (Impeccable), интеграция Битрикс24

Запрос: «полное ревью кода, скиллы для дизайна/вёрстки/UI-UX, интеграция через API с Bitrix24». Конвейер: 4 аудит-агента (бэкенд-ревью, фронтенд-ревью по vercel-react-best-practices, дизайн-критика Impeccable, исследование Bitrix24 REST по официальным докам apidocs.bitrix24.ru) → фундамент (схема, контракты, P0-безопасность) → 8 батчей с непересекающимися зонами → интеграция → E2E на мок-портале → верификация.

## A. Ревью и безопасность (аудиты 34-A1a/A1b)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-34-SEC | Репозиторий публичный: бэкап APP_SECRET убран из git (только локально + .gitignore), APP_SECRET ротирован; сессии вычищаются из восстанавливаемого снапшота (db-empty-guard) и из git-копии снапшота (db-snapshot.sh) | ✅ |
| IMP-34-BE-02 | Rate-limit: поллинг виджета ключуется по диалогу (120/мин) вместо общего IP-бакета; вход/регистрация при неизвестном IP — отдельный повышенный кап; предупреждение в prod без TRUST_PROXY | ✅ |
| IMP-34-BE-03 | Автосейв сценария: оптимистичная блокировка — клиент шлёт baseUpdatedAt, сервер отдаёт 409 {code:'conflict'} при расхождении, редактор перезагружает сценарий (гонка «две вкладки» закрыта); счётчик dirty-версий закрывает гонку «правка во время PUT» (FE-34-01) | ✅ |
| IMP-34-BE-04 | WhatsApp-вебхук: HMAC X-Hub-Signature-256, простой формат только с ?key=secret, лимит тела, rate-limit, externalKey/externalUserId; ответы операторов в WhatsApp доставляются (ветка в deliver.ts) | ✅ |
| IMP-34-BE-06 | MyTKO matchReport: матч по lkCode либо «номер дома + улица» вместо любого слова ≥4 симв. (ложные «факты вывоза» по словам «Великий/Новгород» устранены) | ✅ |
| IMP-34-BE-09 | Вебхуки Telegram/MAX/WhatsApp: лимит тела 64 КБ + rate-limit; Telegram отвечает 500 при сбое обработки (повторная доставка), claim update_id после успеха | ✅ |
| IMP-34-BE-10/11/12/15/16/18/19/22/23 | operatorReadAt без бампа updatedAt; слот Nominatim резервируется до await + таймаут геокодинга 3 с; Europe/Moscow в MyTKO/экспорте; CSV-guard не портит телефоны; симулятор под локом и молчит при needsOperator; синхронизация заявки по КП/городу + rate-limit; строгие boolean/try-catch в knowledge; bulk в транзакции; статус канала MAX восстанавливается после сбоя | ✅ |
| IMP-34-FE-03 | app-root: стабильные пропсы (useMemo объектов бота, useCallback колбэков, shallow-сравнение бейджей) + React.memo на все view — пустые ререндеры тяжёлых экранов каждые 12 с устранены | ✅ |
| IMP-34-FE-05 | 19 компонентов: модульный `toast` вместо подписки `useToast()` (−3 ререндера на каждый тост) | ✅ |
| IMP-34-FE-06 | eslint: react-hooks/exhaustive-deps и purity включены как warn | ✅ |
| IMP-34-FE-12..29 | Инбокс: сброс ленты при смене диалога + скелетон; lastSyncAt без лишних ререндеров; жалобы: компаратор memo + RENDER_CAP 200; карточка заявки не дизейблит поля при сохранении, SyncChip с собственным тикером; тест-чат ?take=50; виджет: Escape+фокус, скролл только у дна, live-region на новом сообщении, таймаут отправки; client-api timeoutMs | ✅ |

## B. Дизайн (Impeccable, режим Operate; детектор — 0 реальных находок)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-34-D01/D16 | Единый каркас шапок всех разделов (glass-strong, «Назад» 44/36px, иконка вне h1, подзаголовок truncate) | ✅ |
| IMP-34-D02/D03 | Единые фильтр-чипы (44/32px, активный primary) и система бейджей (tint-паттерн, минимум 11px) | ✅ |
| IMP-34-D04/D05 | «Заявки» на мобиле: сворачиваемые «Фильтры» (контент с y≈398 → ≈280); шапка инбокса помещается в 390px | ✅ |
| IMP-34-D06/D07/D10 | Карточки статистики без обрезки; общий EmptyState в 5 разделах; шаблоны ботов — иконки lucide вместо эмодзи, равная высота | ✅ |
| IMP-34-D08 | Иконки вместо эмодзи в заявках (тип, дата, селекты) | ✅ |
| IMP-34-D09 | Шапка открытого диалога — один ряд | ✅ |
| IMP-34-D11/D12/D17 | Инспектор как боковая панель от 1024px (вместо полноэкранного шита), bottom-sheet со скруглением и drag-handle без двойного «X»; кнопки 44px на мобиле через примитив | ✅ |
| IMP-34-D13/D14/D19 | Типографика: минимум 11px, описания палитры в 2 строки, подсказки 12px, контрастные KB-чипы | ✅ |
| IMP-34-D18/D20 | Индикатор «печатает» — мягкая волна (typing-dot, reduced-motion); контраст destructive ≥4.5:1 | ✅ |

## C. Интеграция Битрикс24 (аудит 34-A3 — официальные доканы apidocs.bitrix24.ru)
| ID | Улучшение | Статус |
|----|-----------|--------|
| IMP-34-B24-01 | REST-клиент (bitrix24-rest.ts): входящий вебхук, лимитер ≤2 req/s на портал, правила ошибок (503/429/401/BOT_*), v2 «Чат-боты 2.0» + v1 fallback | ✅ |
| IMP-34-B24-02 | Канал «bitrix24»: long polling imbot.v2.Event.get (10 с), дедуп по message.id, BB-коды, ответы с клавиатурой ACTION:SEND, «печатает», externalId чата | ✅ |
| IMP-34-B24-03 | Резервный webhook-роут /api/webhook/bitrix24/[secret] с проверкой application_token (формы PHP-нотации) | ✅ |
| IMP-34-B24-04 | Подключение: проверка вебхука (profile) → регистрация бота → «Проверить» с перерегистрацией; PUT/DELETE с unregister | ✅ |
| IMP-34-B24-05 | CRM: заявка → лид crm.lead.add/update (телефон, адрес, город, BB-комментарий, статус-маппинг, ORIGIN_ID), ссылка на карточку, чип «Б24 ✓», кнопка в карточке заявки | ✅ |
| IMP-34-B24-06 | Уведомления оператору (im.notify) и уведомление «печатает» — хелперы готовы; UI-триггеры — бэклог | ✅ |
| IMP-34-B24-07 | Локальный мок-порталь mini-services/b24-mock (порт 3031): REST-методы, очередь событий, подписанные v1-вебхуки, CRM, лимиты 429/503 — E2E без портала | ✅ |

Верификация: tsc=0, lint=0 ошибок; E2E на мок-портале — подключение канала, регистрация бота, входящее сообщение → 2 ответа с клавиатурой в диалог 27, заявка → лид №3466 (NEW, телефон/адрес/город/комментарий), чип и карточка в UI; инбокс показывает источник «Битрикс24»; десктоп light + мобайл 390 dark без h-scroll; детектор Impeccable — 0 реальных находок.

⏭ Бэклог: уведомления оператору в Битрикс24 при новых заявках/нужен оператор (im.notify готов), Открытые линии (isSupportOpenline + перевод на оператора), REST 3.0 для CRM, удаление неиспользуемых зависимостей (FE-34-08), split orders-view (план в 34-A1b), noImplicitAny, история git с секретом (filter-repo — по решению владельца).
