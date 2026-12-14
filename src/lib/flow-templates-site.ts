// ─── Шаблон «Для сайта» — копия конструктора бота MAX (Экосити) ───────────────
//
// Сгенерирован скриптом download/build-site-template.ts из живого сценария бота
// MAX и адаптирован под веб-сайт:
//  • приветствие идёт сразу после старта (без тестовых задач);
//  • телефон в ветках заявок опознаёт клиента в CRM Bitrix24 (lookupB24);
//  • заявки (вывоз/КГМ) автоматически уходят в CRM лидом (createOrder.autoB24Lead),
//    после создания — отчёт клиенту: лид №{{order.b24_lead}} или предупреждение;
//  • «Абонентский отдел» — пошаговый сбор вопроса и задача Bitrix24 ответственному,
//    ответы специалиста приходят в чат через поллер;
//  • жалобы (createComplaint), статус заявки (ИИ-диспетчер), графики, тарифы, FAQ.
//
// Данные, не код: менять вручную не нужно — правьте build-site-template.ts.

import type { Flow } from './flow-types';

/** Готовый сценарий (JSON-данные) — не мутировать: отдаётся нескольким ботам */
export const SITE_FLOW: Flow = {
  "nodes": [
    {
      "id": "n_start",
      "type": "start",
      "position": {
        "x": 380,
        "y": 0
      },
      "data": {
        "label": "Старт"
      }
    },
    {
      "id": "n_menu",
      "type": "buttons",
      "position": {
        "x": 380,
        "y": 300
      },
      "data": {
        "label": "Главное меню",
        "text": "Главное меню — выберите, что вас интересует:",
        "buttons": [
          {
            "id": "bm1",
            "text": "🚛 Заказать вывоз отходов"
          },
          {
            "id": "bm2",
            "text": "📦 Вывоз КГМ"
          },
          {
            "id": "bm3",
            "text": "📅 График вывоза"
          },
          {
            "id": "bm4",
            "text": "💳 Тарифы и оплата"
          },
          {
            "id": "bm5",
            "text": "📋 Статус заявки"
          },
          {
            "id": "bm6",
            "text": "⚠️ Проблема с вывозом"
          },
          {
            "id": "bm7",
            "text": "❓ Частые вопросы"
          },
          {
            "id": "bm8",
            "text": "👤 Оператор"
          },
          {
            "id": "b_vhdsgc",
            "text": "🙏 Абонентский отдел"
          }
        ]
      }
    },
    {
      "id": "n_waste",
      "type": "message",
      "position": {
        "x": 760,
        "y": 60
      },
      "data": {
        "label": "Вывоз отходов — интро",
        "text": "🚛 Заявка на вывоз отходов\n\nМы вывозим ТКО (твёрдые коммунальные отходы), строймусор и другие виды отходов. Подберём контейнер нужного объёма."
      }
    },
    {
      "id": "n_waste_menu",
      "type": "buttons",
      "position": {
        "x": 760,
        "y": 220
      },
      "data": {
        "label": "Выбор контейнера",
        "text": "Какой контейнер нужен? 🚛",
        "buttons": [
          {
            "id": "w1",
            "text": "🛢 0,8 м³ (стандарт)"
          },
          {
            "id": "w2",
            "text": "🗑 8 м³ (бункер)"
          },
          {
            "id": "w3",
            "text": "🏭 20 м³ (промышленный)"
          },
          {
            "id": "w4",
            "text": "🤔 Не знаю, нужна консультация"
          },
          {
            "id": "w5",
            "text": "↩️ В главное меню"
          }
        ],
        "saveSelection": "container"
      }
    },
    {
      "id": "n_addr08",
      "type": "message",
      "position": {
        "x": 560,
        "y": 420
      },
      "data": {
        "label": "Контейнер 0,8 м³ выбран",
        "text": "Выбран контейнер 0,8 м³ ✅\nТеперь выберите ваш город:"
      }
    },
    {
      "id": "n_addr8",
      "type": "message",
      "position": {
        "x": 810,
        "y": 420
      },
      "data": {
        "label": "Контейнер 8 м³ выбран",
        "text": "Выбран контейнер 8 м³ (бункер) ✅\nТеперь выберите ваш город:"
      }
    },
    {
      "id": "n_addr20",
      "type": "message",
      "position": {
        "x": 1060,
        "y": 420
      },
      "data": {
        "label": "Контейнер 20 м³ выбран",
        "text": "Выбран контейнер 20 м³ (промышленный) ✅\nТеперь выберите ваш город:"
      }
    },
    {
      "id": "n_waste_ai",
      "type": "ai",
      "position": {
        "x": 1060,
        "y": 620
      },
      "data": {
        "label": "Консультация ИИ",
        "prompt": "Ты — консультант службы вывоза отходов «Экосити». Помоги клиенту выбрать контейнер и ответь на вопросы о вывозе отходов. Кратко, вежливо, по делу. Если клиенту нужен человек — предложи нажать «👤 Оператор» в главном меню.",
        "knowledge": "Контейнеры «Экосити»: 0,8 м³ — стандартный для частных домов и квартир (350 ₽/мес); 8 м³ (бункер) — для ремонта и крупного мусора (4500 ₽ разовый вывоз); 20 м³ (промышленный) — для организаций и стройки (9800 ₽ разовый).\nПодача машины: на следующий рабочий день после заявки.\nВывоз: пн–сб, 7:00–19:00.",
        "useMemory": true
      }
    },
    {
      "id": "n_waste_more",
      "type": "buttons",
      "position": {
        "x": 1060,
        "y": 820
      },
      "data": {
        "label": "Оформить заявку?",
        "text": "Оформить заявку на вывоз?",
        "buttons": [
          {
            "id": "wm1",
            "text": "✍️ Оформить заявку"
          },
          {
            "id": "wm2",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_order_date",
      "type": "question",
      "position": {
        "x": 760,
        "y": 860
      },
      "data": {
        "label": "Дата подачи",
        "text": "🗓 На какую дату подать машину? (например: завтра до 12:00)",
        "variable": "date"
      }
    },
    {
      "id": "n_order_phone",
      "type": "question",
      "position": {
        "x": 760,
        "y": 1020
      },
      "data": {
        "label": "Контактный телефон",
        "text": "📞 Оставьте контактный телефон для связи:",
        "variable": "phone",
        "validate": "phone",
        "lookupB24": true
      }
    },
    {
      "id": "n_order_check",
      "type": "condition",
      "position": {
        "x": 760,
        "y": 1180
      },
      "data": {
        "label": "Телефон указан?",
        "condition": {
          "left": "{{phone}}",
          "op": "not_empty",
          "right": ""
        }
      }
    },
    {
      "id": "n_phone_reask",
      "type": "question",
      "position": {
        "x": 540,
        "y": 1350
      },
      "data": {
        "label": "Повтор телефона",
        "text": "Не удалось записать телефон 🙏\nВведите номер ещё раз (например +7 900 123-45-67):",
        "variable": "phone"
      }
    },
    {
      "id": "n_delay_order",
      "type": "delay",
      "position": {
        "x": 760,
        "y": 1350
      },
      "data": {
        "label": "Передача диспетчеру",
        "seconds": 2
      }
    },
    {
      "id": "n_order_done",
      "type": "message",
      "position": {
        "x": 760,
        "y": 1510
      },
      "data": {
        "label": "Заявка принята",
        "text": "✅ Заявка на вывоз принята!\n\n🧾 Номер заявки: №{{order.number}}\n📍 Адрес: {{city}}, {{address}}\n🗓 Дата подачи: {{date}}\n📞 Телефон: {{phone}}\n\nДиспетчер подтвердит заявку по телефону до конца рабочего дня.\n\n💬 Напишите сообщение по заявке — откройте «📦 Мои заявки» и выберите её: оператор ответит прямо в чате заявки.",
        "createOrder": {
          "type": "waste",
          "cityVar": "city",
          "addressVar": "{{city}}, {{address}}",
          "phoneVar": "phone",
          "dateVar": "date",
          "sizeVar": "container",
          "autoB24Lead": true,
          "nameVar": "client.name"
        }
      }
    },
    {
      "id": "n_order_after",
      "type": "buttons",
      "position": {
        "x": 760,
        "y": 1700
      },
      "data": {
        "label": "После заявки",
        "text": "Что-нибудь ещё? 😊",
        "buttons": [
          {
            "id": "oa1",
            "text": "📦 Мои заявки"
          },
          {
            "id": "oa2",
            "text": "🚛 Ещё заявка"
          },
          {
            "id": "oa3",
            "text": "👤 Оператор"
          },
          {
            "id": "oa4",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_kgm",
      "type": "message",
      "position": {
        "x": 1600,
        "y": 60
      },
      "data": {
        "label": "КГМ — интро",
        "text": "📦 Вывоз крупногабаритного мусора (КГМ)\n\nКГМ — это мебель, сантехника, двери, окна, ветки, мешки со строймусором и другие крупные отходы.\n\nВыберите, что вас интересует:"
      }
    },
    {
      "id": "n_kgm_menu",
      "type": "buttons",
      "position": {
        "x": 1600,
        "y": 220
      },
      "data": {
        "label": "Меню КГМ",
        "text": "Раздел «Вывоз КГМ» 📦",
        "buttons": [
          {
            "id": "k1",
            "text": "ℹ️ Что относится к КГМ"
          },
          {
            "id": "k2",
            "text": "💰 Стоимость вывоза"
          },
          {
            "id": "k3",
            "text": "✍️ Заказать вывоз КГМ"
          },
          {
            "id": "k4",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_kgm_list",
      "type": "message",
      "position": {
        "x": 1420,
        "y": 420
      },
      "data": {
        "label": "Что такое КГМ",
        "text": "ℹ️ К КГМ относятся:\n\n• Мебель (диваны, шкафы, столы)\n• Сантехника (ванны, унитазы)\n• Двери, окна, доски\n• Крупная бытовая техника\n• Строймусор в мешках (до 30 кг)\n• Ветки и садовый мусор (связки)\n\n❗ Не вывозим: шины, аккумуляторы, ртутные лампы, химикаты, лакокрасочные материалы — это опасные отходы, их принимают только специальные пункты приёма."
      }
    },
    {
      "id": "n_kgm_back1",
      "type": "buttons",
      "position": {
        "x": 1420,
        "y": 640
      },
      "data": {
        "label": "Заказать после списка?",
        "text": "Оформить вывоз КГМ?",
        "buttons": [
          {
            "id": "kb1",
            "text": "✍️ Да, заказать"
          },
          {
            "id": "kb2",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_kgm_price",
      "type": "message",
      "position": {
        "x": 1700,
        "y": 420
      },
      "data": {
        "label": "Стоимость КГМ",
        "text": "💰 Стоимость вывоза КГМ:\n\n• 1 предмет (до 100 кг) — 500 ₽\n• Мешок строймусора — 150 ₽\n• Ветки (связка до 1,5 м) — 300 ₽\n• Газовая плита / холодильник — 700 ₽\n\n🚛 Выезд оценщика — бесплатно.\nОплата: наличными водителю или по счёту для организаций."
      }
    },
    {
      "id": "n_kgm_back2",
      "type": "buttons",
      "position": {
        "x": 1700,
        "y": 640
      },
      "data": {
        "label": "Заказать после цен?",
        "text": "Оформить вывоз КГМ?",
        "buttons": [
          {
            "id": "kp1",
            "text": "✍️ Да, заказать"
          },
          {
            "id": "kp2",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_kgm_addr",
      "type": "message",
      "position": {
        "x": 1980,
        "y": 420
      },
      "data": {
        "label": "КГМ — выбор города",
        "text": "📦 Оформляем вывоз КГМ.\nВыберите ваш город обслуживания:"
      }
    },
    {
      "id": "n_kgm_items",
      "type": "question",
      "position": {
        "x": 1980,
        "y": 840
      },
      "data": {
        "label": "Список предметов",
        "text": "📦 Перечислите, что нужно вывезти (например: диван, 3 мешка мусора):",
        "variable": "kgm_items"
      }
    },
    {
      "id": "n_kgm_date",
      "type": "question",
      "position": {
        "x": 1980,
        "y": 1000
      },
      "data": {
        "label": "Дата КГМ",
        "text": "🗓 На какую дату подать машину?",
        "variable": "kgm_date"
      }
    },
    {
      "id": "n_kgm_phone",
      "type": "question",
      "position": {
        "x": 1980,
        "y": 1160
      },
      "data": {
        "label": "Телефон КГМ",
        "text": "📞 Оставьте контактный телефон:",
        "variable": "kgm_phone",
        "lookupB24": true
      }
    },
    {
      "id": "n_kgm_delay",
      "type": "delay",
      "position": {
        "x": 1980,
        "y": 1320
      },
      "data": {
        "label": "Передача диспетчеру",
        "seconds": 2
      }
    },
    {
      "id": "n_kgm_done",
      "type": "message",
      "position": {
        "x": 1980,
        "y": 1480
      },
      "data": {
        "label": "Заявка КГМ принята",
        "text": "✅ Заявка на вывоз КГМ принята!\n\n🧾 Номер заявки: №{{order.number}}\n📍 Адрес: {{kgm_city}}, {{kgm_address}}\n📦 Предметы: {{kgm_items}}\n🗓 Дата: {{kgm_date}}\n📞 Телефон: {{kgm_phone}}\n\nВодитель свяжется с вами перед выездом. Точную стоимость назовёт диспетчер.\n\n💬 Напишите сообщение по заявке — откройте «📦 Мои заявки» и выберите её: оператор ответит прямо в чате заявки.",
        "createOrder": {
          "type": "kgm",
          "cityVar": "kgm_city",
          "addressVar": "{{kgm_city}}, {{kgm_address}}",
          "phoneVar": "kgm_phone",
          "dateVar": "kgm_date",
          "sizeVar": "kgm_items",
          "autoB24Lead": true,
          "nameVar": "client.name"
        }
      }
    },
    {
      "id": "n_kgm_after",
      "type": "buttons",
      "position": {
        "x": 1980,
        "y": 1700
      },
      "data": {
        "label": "После заявки КГМ",
        "text": "Что-нибудь ещё? 😊",
        "buttons": [
          {
            "id": "ka1",
            "text": "📦 Мои заявки"
          },
          {
            "id": "ka2",
            "text": "👤 Оператор"
          },
          {
            "id": "ka3",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_sched",
      "type": "message",
      "position": {
        "x": 2450,
        "y": 60
      },
      "data": {
        "label": "График — интро",
        "text": "📅 График вывоза отходов\n\nВыберите расписание, которое вас интересует:"
      }
    },
    {
      "id": "n_sched_menu",
      "type": "buttons",
      "position": {
        "x": 2450,
        "y": 220
      },
      "data": {
        "label": "Меню графика",
        "text": "Какое расписание показать? 📅",
        "buttons": [
          {
            "id": "s1",
            "text": "🏠 Частный сектор (ТКО)"
          },
          {
            "id": "s2",
            "text": "🏢 МКД и юрлица"
          },
          {
            "id": "s3",
            "text": "📦 Вывоз КГМ"
          },
          {
            "id": "s4",
            "text": "🎉 Праздничные дни"
          },
          {
            "id": "s5",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_sched_tko",
      "type": "message",
      "position": {
        "x": 2150,
        "y": 430
      },
      "data": {
        "label": "Расписание ТКО",
        "text": "🏠 Вывоз ТКО — частный сектор:\n\n• Понедельник, четверг — 7:00–12:00\n• Суббота — 8:00–13:00\n\nКонтейнеры выставляйте до 7:00 утра."
      }
    },
    {
      "id": "n_sched_ur",
      "type": "message",
      "position": {
        "x": 2430,
        "y": 430
      },
      "data": {
        "label": "Расписание МКД",
        "text": "🏢 МКД и юридические лица:\n\n• Ежедневно, кроме воскресенья\n• Центр города — 6:00–10:00\n• Спальные районы — 10:00–14:00\n• Промзона — 14:00–18:00"
      }
    },
    {
      "id": "n_sched_kgm",
      "type": "message",
      "position": {
        "x": 2710,
        "y": 430
      },
      "data": {
        "label": "Расписание КГМ",
        "text": "📦 Вывоз КГМ:\n\n• По заявкам: пн–сб\n• Заявка до 15:00 — машина на следующий рабочий день\n• Заявка после 15:00 — через день"
      }
    },
    {
      "id": "n_sched_hol",
      "type": "message",
      "position": {
        "x": 2990,
        "y": 430
      },
      "data": {
        "label": "Праздники",
        "text": "🎉 Праздничные дни:\n\n• 1 и 7 января — вывоз не производится\n• Другие праздники — по обычному графику\n• При переносе выходных расписание публикуется в разделе «Новости» на сайте «Экосити»"
      }
    },
    {
      "id": "n_sched_back",
      "type": "buttons",
      "position": {
        "x": 2600,
        "y": 640
      },
      "data": {
        "label": "После графика",
        "text": "Помочь с чем-то ещё?",
        "buttons": [
          {
            "id": "sb1",
            "text": "✍️ Заказать вывоз"
          },
          {
            "id": "sb2",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_pay",
      "type": "message",
      "position": {
        "x": 3450,
        "y": 60
      },
      "data": {
        "label": "Тарифы — интро",
        "text": "💳 Тарифы и оплата\n\nВыберите раздел:"
      }
    },
    {
      "id": "n_pay_menu",
      "type": "buttons",
      "position": {
        "x": 3450,
        "y": 220
      },
      "data": {
        "label": "Меню оплаты",
        "text": "Раздел «Тарифы и оплата» 💳",
        "buttons": [
          {
            "id": "p1",
            "text": "💰 Тарифы на вывоз"
          },
          {
            "id": "p2",
            "text": "🏦 Способы оплаты"
          },
          {
            "id": "p3",
            "text": "🧾 Лицевой счёт"
          },
          {
            "id": "p4",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_pay_rates",
      "type": "message",
      "position": {
        "x": 3150,
        "y": 430
      },
      "data": {
        "label": "Тарифы",
        "text": "💰 Тарифы «Экосити»:\n\n• 0,8 м³ — 350 ₽/мес (частные дома)\n• 8 м³ (бункер) — 4 500 ₽ разовый вывоз\n• 20 м³ (промышленный) — 9 800 ₽ разовый\n• КГМ — от 150 ₽ за предмет\n\nДля организаций — индивидуальные договоры, скидка до 15% при годовой оплате."
      }
    },
    {
      "id": "n_pay_methods",
      "type": "message",
      "position": {
        "x": 3430,
        "y": 430
      },
      "data": {
        "label": "Способы оплаты",
        "text": "🏦 Способы оплаты:\n\n• Онлайн на сайте ekociti.ru (карта, СБП)\n• По реквизитам в приложении банка\n• Наличными водителю (вывоз КГМ)\n• По счёту — для организаций\n\nОплата тарифа — до 10 числа каждого месяца."
      }
    },
    {
      "id": "n_pay_acc",
      "type": "question",
      "position": {
        "x": 3710,
        "y": 430
      },
      "data": {
        "label": "Лицевой счёт",
        "text": "🧾 Введите номер лицевого счёта (10 цифр), и я проверю начисления:",
        "variable": "account"
      }
    },
    {
      "id": "n_pay_ai",
      "type": "ai",
      "position": {
        "x": 3710,
        "y": 610
      },
      "data": {
        "label": "Проверка счёта (ИИ)",
        "prompt": "Ты — оператор расчётного центра «Экосити». Клиент назвал номер лицевого счёта. Ответь вежливо: сообщи порядок начислений и скажи, что запрос направлен в расчётный центр, точный баланс подтвердит диспетчер. Если номер выглядит некорректным (не 10 цифр) — вежливо попроси проверить номер в квитанции. Не выдумывай точные суммы.",
        "knowledge": "Лицевой счёт «Экосити» — 10 цифр, указан в квитанции.\nНачисления: 350 ₽/мес — частные дома; 128 ₽/мес с человека — квартиры.\nОплата — до 10 числа месяца. Способы: сайт ekociti.ru, банковское приложение, счёт для организаций.",
        "useMemory": true
      }
    },
    {
      "id": "n_pay_back",
      "type": "buttons",
      "position": {
        "x": 3430,
        "y": 790
      },
      "data": {
        "label": "После оплаты",
        "text": "Помочь с чем-то ещё?",
        "buttons": [
          {
            "id": "pb1",
            "text": "💳 Ещё вопрос по оплате"
          },
          {
            "id": "pb2",
            "text": "👤 Оператор"
          },
          {
            "id": "pb3",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_status",
      "type": "question",
      "position": {
        "x": 4150,
        "y": 60
      },
      "data": {
        "label": "Номер заявки",
        "text": "📋 Проверка статуса заявки\n\nВведите номер заявки (например: 1024):",
        "variable": "ticket"
      }
    },
    {
      "id": "n_status_check",
      "type": "condition",
      "position": {
        "x": 4150,
        "y": 250
      },
      "data": {
        "label": "Номер распознан?",
        "condition": {
          "left": "{{ticket}}",
          "op": "not_empty",
          "right": ""
        }
      }
    },
    {
      "id": "n_status_ai",
      "type": "ai",
      "position": {
        "x": 3900,
        "y": 440
      },
      "data": {
        "label": "Статус (ИИ-диспетчер)",
        "prompt": "Ты — диспетчер службы вывоза отходов «Экосити». Клиент спрашивает статус заявки по номеру. Ответь вежливо и информативно. Используй контекст диалога (адрес, дату, телефон), если клиент указывал их раньше. Точные данные о машине не известны — скажи, что запрос передан на линию, и диспетчер перезвонит в течение 30 минут.\nЗадачи Bitrix24, созданные ботом, синхронизируются с CRM — ответы специалистов приходят клиенту в чат автоматически.",
        "knowledge": "Статусы заявок «Экосити»: «принята» → «в работе» → «машина назначена» → «выполнена».\nСрок обработки заявки — 1 рабочий день.\nЕсли машина не пришла до 19:00 в назначенный день — это нарушение графика, оформите жалобу.",
        "useMemory": true
      }
    },
    {
      "id": "n_delay_status",
      "type": "delay",
      "position": {
        "x": 3900,
        "y": 640
      },
      "data": {
        "label": "Проверка в базе",
        "seconds": 2
      }
    },
    {
      "id": "n_status_reask",
      "type": "message",
      "position": {
        "x": 4150,
        "y": 440
      },
      "data": {
        "label": "Номер не распознан",
        "text": "Хм, номер заявки не распознан 🤔\n\nНомер выглядит как 4–6 цифр (например 1024). Я всё равно передал запрос диспетчеру — найдём заявку по вашему адресу из последней заявки."
      }
    },
    {
      "id": "n_status_back",
      "type": "buttons",
      "position": {
        "x": 4150,
        "y": 790
      },
      "data": {
        "label": "После статуса",
        "text": "Помочь с чем-то ещё?",
        "buttons": [
          {
            "id": "stb1",
            "text": "🚛 Новая заявка"
          },
          {
            "id": "stb2",
            "text": "👤 Оператор"
          },
          {
            "id": "stb3",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_complaint",
      "type": "message",
      "position": {
        "x": 4700,
        "y": 60
      },
      "data": {
        "label": "Жалобы — интро",
        "text": "⚠️ Сожалеем, что возникла проблема!\n\nРасскажите, что случилось — разберёмся и компенсируем неудобства."
      }
    },
    {
      "id": "n_cmp_menu",
      "type": "buttons",
      "position": {
        "x": 4700,
        "y": 220
      },
      "data": {
        "label": "Тип проблемы",
        "text": "Что произошло? ⚠️",
        "buttons": [
          {
            "id": "c1",
            "text": "🚫 Не вывезли мусор"
          },
          {
            "id": "c2",
            "text": "⚠️ Контейнер повреждён"
          },
          {
            "id": "c3",
            "text": "🗑 Переполнена площадка"
          },
          {
            "id": "c4",
            "text": "💬 Другая проблема"
          },
          {
            "id": "c5",
            "text": "↩️ В главное меню"
          }
        ],
        "saveSelection": "cmp_type"
      }
    },
    {
      "id": "n_cmp1",
      "type": "message",
      "position": {
        "x": 4380,
        "y": 430
      },
      "data": {
        "label": "Не вывезли",
        "text": "Принято: мусор не вывезен по графику. 😔"
      }
    },
    {
      "id": "n_cmp2",
      "type": "message",
      "position": {
        "x": 4550,
        "y": 430
      },
      "data": {
        "label": "Контейнер повреждён",
        "text": "Принято: контейнер повреждён. 😔"
      }
    },
    {
      "id": "n_cmp3",
      "type": "message",
      "position": {
        "x": 4720,
        "y": 430
      },
      "data": {
        "label": "Площадка переполнена",
        "text": "Принято: контейнерная площадка переполнена. 😔"
      }
    },
    {
      "id": "n_cmp_other",
      "type": "message",
      "position": {
        "x": 4890,
        "y": 430
      },
      "data": {
        "label": "Другое",
        "text": "Хорошо, давайте разберёмся. 📝"
      }
    },
    {
      "id": "n_cmp_desc",
      "type": "question",
      "position": {
        "x": 4700,
        "y": 600
      },
      "data": {
        "label": "Описание проблемы",
        "text": "Опишите проблему подробнее: адрес площадки или дома, что именно произошло:",
        "variable": "cmp_desc"
      }
    },
    {
      "id": "n_cmp_when",
      "type": "question",
      "position": {
        "x": 4700,
        "y": 760
      },
      "data": {
        "label": "Когда произошло",
        "text": "Когда это произошло? (дата и время):",
        "variable": "cmp_when"
      }
    },
    {
      "id": "n_cmp_done",
      "type": "message",
      "position": {
        "x": 4700,
        "y": 920
      },
      "data": {
        "label": "Жалоба принята",
        "text": "✅ Жалоба зарегистрирована!\n\n📝 Суть: {{cmp_desc}}\n🗓 Когда: {{cmp_when}}\n\nНомер обращения придёт от диспетчера. Если проблема срочная (мусор не вывезен более 2 дней) — нажмите «👤 Оператор», ответим сразу.",
        "createComplaint": {
          "typeVar": "cmp_type",
          "descriptionVar": "cmp_desc",
          "whenVar": "cmp_when"
        }
      }
    },
    {
      "id": "n_cmp_after",
      "type": "buttons",
      "position": {
        "x": 4700,
        "y": 1110
      },
      "data": {
        "label": "После жалобы",
        "text": "Как поступим дальше?",
        "buttons": [
          {
            "id": "ca1",
            "text": "👤 Срочная связь с оператором"
          },
          {
            "id": "ca2",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_faq",
      "type": "question",
      "position": {
        "x": 5250,
        "y": 60
      },
      "data": {
        "label": "Ваш вопрос",
        "text": "❓ Задайте ваш вопрос о вывозе отходов, КГМ, тарифах или графике — отвечу за пару секунд:",
        "variable": "faq"
      }
    },
    {
      "id": "n_faq_ai",
      "type": "ai",
      "position": {
        "x": 5250,
        "y": 240
      },
      "data": {
        "label": "Ответ ИИ",
        "prompt": "Ты — консультант службы поддержки «Экосити» (вывоз отходов и КГМ). Отвечай кратко (2–4 предложения), вежливо и по делу. Опирайся на базу знаний. Если не знаешь ответа — честно скажи и предложи нажать «👤 Оператор» в главном меню.",
        "knowledge": "Экосити — региональный оператор по вывозу отходов: ТКО, КГМ, строймусор.\nЗона обслуживания: город и пригороды в радиусе 40 км.\nКонтакты: 8-800-555-01-23 (бесплатно, пн–сб 7:00–19:00), info@ekociti.ru.\nВывоз КГМ — по заявке, в течение 1 рабочего дня.\nСтроймусор в мешках до 30 кг принимаем как КГМ; крупные объёмы — бункером 8 м³.",
        "useMemory": true
      }
    },
    {
      "id": "n_faq_more",
      "type": "buttons",
      "position": {
        "x": 5250,
        "y": 440
      },
      "data": {
        "label": "После FAQ",
        "text": "Могу ли ещё чем-то помочь?",
        "buttons": [
          {
            "id": "f1",
            "text": "❓ Ещё вопрос"
          },
          {
            "id": "f2",
            "text": "🚛 Заказать вывоз"
          },
          {
            "id": "f3",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_handoff",
      "type": "handoff",
      "position": {
        "x": 5700,
        "y": 240
      },
      "data": {
        "label": "Передача оператору",
        "text": "Соединяю вас с оператором «Экосити» 🙌\n\nВсе сообщения теперь будут переданы живому оператору. Если все операторы заняты — напишите вопрос сюда, мы ответим, как только освободимся."
      }
    },
    {
      "id": "n_end",
      "type": "end",
      "position": {
        "x": 5700,
        "y": 440
      },
      "data": {
        "label": "Конец"
      }
    },
    {
      "id": "n_city",
      "type": "buttons",
      "position": {
        "x": 700,
        "y": 520
      },
      "data": {
        "label": "Выбор города (вывоз)",
        "text": "🗺 Выберите ваш город — мы работаем по всей Новгородской области:",
        "saveSelection": "city",
        "buttons": [
          {
            "id": "cb1",
            "text": "Великий Новгород"
          },
          {
            "id": "cb2",
            "text": "Боровичи"
          },
          {
            "id": "cb3",
            "text": "Валдай"
          },
          {
            "id": "cb4",
            "text": "Старая Русса"
          },
          {
            "id": "cb5",
            "text": "Окуловка"
          },
          {
            "id": "cb6",
            "text": "🌍 Другой город"
          },
          {
            "id": "cb7",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_city_other",
      "type": "question",
      "position": {
        "x": 430,
        "y": 680
      },
      "data": {
        "label": "Город вручную (вывоз)",
        "text": "Напишите название вашего города — обслуживаем всю Новгородскую область:",
        "variable": "city"
      }
    },
    {
      "id": "n_street",
      "type": "question",
      "position": {
        "x": 700,
        "y": 840
      },
      "data": {
        "label": "Улица и дом (вывоз)",
        "text": "📍 Город: {{city}}\nУкажите улицу и номер дома:",
        "variable": "address",
        "validate": "address"
      }
    },
    {
      "id": "n_city_kgm",
      "type": "buttons",
      "position": {
        "x": 1840,
        "y": 520
      },
      "data": {
        "label": "Выбор города (КГМ)",
        "text": "🗺 Выберите ваш город — мы работаем по всей Новгородской области:",
        "saveSelection": "kgm_city",
        "buttons": [
          {
            "id": "kb1",
            "text": "Великий Новгород"
          },
          {
            "id": "kb2",
            "text": "Боровичи"
          },
          {
            "id": "kb3",
            "text": "Валдай"
          },
          {
            "id": "kb4",
            "text": "Старая Русса"
          },
          {
            "id": "kb5",
            "text": "Окуловка"
          },
          {
            "id": "kb6",
            "text": "🌍 Другой город"
          },
          {
            "id": "kb7",
            "text": "↩️ В главное меню"
          }
        ]
      }
    },
    {
      "id": "n_city_other_kgm",
      "type": "question",
      "position": {
        "x": 2140,
        "y": 680
      },
      "data": {
        "label": "Город вручную (КГМ)",
        "text": "Напишите название вашего города — обслуживаем всю Новгородскую область:",
        "variable": "kgm_city"
      }
    },
    {
      "id": "n_kgm_street",
      "type": "question",
      "position": {
        "x": 1980,
        "y": 840
      },
      "data": {
        "label": "Улица и дом (КГМ)",
        "text": "📍 Город: {{kgm_city}}\nУкажите улицу и дом, откуда вывезти КГМ:",
        "variable": "kgm_address"
      }
    },
    {
      "id": "n_greet",
      "type": "message",
      "position": {
        "x": 380,
        "y": 110
      },
      "data": {
        "label": "Приветствие",
        "text": "Здравствуйте! 👋 Это служба поддержки регионального оператора «Экосити» — вывоз отходов и крупногабаритного мусора (КГМ).\n\nЯ помогу оформить заявку на вывоз, подскажу график и тарифы, проверю статус заявки и приму жалобу. Выберите раздел в меню 👇"
      }
    },
    {
      "id": "n_ao_issue",
      "type": "question",
      "position": {
        "x": 288,
        "y": 560
      },
      "data": {
        "label": "Вопрос специалисту",
        "text": "🧾 Опишите ваш вопрос для абонентского отдела (лицевой счёт, начисления, документы):",
        "variable": "ao_issue"
      }
    },
    {
      "id": "n_ao_task",
      "type": "message",
      "position": {
        "x": 288,
        "y": 700
      },
      "data": {
        "label": "Задача B24 · абон. отдел",
        "text": "✅ Задача №{{task.id}} создана — ответственный: {{task.responsible}}.\nОтвет специалиста придёт прямо в этот чат. Обычно отвечаем в течение рабочего дня.",
        "createTask": {
          "responsibleId": 182,
          "title": "Абон. отдел: вопрос клиента {{client.name}}",
          "description": "Вопрос клиента из чата на сайте:\n{{ao_issue}}\n\nИмя: {{client.name}}\nТелефон: {{client.phone}}\nЛицевой счёт: {{account}}\nЗаявка: №{{order.number}}",
          "priority": 2,
          "deadlineDays": 1,
          "clientNameVar": "client.name",
          "clientPhoneVar": "client.phone"
        }
      }
    },
    {
      "id": "n_order_b24chk",
      "type": "condition",
      "position": {
        "x": 760,
        "y": 1660
      },
      "data": {
        "label": "Передана в CRM?",
        "condition": {
          "left": "{{order.b24_lead}}",
          "op": "not_empty",
          "right": ""
        }
      }
    },
    {
      "id": "n_order_b24ok",
      "type": "message",
      "position": {
        "x": 460,
        "y": 1700
      },
      "data": {
        "label": "Заявка в Битрикс24",
        "text": "🧾 Заявка №{{order.number}} передана в CRM Битрикс24 (лид №{{order.b24_lead}}).\nСпециалист свяжется с вами по номеру {{phone}}."
      }
    },
    {
      "id": "n_order_b24warn",
      "type": "message",
      "position": {
        "x": 1060,
        "y": 1700
      },
      "data": {
        "label": "CRM недоступна",
        "text": "📋 Заявка №{{order.number}} принята.\nПередать её в Битрикс24 сразу не удалось — оператор отправит заявку вручную, ничего теряться не будет."
      }
    },
    {
      "id": "n_kgm_b24chk",
      "type": "condition",
      "position": {
        "x": 1980,
        "y": 1630
      },
      "data": {
        "label": "Передана в CRM?",
        "condition": {
          "left": "{{order.b24_lead}}",
          "op": "not_empty",
          "right": ""
        }
      }
    },
    {
      "id": "n_kgm_b24ok",
      "type": "message",
      "position": {
        "x": 1680,
        "y": 1700
      },
      "data": {
        "label": "Заявка в Битрикс24",
        "text": "🧾 Заявка №{{order.number}} передана в CRM Битрикс24 (лид №{{order.b24_lead}}).\nСпециалист свяжется с вами по номеру {{phone}}."
      }
    },
    {
      "id": "n_kgm_b24warn",
      "type": "message",
      "position": {
        "x": 2280,
        "y": 1700
      },
      "data": {
        "label": "CRM недоступна",
        "text": "📋 Заявка №{{order.number}} принята.\nПередать её в Битрикс24 сразу не удалось — оператор отправит заявку вручную, ничего теряться не будет."
      }
    }
  ],
  "edges": [
    {
      "id": "e3",
      "source": "n_menu",
      "target": "n_waste",
      "sourceHandle": "bm1",
      "targetHandle": null
    },
    {
      "id": "e4",
      "source": "n_menu",
      "target": "n_kgm",
      "sourceHandle": "bm2",
      "targetHandle": null
    },
    {
      "id": "e5",
      "source": "n_menu",
      "target": "n_sched",
      "sourceHandle": "bm3",
      "targetHandle": null
    },
    {
      "id": "e6",
      "source": "n_menu",
      "target": "n_pay",
      "sourceHandle": "bm4",
      "targetHandle": null
    },
    {
      "id": "e7",
      "source": "n_menu",
      "target": "n_status",
      "sourceHandle": "bm5",
      "targetHandle": null
    },
    {
      "id": "e8",
      "source": "n_menu",
      "target": "n_complaint",
      "sourceHandle": "bm6",
      "targetHandle": null
    },
    {
      "id": "e9",
      "source": "n_menu",
      "target": "n_faq",
      "sourceHandle": "bm7",
      "targetHandle": null
    },
    {
      "id": "e11",
      "source": "n_waste",
      "target": "n_waste_menu",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e12",
      "source": "n_waste_menu",
      "target": "n_addr08",
      "sourceHandle": "w1",
      "targetHandle": null
    },
    {
      "id": "e13",
      "source": "n_waste_menu",
      "target": "n_addr8",
      "sourceHandle": "w2",
      "targetHandle": null
    },
    {
      "id": "e14",
      "source": "n_waste_menu",
      "target": "n_addr20",
      "sourceHandle": "w3",
      "targetHandle": null
    },
    {
      "id": "e15",
      "source": "n_waste_menu",
      "target": "n_waste_ai",
      "sourceHandle": "w4",
      "targetHandle": null
    },
    {
      "id": "e16",
      "source": "n_waste_menu",
      "target": "n_menu",
      "sourceHandle": "w5",
      "targetHandle": null
    },
    {
      "id": "e20",
      "source": "n_waste_ai",
      "target": "n_waste_more",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e21",
      "source": "n_waste_more",
      "target": "n_waste_menu",
      "sourceHandle": "wm1",
      "targetHandle": null
    },
    {
      "id": "e22",
      "source": "n_waste_more",
      "target": "n_menu",
      "sourceHandle": "wm2",
      "targetHandle": null
    },
    {
      "id": "e23",
      "source": "n_order_date",
      "target": "n_order_phone",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e24",
      "source": "n_order_phone",
      "target": "n_order_check",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e25",
      "source": "n_order_check",
      "target": "n_delay_order",
      "sourceHandle": "yes",
      "targetHandle": null
    },
    {
      "id": "e26",
      "source": "n_order_check",
      "target": "n_phone_reask",
      "sourceHandle": "no",
      "targetHandle": null
    },
    {
      "id": "e27",
      "source": "n_phone_reask",
      "target": "n_delay_order",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e28",
      "source": "n_delay_order",
      "target": "n_order_done",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e29",
      "source": "n_order_done",
      "target": "n_order_b24chk"
    },
    {
      "id": "e30",
      "source": "n_order_after",
      "target": "n_status",
      "sourceHandle": "oa1",
      "targetHandle": null
    },
    {
      "id": "e31",
      "source": "n_order_after",
      "target": "n_waste_menu",
      "sourceHandle": "oa2",
      "targetHandle": null
    },
    {
      "id": "e32",
      "source": "n_order_after",
      "target": "n_handoff",
      "sourceHandle": "oa3",
      "targetHandle": null
    },
    {
      "id": "e33",
      "source": "n_order_after",
      "target": "n_menu",
      "sourceHandle": "oa4",
      "targetHandle": null
    },
    {
      "id": "e34",
      "source": "n_kgm",
      "target": "n_kgm_menu",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e35",
      "source": "n_kgm_menu",
      "target": "n_kgm_list",
      "sourceHandle": "k1",
      "targetHandle": null
    },
    {
      "id": "e36",
      "source": "n_kgm_menu",
      "target": "n_kgm_price",
      "sourceHandle": "k2",
      "targetHandle": null
    },
    {
      "id": "e37",
      "source": "n_kgm_menu",
      "target": "n_kgm_addr",
      "sourceHandle": "k3",
      "targetHandle": null
    },
    {
      "id": "e38",
      "source": "n_kgm_menu",
      "target": "n_menu",
      "sourceHandle": "k4",
      "targetHandle": null
    },
    {
      "id": "e39",
      "source": "n_kgm_list",
      "target": "n_kgm_back1",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e40",
      "source": "n_kgm_back1",
      "target": "n_kgm_addr",
      "sourceHandle": "kb1",
      "targetHandle": null
    },
    {
      "id": "e41",
      "source": "n_kgm_back1",
      "target": "n_menu",
      "sourceHandle": "kb2",
      "targetHandle": null
    },
    {
      "id": "e42",
      "source": "n_kgm_price",
      "target": "n_kgm_back2",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e43",
      "source": "n_kgm_back2",
      "target": "n_kgm_addr",
      "sourceHandle": "kp1",
      "targetHandle": null
    },
    {
      "id": "e44",
      "source": "n_kgm_back2",
      "target": "n_menu",
      "sourceHandle": "kp2",
      "targetHandle": null
    },
    {
      "id": "e46",
      "source": "n_kgm_items",
      "target": "n_kgm_date",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e47",
      "source": "n_kgm_date",
      "target": "n_kgm_phone",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e48",
      "source": "n_kgm_phone",
      "target": "n_kgm_delay",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e49",
      "source": "n_kgm_delay",
      "target": "n_kgm_done",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e50",
      "source": "n_kgm_done",
      "target": "n_kgm_b24chk"
    },
    {
      "id": "e51",
      "source": "n_kgm_after",
      "target": "n_status",
      "sourceHandle": "ka1",
      "targetHandle": null
    },
    {
      "id": "e52",
      "source": "n_kgm_after",
      "target": "n_handoff",
      "sourceHandle": "ka2",
      "targetHandle": null
    },
    {
      "id": "e53",
      "source": "n_kgm_after",
      "target": "n_menu",
      "sourceHandle": "ka3",
      "targetHandle": null
    },
    {
      "id": "e54",
      "source": "n_sched",
      "target": "n_sched_menu",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e55",
      "source": "n_sched_menu",
      "target": "n_sched_tko",
      "sourceHandle": "s1",
      "targetHandle": null
    },
    {
      "id": "e56",
      "source": "n_sched_menu",
      "target": "n_sched_ur",
      "sourceHandle": "s2",
      "targetHandle": null
    },
    {
      "id": "e57",
      "source": "n_sched_menu",
      "target": "n_sched_kgm",
      "sourceHandle": "s3",
      "targetHandle": null
    },
    {
      "id": "e58",
      "source": "n_sched_menu",
      "target": "n_sched_hol",
      "sourceHandle": "s4",
      "targetHandle": null
    },
    {
      "id": "e59",
      "source": "n_sched_menu",
      "target": "n_menu",
      "sourceHandle": "s5",
      "targetHandle": null
    },
    {
      "id": "e60",
      "source": "n_sched_tko",
      "target": "n_sched_back",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e61",
      "source": "n_sched_ur",
      "target": "n_sched_back",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e62",
      "source": "n_sched_kgm",
      "target": "n_sched_back",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e63",
      "source": "n_sched_hol",
      "target": "n_sched_back",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e64",
      "source": "n_sched_back",
      "target": "n_waste_menu",
      "sourceHandle": "sb1",
      "targetHandle": null
    },
    {
      "id": "e65",
      "source": "n_sched_back",
      "target": "n_menu",
      "sourceHandle": "sb2",
      "targetHandle": null
    },
    {
      "id": "e66",
      "source": "n_pay",
      "target": "n_pay_menu",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e67",
      "source": "n_pay_menu",
      "target": "n_pay_rates",
      "sourceHandle": "p1",
      "targetHandle": null
    },
    {
      "id": "e68",
      "source": "n_pay_menu",
      "target": "n_pay_methods",
      "sourceHandle": "p2",
      "targetHandle": null
    },
    {
      "id": "e69",
      "source": "n_pay_menu",
      "target": "n_pay_acc",
      "sourceHandle": "p3",
      "targetHandle": null
    },
    {
      "id": "e70",
      "source": "n_pay_menu",
      "target": "n_menu",
      "sourceHandle": "p4",
      "targetHandle": null
    },
    {
      "id": "e71",
      "source": "n_pay_rates",
      "target": "n_pay_back",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e72",
      "source": "n_pay_methods",
      "target": "n_pay_back",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e73",
      "source": "n_pay_acc",
      "target": "n_pay_ai",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e74",
      "source": "n_pay_ai",
      "target": "n_pay_back",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e75",
      "source": "n_pay_back",
      "target": "n_pay_menu",
      "sourceHandle": "pb1",
      "targetHandle": null
    },
    {
      "id": "e76",
      "source": "n_pay_back",
      "target": "n_handoff",
      "sourceHandle": "pb2",
      "targetHandle": null
    },
    {
      "id": "e77",
      "source": "n_pay_back",
      "target": "n_menu",
      "sourceHandle": "pb3",
      "targetHandle": null
    },
    {
      "id": "e78",
      "source": "n_status",
      "target": "n_status_check",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e79",
      "source": "n_status_check",
      "target": "n_status_ai",
      "sourceHandle": "yes",
      "targetHandle": null
    },
    {
      "id": "e80",
      "source": "n_status_check",
      "target": "n_status_reask",
      "sourceHandle": "no",
      "targetHandle": null
    },
    {
      "id": "e81",
      "source": "n_status_ai",
      "target": "n_delay_status",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e82",
      "source": "n_delay_status",
      "target": "n_status_back",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e83",
      "source": "n_status_reask",
      "target": "n_status_back",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e84",
      "source": "n_status_back",
      "target": "n_waste_menu",
      "sourceHandle": "stb1",
      "targetHandle": null
    },
    {
      "id": "e85",
      "source": "n_status_back",
      "target": "n_handoff",
      "sourceHandle": "stb2",
      "targetHandle": null
    },
    {
      "id": "e86",
      "source": "n_status_back",
      "target": "n_menu",
      "sourceHandle": "stb3",
      "targetHandle": null
    },
    {
      "id": "e87",
      "source": "n_complaint",
      "target": "n_cmp_menu",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e88",
      "source": "n_cmp_menu",
      "target": "n_cmp1",
      "sourceHandle": "c1",
      "targetHandle": null
    },
    {
      "id": "e89",
      "source": "n_cmp_menu",
      "target": "n_cmp2",
      "sourceHandle": "c2",
      "targetHandle": null
    },
    {
      "id": "e90",
      "source": "n_cmp_menu",
      "target": "n_cmp3",
      "sourceHandle": "c3",
      "targetHandle": null
    },
    {
      "id": "e91",
      "source": "n_cmp_menu",
      "target": "n_cmp_other",
      "sourceHandle": "c4",
      "targetHandle": null
    },
    {
      "id": "e92",
      "source": "n_cmp_menu",
      "target": "n_menu",
      "sourceHandle": "c5",
      "targetHandle": null
    },
    {
      "id": "e93",
      "source": "n_cmp1",
      "target": "n_cmp_desc",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e94",
      "source": "n_cmp2",
      "target": "n_cmp_desc",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e95",
      "source": "n_cmp3",
      "target": "n_cmp_desc",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e96",
      "source": "n_cmp_other",
      "target": "n_cmp_desc",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e97",
      "source": "n_cmp_desc",
      "target": "n_cmp_when",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e98",
      "source": "n_cmp_when",
      "target": "n_cmp_done",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e99",
      "source": "n_cmp_done",
      "target": "n_cmp_after",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e100",
      "source": "n_cmp_after",
      "target": "n_handoff",
      "sourceHandle": "ca1",
      "targetHandle": null
    },
    {
      "id": "e101",
      "source": "n_cmp_after",
      "target": "n_menu",
      "sourceHandle": "ca2",
      "targetHandle": null
    },
    {
      "id": "e102",
      "source": "n_faq",
      "target": "n_faq_ai",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e103",
      "source": "n_faq_ai",
      "target": "n_faq_more",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e104",
      "source": "n_faq_more",
      "target": "n_faq",
      "sourceHandle": "f1",
      "targetHandle": null
    },
    {
      "id": "e105",
      "source": "n_faq_more",
      "target": "n_waste_menu",
      "sourceHandle": "f2",
      "targetHandle": null
    },
    {
      "id": "e106",
      "source": "n_faq_more",
      "target": "n_menu",
      "sourceHandle": "f3",
      "targetHandle": null
    },
    {
      "id": "e107",
      "source": "n_handoff",
      "target": "n_end",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "ecn_addr08_n_city",
      "source": "n_addr08",
      "target": "n_city",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "ecn_addr8_n_city",
      "source": "n_addr8",
      "target": "n_city",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "ecn_addr20_n_city",
      "source": "n_addr20",
      "target": "n_city",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "ecn_city_cb1",
      "source": "n_city",
      "target": "n_street",
      "sourceHandle": "cb1",
      "targetHandle": null
    },
    {
      "id": "ecn_city_cb2",
      "source": "n_city",
      "target": "n_street",
      "sourceHandle": "cb2",
      "targetHandle": null
    },
    {
      "id": "ecn_city_cb3",
      "source": "n_city",
      "target": "n_street",
      "sourceHandle": "cb3",
      "targetHandle": null
    },
    {
      "id": "ecn_city_cb4",
      "source": "n_city",
      "target": "n_street",
      "sourceHandle": "cb4",
      "targetHandle": null
    },
    {
      "id": "ecn_city_cb5",
      "source": "n_city",
      "target": "n_street",
      "sourceHandle": "cb5",
      "targetHandle": null
    },
    {
      "id": "ecn_city_cb6",
      "source": "n_city",
      "target": "n_city_other",
      "sourceHandle": "cb6",
      "targetHandle": null
    },
    {
      "id": "ecn_city_cb7",
      "source": "n_city",
      "target": "n_menu",
      "sourceHandle": "cb7",
      "targetHandle": null
    },
    {
      "id": "ecn_city_other_n_street",
      "source": "n_city_other",
      "target": "n_street",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "ecn_street_n_order_date",
      "source": "n_street",
      "target": "n_order_date",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "ecn_kgm_addr_n_city_kgm",
      "source": "n_kgm_addr",
      "target": "n_city_kgm",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "ecn_city_kgm_kb1",
      "source": "n_city_kgm",
      "target": "n_kgm_street",
      "sourceHandle": "kb1",
      "targetHandle": null
    },
    {
      "id": "ecn_city_kgm_kb2",
      "source": "n_city_kgm",
      "target": "n_kgm_street",
      "sourceHandle": "kb2",
      "targetHandle": null
    },
    {
      "id": "ecn_city_kgm_kb3",
      "source": "n_city_kgm",
      "target": "n_kgm_street",
      "sourceHandle": "kb3",
      "targetHandle": null
    },
    {
      "id": "ecn_city_kgm_kb4",
      "source": "n_city_kgm",
      "target": "n_kgm_street",
      "sourceHandle": "kb4",
      "targetHandle": null
    },
    {
      "id": "ecn_city_kgm_kb5",
      "source": "n_city_kgm",
      "target": "n_kgm_street",
      "sourceHandle": "kb5",
      "targetHandle": null
    },
    {
      "id": "ecn_city_kgm_kb6",
      "source": "n_city_kgm",
      "target": "n_city_other_kgm",
      "sourceHandle": "kb6",
      "targetHandle": null
    },
    {
      "id": "ecn_city_kgm_kb7",
      "source": "n_city_kgm",
      "target": "n_menu",
      "sourceHandle": "kb7",
      "targetHandle": null
    },
    {
      "id": "ecn_city_other_kgm_n_kgm_street",
      "source": "n_city_other_kgm",
      "target": "n_kgm_street",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "ecn_kgm_street_n_kgm_items",
      "source": "n_kgm_street",
      "target": "n_kgm_items",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e1",
      "source": "n_start",
      "target": "n_greet",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e2",
      "source": "n_greet",
      "target": "n_menu",
      "sourceHandle": null,
      "targetHandle": null
    },
    {
      "id": "e_x45ondlg",
      "source": "n_menu",
      "target": "n_handoff",
      "sourceHandle": "bm8"
    },
    {
      "id": "e_57o0ari2",
      "source": "n_menu",
      "target": "n_ao_issue",
      "sourceHandle": "b_vhdsgc"
    },
    {
      "id": "es_ao1",
      "source": "n_ao_issue",
      "target": "n_ao_task"
    },
    {
      "id": "es_ao2",
      "source": "n_ao_task",
      "target": "n_menu"
    },
    {
      "id": "es_n_order_b24chk_y",
      "source": "n_order_b24chk",
      "target": "n_order_b24ok",
      "sourceHandle": "yes"
    },
    {
      "id": "es_n_order_b24chk_n",
      "source": "n_order_b24chk",
      "target": "n_order_b24warn",
      "sourceHandle": "no"
    },
    {
      "id": "es_n_order_b24ok_t",
      "source": "n_order_b24ok",
      "target": "n_order_after"
    },
    {
      "id": "es_n_order_b24warn_t",
      "source": "n_order_b24warn",
      "target": "n_order_after"
    },
    {
      "id": "es_n_kgm_b24chk_y",
      "source": "n_kgm_b24chk",
      "target": "n_kgm_b24ok",
      "sourceHandle": "yes"
    },
    {
      "id": "es_n_kgm_b24chk_n",
      "source": "n_kgm_b24chk",
      "target": "n_kgm_b24warn",
      "sourceHandle": "no"
    },
    {
      "id": "es_n_kgm_b24ok_t",
      "source": "n_kgm_b24ok",
      "target": "n_kgm_after"
    },
    {
      "id": "es_n_kgm_b24warn_t",
      "source": "n_kgm_b24warn",
      "target": "n_kgm_after"
    }
  ]
};

/** Клон для применения шаблона (модульные данные остаются нетронутыми) */
export function cloneSiteFlow(): Flow {
  return JSON.parse(JSON.stringify(SITE_FLOW)) as Flow;
}
