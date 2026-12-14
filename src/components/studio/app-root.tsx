'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Building2,
  Eye,
  EyeOff,
  Inbox,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  MapPinned,
  MessageCircleWarning,
  Moon,
  Plug,
  Sparkles,
  Sun,
  UserRound,
  Workflow,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { api, clearAuthToken } from '@/lib/client-api';
import type {
  AreaItem, // IMP-26-06: «Показать на карте» из реестра КП
  BotListItem,
  NotificationDto,
  SessionUser,
  ViewKey,
} from '@/lib/studio-types';
import { COMPLAINT_TYPE_LABELS } from '@/lib/studio-types';
import { toast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import LoginView from './login-view';
import Shell from './shell';
import Dashboard from './dashboard';
import EditorView from './editor-view';
import AiAssistantView from './ai-assistant-view';
import ChannelsView from './channels-view';
import InboxView from './inbox-view';
import OrdersView from './orders-view';
import ComplaintsView from './complaints-view';
import AreasView from './areas-view';
import B24View from './b24-view';

// IMP-23-TAB-01: форма ответа /api/notifications живёт в studio-types
// (NotificationDto) — полю complaints верит бейдж вкладки «Обращения».
// IMP-25-29: 25-BE2 добавит в ответ массив newComplaints (форма как newOrders);
// studio-types — чужая зона волны, поэтому расширяем ЛОКАЛЬНО и читаем defensively
// (number/description/botName — опциональны).
type NewComplaintItem = {
  id: string;
  number?: number;
  type?: string;
  description?: string | null;
  conversationId?: string | null;
  botId: string;
  botName?: string;
};
type NotificationsResponse = NotificationDto & {
  newComplaints?: NewComplaintItem[];
};

/** Куда ведёт клик по уведомлению */
export type NotificationTarget = {
  // IMP-25-29: + complaint — клик по тосту новой жалобы открывает вкладку «Обращения»
  kind: 'order' | 'chat' | 'complaint';
  botId: string;
  botName: string;
  /** null — просто открыть раздел (сводное уведомление) */
  id: string | null;
};

/** Разделы, для которых нужен выбранный бот (в палитре — disabled без него) */
// IMP-23-TAB-02: + обращения и реестр КП
const BOT_VIEWS: ViewKey[] = ['editor', 'ai', 'channels', 'inbox', 'orders', 'complaints', 'areas'];

// IMP-FE21-06: оболочка переживает reload — view и текущий бот в localStorage
const VIEW_LS_KEY = 'bstudio.view';
const BOT_LS_KEY = 'bstudio.botId';
const ALL_VIEWS: ViewKey[] = [
  'dashboard',
  'editor',
  'ai',
  'channels',
  'b24',
  'inbox',
  'orders',
  'complaints',
  'areas',
];

function readStoredValue(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function clearPersistedShell() {
  try {
    window.localStorage.removeItem(VIEW_LS_KEY);
    window.localStorage.removeItem(BOT_LS_KEY);
  } catch {
    // localStorage недоступен — не критично
  }
}

const PALETTE_VIEWS: { key: ViewKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dashboard', label: 'Дашборд', icon: LayoutDashboard },
  { key: 'editor', label: 'Конструктор', icon: Workflow },
  { key: 'ai', label: 'ИИ-ассистент', icon: Sparkles },
  { key: 'channels', label: 'Каналы', icon: Plug },
  // 9-a: Bitrix24 — уровень аккаунта, бот не нужен (в BOT_VIEWS не добавляем)
  { key: 'b24', label: 'Bitrix24', icon: Building2 },
  { key: 'inbox', label: 'Входящие', icon: Inbox },
  { key: 'orders', label: 'Заявки', icon: MapPin },
  // IMP-23-TAB-02: новые разделы в палитре команд
  { key: 'complaints', label: 'Обращения', icon: MessageCircleWarning },
  { key: 'areas', label: 'Реестр КП', icon: MapPinned },
];

/**
 * Палитра команд (Ctrl/Cmd+K, cmdk): переход по разделам, переключение
 * текущего бота, тумблер темы и выход. Список ботов грузится при первом
 * открытии и перезапрашивается, если данным больше BOTS_STALE_MS (IMP-FE21-05):
 * прежний список остаётся виден, пока едут свежие данные.
 */
const BOTS_STALE_MS = 30_000;

function CommandPalette({
  open,
  onOpenChange,
  view,
  onViewChange,
  currentBotId,
  onSelectBot,
  onLogout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: ViewKey;
  onViewChange: (v: ViewKey) => void;
  currentBotId: string | null;
  onSelectBot: (bot: BotListItem) => void;
  onLogout: () => void;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const [bots, setBots] = useState<BotListItem[] | null>(null);
  const fetchedAtRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      if (Date.now() - fetchedAtRef.current < BOTS_STALE_MS) return;
      try {
        const d = await api<{ bots: BotListItem[] }>('/api/bots');
        if (cancelled) return;
        setBots(d.bots);
        fetchedAtRef.current = Date.now();
      } catch {
        // при сбое оставляем прежний список (или пустой при первом открытии)
        if (!cancelled) setBots((prev) => prev ?? []);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  /** Выполнить действие и закрыть палитру */
  const run = (action: () => void) => {
    action();
    onOpenChange(false);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Палитра команд"
      description="Переход по разделам, переключение бота и быстрые действия"
    >
      <CommandInput placeholder="Введите команду или название бота…" aria-label="Поиск команды" />
      <CommandList>
        <CommandEmpty>Ничего не найдено</CommandEmpty>

        <CommandGroup heading="Разделы">
          {PALETTE_VIEWS.map((v) => (
            <CommandItem
              key={v.key}
              disabled={BOT_VIEWS.includes(v.key) && !currentBotId}
              onSelect={() => run(() => onViewChange(v.key))}
            >
              <v.icon aria-hidden="true" />
              <span className="truncate">{v.label}</span>
              {view === v.key && (
                <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">
                  текущий
                </span>
              )}
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandGroup heading="Боты">
          {bots === null ? (
            <div className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Загрузка ботов…
            </div>
          ) : bots.length === 0 ? (
            <div className="px-2 py-3 text-sm text-muted-foreground">Ботов пока нет — создайте на дашборде</div>
          ) : (
            bots.map((b) => (
              <CommandItem key={b.id} value={b.name} onSelect={() => run(() => onSelectBot(b))}>
                <Bot aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
                {currentBotId === b.id && (
                  <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">
                    текущий
                  </span>
                )}
              </CommandItem>
            ))
          )}
        </CommandGroup>

        <CommandGroup heading="Действия">
          <CommandItem
            onSelect={() => run(() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'))}
          >
            {resolvedTheme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            Переключить тему
          </CommandItem>
          <CommandItem onSelect={() => run(onLogout)}>
            <LogOut aria-hidden="true" />
            Выйти
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

/**
 * Диалог «Профиль» (IMP-FE22-23): имя/@username (только показ) + смена пароля.
 * После смены ДРУГИЕ сессии пользователя инвалидируются сервером — текущая
 * остаётся живой, поэтому никакого auto-logout здесь нет и не нужно.
 */
function ProfileDialog({
  open,
  onOpenChange,
  user,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: SessionUser;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  // IMP-FE21-11 паттерн: глаз-тогглы с aria-pressed и focus-ring
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Закрытие/переоткрытие — чистая форма (пароли не «живут» в стейте)
  useEffect(() => {
    if (!open) {
      setCurrentPassword('');
      setNewPassword('');
      setShowCurrent(false);
      setShowNew(false);
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      toast({ title: 'Пароль изменён' });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сменить пароль');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Профиль</DialogTitle>
          <DialogDescription>Данные аккаунта и смена пароля</DialogDescription>
        </DialogHeader>

        {/* Имя и логин — только показ (редактирования профиля нет) */}
        {/* IMP-28-FEA: карточка профиля — лёгкое стекло вместо border+bg-muted/40 */}
        <div className="flex items-center gap-3 rounded-xl glass p-3">
          <div
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary text-base font-bold uppercase"
          >
            {user.name?.[0] ?? user.username[0]}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{user.name ?? user.username}</div>
            <div className="truncate text-xs text-muted-foreground">@{user.username}</div>
          </div>
        </div>

        {/* IMP-FE21-11 паттерн: form + Enter + autoFocus + busy-кнопка */}
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="profile-current-password">Текущий пароль</Label>
            <div className="relative">
              <Input
                id="profile-current-password"
                type={showCurrent ? 'text' : 'password'}
                placeholder="••••••••"
                autoComplete="current-password"
                autoFocus
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={busy}
                className="pr-9"
              />
              <button
                type="button"
                aria-label={showCurrent ? 'Скрыть текущий пароль' : 'Показать текущий пароль'}
                aria-pressed={showCurrent}
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showCurrent ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-new-password">Новый пароль</Label>
            <div className="relative">
              <Input
                id="profile-new-password"
                type={showNew ? 'text' : 'password'}
                placeholder="минимум 6 символов"
                autoComplete="new-password"
                required
                minLength={6}
                pattern="[!-~]+"
                title="От 6 символов — латиница, цифры и знаки (без пробелов и кириллицы)"
                aria-describedby="profile-new-password-hint"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={busy}
                className="pr-9"
              />
              <button
                type="button"
                aria-label={showNew ? 'Скрыть новый пароль' : 'Показать новый пароль'}
                aria-pressed={showNew}
                onClick={() => setShowNew((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showNew ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <p id="profile-new-password-hint" className="text-xs text-muted-foreground">
              От 6 символов — латиница, цифры, знаки. Другие сессии будут завершены.
            </p>
          </div>
          {error && (
            <p role="alert" aria-live="assertive" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {busy ? 'Сохраняю…' : 'Сменить пароль'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Фоновый наблюдатель: раз в 12 секунд спрашивает /api/notifications и
 * показывает тосты о новых заявках/диалогах + обновляет бейджи навигации.
 *
 * Анти-повторы: (1) курсор — СЕРВЕРНОЕ время из ответа (расхождение часов
 * браузера и сервера раньше делало одно и то же уведомление «новым» на
 * каждом опросе); (2) дедупликация по id — показанное уведомление больше
 * никогда не показывается повторно.
 */
function NotificationsWatcher({
  onTotals,
  onOpenTarget,
}: {
  onTotals: (t: {
    newOrders: number;
    openConvs: number;
    complaints: number;
    unreadConvs: number; // IMP-29-B2: бейдж «Входящие» = непрочитанные, а не все открытые
  }) => void;
  onOpenTarget: (t: NotificationTarget) => void;
}) {
  const sinceRef = useRef<string>(new Date().toISOString());
  const shownRef = useRef<Set<string>>(new Set());
  // IMP-FE21-24: подряд идущие сбои поллинга; с 3-го — один тост «нет связи»
  const failStreakRef = useRef(0);
  const offlineShownRef = useRef(false);
  // IMP-29-B2: in-flight гвард — при зависшем запросе следующий тик пропускается,
  // вместо накопления параллельных fetch (интервалы/cleanup не тронуты)
  const pollInFlightRef = useRef(false);

  useEffect(() => {
    let stopped = false;
    const pollOnce = async () => {
      try {
        const d = await api<NotificationsResponse>(
          `/api/notifications?since=${encodeURIComponent(sinceRef.current)}`
        );
        if (stopped) return;
        // Успешный ответ — связь восстановилась, сбрасываем счётчик и флаг тоста
        failStreakRef.current = 0;
        offlineShownRef.current = false;
        sinceRef.current = d.now ?? new Date().toISOString();
        // IMP-23-TAB-02: жалобы в бейдж «Обращения»; бэк без поля → 0
        onTotals({
          newOrders: d.totals.newOrders,
          openConvs: d.totals.openConvs,
          complaints: d.complaints ?? 0,
          unreadConvs: d.totals.unreadConvs, // IMP-29-B2: бейдж «Входящие»
        });

        const freshOrders = d.newOrders.filter((o) => !shownRef.current.has(`order:${o.id}`));
        const freshChats = d.newChats.filter((c) => !shownRef.current.has(`chat:${c.id}`));
        // IMP-25-29: новые жалобы — дедуп по id, как у заявок/диалогов (defensive:
        // массива может не быть, пока 25-BE2 не развернул поле)
        const freshComplaints = (d.newComplaints ?? []).filter(
          (c) => !shownRef.current.has(`complaint:${c.id}`)
        );
        for (const o of freshOrders) shownRef.current.add(`order:${o.id}`);
        for (const c of freshChats) shownRef.current.add(`chat:${c.id}`);
        for (const c of freshComplaints) shownRef.current.add(`complaint:${c.id}`);
        if (freshOrders.length === 0 && freshChats.length === 0 && freshComplaints.length === 0)
          return;

        const openBtn = (t: NotificationTarget, label = 'Открыть') => (
          <ToastAction altText={label} onClick={() => onOpenTarget(t)}>
            {label}
          </ToastAction>
        );

        if (freshOrders.length === 1) {
          const o = freshOrders[0];
          toast({
            title: `🆕 Новая заявка №${o.number}`,
            description: `${o.botName}${o.address ? ` · ${o.address}` : ''}`,
            duration: 8000,
            action: openBtn({ kind: 'order', botId: o.botId, botName: o.botName, id: o.id }, 'Открыть заявку'),
          });
        } else if (freshOrders.length > 1) {
          const first = freshOrders[0];
          toast({
            title: `🆕 Новых заявок: ${freshOrders.length}`,
            description: freshOrders
              .slice(0, 3)
              .map((o) => `№${o.number}${o.address ? ` — ${o.address}` : ''}`)
              .join('\n') + (freshOrders.length > 3 ? '\n…' : ''),
            duration: 8000,
            action: openBtn({ kind: 'order', botId: first.botId, botName: first.botName, id: first.id }, 'Открыть'),
          });
        }

        if (freshChats.length === 1) {
          const c = freshChats[0];
          toast({
            title: '💬 Новый диалог с клиентом',
            description: `${c.contact ?? 'Гость'} · ${c.botName}`,
            duration: 8000,
            action: openBtn({ kind: 'chat', botId: c.botId, botName: c.botName, id: c.id }, 'Открыть диалог'),
          });
        } else if (freshChats.length > 1) {
          const first = freshChats[0];
          toast({
            title: `💬 Новых диалогов: ${freshChats.length}`,
            description: freshChats
              .slice(0, 3)
              .map((c) => c.contact ?? 'Гость')
              .join(', '),
            duration: 8000,
            action: openBtn({ kind: 'chat', botId: first.botId, botName: first.botName, id: first.id }, 'Открыть'),
          });
        }
        if (freshComplaints.length === 1) {
          // IMP-25-29: тост о новой жалобе — клик открывает вкладку «Обращения»
          const c = freshComplaints[0];
          const typeLabel = COMPLAINT_TYPE_LABELS[c.type ?? ''] ?? (c.type || 'обращение');
          toast({
            title: c.number != null ? `🆕 Новая жалоба №${c.number}: ${typeLabel}` : `🆕 Новая жалоба: ${typeLabel}`,
            description: `${c.botName || 'бот'}${c.description ? ` · ${c.description.slice(0, 80)}` : ''}`,
            duration: 8000,
            action: openBtn({ kind: 'complaint', botId: c.botId, botName: c.botName ?? '', id: c.id }, 'Открыть жалобу'),
          });
        } else if (freshComplaints.length > 1) {
          const first = freshComplaints[0];
          toast({
            title: `🆕 Новых жалоб: ${freshComplaints.length}`,
            description: freshComplaints
              .slice(0, 3)
              .map((c) =>
                c.number != null
                  ? `№${c.number}: ${COMPLAINT_TYPE_LABELS[c.type ?? ''] ?? (c.type || 'обращение')}`
                  : COMPLAINT_TYPE_LABELS[c.type ?? ''] ?? (c.type || 'обращение')
              )
              .join('\n') + (freshComplaints.length > 3 ? '\n…' : ''),
            duration: 8000,
            action: openBtn({ kind: 'complaint', botId: first.botId, botName: first.botName ?? '', id: first.id }, 'Открыть'),
          });
        }
      } catch {
        // IMP-FE21-24: молча глотать сбои плохо — при 3 неудачах подряд
        // показываем ОДИН тост (не спамим: флаг offlineShown), при успехе — сброс.
        failStreakRef.current += 1;
        if (failStreakRef.current >= 3 && !offlineShownRef.current) {
          offlineShownRef.current = true;
          toast({
            title: 'Нет связи — обновления приостановлены',
            description: 'Проверьте интернет. Уведомления возобновятся автоматически.',
            variant: 'destructive',
            duration: 8000,
          });
        }
      }
    };
    // IMP-29-B2: обёртка с ref-гвардом поверх прежнего тела pollOnce —
    // параллельные тики не копятся, интервалы/visibility/cleanup прежние
    const poll = async () => {
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        await pollOnce();
      } finally {
        pollInFlightRef.current = false;
      }
    };
    poll();
    // Поллинг ставится на паузу, пока вкладка скрыта (document.hidden) —
    // экономим батарею и трафик; при возврате — немедленный тик + рестарт.
    let timer: ReturnType<typeof setInterval> | null = null;
    const stopTimer = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const startTimer = () => {
      if (timer === null) timer = setInterval(poll, 12000);
    };
    const onVisibility = () => {
      if (document.hidden) {
        stopTimer();
      } else {
        poll();
        startTimer();
      }
    };
    startTimer();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      stopTimer();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [onTotals, onOpenTarget, toast]);

  return null;
}

export default function AppRoot() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<ViewKey>('dashboard');
  const [currentBot, setCurrentBot] = useState<BotListItem | null>(null);
  const [botsVersion, setBotsVersion] = useState(0);
  // IMP-23-TAB-02: + complaints для бейджа «Обращения»; IMP-29-B2: + unreadConvs
  const [badges, setBadges] = useState({ newOrders: 0, openConvs: 0, complaints: 0, unreadConvs: 0 });
  // Фокус из уведомления: открыть раздел и подсветить нужную заявку/диалог
  const [orderFocus, setOrderFocus] = useState<string | null>(null);
  const [chatFocus, setChatFocus] = useState<string | null>(null);
  // IMP-26-06: КП из реестра (areas-view «Показать на карте») — открыть «Заявки»,
  // карту и карточку КП; зануляется OrdersView'ем через onKpFocusConsumed
  const [kpFocus, setKpFocus] = useState<AreaItem | null>(null);
  // Палитра команд (Ctrl/Cmd+K)
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Диалог «Профиль» (смена пароля)
  const [profileOpen, setProfileOpen] = useState(false);
  // IMP-28-FIX: зеркало id выбранного бота для refreshBots (без замыкания на state)
  const currentBotIdRef = useRef<string | null>(null);
  useEffect(() => {
    currentBotIdRef.current = currentBot?.id ?? null;
  }, [currentBot]);

  const refreshBots = useCallback(() => {
    setBotsVersion((v) => v + 1);
    // IMP-28-FIX: после create/rename/delete (onBotsChanged) сверяем currentBot со
    // списком: если выбранный бот удалён — сбрасываем выбор (иначе инбокс/редактор
    // продолжают поллить /api/bots/<удалённый>/… 404, сайдбар показывает призрака),
    // а при переименовании — подтягиваем свежее имя/статус в сайдбар
    void api<{ bots: BotListItem[] }>('/api/bots')
      .then((bd) => {
        const prevId = currentBotIdRef.current;
        if (!prevId) return;
        const fresh = bd.bots.find((b) => b.id === prevId);
        if (fresh) {
          setCurrentBot((prev) =>
            prev && (prev.name !== fresh.name || prev.status !== fresh.status) ? fresh : prev
          );
        } else {
          setCurrentBot(null);
          setView((v) => (BOT_VIEWS.includes(v) ? 'dashboard' : v));
          try {
            window.localStorage.removeItem(BOT_LS_KEY);
          } catch {
            /* ignore */
          }
        }
      })
      .catch(() => {
        /* сеть — оставляем как есть, есть штатные 401-обработчики */
      });
  }, []);
  const onTotals = useCallback(
    (t: {
      newOrders: number;
      openConvs: number;
      complaints: number;
      unreadConvs: number; // IMP-29-B2
    }) =>
      // IMP-34-FE-03: опрос каждые 12с присылает свежий объект всегда — без
      // shallow-сравнения каждое обновление рендерило бы всю оболочку.
      // Счётчики не изменились → возвращаем прежний объект, React пропускает рендер.
      setBadges((prev) =>
        prev.newOrders === t.newOrders &&
        prev.openConvs === t.openConvs &&
        prev.complaints === t.complaints &&
        prev.unreadConvs === t.unreadConvs
          ? prev
          : t
      ),
    []
  );

  // Клик по уведомлению: подбираем настоящий объект бота и открываем
  // нужный раздел с фокусом на конкретной заявке/диалоге
  const openTarget = useCallback(async (t: NotificationTarget) => {
    const fallback: BotListItem = {
      id: t.botId,
      name: t.botName,
      description: null,
      status: 'published',
      createdAt: '',
      updatedAt: '',
      channelsCount: 0,
      conversationsCount: 0,
      channelTypes: [],
    };
    let bot: BotListItem = fallback;
    try {
      const d = await api<{ bots: BotListItem[] }>('/api/bots');
      bot = d.bots.find((b) => b.id === t.botId) ?? fallback;
    } catch {
      /* останется fallback */
    }
    setCurrentBot(bot);
    if (t.kind === 'order') {
      setView('orders');
      if (t.id) setOrderFocus(t.id);
    } else if (t.kind === 'complaint') {
      // IMP-25-29: у вкладки жалоб фокуса нет — просто открываем раздел.
      // Defensive: без botId не подменяем выбранного бота.
      if (!t.botId) {
        setView('complaints');
        return;
      }
      setView('complaints');
    } else {
      setView('inbox');
      if (t.id) setChatFocus(t.id);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api<{ user: SessionUser }>('/api/auth/me')
      .then(async (d) => {
        if (cancelled) return;
        setUser(d.user);

        // IMP-FE21-06: восстановление оболочки после reload.
        // Атомарно: ботозависимую view ставим только вместе с найденным ботом.
        const storedView = readStoredValue(VIEW_LS_KEY);
        const storedBotId = readStoredValue(BOT_LS_KEY);
        const viewValid =
          storedView !== null && (ALL_VIEWS as string[]).includes(storedView);

        if (storedBotId) {
          try {
            // ОДИН запрос списка ботов — ищем сохранённый id
            const bd = await api<{ bots: BotListItem[] }>('/api/bots');
            if (cancelled) return;
            const bot = bd.bots.find((b) => b.id === storedBotId);
            if (bot) {
              setCurrentBot(bot);
              setView(
                viewValid && storedView !== 'dashboard'
                  ? (storedView as ViewKey)
                  : 'dashboard'
              );
              return;
            }
          } catch {
            /* сеть/сессия — считаем бота не восстановленным */
          }
          if (cancelled) return;
          // Бот не найден (удалён?) — бот не выбран, view возвращаем на дашборд;
          // persist-эффекты ниже запишут актуальные значения заново
          clearPersistedShell();
          setView('dashboard');
        } else if (viewValid) {
          // Без бота можно открыть только дашборд
          setView(BOT_VIEWS.includes(storedView as ViewKey) ? 'dashboard' : (storedView as ViewKey));
        }
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // Если какой-то запрос вернул 401 (истёк токен и т.п.) — показываем вход
    const onUnauthorized = () => {
      setUser(null);
      setCurrentBot(null);
      setView('dashboard');
      clearPersistedShell();
    };
    window.addEventListener('bstudio:unauthorized', onUnauthorized);
    return () => {
      cancelled = true;
      window.removeEventListener('bstudio:unauthorized', onUnauthorized);
    };
  }, []);

  // FE22-05: кнопка «Открыть диалог» из карточки заявки → инбокс с фокусом на переписке
  useEffect(() => {
    const onOpenConversation = (e: Event) => {
      const id = (e as CustomEvent<{ conversationId?: string }>).detail?.conversationId;
      if (!id) return;
      setChatFocus(id);
      setView('inbox');
    };
    window.addEventListener('bstudio:open-conversation', onOpenConversation);
    return () => window.removeEventListener('bstudio:open-conversation', onOpenConversation);
  }, []);

  // IMP-25-26: чип «Заявка №N» в карточке жалобы → раздел «Заявки» текущего бота
  useEffect(() => {
    const onOpenOrders = () => setView('orders');
    window.addEventListener('bstudio:open-orders', onOpenOrders);
    return () => window.removeEventListener('bstudio:open-orders', onOpenOrders);
  }, []);

  // 9-a: «Подключите Bitrix24» из инспектора узла → раздел интеграции
  // (инспектор не знает о навигации — тот же window-event паттерн, что bstudio:open-orders)
  useEffect(() => {
    const onOpenB24 = () => setView('b24');
    window.addEventListener('bstudio:open-b24', onOpenB24);
    return () => window.removeEventListener('bstudio:open-b24', onOpenB24);
  }, []);

  // IMP-26-06: «Показать на карте» из реестра КП (areas-view диспатчит
  // bstudio:kp-focus с полным AreaItem) → раздел «Заявки»: карта + карточка КП.
  // Объект копируется — повторный клик по той же КП даёт новый detail и
  // срабатывает снова (setKpFocus с тем же инстансом React бы срезал).
  useEffect(() => {
    const onKpFocus = (e: Event) => {
      const area = (e as CustomEvent<{ area?: AreaItem }>).detail?.area;
      if (!area) return;
      setKpFocus({ ...area });
      setView('orders');
    };
    window.addEventListener('bstudio:kp-focus', onKpFocus);
    return () => window.removeEventListener('bstudio:kp-focus', onKpFocus);
  }, []);

  // IMP-FE21-06: сохраняем view и бота только у авторизованных
  useEffect(() => {
    if (!user) return;
    try {
      window.localStorage.setItem(VIEW_LS_KEY, view);
    } catch {
      /* ignore */
    }
  }, [view, user]);

  useEffect(() => {
    if (!user) return;
    const botId = currentBot?.id;
    if (!botId) return;
    try {
      window.localStorage.setItem(BOT_LS_KEY, botId);
    } catch {
      /* ignore */
    }
  }, [currentBot?.id, user]);

  const openBot = useCallback(
    (bot: BotListItem, target: ViewKey = 'editor') => {
      setCurrentBot(bot);
      setView(target);
    },
    []
  );

  /** Переключение текущего бота из палитры команд */
  const selectBotFromPalette = useCallback((bot: BotListItem) => {
    setCurrentBot(bot);
  }, []);

  const logout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearAuthToken();
    clearPersistedShell(); // IMP-FE21-06: view/бот не должны «переживать» выход
    setUser(null);
    setCurrentBot(null);
    setView('dashboard');
  }, []);

  // Ctrl/Cmd+K — открыть/закрыть палитру команд (только у авторизованных)
  useEffect(() => {
    if (!user) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [user]);

  // IMP-34-FE-03: стабильные пропсы для memo-обёрток view-компонентов.
  // Объекты бота собираются в useMemo (прежние литералы в JSX давали новую ссылку
  // на каждый рендер AppRoot — memo у view-компонентов не срабатывал), колбэки —
  // в useCallback с пустым списком зависимостей. Зависимости — примитивы бота
  // (id/name/status), а не сам объект: смена объекта с теми же полями (например,
  // выбор бота из уведомления) не пересоздаёт пропсы.
  const botId = currentBot?.id ?? null;
  const botName = currentBot?.name ?? null;
  const botStatus = currentBot?.status ?? null;
  const editorBot = useMemo(
    () =>
      botId !== null && botName !== null && botStatus !== null
        ? { id: botId, name: botName, status: botStatus }
        : null,
    [botId, botName, botStatus]
  );
  const lightBot = useMemo(
    () => (botId !== null && botName !== null ? { id: botId, name: botName } : null),
    [botId, botName]
  );
  // 5-a: бот для карточки «Сбор данных клиента» в B24View (+ intakeConfig для формы)
  const b24Bot = useMemo(
    () =>
      currentBot
        ? { id: currentBot.id, name: currentBot.name, intakeConfig: currentBot.intakeConfig ?? null }
        : null,
    [currentBot]
  );
  // 5-a: эхо сохранённого intakeConfig — чтобы конфиг пережил переход между разделами
  const onIntakeSaved = useCallback(
    (intakeConfig: string) => setCurrentBot((b) => (b ? { ...b, intakeConfig } : b)),
    []
  );
  // Бейджи навигации — тоже стабильный объект (badges меняется только при фактическом
  // изменении счётчиков, см. onTotals выше)
  const shellBadges = useMemo(
    () => ({ inbox: badges.unreadConvs, orders: badges.newOrders, complaints: badges.complaints }),
    [badges]
  );

  const goDashboard = useCallback(() => setView('dashboard'), []);
  const onOpenInbox = useCallback(() => setView('inbox'), []);
  const onOpenEditor = useCallback(() => setView('editor'), []);
  const clearChatFocus = useCallback(() => setChatFocus(null), []);
  const clearOrderFocus = useCallback(() => setOrderFocus(null), []);
  const clearKpFocus = useCallback(() => setKpFocus(null), []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const openProfile = useCallback(() => setProfileOpen(true), []);
  const onRenamed = useCallback(
    (name: string, status: string) => setCurrentBot((b) => (b ? { ...b, name, status } : b)),
    []
  );

  if (loading) {
    return (
      // IMP-28-FEA: стеклянный экран загрузки — пульсирующий логотип в glass-кружке на фоне body::before
      <div aria-busy="true" className="min-h-screen flex flex-col items-center justify-center gap-4">
        <div aria-hidden="true" className="glass flex h-20 w-20 items-center justify-center rounded-full">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25 animate-pulse">
            <Bot className="h-7 w-7" />
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Загрузка студии…
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView onLogin={setUser} />;
  }

  return (
    <Shell
      user={user}
      view={view}
      onViewChange={setView}
      currentBot={currentBot}
      // IMP-29-B2: бейдж «Входящие» — непрочитанные диалоги (operatorReadAt),
      // а не все открытые: просмотр диалога теперь сбрасывает бейдж ≤12с.
      // shell.tsx Badge скрывает бейдж при 0 (if (!count) return null).
      badges={shellBadges}
      onOpenPalette={openPalette}
      onOpenProfile={openProfile}
      onLogout={logout}
    >
      <ProfileDialog open={profileOpen} onOpenChange={setProfileOpen} user={user} />
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        view={view}
        onViewChange={setView}
        currentBotId={currentBot?.id ?? null}
        onSelectBot={selectBotFromPalette}
        onLogout={logout}
      />
      <NotificationsWatcher onTotals={onTotals} onOpenTarget={openTarget} />
      {view === 'dashboard' && (
        <Dashboard
          key={`dash-${botsVersion}`}
          onOpenBot={openBot}
          onBotsChanged={refreshBots}
          newOrders={badges.newOrders}
          onOpenView={setView}
        />
      )}
      {view === 'editor' && editorBot && (
        <EditorView
          key={editorBot.id}
          bot={editorBot}
          onBack={goDashboard}
          onOpenInbox={onOpenInbox}
          onRenamed={onRenamed}
        />
      )}
      {view === 'ai' && editorBot && (
        <AiAssistantView
          key={editorBot.id}
          bot={editorBot}
          onBack={goDashboard}
          onOpenInbox={onOpenInbox}
        />
      )}
      {view === 'channels' && editorBot && (
        <ChannelsView
          key={editorBot.id}
          bot={editorBot}
          onBack={goDashboard}
          onOpenEditor={onOpenEditor}
        />
      )}
      {view === 'inbox' && lightBot && (
        <InboxView
          key={lightBot.id}
          bot={lightBot}
          onBack={goDashboard}
          focusConversationId={chatFocus}
          onFocusConsumed={clearChatFocus}
        />
      )}
      {view === 'orders' && lightBot && (
        <OrdersView
          key={lightBot.id}
          bot={lightBot}
          onBack={goDashboard}
          focusOrderId={orderFocus}
          onFocusConsumed={clearOrderFocus}
          kpFocusArea={kpFocus} // IMP-26-06: КП из реестра — карта + KpDialog
          onKpFocusConsumed={clearKpFocus} // IMP-26-06
        />
      )}
      {/* IMP-23-TAB-02: вкладки «Обращения» и «Реестр КП» — по образцу InboxView */}
      {view === 'complaints' && currentBot && (
        <ComplaintsView
          key={currentBot.id}
          botId={currentBot.id}
          onBack={goDashboard}
        />
      )}
      {view === 'areas' && currentBot && (
        <AreasView key={currentBot.id} botId={currentBot.id} onBack={goDashboard} />
      )}
      {/* 9-a: Bitrix24 — интеграция уровня аккаунта; карточка intake — по выбранному боту (5-a) */}
      {view === 'b24' && (
        <B24View onBack={goDashboard} bot={b24Bot ?? undefined} onIntakeSaved={onIntakeSaved} />
      )}
      {/* 9-a: b24 не требует бота — из «Бот не выбран» исключён */}
      {view !== 'dashboard' && view !== 'b24' && !currentBot && (
        <section className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Bot className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="max-w-sm space-y-1">
            <h2 className="font-medium">Бот не выбран</h2>
            <p className="text-sm text-muted-foreground">
              Сначала выберите бота на дашборде — конструктор, каналы и остальные разделы работают с выбранным ботом.
            </p>
          </div>
          <Button onClick={goDashboard}>
            <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
            Перейти к списку ботов
          </Button>
        </section>
      )}
    </Shell>
  );
}
