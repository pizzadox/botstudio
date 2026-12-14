'use client';

import { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useReactFlow,
  type EdgeProps,
} from '@xyflow/react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Ребро сценария с подписью и кнопкой разрыва связи.
 *
 * Раньше связь можно было удалить только клавишей Delete (на тач-экранах
 * недоступно, в конструкторе не было ни одной кнопки) и не было видно,
 * какая точка узла к какому ответу ведёт. Теперь:
 *  - на середине ребра чип с подписью: текст кнопки-источника (для узлов
 *    «Кнопки») или «да»/«нет» (для условия);
 *  - рядом кнопка ✕ — разрывает связь в один клик/тап (удаление идёт через
 *    deleteElements → onEdgesChange, т.е. помечает сценарий «грязным» и
 *    попадает в автосохранение, как удаление с клавиатуры).
 */
export interface FlowEdgeData extends Record<string, unknown> {
  label?: string;
}

export const FlowEdge = memo(function FlowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps) {
  const { deleteElements } = useReactFlow();
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetPosition,
    targetX,
    targetY,
  });
  const label = (data as FlowEdgeData | undefined)?.label;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke: selected ? 'hsl(var(--primary))' : undefined,
          strokeWidth: selected ? 2.5 : 1.75,
        }}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan absolute flex items-center gap-1"
          style={{
            transform: `translate(-50%,-50%) translate(${labelX}px,${labelY}px)`,
          }}
        >
          {label && (
            <span
              className="max-w-28 truncate rounded-full border bg-background px-1.5 py-0.5 text-[10px] leading-tight text-muted-foreground shadow-sm"
              title={label}
            >
              {label}
            </span>
          )}
          <button
            type="button"
            aria-label="Разорвать связь"
            title="Разорвать связь"
            onClick={() => {
              // через deleteElements: изменение придёт в onEdgesChange → markDirty → автосейв
              void deleteElements({ edges: [{ id }] });
            }}
            className={cn(
              'flex h-5 w-5 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm transition-colors',
              'hover:border-destructive/60 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-95',
              selected && 'border-primary/60 text-primary'
            )}
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        </div>
      </EdgeLabelRenderer>
    </>
  );
});

export const flowEdgeTypes = { flowEdge: FlowEdge };
