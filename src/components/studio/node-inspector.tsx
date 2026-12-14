'use client';

import type { ComponentProps } from 'react';
import { useEffect, useState } from 'react';
import {
  Building2,
  CircleHelp,
  ClipboardList,
  MessageCircleWarning,
  MousePointerClick,
  Plus,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '@/lib/client-api';
import type { ConditionOp, FlowButton, FlowNode, FlowNodeData } from '@/lib/flow-types';
import { CONDITION_OP_LABELS, NODE_META } from '@/lib/flow-types';
import { NODE_DARK, NODE_ICONS } from './flow-node';
import VariablePicker from './variable-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

function randomId() {
  return Math.random().toString(36).slice(2, 8);
}

// IMP-FE21-20: лимит и счётчик длины текстовых полей блоков
const MAX_TEXT_LEN = 4000;

// IMP-34-D14: типографический пол — подсказки инспектора переведены с 11px на text-xs (12px);
// 11px остаётся только у счётчиков (tabular-nums) — это данные, не текст.
function CharCounter({ length }: { length: number }) {
  const nearLimit = length > MAX_TEXT_LEN * 0.9;
  return (
    <p
      aria-live="polite"
      className={cn(
        'text-[11px] tabular-nums',
        nearLimit ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'
      )}
    >
      {length}/{MAX_TEXT_LEN}
    </p>
  );
}

/** Текстовое поле блока с лимитом 4000 и счётчиком (IMP-FE21-20) */
function BoundedTextarea(props: ComponentProps<typeof Textarea>) {
  const { value, ...rest } = props;
  const len = typeof value === 'string' ? value.length : 0;
  return (
    <div className="space-y-1">
      <Textarea {...rest} value={value} maxLength={MAX_TEXT_LEN} />
      {len > 0 && <CharCounter length={len} />}
    </div>
  );
}

/** IMP-FE21-13: «Пауза, секунд» — жёсткий кламп 0..3, только цифры */
const clampSeconds = (raw: string, fallback: number): number => {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(3, Math.max(0, n));
};

/** IMP-FE21-13: мягкая live-валидация JSON-тела (не блокирует сохранение) */
function isLikelyJson(value: string): boolean {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

// ─── 9-a: Bitrix24 — справочник сотрудников для Select «Ответственный» ─────────

type B24EmployeeOption = { b24UserId: number; name: string; position: string | null; pinned: boolean };
type B24DirectoryState = { loading: boolean; connected: boolean; employees: B24EmployeeOption[] };

/**
 * 9-a: сотрудники портала (GET /api/b24/employees, pinned первыми) + факт подключения
 * интеграции (GET /api/b24/integration — чтобы отличить «не подключено» от «справочник пуст»).
 * Данные уровня аккаунта: грузятся один раз, когда инспектор показан для message-узла.
 * Ошибка загрузки не тостится — секция просто покажет предупреждение о подключении.
 */
function useB24Directory(enabled: boolean): B24DirectoryState {
  const [state, setState] = useState<B24DirectoryState>({ loading: true, connected: false, employees: [] });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      try {
        const [int, emp] = await Promise.all([
          api<{ integration: { id: string } | null }>('/api/b24/integration'),
          api<{ employees: B24EmployeeOption[] }>('/api/b24/employees'),
        ]);
        if (cancelled) return;
        setState({
          loading: false,
          connected: !!int.integration,
          employees: Array.isArray(emp.employees) ? emp.employees : [],
        });
      } catch {
        if (!cancelled) setState({ loading: false, connected: false, employees: [] });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return state;
}

/** 9-a: «Срок (дней)» задачи — целое 0..365; пустое поле → undefined (срока нет) */
const clampDeadlineDays = (raw: string): number | undefined => {
  if (raw.trim() === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(365, Math.max(0, Math.trunc(n)));
};

export default function NodeInspector({
  node,
  flowNodes,
  onChange,
  onDelete,
  onClose,
}: {
  node: FlowNode;
  /** 5-a: все узлы сценария — источник «Переменных сценария» для пикера вставки */
  flowNodes: FlowNode[];
  onChange: (patch: Partial<FlowNodeData>) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const meta = NODE_META[node.type];
  const Icon = NODE_ICONS[node.type];
  const d = node.data;
  // 9-a: справочник Bitrix24 нужен только на message-узле (секция «Задача Bitrix24»)
  const isMessage = node.type === 'message';
  const b24 = useB24Directory(isMessage);

  // 9-a: «Подключите Bitrix24» — инспектор не знает о навигации; тот же window-event,
  // что bstudio:open-orders (слушатель в app-root → setView('b24')). На мобиле шит закрываем.
  const openB24View = () => {
    onClose();
    window.dispatchEvent(new Event('bstudio:open-b24'));
  };

  return (
    // IMP-28-FEB: корень инспектора прозрачный (стекло даёт обёртка-колонка/Sheet)
    // IMP-34-D12: flex-1 вместо h-full — в нижнем шите над инспектором лежит drag-handle,
    // h-full переполнял бы шит; десктопная обёртка — flex-колонка на всю высоту
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b p-3">
        <div
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
            meta.bg,
            meta.color,
            NODE_DARK[node.type].bg,
            NODE_DARK[node.type].text
          )}
        >
          <Icon className="h-4 w-4" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{d.label || meta.title}</div>
          <div className="text-xs text-muted-foreground">Настройки блока</div>
        </div>
        {/* IMP-34-D17: размер icon-кнопки задаёт примитив buttonVariants */}
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Закрыть"
          aria-keyshortcuts="Escape"
          title="Закрыть (Esc)"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* ФИКС-ПАНЕЛИ: plain div вместо ScrollArea — Radix viewport без min-h-0
          растёт до высоты контента (скролл не появлялся, низ уходил за экран),
          а table-режим обрезал контент справа. Эталон — inbox-view.tsx:1497. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-4 p-4">
          <div className="space-y-2">
            <Label htmlFor="insp-label" className="text-xs font-medium">Название блока</Label>
            <Input
              id="insp-label"
              placeholder={meta.title}
              value={d.label ?? ''}
              onChange={(e) => onChange({ label: e.target.value })}
            />
          </div>

          {(node.type === 'message' || node.type === 'question' || node.type === 'handoff') && (
            <div className="space-y-2">
              {/* 5-a: пикер переменных в строке Label — вставка в конец текста */}
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="insp-text" className="text-xs font-medium">
                  {node.type === 'question' ? 'Текст вопроса' : 'Текст сообщения'}
                </Label>
                <VariablePicker
                  flowNodes={flowNodes}
                  onInsert={(tpl) => onChange({ text: (d.text ?? '') + tpl })}
                />
              </div>
              <BoundedTextarea
                id="insp-text"
                rows={4}
                placeholder="Что напечатать пользователю? Можно использовать {{переменная}}"
                value={d.text ?? ''}
                onChange={(e) => onChange({ text: e.target.value })}
              />
            </div>
          )}

          {node.type === 'message' && (
            /* IMP-28-FEB: вложенная группа «Создать заявку» — стекло */
            <div className="glass space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1 text-sm font-medium">
                  <ClipboardList className="h-3.5 w-3.5" aria-hidden /> Создать заявку
                </Label>
                <Switch
                  // IMP-33-01: Switch не связан с Label — aria-label = текст видимой Label
                  aria-label="Создать заявку"
                  checked={!!d.createOrder}
                  onCheckedChange={(v) =>
                    onChange({
                      createOrder: v
                        ? {
                            type: 'waste' as const,
                            // IMP-25-28: добавились имя клиента и город
                            nameVar: 'name',
                            phoneVar: 'phone',
                            cityVar: 'city',
                            addressVar: 'address',
                            dateVar: 'date',
                          }
                        : undefined,
                    })
                  }
                />
              </div>
              {d.createOrder && (
                <div className="space-y-3 pt-1">
                  <div className="space-y-2">
                    <Label className="text-xs font-medium text-muted-foreground">Тип заявки</Label>
                    <Select
                      value={d.createOrder.type ?? 'waste'}
                      onValueChange={(v) =>
                        onChange({
                          createOrder: { ...d.createOrder, type: v as 'waste' | 'kgm' | 'other' },
                        })
                      }
                    >
                      <SelectTrigger
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Тип заявки"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="waste">🚛 Вывоз отходов</SelectItem>
                        <SelectItem value="kgm">📦 Вывоз КГМ</SelectItem>
                        <SelectItem value="other">📋 Другое</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: адрес</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: адрес"
                        value={d.createOrder.addressVar ?? ''}
                        placeholder="address"
                        onChange={(e) =>
                          onChange({
                            createOrder: { ...d.createOrder, addressVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: телефон</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: телефон"
                        value={d.createOrder.phoneVar ?? ''}
                        placeholder="phone"
                        onChange={(e) =>
                          onChange({
                            createOrder: { ...d.createOrder, phoneVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                    {/* IMP-25-28: имя клиента (пусто — контакт диалога) и город обслуживания */}
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: имя</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: имя"
                        value={d.createOrder.nameVar ?? ''}
                        placeholder="name"
                        onChange={(e) =>
                          onChange({
                            createOrder: { ...d.createOrder, nameVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: город</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: город"
                        value={d.createOrder.cityVar ?? ''}
                        placeholder="city"
                        onChange={(e) =>
                          onChange({
                            createOrder: { ...d.createOrder, cityVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: дата</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: дата"
                        value={d.createOrder.dateVar ?? ''}
                        placeholder="date"
                        onChange={(e) =>
                          onChange({
                            createOrder: { ...d.createOrder, dateVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: объём/состав</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: объём/состав"
                        value={d.createOrder.sizeVar ?? ''}
                        placeholder="container"
                        onChange={(e) =>
                          onChange({
                            createOrder: { ...d.createOrder, sizeVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                  </div>
                  {/* IMP-27-05: автоназначение экипажа по городу заявки (opt-in,
                      undefined → false — старые сценарии без поля не падают).
                      Паттерн Switch-строки как у «Память диалога» (:605-617):
                      bordered-ряд p-3 даёт тач ≥44px и на мобиле. */}
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <div>
                      <Label htmlFor="insp-auto-crew" className="text-sm">
                        Экипаж автоматически
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Назначить экипаж по городу заявки (если найден)
                      </p>
                    </div>
                    <Switch
                      id="insp-auto-crew"
                      aria-label="Экипаж автоматически"
                      checked={d.createOrder?.autoAssignCrew === true}
                      onCheckedChange={(v) =>
                        onChange({
                          createOrder: { ...d.createOrder, autoAssignCrew: v },
                        })
                      }
                    />
                  </div>
                  {/* Автопередача заявки в CRM Bitrix24: лид создаётся сразу после заявки */}
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <div>
                      <Label htmlFor="insp-auto-b24" className="text-sm">
                        В Битрикс24 CRM автоматически
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Лид создастся сразу — номер в {'{{order.b24_lead}}'}
                      </p>
                    </div>
                    <Switch
                      id="insp-auto-b24"
                      aria-label="В Битрикс24 CRM автоматически"
                      checked={d.createOrder?.autoB24Lead === true}
                      onCheckedChange={(v) =>
                        onChange({
                          createOrder: { ...d.createOrder, autoB24Lead: v },
                        })
                      }
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Перед показом сообщения бот создаст заявку с номером — он подставится в {'{{order.number}}'}. Заявка появится в разделе «Заявки» на карте.
                  </p>
                </div>
              )}
            </div>
          )}

          {isMessage && (
            /* 9-a: вложенная группа «Задача Bitrix24» — стекло; идёт после блока заявки */
            <div className="glass space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1 text-sm font-medium">
                  <Building2 className="h-3.5 w-3.5" aria-hidden /> Задача Bitrix24
                </Label>
                <Switch
                  // IMP-33-01: Switch не связан с Label — aria-label = текст видимой Label
                  aria-label="Создать задачу Bitrix24"
                  checked={!!d.createTask}
                  onCheckedChange={(v) => onChange({ createTask: v ? {} : undefined })}
                />
              </div>
              {d.createTask && (
                <div className="space-y-3 pt-1">
                  {!b24.loading && !b24.connected && (
                    <div
                      role="status"
                      className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs leading-relaxed text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                    >
                      Подключите Bitrix24 в разделе интеграции, чтобы выбирать ответственных.{' '}
                      <button
                        type="button"
                        onClick={openB24View}
                        className="rounded font-medium underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Открыть раздел Bitrix24
                      </button>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label className="text-xs font-medium text-muted-foreground">Ответственный</Label>
                    {/* Ответственного может не быть в справочнике (сотрудник деактивирован / ещё не
                        загружен) — тогда показываем отдельный пункт, чтобы Select не был «пустым» */}
                    <Select
                      value={
                        d.createTask.responsibleId != null ? String(d.createTask.responsibleId) : 'auto'
                      }
                      onValueChange={(v) =>
                        onChange({
                          createTask: { ...d.createTask, responsibleId: v === 'auto' ? undefined : Number(v) },
                        })
                      }
                    >
                      <SelectTrigger className="h-9" aria-label="Ответственный">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Не назначен (по умолчанию)</SelectItem>
                        {b24.employees.map((emp) => (
                          <SelectItem key={emp.b24UserId} value={String(emp.b24UserId)}>
                            {emp.name}
                            {emp.position ? ` · ${emp.position}` : ''}
                          </SelectItem>
                        ))}
                        {d.createTask.responsibleId != null &&
                          !b24.employees.some((e) => e.b24UserId === d.createTask?.responsibleId) && (
                            <SelectItem value={String(d.createTask.responsibleId)}>
                              Сотрудник #{d.createTask.responsibleId} (нет в справочнике)
                            </SelectItem>
                          )}
                      </SelectContent>
                    </Select>
                    {b24.loading && (
                      <p className="text-xs text-muted-foreground" role="status">
                        Загружаем сотрудников портала…
                      </p>
                    )}
                    {!b24.loading && b24.connected && b24.employees.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        Справочник пуст — нажмите «Синхронизировать» в разделе Bitrix24.
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs font-medium text-muted-foreground">Название задачи</Label>
                      <VariablePicker
                        flowNodes={flowNodes}
                        onInsert={(tpl) =>
                          onChange({
                            createTask: { ...d.createTask, title: (d.createTask?.title ?? '') + tpl },
                          })
                        }
                      />
                    </div>
                    <Input
                      className="h-9"
                      // IMP-33-01: aria-label = текст видимой Label
                      aria-label="Название задачи"
                      placeholder="Перезвонить клиенту — можно {{переменные}}"
                      value={d.createTask.title ?? ''}
                      onChange={(e) =>
                        onChange({ createTask: { ...d.createTask, title: e.target.value || undefined } })
                      }
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs font-medium text-muted-foreground">Описание</Label>
                      <VariablePicker
                        flowNodes={flowNodes}
                        onInsert={(tpl) =>
                          onChange({
                            createTask: { ...d.createTask, description: (d.createTask?.description ?? '') + tpl },
                          })
                        }
                      />
                    </div>
                    <Textarea
                      rows={3}
                      // IMP-33-01: aria-label = текст видимой Label
                      aria-label="Описание задачи"
                      placeholder="Клиент {{name}}, телефон {{phone}}. Можно {{переменные}}"
                      value={d.createTask.description ?? ''}
                      onChange={(e) =>
                        onChange({ createTask: { ...d.createTask, description: e.target.value || undefined } })
                      }
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Приоритет</Label>
                      <Select
                        value={String(d.createTask.priority ?? 2)}
                        onValueChange={(v) =>
                          onChange({ createTask: { ...d.createTask, priority: Number(v) as 1 | 2 | 3 } })
                        }
                      >
                        <SelectTrigger className="h-9" aria-label="Приоритет">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1">Низкий</SelectItem>
                          <SelectItem value="2">Средний</SelectItem>
                          <SelectItem value="3">Высокий</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Срок (дней)</Label>
                      <Input
                        className="h-9"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={365}
                        step={1}
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Срок в днях"
                        placeholder="например: 3"
                        value={d.createTask.deadlineDays ?? ''}
                        onChange={(e) =>
                          onChange({ createTask: { ...d.createTask, deadlineDays: clampDeadlineDays(e.target.value) } })
                        }
                      />
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    После создания в тексте блока доступны {'{{task.id}}'}, {'{{task.responsible}}'} и{' '}
                    {'{{task.link}}'}.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* IMP-25-28: редактор жалобной ветки — createComplaint на message-узле */}
          {node.type === 'message' && (
            /* IMP-28-FEB: вложенная группа «Создать жалобу» — стекло */
            <div className="glass space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1 text-sm font-medium">
                  <MessageCircleWarning className="h-3.5 w-3.5" aria-hidden /> Создать жалобу
                </Label>
                <Switch
                  // IMP-33-01: Switch не связан с Label — aria-label = текст видимой Label
                  aria-label="Создать жалобу"
                  checked={!!d.createComplaint}
                  onCheckedChange={(v) =>
                    onChange({
                      createComplaint: v ? { type: 'other' as const } : undefined,
                    })
                  }
                />
              </div>
              {d.createComplaint && (
                <div className="space-y-3 pt-1">
                  <div className="space-y-2">
                    <Label className="text-xs font-medium text-muted-foreground">Тип жалобы</Label>
                    <Select
                      value={d.createComplaint.type ?? 'other'}
                      onValueChange={(v) =>
                        onChange({
                          createComplaint: {
                            ...d.createComplaint,
                            type: v as 'no_pickup' | 'damaged' | 'overflow' | 'other',
                          },
                        })
                      }
                    >
                      <SelectTrigger
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Тип жалобы"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="no_pickup">🚫 Не вывезли</SelectItem>
                        <SelectItem value="damaged">💥 Повреждён контейнер</SelectItem>
                        <SelectItem value="overflow">🗑 Площадка переполнена</SelectItem>
                        <SelectItem value="other">📋 Другое</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Если задана переменная типа — значение из неё важнее фиксированного.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: тип</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: тип"
                        value={d.createComplaint.typeVar ?? ''}
                        placeholder="cmp_type"
                        onChange={(e) =>
                          onChange({
                            createComplaint: { ...d.createComplaint, typeVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: описание</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: описание"
                        value={d.createComplaint.descriptionVar ?? ''}
                        placeholder="cmp_desc"
                        onChange={(e) =>
                          onChange({
                            createComplaint: { ...d.createComplaint, descriptionVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: когда</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: когда"
                        value={d.createComplaint.whenVar ?? ''}
                        placeholder="cmp_when"
                        onChange={(e) =>
                          onChange({
                            createComplaint: { ...d.createComplaint, whenVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: адрес</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: адрес"
                        value={d.createComplaint.addressVar ?? ''}
                        placeholder="cmp_address"
                        onChange={(e) =>
                          onChange({
                            createComplaint: { ...d.createComplaint, addressVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">Перем.: город</Label>
                      <Input
                        className="h-9"
                        // IMP-33-01: aria-label = текст видимой Label
                        aria-label="Перем.: город"
                        value={d.createComplaint.cityVar ?? ''}
                        placeholder="cmp_city"
                        onChange={(e) =>
                          onChange({
                            createComplaint: { ...d.createComplaint, cityVar: e.target.value.replace(/\s/g, '_') },
                          })
                        }
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Бот зарегистрирует жалобу — номер подставится в {'{{complaint.number}}'} и появится в разделе «Обращения». Без переменной описания берётся текст этого сообщения.
                  </p>
                </div>
              )}
            </div>
          )}

          {node.type === 'question' && (
            <div className="space-y-2">
              <Label htmlFor="insp-var" className="flex items-center gap-1 text-xs font-medium">
                <CircleHelp className="h-3.5 w-3.5" aria-hidden /> Сохранить ответ в переменную
              </Label>
              <Input
                id="insp-var"
                placeholder="например: имя"
                value={d.variable ?? ''}
                onChange={(e) => onChange({ variable: e.target.value.replace(/\s/g, '_') })}
              />
              <p className="text-xs text-muted-foreground">
                Ответ пользователя будет доступен как {'{{'}
                {d.variable || 'имя'}
                {'}}'} в следующих блоках.
              </p>
              <div className="space-y-2 border-t pt-3">
                <Label htmlFor="insp-validate" className="flex items-center gap-1 text-xs font-medium">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Проверка ответа
                </Label>
                <Select
                  value={d.validate ?? 'none'}
                  onValueChange={(v) => {
                    const validate = v === 'none' ? undefined : (v as 'phone' | 'address');
                    // 9-a: поиск клиента в CRM привязан к телефону — при другой проверке флаг снимаем
                    onChange(validate === 'phone' ? { validate } : { validate, lookupB24: undefined });
                  }}
                >
                  <SelectTrigger id="insp-validate" className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Без проверки</SelectItem>
                    <SelectItem value="phone">📞 Телефон (10–11 цифр)</SelectItem>
                    <SelectItem value="address">📍 Адрес (есть на карте)</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  При ошибке бот переспросит. Пользователь может написать «пропустить».
                </p>
                {/* 9-a: поиск клиента в CRM — только для вопроса-телефона (bordered-ряд как «Экипаж автоматически»:
                    тач ≥44px на мобиле). После ответа заполняет {{b24.contact_name}} и {{b24.company}}. */}
                {d.validate === 'phone' && (
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <div className="min-w-0">
                      <Label htmlFor="insp-lookup-b24" className="text-sm">
                        Искать клиента в Bitrix24 CRM
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        После телефона ищет контакт в CRM и заполняет {'{{b24.contact_name}}'} и{' '}
                        {'{{b24.company}}'}
                      </p>
                    </div>
                    <Switch
                      id="insp-lookup-b24"
                      aria-label="Искать клиента в Bitrix24 CRM"
                      checked={d.lookupB24 === true}
                      onCheckedChange={(v) => onChange({ lookupB24: v ? true : undefined })}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {node.type === 'buttons' && (
            <>
              <div className="space-y-2">
                <Label htmlFor="insp-btn-text" className="text-xs font-medium">Текст меню</Label>
                <BoundedTextarea
                  id="insp-btn-text"
                  rows={2}
                  placeholder="Выберите вариант:"
                  value={d.text ?? ''}
                  onChange={(e) => onChange({ text: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Кнопки (варианты ответа)</Label>
                {(d.buttons ?? []).map((b: FlowButton, i: number) => (
                  <div key={b.id} className="flex items-center gap-2">
                    <Input
                      // IMP-33-01: поля в списке (id неуникальны) — aria-label = текст видимой Label
                      aria-label="Кнопки (варианты ответа)"
                      value={b.text}
                      placeholder={`Кнопка ${i + 1}`}
                      onChange={(e) => {
                        const buttons = [...(d.buttons ?? [])];
                        buttons[i] = { ...b, text: e.target.value };
                        onChange({ buttons });
                      }}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label="Удалить кнопку"
                      onClick={() =>
                        onChange({ buttons: (d.buttons ?? []).filter((x: FlowButton) => x.id !== b.id) })
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() =>
                    onChange({
                      buttons: [...(d.buttons ?? []), { id: `b_${randomId()}`, text: '' }],
                    })
                  }
                >
                  <Plus className="h-4 w-4" /> Добавить кнопку
                </Button>
                <p className="text-xs text-muted-foreground">
                  Каждая кнопка — отдельная точка соединения снизу блока: тяните связь к следующему шагу.
                </p>
                {/* IMP-28-FEB: вложенная группа переменной выбора — стекло */}
                <div className="glass space-y-2 rounded-xl p-3">
                  <Label className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                    <MousePointerClick className="h-3 w-3" aria-hidden /> Сохранить выбор кнопки в переменную
                  </Label>
                  <Input
                    className="h-9"
                    // IMP-33-01: aria-label = текст видимой Label
                    aria-label="Сохранить выбор кнопки в переменную"
                    placeholder="например: container"
                    value={d.saveSelection ?? ''}
                    onChange={(e) => onChange({ saveSelection: e.target.value.replace(/\s/g, '_') })}
                  />
                  <p className="text-xs text-muted-foreground">
                    Текст нажатой кнопки попадёт в переменную — удобно для заявки (объём контейнера).
                  </p>
                </div>
              </div>
            </>
          )}

          {node.type === 'condition' && (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label className="text-xs font-medium">Переменная / значение</Label>
                <Input
                  // IMP-33-01: aria-label = текст видимой Label
                  aria-label="Переменная / значение"
                  placeholder="имя переменной, например имя"
                  value={d.condition?.left ?? ''}
                  onChange={(e) =>
                    onChange({
                      condition: {
                        left: e.target.value,
                        op: d.condition?.op ?? 'eq',
                        right: d.condition?.right ?? '',
                      },
                    })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Оператор</Label>
                <Select
                  value={d.condition?.op ?? 'eq'}
                  onValueChange={(v) =>
                    onChange({
                      condition: {
                        left: d.condition?.left ?? '',
                        op: v as ConditionOp,
                        right: d.condition?.right ?? '',
                      },
                    })
                  }
                >
                  <SelectTrigger
                    // IMP-33-01: aria-label = текст видимой Label
                    aria-label="Оператор"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(CONDITION_OP_LABELS) as ConditionOp[]).map((op) => (
                      <SelectItem key={op} value={op}>
                        {CONDITION_OP_LABELS[op]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Сравнить с</Label>
                <Input
                  // IMP-33-01: aria-label = текст видимой Label
                  aria-label="Сравнить с"
                  placeholder="значение или {{переменная}}"
                  value={d.condition?.right ?? ''}
                  onChange={(e) =>
                    onChange({
                      condition: {
                        left: d.condition?.left ?? '',
                        op: d.condition?.op ?? 'eq',
                        right: e.target.value,
                      },
                    })
                  }
                />
              </div>
              <div className="rounded-lg border bg-muted/40 p-2.5 text-xs leading-relaxed text-muted-foreground">
                Зеленая точка снизу — ветка «Да» (условие выполнено), красная — «Нет».
              </div>
            </div>
          )}

          {node.type === 'ai' && (
            <>
              <div className="space-y-2">
                <Label htmlFor="insp-prompt" className="text-xs font-medium">Инструкция для ИИ (роль бота)</Label>
                <BoundedTextarea
                  id="insp-prompt"
                  rows={4}
                  placeholder="Ты — вежливый бот техподдержки. Отвечай кратко и по делу…"
                  value={d.prompt ?? ''}
                  onChange={(e) => onChange({ prompt: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="insp-knowledge" className="text-xs font-medium">База знаний</Label>
                <BoundedTextarea
                  id="insp-knowledge"
                  rows={6}
                  placeholder={'Часы работы: 9:00–18:00\nДоставка: 2–5 дней\nВозврат: 14 дней'}
                  value={d.knowledge ?? ''}
                  onChange={(e) => onChange({ knowledge: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  ИИ будет отвечать на вопросы, опираясь на этот текст.
                </p>
              </div>
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <Label htmlFor="insp-memory" className="text-sm">
                    Память диалога
                  </Label>
                  <p className="text-xs text-muted-foreground">Учитывать историю переписки</p>
                </div>
                <Switch
                  id="insp-memory"
                  checked={d.useMemory !== false}
                  onCheckedChange={(v) => onChange({ useMemory: v })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <Label htmlFor="insp-bot-kb" className="text-sm">
                    База знаний ассистента
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Дополнить ответ записями из раздела «ИИ-ассистент»
                  </p>
                </div>
                <Switch
                  id="insp-bot-kb"
                  checked={d.useBotKnowledge !== false}
                  onCheckedChange={(v) => onChange({ useBotKnowledge: v })}
                />
              </div>
            </>
          )}

          {node.type === 'http' && (
            <>
              <div className="space-y-2">
                <Label htmlFor="insp-url" className="text-xs font-medium">URL запроса</Label>
                <Input
                  id="insp-url"
                  placeholder="https://api.example.com/hook"
                  value={d.url ?? ''}
                  onChange={(e) => onChange({ url: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium">Метод</Label>
                <Select
                  value={d.method ?? 'GET'}
                  onValueChange={(v) => onChange({ method: v })}
                >
                  <SelectTrigger
                    // IMP-33-01: aria-label = текст видимой Label
                    aria-label="Метод"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {d.method !== 'GET' && (
                <div className="space-y-2">
                  <Label htmlFor="insp-body" className="text-xs font-medium">Тело запроса (JSON)</Label>
                  <Textarea
                    id="insp-body"
                    rows={4}
                    placeholder={'{"name": "{{имя}}"}'}
                    value={d.body ?? ''}
                    onChange={(e) => onChange({ body: e.target.value })}
                  />
                  {(d.body ?? '').trim().length > 0 && !isLikelyJson((d.body ?? '').trim()) && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      Некорректный JSON — будет сохранён как есть
                    </p>
                  )}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Статус ответа сохранится в переменную {'{{__http_status}}'}.
              </p>
            </>
          )}

          {node.type === 'delay' && (
            <div className="space-y-2">
              <Label htmlFor="insp-sec" className="text-xs font-medium">Пауза, секунд (до 3)</Label>
              <Input
                id="insp-sec"
                type="text"
                inputMode="numeric"
                maxLength={1}
                aria-describedby="insp-sec-hint"
                value={d.seconds ?? 1}
                onChange={(e) => {
                  const next = clampSeconds(e.target.value, d.seconds ?? 1);
                  if (next !== (d.seconds ?? 1)) onChange({ seconds: next });
                }}
                onBlur={(e) => {
                  // Кламп на blur: если значение не менялось — ничего не трогаем (лишний «unsaved» не ставим)
                  const next = clampSeconds(e.target.value, d.seconds ?? 1);
                  if (next !== (d.seconds ?? 1)) onChange({ seconds: next });
                }}
              />
              <p id="insp-sec-hint" className="text-xs text-muted-foreground">
                От 0 до 3 секунд — целое число.
              </p>
            </div>
          )}

          {node.type === 'start' && (
            <div className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              <Settings2 className="mt-0.5 h-4 w-4 shrink-0" />
              Стартовый блок — точка входа. Любое первое сообщение пользователя запускает сценарий
              отсюда.
            </div>
          )}

          {node.type === 'end' && (
            <div className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              Финальный блок. После него диалог завершается, а состояние сбрасывается — следующий
              вопрос начнёт сценарий заново.
            </div>
          )}
        </div>
      </div>

      <div className="border-t p-3">
        <Button
          variant="outline"
          className="w-full text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={onDelete}
          disabled={node.type === 'start'}
        >
          <Trash2 className="h-4 w-4" />
          {node.type === 'start' ? 'Стартовый блок нельзя удалить' : 'Удалить блок'}
        </Button>
      </div>
    </div>
  );
}
