'use client';

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * IMP-34-D01: общее пустое состояние студии (инбокс / обращения / реестр КП / каналы):
 * иконка в primary-плитке + заголовок + пояснение, опционально CTA в children.
 * Рецепт перенесён из локальных EmptyState inbox-view / complaints-view / areas-view
 * (glass-карточка поверх общего градиента, m-3/sm:m-4 — внутри scroll-контейнера).
 */
export function EmptyState({
  icon: Icon,
  title,
  hint,
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'glass m-3 flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-2xl p-8 text-center sm:m-4',
        className
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20 dark:ring-primary/30">
        <Icon className="h-6 w-6" aria-hidden />
      </div>
      <div className="max-w-[320px]">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
      </div>
      {children && <div className="mt-1">{children}</div>}
    </div>
  );
}
