// Генератор шаблона «Для сайта» из копии конструктора бота MAX (Экосити).
// Запуск: bun download/build-site-template.ts
// Результат: src/lib/flow-templates-site.ts (экспорт SITE_FLOW / cloneSiteFlow)
import { readFileSync, writeFileSync } from 'fs';
import type { Flow, FlowEdge, FlowNode } from '../src/lib/flow-types';

type RawFlow = { nodes: FlowNode[]; edges: FlowEdge[] };

const dump = JSON.parse(readFileSync('download/max-bot-flow.json', 'utf8')) as {
  flow: RawFlow;
};
const flow: RawFlow = JSON.parse(JSON.stringify(dump.flow));

const nodes = new Map(flow.nodes.map((n) => [n.id, n]));
const edges = flow.edges;

const mustNode = (id: string): FlowNode => {
  const n = nodes.get(id);
  if (!n) throw new Error(`node ${id} not found`);
  return n;
};

// ─── 1. Приветствие: убрать пустой createTask ({}), оставшийся от тестов ──────
const greet = mustNode('n_greet');
delete greet.data.createTask;

// ─── 2. Главное меню: «Оператор» → handoff, «Абонентский отдел» → вопрос ──────
const idxBm8 = edges.findIndex((e) => e.id === 'e_x45ondlg'); // bm8 «Оператор» → task
if (idxBm8 < 0) throw new Error('edge e_x45ondlg not found');
edges[idxBm8] = { id: 'e_x45ondlg', source: 'n_menu', target: 'n_handoff', sourceHandle: 'bm8' };

const idxBvh = edges.findIndex((e) => e.id === 'e_57o0ari2'); // b_vhdsgc → task
if (idxBvh < 0) throw new Error('edge e_57o0ari2 not found');
edges[idxBvh] = { id: 'e_57o0ari2', source: 'n_menu', target: 'n_ao_issue', sourceHandle: 'b_vhdsgc' };

// ─── 3. Ветка абонентского отдела: вопрос → задача B24 → меню ─────────────────
const testNode = mustNode('n_iw64cb7u');
const aoBase = { x: testNode.position.x, y: testNode.position.y };
flow.nodes = flow.nodes.filter((n) => n.id !== 'n_iw64cb7u');

const aoIssue: FlowNode = {
  id: 'n_ao_issue',
  type: 'question',
  position: aoBase,
  data: {
    label: 'Вопрос специалисту',
    text: '🧾 Опишите ваш вопрос для абонентского отдела (лицевой счёт, начисления, документы):',
    variable: 'ao_issue',
  },
};
const aoTask: FlowNode = {
  id: 'n_ao_task',
  type: 'message',
  position: { x: aoBase.x, y: aoBase.y + 140 },
  data: {
    label: 'Задача B24 · абон. отдел',
    text:
      '✅ Задача №{{task.id}} создана — ответственный: {{task.responsible}}.\n' +
      'Ответ специалиста придёт прямо в этот чат. Обычно отвечаем в течение рабочего дня.',
    createTask: {
      responsibleId: 182,
      title: 'Абон. отдел: вопрос клиента {{client.name}}',
      description:
        'Вопрос клиента из чата на сайте:\n{{ao_issue}}\n\nИмя: {{client.name}}\nТелефон: {{client.phone}}\nЛицевой счёт: {{account}}\nЗаявка: №{{order.number}}',
      priority: 2,
      deadlineDays: 1,
      clientNameVar: 'client.name',
      clientPhoneVar: 'client.phone',
    },
  },
};
flow.nodes.push(aoIssue, aoTask);
edges.push(
  { id: 'es_ao1', source: 'n_ao_issue', target: 'n_ao_task' },
  { id: 'es_ao2', source: 'n_ao_task', target: 'n_menu' }
);

// ─── 4. Заявки: CRM-опознание по телефону + автолид B24 + отчёт о передаче ────
interface B24Chain {
  done: string;
  after: string;
  afterEdgeId: string;
  chk: string;
  ok: string;
  warn: string;
  x: number;
  yDone: number;
  yAfter: number;
}

