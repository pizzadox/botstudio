// IMP-34-B24-06: фронт (orders-view.tsx, syncB24) вызывает адрес с суффиксом /lead —
// POST /api/bots/{botId}/orders/{orderId}/bitrix24/lead. Реализация лежит на уровне выше
// (../route.ts, тот же обработчик доступен и без суффикса); здесь только реэкспорт.
export { POST } from '../route';
