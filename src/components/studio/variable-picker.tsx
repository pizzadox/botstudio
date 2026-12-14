'use client';

// 5-a: справочник переменных конструктора.
//  VariableCatalog — общий список (поиск + сгруппированные переменные): используется
//  и в пикере вставки (Popover рядом с текстовыми полями инспектора), и в шапке
//  редактора (Sheet-справочник). Источники: переменные сценария (вопросы/меню этого
//  бота — сначала) + SYSTEM_VARIABLE_GROUPS (клиент, заявка, жалоба, задача B24).

import { useMemo, useState } from 'react';
import { Braces, Search } from 'lucide-react';
import type { FlowNode } from '@/lib/flow-types';
import { SYSTEM_VARIABLE_GROUPS } from '@/lib/variables';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface PickerVariable {
  name: string;
  label: string;
}

export interface PickerGroup {
  id: string;
  title: string;
  description?: string;
  vars: PickerVariable[];
}

/**
 * Переменные сценария: у question-узлов data.variable (подпись — label узла или
 * «Вопрос»), у buttons-узлов data.saveSelection (подпись «Выбор меню»).
 * Дубликаты имён схлопываются (первое вхождение). Нет переменных → null (группу
 * не показываем).
 */
export function buildFlowVariableGroup(flowNodes: FlowNode[]): PickerGroup | null {
  const seen = new Set<string>();
  const vars: PickerVariable[] = [];
  for (const n of flowNodes) {
    const raw =
      n.type === 'question' ? n.data.variable : n.type === 'buttons' ? n.data.saveSelection : undefined;
    const name = raw?.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    vars.push({
      name,
      label: n.type === 'question' ? n.data.label?.trim() || 'Вопрос' : 'Выбор меню',
    });
  }
  if (vars.length === 0) return null;
  return {
    id: 'flow',
    title: 'Переменные сценария',
    description: 'Вопросы и меню этого бота',
    vars,
  };
}

/** Каталог переменных: строка поиска + сгруппированный список (моно-имя, серая подпись) */
export function VariableCatalog({
  flowNodes,
  onPick,
  dense = false,
}: {
  flowNodes: FlowNode[];
  /** Клик по переменной — пикер вставляет, справочник копирует */
  onPick: (name: string) => void;
  /** Компактный режим для Popover (max-h-72 вместо 60vh) */
  dense?: boolean;
}) {
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const flow = buildFlowVariableGroup(flowNodes);
    const all: PickerGroup[] = flow ? [flow, ...SYSTEM_VARIABLE_GROUPS] : SYSTEM_VARIABLE_GROUPS;
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all
      .map((g) => ({
        ...g,
        vars: g.vars.filter((v) => v.name.toLowerCase().includes(q) || v.label.toLowerCase().includes(q)),
      }))
      .filter((g) => g.vars.length > 0);
  }, [flowNodes, query]);

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск переменной"
          aria-label="Поиск переменной"
          className="h-9 pl-8 text-sm"
        />
      </div>

      <div className={cn('overflow-y-auto', dense ? 'max-h-72' : 'max-h-[60vh]')}>
        {groups.length === 0 && (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground" role="status">
            Ничего не найдено
          </p>
        )}
        {groups.map((g) => (
          <div key={g.id} className="pb-1">
            <p className="px-2 pt-2 pb-0.5 text-xs font-semibold">
              {g.title}
              {g.description && (
                <span className="ml-1.5 font-normal text-muted-foreground">· {g.description}</span>
              )}
            </p>
            <ul>
              {g.vars.map((v) => (
                <li key={`${g.id}:${v.name}`}>
                  <button
                    type="button"
                    onClick={() => onPick(v.name)}
                    className="flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <code className="shrink-0 font-mono text-xs">{`{{${v.name}}}`}</code>
                    <span className="min-w-0 truncate text-xs text-muted-foreground">{v.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Пикер вставки переменной: Popover с триггером «{{ Переменные» (Braces).
 * Клик по элементу → onInsert(`{{имя}}`) и закрытие. Триггер компактный (h-6,
 * как строка Label) — ставится рядом с подписью текстового поля инспектора.
 */
export default function VariablePicker({
  flowNodes,
  onInsert,
  className,
}: {
  flowNodes: FlowNode[];
  onInsert: (template: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className={cn(
            'h-6 gap-1 px-1.5 text-xs font-normal text-muted-foreground hover:text-foreground',
            className
          )}
          aria-label="Вставить переменную"
          title="Вставить переменную"
        >
          <Braces className="h-3 w-3" aria-hidden />
          {'{{'} Переменные
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={4} className="w-72 p-2">
        <VariableCatalog
          flowNodes={flowNodes}
          dense
          onPick={(name) => {
            onInsert(`{{${name}}}`);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