function wireB24Report(c: B24Chain) {
  const done = mustNode(c.done);
  // CRM-опознание по телефону и автолид
  done.data.createOrder = { ...done.data.createOrder, autoB24Lead: true };
  if (!done.data.createOrder.nameVar) done.data.createOrder.nameVar = 'client.name';
  // Вставка проверки передачи в CRM между «заявка принята» и «что-нибудь ещё»
  const chkEdgeIdx = edges.findIndex((e) => e.id === c.afterEdgeId);
  if (chkEdgeIdx < 0) throw new Error(`edge ${c.afterEdgeId} not found`);
  edges[chkEdgeIdx] = { id: c.afterEdgeId, source: c.done, target: c.chk };
  edges.push(
    { id: `es_${c.chk}_y`, source: c.chk, target: c.ok, sourceHandle: 'yes' },
    { id: `es_${c.chk}_n`, source: c.chk, target: c.warn, sourceHandle: 'no' },
    { id: `es_${c.ok}_t`, source: c.ok, target: c.after },
    { id: `es_${c.warn}_t`, source: c.warn, target: c.after }
  );
  flow.nodes.push(
    {
      id: c.chk,
      type: 'condition',
      position: { x: c.x, y: c.yDone + 150 },
      data: { label: 'Передана в CRM?', condition: { left: '{{order.b24_lead}}', op: 'not_empty', right: '' } },
    },
    {
      id: c.ok,
      type: 'message',
      position: { x: c.x - 300, y: c.yAfter },
      data: {
        label: 'Заявка в Битрикс24',
        text:
          '🧾 Заявка №{{order.number}} передана в CRM Битрикс24 (лид №{{order.b24_lead}}).\n' +
          'Специалист свяжется с вами по номеру {{phone}}.',
      },
    },
    {
      id: c.warn,
      type: 'message',
      position: { x: c.x + 300, y: c.yAfter },
      data: {
        label: 'CRM недоступна',
        text:
          '📋 Заявка №{{order.number}} принята.\n' +
          'Передать её в Битрикс24 сразу не удалось — оператор отправит заявку вручную, ничего теряться не будет.',
      },
    }
  );
}

const orderDone = mustNode('n_order_done');
const orderAfter = mustNode('n_order_after');
wireB24Report({
  done: 'n_order_done',
  after: 'n_order_after',
  afterEdgeId: 'e29',
  chk: 'n_order_b24chk',
  ok: 'n_order_b24ok',
  warn: 'n_order_b24warn',
  x: orderDone.position.x,
  yDone: orderDone.position.y,
  yAfter: orderAfter.position.y,
});

const kgmDone = mustNode('n_kgm_done');
const kgmAfter = mustNode('n_kgm_after');
wireB24Report({
  done: 'n_kgm_done',
  after: 'n_kgm_after',
  afterEdgeId: 'e50',
  chk: 'n_kgm_b24chk',
  ok: 'n_kgm_b24ok',
  warn: 'n_kgm_b24warn',
  x: kgmDone.position.x,
  yDone: kgmDone.position.y,
  yAfter: kgmAfter.position.y,
});

// CRM-опознание клиента по телефону в обеих ветках заявки
mustNode('n_order_phone').data.lookupB24 = true;
mustNode('n_kgm_phone').data.lookupB24 = true;

// ─── 5. Статус заявки: подсказать диспетчеру про Bitrix24 ─────────────────────
const statusAi = mustNode('n_status_ai');
statusAi.data.prompt = `${(statusAi.data.prompt ?? '').trim()}\nЗадачи Bitrix24, созданные ботом, синхронизируются с CRM — ответы специалистов приходят клиенту в чат автоматически.`;

// ─── 6. Проверки целостности (кнопки/ветки не должны висеть) ──────────────────
const nodeIds = new Set(flow.nodes.map((n) => n.id));
for (const e of flow.edges) {
  if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) {
    throw new Error(`edge ${e.id}: dangling ${e.source} -> ${e.target}`);
  }
}
for (const n of flow.nodes) {
  if (n.type === 'buttons') {
    for (const b of n.data.buttons ?? []) {
      const wired = flow.edges.some((e) => e.source === n.id && e.sourceHandle === b.id);
      if (!wired) throw new Error(`button ${b.id} of ${n.id} has no edge`);
    }
  }
  if (n.type === 'condition') {
    for (const h of ['yes', 'no']) {
      const wired = flow.edges.some((e) => e.source === n.id && e.sourceHandle === h);
      if (!wired) throw new Error(`condition ${n.id} missing ${h} branch`);
    }
  }
}

const out: Flow = { nodes: flow.nodes, edges: flow.edges };
const serialized = JSON.stringify(out, null, 2);
console.log('nodes:', out.nodes.length, '| edges:', out.edges.length, '| bytes:', serialized.length);

const banner = `// ─── Шаблон «Для сайта» — копия конструктора бота MAX (Экосити) ───────────────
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
export const SITE_FLOW: Flow = ${serialized};

/** Клон для применения шаблона (модульные данные остаются нетронутыми) */
export function cloneSiteFlow(): Flow {
  return JSON.parse(JSON.stringify(SITE_FLOW)) as Flow;
}
`;
writeFileSync('src/lib/flow-templates-site.ts', banner);
console.log('written src/lib/flow-templates-site.ts');
