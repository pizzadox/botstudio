'use client';

import { memo, useEffect, useState } from 'react';
import {
  Bot,
  Cable,
  Headset,
  Inbox,
  Loader2,
  MapPin,
  MessagesSquare,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  Workflow,
} from 'lucide-react';
import { api } from '@/lib/client-api';
// IMP-30-03: выбор шаблона сценария при создании бота
import { FLOW_TEMPLATES, type FlowTemplateId } from '@/lib/flow-templates';
import { SOURCE_LABELS } from '@/lib/studio-types';
import type { BotListItem, Stats, ViewKey } from '@/lib/studio-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
// IMP-34-D07: общее пустое состояние студии (вместо пунктирной Card)
import { EmptyState } from '@/components/studio/empty-state';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

// Сетки-константы: скелетоны загрузки обязаны совпадать с реальными сетками контента
const STATS_GRID_CLASSES = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5';
const BOTS_GRID_CLASSES = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3';
const STATS_SKELETON_COUNT = 5;
const BOTS_SKELETON_COUNT = 3;

// IMP-34-D04: memo — дашборд не перерисовывается без смены пропсов (app-root рендерится на каждом поллинге уведомлений)
export default memo(function Dashboard({
  onOpenBot,
  onBotsChanged,
  newOrders = 0,
  onOpenView,
}: {
  onOpenBot: (bot: BotListItem, view: ViewKey) => void;
  onBotsChanged: () => void;
  /** Новых заявок — живое число из NotificationsWatcher в app-root (IMP-FE22-21) */
  newOrders?: number;
  /** Переход в раздел по клику на обзорную карточку (заявки/инбокс) */
  onOpenView?: (v: ViewKey) => void;
}) {
  const [bots, setBots] = useState<BotListItem[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // IMP-30-03: выбранный шаблон сценария (сброс в 'universal' при закрытии/после создания)
  const [template, setTemplate] = useState<FlowTemplateId>('universal');
  const [busy, setBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState<BotListItem | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  // Подтверждение удаления (AlertDialog): state-target + open={!!target}
  const [deleteTarget, setDeleteTarget] = useState<BotListItem | null>(null);

  const load = async () => {
    try {
      const d = await api<{ bots: BotListItem[]; stats: Stats }>('/api/bots');
      setBots(d.bots);
      setStats(d.stats);
    } catch {
      toast({ title: 'Не удалось загрузить ботов', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // IMP-FE21-22: один запрос — POST /api/bots отдаёт { id, name }, поэтому бота
  // открываем сразу из локальных данных (optimistic), а список дашборда
  // обновится в фоне (botsVersion перемонтирует дашборд при возврате).
  const createBot = async () => {
    const botName = name.trim();
    if (!botName) return;
    setBusy(true);
    try {
      const d = await api<{ bot: { id: string; name: string } }>('/api/bots', {
        method: 'POST',
        body: JSON.stringify({ name: botName, description, template }),
      });
      const tplName = FLOW_TEMPLATES.find((t) => t.id === template)?.name ?? 'Универсальная поддержка';
      setCreateOpen(false);
      setName('');
      setDescription('');
      setTemplate('universal');
      toast({ title: 'Бот создан', description: `Шаблон «${tplName}» готов к настройке` });
      onOpenBot(
        {
          id: d.bot.id,
          name: d.bot.name,
          description: description.trim() || null,
          status: 'draft',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          channelsCount: 0,
          conversationsCount: 0,
          channelTypes: [],
        },
        'editor'
      );
      onBotsChanged();
    } catch (e) {
      toast({ title: 'Ошибка', description: e instanceof Error ? e.message : '', variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const deleteBot = async (bot: BotListItem) => {
    try {
      await api(`/api/bots/${bot.id}`, { method: 'DELETE' });
      toast({ title: 'Бот удалён' });
      onBotsChanged();
      load();
    } catch {
      toast({ title: 'Не удалось удалить бота', variant: 'destructive' });
    }
  };

  const renameBot = async () => {
    if (!renameTarget || !renameName.trim()) return;
    setRenameBusy(true);
    try {
      await api(`/api/bots/${renameTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: renameName }),
      });
      setRenameTarget(null);
      onBotsChanged();
      load();
    } catch {
      toast({ title: 'Не удалось переименовать', variant: 'destructive' });
    } finally {
      setRenameBusy(false);
    }
  };

  // IMP-28-FEA: иконки-чипы статистики — tint-паттерн bg-*-500/10 + text-*-700 (dark-пары) вместо фиксированных bg-*-100, hue variety сохранена
  const statCards = [
    { label: 'Ботов', value: stats?.bots ?? 0, icon: Bot, color: 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400' },
    { label: 'Активных каналов', value: stats?.activeChannels ?? 0, icon: Cable, color: 'bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-400' },
    { label: 'Диалогов', value: stats?.conversations ?? 0, icon: MessagesSquare, color: 'bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400' },
    { label: 'Сообщений', value: stats?.messages ?? 0, icon: Inbox, color: 'bg-violet-500/10 text-violet-700 dark:bg-violet-500/15 dark:text-violet-400' },
    { label: 'Ждут оператора', value: stats?.needsOperator ?? 0, icon: Headset, color: 'bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400' },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold tracking-tight sm:text-2xl">Дашборд</h1>
          <p className="text-sm text-muted-foreground">
            Управляйте ботами и подключайте мессенджеры
          </p>
        </div>
        <Dialog
          open={createOpen}
          onOpenChange={(open) => {
            setCreateOpen(open);
            // IMP-30-REV-MIN1: сброс при ОТКРЫТИИ — «Отмена» закрывает диалог
            // программно (минуя onOpenChange(false)), иначе прошлый выбор жил бы
            // до следующего закрытия через ESC/оверлей
            if (open) setTemplate('universal');
          }}
        >
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4" /> Создать бота
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Новый бот</DialogTitle>
              <DialogDescription>
                Выберите готовый сценарий — потом всё можно изменить в конструкторе.
              </DialogDescription>
            </DialogHeader>
            {/* IMP-FE21-10: Enter отправляет форму, preventDefault обязателен */}
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createBot();
              }}
            >
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="bot-name">Название</Label>
                  <Input
                    id="bot-name"
                    autoFocus
                    placeholder="Например: Поддержка интернет-магазина"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bot-desc">Описание</Label>
                  <Textarea
                    id="bot-desc"
                    placeholder="Для чего этот бот?"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={2}
                  />
                </div>
                {/* IMP-30-03: выбор шаблона — карточки с aria-pressed (спец. 30-B1);
                    IMP-30-REV-MIN2: role="group", не radiogroup — дочерние кнопки
                    используют aria-pressed (toggle-паттерн), а не radio/aria-checked */}
                <div className="space-y-2">
                  <div className="text-sm font-medium leading-none">Шаблон сценария</div>
                  <div
                    role="group"
                    aria-label="Шаблон сценария"
                    className="grid max-h-60 gap-2 overflow-y-auto pr-1 sm:grid-cols-2"
                  >
                    {FLOW_TEMPLATES.map((t) => {
                      const active = template === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setTemplate(t.id)}
                          className={cn(
                            'glass glass-hover flex min-h-11 items-start gap-3 rounded-xl p-3 text-left transition',
                            active && 'ring-2 ring-ring border-transparent'
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
                          >
                            {/* IMP-34-D10: иконка lucide вместо эмодзи (craft-floor: без emoji-иконок) */}
                            <t.icon className="h-4 w-4" aria-hidden />
                          </span>
                          <span className="min-w-0 space-y-0.5">
                            <span className="block text-sm font-medium">{t.name}</span>
                            {/* IMP-34-D10: min-h-[2lh] — карточки одной высоты при коротких описаниях */}
                            <span className="block min-h-[2lh] line-clamp-2 text-xs text-muted-foreground">
                              {t.description}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                  Отмена
                </Button>
                <Button type="submit" disabled={busy || !name.trim()}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} {busy ? 'Создаю…' : 'Создать'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Статистика */}
      {loading ? (
        <div className={STATS_GRID_CLASSES} role="status" aria-label="Загрузка статистики">
          {Array.from({ length: STATS_SKELETON_COUNT }).map((_, i) => (
            // IMP-34-D06: скелетон под новую компоновку карточки (иконка + число, метка снизу)
            <Skeleton key={i} className="h-[96px] rounded-xl" />
          ))}
        </div>
      ) : (
        <div className={STATS_GRID_CLASSES}>
          {statCards.map((s) => (
            // IMP-34-D06: иконка слева, число справа, метка под ними; gap-0 — гасит gap-6
            // базовой Card, между строками только mt-2 (без truncate — метка переносится)
            <Card key={s.label} className="gap-0 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', s.color)}>
                  <s.icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="text-2xl font-bold leading-none tabular-nums">{s.value}</div>
              </div>
              <div className="mt-2 text-xs leading-snug text-muted-foreground">{s.label}</div>
            </Card>
          ))}
        </div>
      )}

      {/* Обзор: кликабельные сводки (IMP-FE22-21). needsOperator приходит из
          stats этого же дашборда, newOrders — из notifications-totals app-root. */}
      <div className="grid gap-3 sm:grid-cols-2">
        {/* IMP-28-FEA: обзорные тайлы — стекло + плавный подъём (glass-hover) вместо border/bg-card + hover:shadow-sm */}
        <button
          type="button"
          onClick={() => onOpenView?.('orders')}
          aria-label={`Новых заявок: ${newOrders}. Открыть раздел «Заявки»`}
          className="glass glass-hover rounded-xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center gap-3">
            {/* IMP-28-FEA: чип иконки — tint-паттерн с dark-парой */}
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
              <Inbox className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-2xl font-bold leading-tight tabular-nums">{newOrders}</div>
              <div className="truncate text-xs text-muted-foreground">Новых заявок</div>
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onOpenView?.('inbox')}
          aria-label={`Требуют внимания: ${stats?.needsOperator ?? 0}. Открыть раздел «Входящие»`}
          className="glass glass-hover rounded-xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center gap-3">
            {/* IMP-28-FEA: чип иконки — tint-паттерн с dark-парой */}
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400">
              <Headset className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-2xl font-bold leading-tight tabular-nums">
                {stats?.needsOperator ?? 0}
              </div>
              <div className="truncate text-xs text-muted-foreground">Требуют внимания</div>
            </div>
          </div>
        </button>
      </div>

      {/* Список ботов */}
      <div>
        <h2 className="mb-3 text-lg font-semibold tracking-tight">Мои боты</h2>
        {loading ? (
          <div className={BOTS_GRID_CLASSES} role="status" aria-label="Загрузка ботов">
            {Array.from({ length: BOTS_SKELETON_COUNT }).map((_, i) => (
              <Skeleton key={i} className="h-[180px] rounded-xl" />
            ))}
          </div>
        ) : bots.length === 0 ? (
          // IMP-34-D07: пустое состояние — общий EmptyState с CTA (вместо пунктирной Card)
          <EmptyState
            icon={Bot}
            title="Пока нет ни одного бота"
            hint="Создайте первого бота — и подключите его к Telegram, WhatsApp, MAX, Битрикс24 или сайту за пару минут."
            className="m-0 sm:m-0"
          >
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden /> Создать первого бота
            </Button>
          </EmptyState>
        ) : (
          <div className={BOTS_GRID_CLASSES}>
            {bots.map((bot) => (
              // IMP-FE21-19: контейнер больше не role="button" (внутри есть свои
              // кнопки — вложенность ломает скринридер). Тело осталось кликабельным,
              // а явная кнопка — имя бота в заголовке.
              // IMP-28-FEA: glass-hover — плавный подъём карточки бота (Card уже стекло)
              <Card
                key={bot.id}
                className="cursor-pointer glass-hover"
                onClick={() => onOpenBot(bot, 'editor')}
              >
                <CardHeader className="pb-3">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Bot className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="truncate text-base">
                          <button
                            type="button"
                            aria-label={`Открыть бот «${bot.name}»`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenBot(bot, 'editor');
                            }}
                            className="w-full truncate rounded-sm text-left underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          >
                            {bot.name}
                          </button>
                        </CardTitle>
                        <CardDescription className="truncate">
                          {bot.description || 'Без описания'}
                        </CardDescription>
                      </div>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-11 w-11 sm:h-8 sm:w-8" aria-label="Меню бота">
                            <MoreVertical className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => {
                              setRenameTarget(bot);
                              setRenameName(bot.name);
                            }}
                          >
                            <Pencil className="h-4 w-4" /> Переименовать
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive"
                            onSelect={() => setDeleteTarget(bot)}
                          >
                            <Trash2 className="h-4 w-4" /> Удалить
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={bot.status === 'published' ? 'default' : 'secondary'}>
                      {bot.status === 'published' ? 'Опубликован' : 'Черновик'}
                    </Badge>
                    {bot.channelTypes.length === 0 ? (
                      <Badge variant="outline">Нет каналов</Badge>
                    ) : (
                      bot.channelTypes.map((t) => (
                        <Badge key={t} variant="outline">
                          {SOURCE_LABELS[t] ?? t}
                        </Badge>
                      ))
                    )}
                    {bot.mytko && (
                      // IMP-28-FEA: бейджи MyTKO — tint-паттерн с dark-парами вместо фиксированных bg-*-100
                      <Badge
                        variant="outline"
                        title={
                          bot.mytko.hasToken
                            ? 'Синхронизировано с MyTKO (Чистая логистика) — токен получен'
                            : 'Интеграция MyTKO включена, токен ещё не получен (раздел «Каналы»)'
                        }
                        className={
                          bot.mytko.hasToken
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-400'
                        }
                      >
                        MyTKO {bot.mytko.hasToken ? '✓' : '…'}
                      </Badge>
                    )}
                    {/* IMP-FE22-21: сводный бейдж статусов каналов (channelStatuses из GET /api/bots) */}
                    {(() => {
                      const withStatus = (bot.channelStatuses ?? []).filter((c) => c.lastStatus);
                      if (withStatus.length === 0) return null;
                      const hasError = withStatus.some(
                        (c) => c.lastStatus && !c.lastStatus.startsWith('OK')
                      );
                      const title = withStatus
                        .map((c) => `${SOURCE_LABELS[c.type] ?? c.type}: ${c.lastStatus}`)
                        .join('\n');
                      return (
                        // IMP-28-FEA: бейдж статуса каналов — tint-паттерн с dark-парами вместо фиксированных bg-*-100
                        <Badge
                          variant="outline"
                          title={title}
                          className={
                            hasError
                              ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-400'
                              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400'
                          }
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              // IMP-28-FEA: точки статуса — dark-пары (ярче в тёмной теме)
                              hasError ? 'bg-rose-500 dark:bg-rose-400' : 'bg-emerald-500 dark:bg-emerald-400'
                            )}
                          />
                          <span className="sr-only">Каналы: </span>
                          {hasError ? 'Ошибка канала' : 'Каналы ОК'}
                        </Badge>
                      );
                    })()}
                  </div>
                </CardContent>
                <CardFooter className="flex-wrap gap-2 border-t pt-3">
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenBot(bot, 'editor');
                    }}
                  >
                    <Workflow className="h-4 w-4" /> Конструктор
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Каналы: ${bot.channelsCount}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenBot(bot, 'channels');
                    }}
                  >
                    <Cable className="h-4 w-4" aria-hidden="true" />{' '}
                    <span className="tabular-nums">{bot.channelsCount}</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Диалоги: ${bot.conversationsCount}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenBot(bot, 'inbox');
                    }}
                  >
                    <Inbox className="h-4 w-4" aria-hidden="true" />{' '}
                    <span className="tabular-nums">{bot.conversationsCount}</span>
                  </Button>
                  {/* IMP-FE22-21: счётчик заявок (ordersCount приходит из GET /api/bots) */}
                  {typeof bot.ordersCount === 'number' && (
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Заявки: ${bot.ordersCount}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenBot(bot, 'orders');
                      }}
                    >
                      <MapPin className="h-4 w-4" aria-hidden="true" />{' '}
                      <span className="tabular-nums">{bot.ordersCount}</span>
                    </Button>
                  )}
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Переименование */}
      <Dialog open={!!renameTarget} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Переименовать бота</DialogTitle>
            {/* IMP-33-03b: у диалога не было DialogDescription → Radix DescriptionWarning;
                текст не нужен на экране — sr-only */}
            <DialogDescription className="sr-only">
              Измените название бота и сохраните.
            </DialogDescription>
          </DialogHeader>
          {/* IMP-FE21-10: Enter сохраняет */}
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              renameBot();
            }}
          >
            <Input
              autoFocus
              value={renameName}
              onChange={(e) => setRenameName(e.target.value)}
              aria-label="Новое имя бота"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>
                Отмена
              </Button>
              <Button type="submit" disabled={renameBusy || !renameName.trim()}>
                {renameBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Сохранить
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Подтверждение удаления бота — безвозвратно, вместе с диалогами/заявками */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить бота?</AlertDialogTitle>
            <AlertDialogDescription>
              Бот «{deleteTarget?.name}» и все его диалоги, заявки и каналы будут удалены
              безвозвратно. Это действие нельзя отменить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white shadow-xs hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:bg-destructive/60"
              onClick={() => {
                const target = deleteTarget;
                setDeleteTarget(null);
                if (target) deleteBot(target);
              }}
            >
              Удалить безвозвратно
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
});
