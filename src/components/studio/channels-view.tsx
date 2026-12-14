'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { VisuallyHidden } from '@radix-ui/react-visually-hidden';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Bot,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  Code,
  Copy,
  Database,
  Eye,
  EyeOff,
  Globe,
  Info,
  KeyRound,
  Loader2,
  MessageCircle,
  MessageSquare,
  Plug,
  Plus,
  Send,
  Timer,
  Trash2,
  Truck,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/client-api';
import type { ChannelItem } from '@/lib/studio-types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
// IMP-34-B2: общее пустое состояние студии (компонент заводит 34-B4)
import { EmptyState } from '@/components/studio/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const CHANNEL_META: Record<
  ChannelItem['type'],
  { label: string; icon: typeof Send; color: string; hint: string; tokenLabel: string }
> = {
  telegram: {
    label: 'Telegram',
    icon: Send,
    color: 'bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300',
    hint: '1. Откройте @BotFather → /newbot\n2. Скопируйте токен и вставьте здесь\n3. Скопируйте URL вебхука ниже — BotFather сам предложит его установить (или отправьте setWebhook вручную)',
    tokenLabel: 'Bot token (123456:ABC-DEF…)',
  },
  whatsapp: {
    label: 'WhatsApp',
    icon: MessageCircle,
    color: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
    hint: 'Подключение через WhatsApp Cloud API (Meta for Developers):\n1. Создайте приложение и добавьте продукт WhatsApp\n2. Вставьте Permanent Token в поле токена\n3. Укажите Phone Number ID в поле ниже\n4. Скопируйте URL вебхука в настройки WhatsApp → Callback URL',
    tokenLabel: 'Access Token (Meta)',
  },
  max: {
    label: 'MAX',
    icon: MessageSquare,
    color: 'bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300',
    hint: 'Как получить токен:\n1. Откройте мессенджер MAX и найдите бота «MAX для бизнеса» (или откройте max.ru → Чат-боты)\n2. Создайте бота и скопируйте токен: раздел Чат-боты → выберите бота → ⋮ → Настройки → значок копирования\n3. Вставьте токен здесь и нажмите «Подключить»\n\nВебхук настраивать не нужно — студия сама принимает и отправляет сообщения в MAX.',
    tokenLabel: 'Bot token MAX',
  },
  web: {
    label: 'Чат для сайта',
    icon: Globe,
    color: 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
    hint: 'Демо-чат не требует токенов. Скопируйте URL и обращайтесь к нему с сайта — или протестируйте бота прямо здесь, как это увидят посетители.',
    tokenLabel: 'Токен не требуется',
  },
  // IMP-34-B24: Битрикс24 — входящий вебхук + бот на long polling (публичный URL не нужен)
  bitrix24: {
    label: 'Битрикс24',
    icon: Building2,
    color: 'bg-sky-500/10 text-sky-700 dark:bg-sky-500/15 dark:text-sky-400',
    hint: '1. В Битрикс24: Профиль → Разработчикам → Другое → Входящий вебхук\n2. Отметьте права: Чат-боты (imbot), CRM, Мессенджер (im)\n3. Скопируйте URL вида https://ваш-портал.bitrix24.ru/rest/1/xxxxxx/ и вставьте сюда\n4. «Подключить»: студия проверит вебхук и зарегистрирует бота «Чат-боты 2.0» (long polling, публичный URL не нужен)\n5. Найдите бота в Мессенджере Битрикс24 и напишите ему — диалог появится в «Входящих». Заявки можно передавать в CRM кнопкой в карточке заявки.',
    tokenLabel: 'URL входящего вебхука',
  },
};

// IMP-34-B2: экспорт обёрнут в memo — app-root стабилизирует колбэки, повторный
// рендер родителя больше не перерисовывает список каналов
function ChannelsView({
  bot,
  onBack,
  onOpenEditor,
}: {
  bot: { id: string; name: string; status: string };
  onBack: () => void;
  onOpenEditor: () => void;
}) {
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [type, setType] = useState<ChannelItem['type']>('telegram');
  const [title, setTitle] = useState('');
  const [token, setToken] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  // IMP-FE21-09: id канала, для которого идёт проверка — повторный клик невозможен
  const [testBusyId, setTestBusyId] = useState<string | null>(null);
  const [demoChannel, setDemoChannel] = useState<ChannelItem | null>(null);
  // IMP-FE22-17: диалог с iframe-сниппетом публичного виджета /w/<secret>
  const [codeChannel, setCodeChannel] = useState<ChannelItem | null>(null);
  const [origin, setOrigin] = useState('');
  // Подтверждение удаления (AlertDialog): state-target + open={!!target}
  const [deleteTarget, setDeleteTarget] = useState<ChannelItem | null>(null);
  // IMP-FE-34-16: синхронные guard'ы от двойного submit / переключения / удаления —
  // state обновляется только после re-render, клик до него успевал запустить второй запрос
  const busyRef = useRef(false);
  const pendingIdRef = useRef<string | null>(null);
  const deletingRef = useRef(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<{ channels: ChannelItem[] }>(`/api/bots/${bot.id}/channels`);
      setChannels(d.channels);
    } catch {
      toast({ title: 'Не удалось загрузить каналы', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [bot.id, toast]);

  useEffect(() => {
    setOrigin(window.location.origin);
    load();
  }, [load]);

  const createChannel = async () => {
    // IMP-FE-34-16: синхронный guard — Enter/двойной клик до re-render не запускают второй POST
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await api(`/api/bots/${bot.id}/channels`, {
        method: 'POST',
        body: JSON.stringify({ type, title, token, phone }),
      });
      setAddOpen(false);
      setTitle('');
      setToken('');
      setPhone('');
      // IMP-34-B24: для Битрикс24 «Подключить» — это проверка вебхука и регистрация бота
      toast({ title: type === 'bitrix24' ? 'Канал Битрикс24 подключён' : 'Канал добавлен' });
      load();
    } catch (e) {
      toast({ title: 'Ошибка', description: e instanceof Error ? e.message : '', variant: 'destructive' });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const toggleActive = async (ch: ChannelItem, active: boolean) => {
    // IMP-FE-34-16: пока PUT по каналу в полёте — повторное переключение игнорируется,
    // оптимистичного обновления нет (Switch остаётся на прежнем положении)
    if (pendingIdRef.current === ch.id) return;
    pendingIdRef.current = ch.id;
    setChannels((cs) => cs.map((c) => (c.id === ch.id ? { ...c, active } : c)));
    try {
      await api(`/api/channels/${ch.id}`, { method: 'PUT', body: JSON.stringify({ active }) });
    } catch {
      load();
    } finally {
      pendingIdRef.current = null;
    }
  };

  const testChannel = async (ch: ChannelItem) => {
    if (testBusyId) return;
    setTestBusyId(ch.id);
    toast({ title: 'Проверяем подключение…' });
    try {
      const d = await api<{ ok: boolean; message: string }>(`/api/channels/${ch.id}/test`, {
        method: 'POST',
      });
      toast({ title: d.message, variant: d.ok ? 'default' : 'destructive' });
      load();
    } catch {
      toast({ title: 'Ошибка проверки', variant: 'destructive' });
    } finally {
      setTestBusyId(null);
    }
  };

  const deleteChannel = async (ch: ChannelItem) => {
    // IMP-FE-34-16: диалог закрывается только после ответа сервера; 404 = канал уже удалён
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await api(`/api/channels/${ch.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      toast({ title: 'Канал удалён' });
      load();
    } catch (e) {
      if ((e as { status?: number }).status === 404) {
        setDeleteTarget(null);
        toast({ title: 'Канал уже удалён' });
        load();
      } else {
        toast({ title: 'Не удалось удалить', variant: 'destructive' });
      }
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: 'Скопировано в буфер' });
    } catch {
      toast({ title: 'Не удалось скопировать', variant: 'destructive' });
    }
  };

  // IMP-FE21-14: готовый URL приходит с сервера (ch.webhookUrl); клиентская
  // сборка из secret — фолбэк на случай, если BE ещё не выкатил поле
  const webhookUrl = (ch: ChannelItem) =>
    ch.webhookUrl ?? `${origin}/api/webhook/${ch.type}/${ch.secret}`;

  // IMP-FE22-17: сниппет с публичной страницей-виджетом (src/app/w/[secret]/route.ts).
  // position:fixed внутри iframe — это viewport самого iframe, кнопка ляжет в угол сайта.
  const embedSnippet = (ch: ChannelItem) =>
    `<iframe src="${origin}/w/${ch.secret}" style="position:fixed;right:16px;bottom:16px;width:400px;max-width:calc(100vw - 32px);height:560px;max-height:calc(100dvh - 32px);border:0;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);z-index:2147483000" title="Чат поддержки"></iframe>`;

  // IMP-34-B24: Битрикс24 — в поле токена URL вебхука (обязан начинаться с http),
  // у остальных типов — непустой токен; демо-чату токен не нужен
  const tokenReady =
    type === 'web' || (type === 'bitrix24' ? token.trim().startsWith('http') : token.trim().length > 0);

  return (
    // IMP-34-D16: каркас как у списочных представлений — фиксированная glass-шапка,
    // прокручивается только контент (шапка с кнопкой «Назад» всегда на месте)
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b glass-strong px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
        <Button variant="ghost" size="icon" className="h-11 w-11 sm:h-9 sm:w-9 shrink-0" onClick={onBack} aria-label="Назад">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Plug className="h-5 w-5 shrink-0 text-primary sm:h-6 sm:w-6" aria-hidden />
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold tracking-tight sm:text-2xl">Каналы</h1>
          <p className="truncate text-xs text-muted-foreground sm:text-sm">
            Подключение бота «{bot.name}» к мессенджерам и CRM
          </p>
        </div>
        {/* IMP-34-D16: на мобильном — только иконка (тач ≥44px), подпись скрыта */}
        <Button
          className="shrink-0"
          onClick={() => { setType('telegram'); setAddOpen(true); }}
          aria-label="Подключить канал"
        >
          <Plus className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Подключить канал</span>
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto space-y-6 p-4 sm:p-6 lg:p-8">
        {bot.status !== 'published' && (
          /* IMP-28-FEB: amber-alert — tint-стекло (500/10-15) */
          <Alert className="border-amber-500/30 bg-amber-500/10 dark:border-amber-500/30 dark:bg-amber-500/15">
            <Info className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <AlertTitle className="text-amber-800 dark:text-amber-300">Бот ещё не опубликован</AlertTitle>
            <AlertDescription className="text-amber-700 dark:text-amber-300/80">
              Каналы сохранят настройки, но отвечать они начнут после публикации бота в{' '}
              <button className="font-medium underline underline-offset-2" onClick={onOpenEditor}>
                конструкторе
              </button>
              .
            </AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div className="space-y-4" role="status" aria-live="polite">
            <p className="sr-only">Загрузка каналов…</p>
            {/* IMP-34-D15: сетка — 1 колонка на мобильном, 2 от sm, 3 только на 2xl */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 2xl:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-xl border bg-card p-4">
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-10 w-10 rounded-xl" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className="h-4 w-2/3" />
                      <Skeleton className="h-3 w-1/3" />
                    </div>
                  </div>
                  <Skeleton className="mt-4 h-9 w-full" />
                  <div className="mt-3 flex gap-2">
                    <Skeleton className="h-8 flex-1" />
                    <Skeleton className="h-8 w-9" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : channels.length === 0 ? (
          /* IMP-34-B2: общее пустое состояние студии (EmptyState) вместо локальной карточки */
          <EmptyState
            icon={Plug}
            title="Ни один канал не подключён"
            hint="Подключите Telegram, WhatsApp, MAX, Битрикс24 — или создайте демо-чат, чтобы общаться с ботом прямо на сайте."
          >
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" /> Подключить канал
            </Button>
          </EmptyState>
        ) : (
          /* IMP-34-D15: сетка — 1 колонка на мобильном, 2 от sm, 3 только на 2xl */
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 2xl:grid-cols-3">
            {channels.map((ch) => {
              const meta = CHANNEL_META[ch.type];
              const Icon = meta.icon;
              return (
                <Card key={ch.id}>
                  <CardHeader className="pb-3">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', meta.color)}>
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <CardTitle className="truncate text-base">{ch.title}</CardTitle>
                          <CardDescription>{meta.label}</CardDescription>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={ch.active}
                          onCheckedChange={(v) => toggleActive(ch, v)}
                          aria-label={ch.active ? `Выключить канал «${ch.title}»` : `Включить канал «${ch.title}»`}
                        />
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {ch.type === 'bitrix24' ? (
                      /* IMP-34-B24: Битрикс24 — вместо вебхука портал и статус бота (long polling).
                         Бот регистрируется при создании и перерегистрируется кнопкой «Проверить». */
                      <div className="space-y-1 rounded-xl border bg-card/85 p-2.5 text-xs leading-relaxed text-muted-foreground dark:bg-card/90">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />
                          <code
                            className={cn(
                              'min-w-0 truncate font-mono',
                              ch.b24?.portal ? 'text-foreground' : 'text-muted-foreground'
                            )}
                            title={ch.b24?.portal || undefined}
                          >
                            {ch.b24?.portal || 'портал не указан'}
                          </code>
                        </div>
                        <span
                          className={cn(
                            'inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium',
                            ch.b24?.botRegistered
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400'
                          )}
                        >
                          <span
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full',
                              ch.b24?.botRegistered ? 'bg-emerald-500' : 'bg-amber-500'
                            )}
                            aria-hidden
                          />
                          {ch.b24?.botRegistered
                            ? `бот «${ch.b24.botName ?? 'BotStudio'}» · long polling`
                            : 'бот не зарегистрирован — нажмите «Проверить»'}
                        </span>
                        <p>Диалоги сотрудников портала появляются в «Входящих»; заявки → CRM из карточки заявки.</p>
                      </div>
                    ) : ch.type === 'max' ? (
                      /* IMP-28-FEB: вложение карточки канала — стекло */
                      <div className="glass rounded-xl p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                        <span className="font-medium text-foreground">Вебхук не нужен.</span> Сообщения из MAX
                        принимаются автоматически (long polling). Нажмите «Проверить» — студия свяжется с MAX и
                        покажет имя бота.
                      </div>
                    ) : (
                      /* IMP-28-FEB: вебхук-поле — стеклянное вложение */
                      <div className="glass flex items-center gap-2 rounded-xl p-2">
                        {/* IMP-34-D15: текст кода — не ниже 12px */}
                        <code className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                          {webhookUrl(ch)}
                        </code>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 sm:h-8 sm:w-8 shrink-0"
                          onClick={() => copy(webhookUrl(ch))}
                          aria-label="Скопировать URL вебхука"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                    {ch.type === 'web' && (
                      <div className="grid grid-cols-2 gap-2">
                        <Button variant="outline" onClick={() => setDemoChannel(ch)}>
                          <Bot className="h-4 w-4" /> Демо-чат
                        </Button>
                        <Button variant="outline" onClick={() => setCodeChannel(ch)}>
                          <Code className="h-4 w-4" /> Код для сайта
                        </Button>
                      </div>
                    )}
                    {ch.lastStatus && (
                      <div role="status" aria-live="polite" className="min-w-0">
                        <span
                          className={cn(
                            'inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                            // IMP-28-FEB: статус-чипы — tint-паттерн с dark-парами вместо фикс-палитр
                            ch.lastStatus.startsWith('OK')
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                              : ch.lastStatus.startsWith('Ошибка')
                                ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400'
                                : 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:bg-slate-500/15 dark:text-slate-400'
                          )}
                        >
                          <span
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full',
                              ch.lastStatus.startsWith('OK')
                                ? 'bg-emerald-500'
                                : ch.lastStatus.startsWith('Ошибка')
                                  ? 'bg-rose-500'
                                  : 'bg-slate-400 dark:bg-slate-500'
                            )}
                            aria-hidden
                          />
                          <span className="sr-only">Статус: </span>
                          <span className="truncate" title={ch.lastStatus}>
                            {ch.lastStatus}
                          </span>
                        </span>
                      </div>
                    )}
                    <div className="flex gap-2">
                      {/* IMP-FE21-09: на время запроса кнопка заблокирована */}
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        onClick={() => testChannel(ch)}
                        disabled={testBusyId === ch.id}
                      >
                        {testBusyId === ch.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {testBusyId === ch.id ? 'Проверяем…' : 'Проверить'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setDeleteTarget(ch)}
                        aria-label={`Удалить канал «${ch.title}»`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-primary [&::-webkit-details-marker]:hidden">
                        Как подключить
                        <ChevronDown
                          className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                          aria-hidden
                        />
                      </summary>
                      <p className="mt-2 whitespace-pre-line rounded-lg border bg-muted/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"> {/* IMP-34-B24: URL из подсказки Битрикс24 не рвёт карточку */}
                        {meta.hint}
                      </p>
                    </details>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Интеграция MyTKO (mytko.ru — «Чистая логистика») */}
        <MytkoCard botId={bot.id} />

        {/* Диалог добавления канала */}
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Подключить канал</DialogTitle>
              <DialogDescription>
                Выберите мессенджер и вставьте данные доступа.
              </DialogDescription>
            </DialogHeader>
            {/* IMP-FE21-10: Enter отправляет форму, preventDefault обязателен */}
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createChannel();
              }}
            >
              <div className="space-y-4">
                {/* IMP-34-D15: 5 типов — 2 колонки на мобильном, 3 от sm (пятый переносится) */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(Object.keys(CHANNEL_META) as ChannelItem['type'][]).map((t) => {
                    const meta = CHANNEL_META[t];
                    const Icon = meta.icon;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setType(t)}
                        aria-pressed={type === t}
                        className={cn(
                          'flex flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40',
                          type === t
                            ? 'border-primary bg-primary/5 shadow-sm ring-1 ring-primary/30'
                            : 'hover:border-primary/40 hover:bg-muted/50'
                        )}
                      >
                        <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg', meta.color)}>
                          <Icon className="h-4 w-4" />
                        </div>
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ch-title" className="text-xs font-medium">Название канала</Label>
                  <Input
                    id="ch-title"
                    autoFocus
                    placeholder={`${CHANNEL_META[type].label} — основной`}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>
                {type !== 'web' && (
                  <div className="space-y-2">
                    <Label htmlFor="ch-token" className="text-xs font-medium">{CHANNEL_META[type].tokenLabel}</Label>
                    <Input
                      id="ch-token"
                      // IMP-34-B24: для Битрикс24 поле — URL вебхука (видимый, с url-клавиатурой на мобильном)
                      type={type === 'bitrix24' ? 'url' : 'password'}
                      placeholder={type === 'bitrix24' ? 'https://portal.bitrix24.ru/rest/1/xxxx/' : 'вставьте токен'}
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                    />
                  </div>
                )}
                {type === 'whatsapp' && (
                  <div className="space-y-2">
                    <Label htmlFor="ch-phone" className="text-xs font-medium">Phone Number ID</Label>
                    <Input
                      id="ch-phone"
                      placeholder="например 123456789012345"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                )}
                <p className="whitespace-pre-line rounded-lg border bg-muted/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"> {/* IMP-34-B24: длинный URL вебхука переносится, диалог не расползается */}
                  {CHANNEL_META[type].hint}
                </p>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                  Отмена
                </Button>
                <Button type="submit" disabled={busy || !tokenReady}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Подключить
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Демо-чат */}
        <Dialog open={!!demoChannel} onOpenChange={(o) => !o && setDemoChannel(null)}>
          <DialogContent className="gap-0 p-0 sm:max-w-md">
            <VisuallyHidden>
              <DialogTitle>Демо-чат</DialogTitle>
              <DialogDescription>
                Проверьте, как бот общается с посетителями сайта
              </DialogDescription>
            </VisuallyHidden>
            {demoChannel && <DemoChat secret={demoChannel.secret} />}
          </DialogContent>
        </Dialog>

        {/* Код для сайта (IMP-FE22-17): readOnly-сниппет + копирование */}
        <Dialog open={!!codeChannel} onOpenChange={(o) => !o && setCodeChannel(null)}>
          {/* IMP-29-B2: max-h+scroll — длинная инструкция достижима на низких экранах (29-A1 P2) */}
          <DialogContent className="max-h-[92dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Код для сайта</DialogTitle>
              <DialogDescription>
                Вставьте этот код на страницы сайта — в углу появится кнопка чата.
              </DialogDescription>
            </DialogHeader>
            <Textarea
              readOnly
              rows={5}
              value={codeChannel ? embedSnippet(codeChannel) : ''}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Код для вставки на сайт"
              className="font-mono text-xs sm:text-[11px] leading-relaxed text-muted-foreground" /* IMP-29-B2: sm-фолбэк — iOS не зумит readonly-поле */
            />
            {/* IMP-23-TAB-05: пошаговая инструкция подключения виджета */}
            {/* IMP-28-FEB: код-инструкция — стеклянное вложение */}
            <ol className="glass list-decimal space-y-1.5 rounded-xl p-3 pl-8 text-xs leading-relaxed text-muted-foreground">
              <li>
                Бот должен быть <span className="font-medium text-foreground">опубликован</span> —
                иначе посетитель увидит «Не опубликован».
              </li>
              <li>
                Вставьте сниппет перед <code className="rounded bg-muted px-1">&lt;/body&gt;</code> на
                всех страницах сайта.
              </li>
              <li>
                Каждый посетитель получает свой диалог — переписка видна во вкладке «Инбокс».
              </li>
              <li>
                Кнопка «Демо-чат» в этой карточке открывает тот же чат для проверки.
              </li>
            </ol>
            <p className="text-[11px] leading-snug text-muted-foreground">
              На десктопе чат открывается в окне 400×560 в углу сайта, на мобильных — почти на весь
              экран.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCodeChannel(null)}>
                Закрыть
              </Button>
              <Button onClick={() => codeChannel && copy(embedSnippet(codeChannel))}>
                <Copy className="h-4 w-4" /> Копировать
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Подтверждение удаления канала — безвозвратно */}
        <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Удалить канал?</AlertDialogTitle>
              <AlertDialogDescription>
                Канал «{deleteTarget?.title}» ({deleteTarget ? CHANNEL_META[deleteTarget.type].label : ''})
                и все его настройки будут удалены безвозвратно. Это действие нельзя отменить.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Отмена</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-white shadow-xs hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:bg-destructive/60"
                disabled={deleting}
                onClick={(e) => {
                  // IMP-FE-34-16: Radix закрывает диалог на клик — держим открытым до ответа сервера,
                  // диалог закрывает сам deleteChannel (успех или 404)
                  e.preventDefault();
                  const target = deleteTarget;
                  if (target) deleteChannel(target);
                }}
              >
                {deleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Удалить безвозвратно
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

export default memo(ChannelsView);

// ─── Демо-виджет чата ────────────────────────────────────────────────────────

function DemoChat({ secret }: { secret: string }) {
  const [messages, setMessages] = useState<
    { id: string; role: string; text: string; buttons?: { id: string; text: string }[] }[]
  >([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  // IMP-FE22-14: «Бот печатает…» — пузырь с тремя точками; гаснет на ответе/ошибке
  const [typing, setTyping] = useState(false);
  // IMP-FE22-16: скелетон пузырей, пока восстанавливается диалог (вместо пустого состояния)
  const [booting, setBooting] = useState(true);
  // IMP-FE22-15: системная строка (429 и т.п.) + кулдаун ввода с отсчётом
  const [notice, setNotice] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  // IMP-FE22-18: статус публикации в шапке — «по факту» ответа движка
  const [pubState, setPubState] = useState<'unknown' | 'published' | 'unpublished'>('unknown');
  const convRef = useRef<string | null>(null);
  const visitorRef = useRef<string>('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const storageKey = `botstudio_demo_conv_${secret}`;
  // IMP-FE22-17: тот же ключ visitorId, что у публичного виджета /w/<secret>;
  // прежний botstudio_visitor читается для преемственности (миграция)
  const visitorKey = 'bstudio.visitorId';

  // Стабильный id посетителя: один гость = одно обращение,
  // даже если conversationId был потерян
  useEffect(() => {
    try {
      let v =
        window.localStorage.getItem(visitorKey) ??
        window.localStorage.getItem('botstudio_visitor');
      if (!v) {
        v =
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID().replace(/-/g, '')
            : Math.random().toString(36).slice(2) + Date.now().toString(36);
      }
      window.localStorage.setItem(visitorKey, v);
      visitorRef.current = v;
    } catch {
      visitorRef.current = Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
  }, [visitorKey]);

  // Восстановить диалог посетителя (как реальный виджет сайта).
  // IMP-FE21-23: через api() — проверяется res.ok, ошибки не глотаются молча

  // Приветствие от бота сразу при открытии демо-чата: системный триггер старта
  // (POST { start: true }) — движок прогоняет '/start' без реплики пользователя:
  // первыми в ленту приходят приветствие + intake-вопросы. Один раз на маунт.
  const startTriedRef = useRef(false);
  const startChat = useCallback(
    async () => {
      if (startTriedRef.current) return;
      startTriedRef.current = true;
      setSending(true);
      setTyping(true);
      setNotice(null);
      try {
        const d = await api<{
          conversationId: string;
          messages: { id: string; role: string; text: string; buttons?: { id: string; text: string }[] }[];
        }>(`/api/webhook/demo/${secret}`, {
          method: 'POST',
          body: JSON.stringify({ start: true, conversationId: convRef.current, visitorId: visitorRef.current || undefined }),
        });
        convRef.current = d.conversationId;
        try {
          window.localStorage.setItem(storageKey, d.conversationId);
        } catch {
          /* ignore */
        }
        setMessages(d.messages);
        setPubState('published');
      } catch (e) {
        const status = (e as { status?: number }).status;
        const msg = e instanceof Error ? e.message : '';
        if (status === 409 && /публик|publish/i.test(msg)) {
          setPubState('unpublished');
        } else if (status === 429) {
          setNotice(msg || 'Слишком часто, подождите минуту');
          setCooldown(60);
        } else {
          // временный сбой — попробуем снова при следующем маунте
          startTriedRef.current = false;
        }
      } finally {
        setTyping(false);
        setSending(false);
      }
    },
    [secret, storageKey]
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const saved = window.localStorage.getItem(storageKey);
        if (saved) {
          convRef.current = saved;
          const d = await api<{
            messages?: { id: string; role: string; text: string; buttons?: { id: string; text: string }[] }[];
          }>(`/api/webhook/demo/${secret}?conversationId=${saved}`);
          if (!cancelled && d.messages?.length) setMessages(d.messages);
          else if (!cancelled) await startChat(); // история пуста — бот здоровается сам
        } else {
          // диалога ещё нет — бот здоровается сразу при открытии демо-чата
          if (!cancelled) await startChat();
        }
      } catch {
        /* диалог не восстановился — начнётся новый при отправке */
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [secret, storageKey, startChat]);

  // IMP-FE22-14: рост списка сообщений (ответ поллингом или POST) гасит «печатает»
  const prevCountRef = useRef(0);
  useEffect(() => {
    if (messages.length > prevCountRef.current) setTyping(false);
    prevCountRef.current = messages.length;
  }, [messages]);

  // IMP-FE22-15: обратный отсчёт кулдауна; интервал живёт, только пока активен
  const cooldownActive = cooldown > 0;
  useEffect(() => {
    if (!cooldownActive) return;
    const t = setInterval(() => setCooldown((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldownActive]);

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
    });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const poll = useCallback(async () => {
    if (!convRef.current) return;
    try {
      const d = await api<{
        messages: { id: string; role: string; text: string; buttons?: { id: string; text: string }[] }[];
      }>(`/api/webhook/demo/${secret}?conversationId=${convRef.current}`);
      // IMP-29-B2: merge-по-id (append-only, как mergeMessages инбокса) вместо
      // сравнения длин: после неудачной отправки локальная лента длиннее серверной
      // (err-пузырь), старая проверка «d.messages.length > prev.length» навсегда
      // глотала ответы оператора. Локальные optimistic/err-пузыри сохраняются.
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        const fresh = d.messages.filter((m) => !known.has(m.id));
        if (!fresh.length) return prev;
        return [...prev, ...fresh];
      });
    } catch {
      /* ignore */
    }
  }, [secret]);

  // IMP-FE22-18: поллинг на паузе, пока вкладка скрыта (паттерн startTimer/stopTimer волны 20)
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const stopTimer = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const startTimer = () => {
      if (timer === null) timer = setInterval(() => void poll(), 4000);
    };
    const onVisibility = () => {
      if (document.hidden) stopTimer();
      else {
        void poll();
        startTimer();
      }
    };
    startTimer();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopTimer();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [poll]);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || sending || cooldown > 0) return;
    setSending(true);
    setTyping(true);
    setNotice(null);
    setInput('');
    const localId = `local-${Date.now()}`;
    setMessages((prev) => [...prev, { id: localId, role: 'user', text: t }]);
    scrollToBottom();
    try {
      const d = await api<{
        conversationId: string;
        messages: { id: string; role: string; text: string; buttons?: { id: string; text: string }[] }[];
      }>(`/api/webhook/demo/${secret}`, {
        method: 'POST',
        body: JSON.stringify({ text: t, conversationId: convRef.current, visitorId: visitorRef.current || undefined }),
      });
      convRef.current = d.conversationId;
      try {
        window.localStorage.setItem(storageKey, d.conversationId);
      } catch {
        /* ignore */
      }
      setMessages(d.messages);
      // IMP-FE22-18: движок ответил — бот действительно опубликован
      setPubState('published');
      scrollToBottom();
    } catch (e) {
      // IMP-29-B2: откат optimistic-пузыря при ЛЮБОЙ неудаче (эталон — error-статус
      // optimistic в инбоксе): фантом «local-…» делает локальную ленту длиннее
      // серверной и ломает сверку ответов оператора. Ошибка видна err-пузырем/notice.
      setMessages((prev) => prev.filter((m) => m.id !== localId));
      // IMP-FE22-15: статус приходит аддитивным полем от api() (FE22-15а)
      const status = (e as { status?: number }).status;
      const msg = e instanceof Error ? e.message : '';
      if (status === 409 && /публик|publish/i.test(msg)) {
        // IMP-FE22-18: бот не опубликован — шапка меняется на «Не опубликован»
        setPubState('unpublished');
      }
      if (status === 429) {
        // IMP-FE22-15: системная строка (не пузырь бота) + блокировка ввода на 60с
        setNotice(msg || 'Слишком часто, подождите минуту');
        setCooldown(60);
      } else {
        // IMP-FE21-23: сбой виден в чате системным сообщением, а не теряется молча
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'bot',
            text: `Не удалось отправить${msg ? `: ${msg}` : ''}`,
          },
        ]);
      }
    } finally {
      setSending(false);
      setTyping(false);
    }
  };

  // IMP-FE22-18: статус в шапке — по факту (unknown → «Онлайн», как раньше)
  const statusMeta =
    pubState === 'unpublished'
      ? { label: 'Не опубликован', dot: 'bg-amber-300' }
      : pubState === 'published'
        ? { label: 'Опубликован', dot: 'bg-emerald-300' }
        : { label: 'Онлайн', dot: 'bg-emerald-300' };

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3 rounded-t-xl bg-gradient-to-r from-emerald-600 to-teal-600 p-4 text-white">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20">
          <Bot className="h-5 w-5" />
        </div>
        <div className="flex-1">
          <div className="text-sm font-semibold leading-tight">Чат поддержки</div>
          <div className="flex items-center gap-1 text-xs text-white/80">
            <span className={cn('h-1.5 w-1.5 rounded-full', statusMeta.dot)} aria-hidden="true" />
            {statusMeta.label}
          </div>
        </div>
        <Badge variant="secondary" className="text-[10px]">
          демо сайта
        </Badge>
      </div>
      {/* IMP-FE22-18: aria-live на список сообщений — новые пузыри озвучиваются */}
      <div
        ref={scrollRef}
        aria-live="polite"
        className="h-80 space-y-2.5 overflow-y-auto bg-muted/40 p-3"
      >
        {booting ? (
          // IMP-FE22-16: скелетон, пока восстанавливается диалог
          <div className="space-y-2.5" role="status">
            <p className="sr-only">Загрузка диалога…</p>
            <div className="flex justify-start">
              <Skeleton className="h-10 w-3/5 rounded-2xl rounded-bl-md" />
            </div>
            <div className="flex justify-end">
              <Skeleton className="h-10 w-2/5 rounded-2xl rounded-br-md" />
            </div>
            <div className="flex justify-start">
              <Skeleton className="h-10 w-1/2 rounded-2xl rounded-bl-md" />
            </div>
          </div>
        ) : (
          messages.length === 0 && (
            // IMP-FE22-16: приветствие новому посетителю — локальный пузырь,
            // в messages не пишется и на сервере не сохраняется
            <div className="flex justify-start">
              <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-md border bg-card px-3 py-2 text-sm leading-snug [overflow-wrap:anywhere]">
                Здравствуйте! Напишите ваш вопрос — бот ответит.
              </div>
            </div>
          )
        )}
        {messages.map((m) => (
          <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div
              className={cn(
                'max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-snug [overflow-wrap:anywhere]',
                m.role === 'user'
                  ? 'rounded-br-md bg-primary text-primary-foreground'
                  : 'rounded-bl-md border bg-card'
              )}
            >
              {m.text}
            </div>
          </div>
        ))}
        {typing && (
          // IMP-FE22-14: «Бот печатает…» — три прыгающие точки, текст для скринридера
          <div className="flex justify-start">
            <div
              aria-hidden="true"
              // IMP-34-D18: индикатор — та же поверхность, что у пузырей бота (border + card), без стекла
              className="rounded-2xl rounded-bl-md border bg-card/85 px-3.5 py-3 dark:bg-card/90"
            >
              <span className="flex items-center gap-1">
                {/* IMP-34-D18: typing-dot (globals.css) вместо animate-bounce — мягкая волна без прыжков */}
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-muted-foreground/60" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-muted-foreground/60 [animation-delay:150ms]" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-muted-foreground/60 [animation-delay:300ms]" />
              </span>
            </div>
            <span className="sr-only">Бот печатает</span>
          </div>
        )}
        {notice && (
          // IMP-FE22-15: системная строка об ограничении — НЕ пузырь бота
          <div
            role="status"
            className="flex items-center justify-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400"
          >
            <Timer className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>
              {notice}
              {cooldown > 0 ? ` · подождите ${cooldown}с` : ''}
            </span>
          </div>
        )}
        {(() => {
          const lastButtons = [...messages].reverse().find((m) => m.role === 'bot' && m.buttons?.length)?.buttons;
          if (!lastButtons?.length) return null;
          return (
            <div className="flex flex-wrap gap-2 pt-1">
              {lastButtons.map((b) => (
                <button
                  key={b.id}
                  onClick={() => send(b.text)}
                  disabled={sending || cooldown > 0}
                  className="inline-flex min-h-11 items-center rounded-full border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
                >
                  {b.text}
                </button>
              ))}
            </div>
          );
        })()}
      </div>
      <form
        className="flex items-center gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <Input
          aria-label="Сообщение"
          placeholder={cooldown > 0 ? `Подождите ${cooldown}с…` : 'Сообщение…'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={cooldown > 0}
        />
        <Button
          type="submit"
          size="icon"
          className="h-10 w-10 shrink-0"
          disabled={sending || cooldown > 0 || !input.trim()}
          aria-label={cooldown > 0 ? `Подождите ${cooldown}с` : 'Отправить'}
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </form>
    </div>
  );
}

// ─── Интеграция MyTKO (mytko.ru «Чистая логистика») ──────────────────────────

interface MytkoReportItem {
  id: string;
  removalTs: string | null;
  vehicleNumber: string | null;
  lkCode: string | null;
  factContainersAmount: number | null;
  pickedUpVolume: number | null;
  notRemoved: number;
}

/** Рендерим первые N строк отчётов (весь список может быть тысячами) */
const REPORTS_DEFAULT_LIMIT = 100;

interface MytkoDirectionsUi {
  areas: boolean;
  driverReports: boolean;
  requests: boolean;
  sendRequests: boolean;
}

const MYTKO_DIRECTION_ITEMS: Array<{
  key: keyof MytkoDirectionsUi;
  dir: 'in' | 'out';
  label: string;
  hint: string;
}> = [
  {
    key: 'areas',
    dir: 'in',
    label: 'Реестр КП',
    hint: 'Все контейнерные площадки проекта: коды, адреса, координаты',
  },
  {
    key: 'driverReports',
    dir: 'in',
    label: 'Отчёты водителей',
    hint: 'Факты вывоза по КП: машина, дата, объём',
  },
  {
    key: 'requests',
    dir: 'in',
    label: 'Заявки на вывоз',
    hint: 'Чтение заявок из MyTKO',
  },
  {
    key: 'sendRequests',
    dir: 'out',
    label: 'Заявки на вывоз',
    hint: 'Передача заявок из чат-бота в MyTKO (через Kafka, доступ выдаёт ТП MyTKO)',
  },
];

function MytkoCard({ botId }: { botId: string }) {
  const [cfg, setCfg] = useState({
    enabled: false,
    apiUrl: '',
    username: '',
    lkCodes: '',
    useAllAreas: false,
    directions: {
      areas: true,
      driverReports: true,
      requests: false,
      sendRequests: false,
    } as MytkoDirectionsUi,
    hasPassword: false,
    authError: null as string | null, // hotfix op-map-mytko-secret: пароль не расшифровывается (потерян APP_SECRET)
    tokenMasked: null as string | null,
    tokenIssuedAt: null as string | null,
    areasSyncedAt: null as string | null,
    areasCount: 0,
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // IMP-FE21-12: ошибка загрузки конфига — инлайн-плашка с «Повторить» вместо молчаливого сбоя
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<'login' | 'test' | 'reports' | 'save' | 'areas' | null>(null);
  const [reports, setReports] = useState<MytkoReportItem[] | null>(null);
  // Показываем первые REPORTS_DEFAULT_LIMIT строк; расширяем кнопкой «Показать все».
  // При обновлении данных лимит намеренно НЕ сбрасывается.
  const [reportsLimit, setReportsLimit] = useState(REPORTS_DEFAULT_LIMIT);
  const [connectionName, setConnectionName] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const d = await api<{ config: typeof cfg }>(`/api/bots/${botId}/mytko`);
      setCfg(d.config);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoaded(true);
    }
  }, [botId]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const save = async (patch?: Record<string, unknown>) => {
    try {
      await api(`/api/bots/${botId}/mytko`, {
        method: 'POST',
        body: JSON.stringify({ action: 'save', ...patch }),
      });
      return true;
    } catch {
      toast({ title: 'Не удалось сохранить настройки', variant: 'destructive' });
      return false;
    }
  };

  /** Вход по логину/паролю: получаем Bearer-токен у MyTKO и сохраняем в настройках */
  const login = async () => {
    setBusy('login');
    try {
      const d = await api<{ ok: boolean; tokenMasked?: string; tokenIssuedAt?: string; error?: string }>(
        `/api/bots/${botId}/mytko`,
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'login',
            apiUrl: cfg.apiUrl,
            username: cfg.username,
            // Введённый пароль уходит прямо в запрос — ничего не теряется
            ...(password.trim() ? { password: password.trim() } : {}),
          }),
        }
      );
      if (d.ok) {
        setCfg((c) => ({
          ...c,
          tokenMasked: d.tokenMasked ?? null,
          tokenIssuedAt: d.tokenIssuedAt ?? null,
          hasPassword: true,
          authError: null, // hotfix op-map-mytko-secret: новый пароль введён — плашка больше не нужна
        }));
        setPassword('');
        toast({ title: 'Токен MyTKO получен ✅', description: 'Сохранён в настройках интеграции' });
      } else {
        toast({ title: 'Не удалось получить токен', description: d.error ?? 'unknown', variant: 'destructive' });
      }
    } catch (e) {
      toast({ title: 'Ошибка входа', description: e instanceof Error ? e.message : '', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    try {
      const d = await api<{ ok: boolean; name?: string; regions?: string[]; error?: string }>(
        `/api/bots/${botId}/mytko`,
        { method: 'POST', body: JSON.stringify({ action: 'test' }) }
      );
      if (d.ok) {
        setConnectionName(d.name ?? null);
        toast({
          title: 'Подключение к MyTKO установлено ✅',
          description: d.name ? `${d.name}${d.regions?.length ? ` · ${d.regions.length} рег.` : ''}` : undefined,
        });
      } else {
        setConnectionName(null);
        toast({ title: `Ошибка: ${d.error ?? 'unknown'}`, variant: 'destructive' });
      }
    } catch (e) {
      toast({ title: 'Ошибка проверки', description: e instanceof Error ? e.message : '', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  /** Загрузить реестр всех КП проекта («все возможные КОДЫ КП») */
  const syncAreas = async () => {
    setBusy('areas');
    try {
      const d = await api<{ ok: boolean; count?: number; error?: string }>(`/api/bots/${botId}/mytko`, {
        method: 'POST',
        body: JSON.stringify({ action: 'sync-areas' }),
      });
      if (d.ok) {
        setCfg((c) => ({
          ...c,
          areasCount: d.count ?? c.areasCount,
          useAllAreas: true,
          areasSyncedAt: new Date().toISOString(),
        }));
        toast({
          title: `Реестр КП загружен: ${d.count ?? 0} площадок`,
          description: 'В сверке используются все возможные КОДЫ КП',
        });
      } else {
        toast({ title: `Ошибка: ${d.error ?? 'unknown'}`, variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Не удалось загрузить реестр КП', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const loadReports = async () => {
    setBusy('reports');
    try {
      const d = await api<{ ok: boolean; reports?: MytkoReportItem[]; areaCodes?: number; error?: string }>(
        `/api/bots/${botId}/mytko`,
        { method: 'POST', body: JSON.stringify({ action: 'reports' }) }
      );
      if (d.ok && d.reports) {
        setReports(d.reports);
        toast({
          title: `Загружено отчётов: ${d.reports.length}`,
          description: d.areaCodes ? `Проверено КП: ${d.areaCodes}` : undefined,
        });
      } else {
        toast({ title: `Ошибка: ${d.error ?? 'unknown'}`, variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Не удалось загрузить отчёты', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  if (!loaded) {
    // IMP-FE21-12: скелетон вместо null — без прыжка layout'а при загрузке
    return (
      <Card role="status">
        <p className="sr-only">Загружаем MyTKO…</p>
        <CardHeader className="pb-3">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              <Skeleton className="h-10 w-10 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-3 w-60 max-w-full" />
              </div>
            </div>
            <Skeleton className="h-5 w-9 rounded-full" />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </CardContent>
      </Card>
    );
  }

  const toggleDirection = (key: keyof MytkoDirectionsUi) => {
    const next = { ...cfg.directions, [key]: !cfg.directions[key] };
    setCfg((c) => ({ ...c, directions: next }));
    save({ directions: next });
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            {/* IMP-28-FEB: тайл MyTKO — фирменный primary-tint (как у соседних секций) */}
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Truck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-base">
                Интеграция MyTKO
                {cfg.tokenMasked ? (
                  /* IMP-28-FEB: чип «синхронизировано» — tint-паттерн */
                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                    title={`Токен получен: ${cfg.tokenMasked}`}
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400" /> синхронизировано
                  </span>
                ) : (
                  /* IMP-28-FEB: чип «нет токена» — tint-паттерн */
                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-400"
                    title="Токен ещё не получен — введите логин и пароль и нажмите «Войти и получить токен»"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400" /> нет токена
                  </span>
                )}
              </CardTitle>
              <CardDescription className="truncate">
                «Чистая логистика»: токен по логину/паролю, реестр КП и факты вывоза
              </CardDescription>
            </div>
          </div>
          <Switch
            checked={cfg.enabled}
            onCheckedChange={(v) => {
              setCfg((c) => ({ ...c, enabled: v }));
              save({ enabled: v });
            }}
            aria-label="Включить интеграцию MyTKO"
          />
        </div>
      </CardHeader>
      {/* Контент — при включённой интеграции; при ошибке загрузки показываем хотя бы плашку */}
      {(cfg.enabled || loadError) && (
        <CardContent className="space-y-4">
          {loadError && (
            /* IMP-28-FEB: alert ошибки загрузки MyTKO — tint-стекло */
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
            >
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">Не удалось загрузить настройки MyTKO</span>
              <button
                type="button"
                onClick={() => void loadConfig()}
                className="shrink-0 rounded-md font-medium underline underline-offset-2 transition-colors hover:text-amber-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-amber-200"
              >
                Повторить
              </button>
            </div>
          )}
          {cfg.authError && (
            /* hotfix op-map-mytko-secret: пароль не расшифровывается — просим перезадать */
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
            >
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">{cfg.authError}</span>
            </div>
          )}
          {/* Секции настроек — только когда конфиг реально загружен */}
          {cfg.enabled && (
            <>
          {/* ── Секция «Подключение»: адрес API, логин, пароль, токен ── */}
          <section className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <KeyRound className="h-4 w-4" aria-hidden />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">Подключение</p>
                <p className="truncate text-xs text-muted-foreground">
                  Адрес API вашего проекта, логин и пароль от приложения MyTKO
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="mytko-api" className="text-xs font-medium">
                  Адрес API вашего проекта
                </Label>
                <Input
                  id="mytko-api"
                  value={cfg.apiUrl}
                  placeholder="ecovn.mytko.ru"
                  onChange={(e) => setCfg((c) => ({ ...c, apiUrl: e.target.value }))}
                  onBlur={() => save({ apiUrl: cfg.apiUrl })}
                />
                <p className="text-[11px] leading-snug text-muted-foreground">
                  У каждого города/проекта свой адрес (у вас — <b>ecovn.mytko.ru</b>), пути API одинаковые.
                  Можно с https:// или без — студия нормализует.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="mytko-user" className="text-xs font-medium">
                  Логин
                </Label>
                <Input
                  id="mytko-user"
                  value={cfg.username}
                  placeholder="логин от приложения MyTKO"
                  onChange={(e) => setCfg((c) => ({ ...c, username: e.target.value }))}
                  onBlur={() => save({ username: cfg.username })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="mytko-pass" className="text-xs font-medium">
                  Пароль{' '}
                  {cfg.hasPassword ? (
                    <span className="font-normal text-emerald-600 dark:text-emerald-400">••• сохранён</span>
                  ) : (
                    <span className="font-normal text-amber-600 dark:text-amber-400">не задан</span>
                  )}
                </Label>
                <div className="relative">
                  <Input
                    id="mytko-pass"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    placeholder={cfg.hasPassword ? 'введён — введите новый, чтобы заменить' : 'пароль MyTKO'}
                    onChange={(e) => setPassword(e.target.value)}
                    onBlur={() => {
                      const p = password.trim();
                      if (!p) return;
                      // IMP-FE21-12: hasPassword:true — ТОЛЬКО после успешного save()
                      void save({ password: p }).then((ok) => {
                        if (ok) setCfg((c) => ({ ...c, hasPassword: true }));
                      });
                    }}
                    className="pr-9"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Пароль хранится только в настройках бота и нужен, чтобы получать токен MyTKO автоматически.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="mytko-codes" className="text-xs font-medium">
                  Коды КП вручную (через запятую)
                </Label>
                <Input
                  id="mytko-codes"
                  value={cfg.lkCodes}
                  placeholder="38012345, 38105858"
                  disabled={cfg.useAllAreas}
                  onChange={(e) => setCfg((c) => ({ ...c, lkCodes: e.target.value }))}
                  onBlur={() => save({ lkCodes: cfg.lkCodes })}
                />
                {cfg.useAllAreas && (
                  <p className="text-[11px] leading-snug text-emerald-700 dark:text-emerald-400">
                    Используются все возможные КП из реестра MyTKO ({cfg.areasCount} шт.) — ручной список не нужен.
                  </p>
                )}
              </div>
            </div>

            {/* Bearer-токен: получение по логину/паролю и статус */}
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
              <Label htmlFor="mytko-token" className="text-xs font-medium">
                Bearer-токен
                {cfg.tokenIssuedAt && (
                  <span className="font-normal text-muted-foreground">
                    {' '}· получен{' '}
                    {new Date(cfg.tokenIssuedAt).toLocaleString('ru-RU', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="mytko-token"
                  readOnly
                  value={cfg.tokenMasked ?? ''}
                  placeholder="ещё не получен — войдите по логину и паролю"
                  className="min-w-0 flex-1 font-mono text-xs"
                />
                <Button
                  size="sm"
                  onClick={login}
                  disabled={busy !== null || !cfg.username.trim() || (!cfg.hasPassword && !password.trim())}
                  className="shrink-0"
                >
                  {busy === 'login' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5" />
                  )}
                  Войти и получить токен
                </Button>
              </div>
            </div>
          </section>

          {/* ── Секция «Обмен данными»: чекбоксы направлений ── */}
          <section className="space-y-3 border-t pt-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ArrowLeftRight className="h-4 w-4" aria-hidden />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">Обмен данными с MyTKO</p>
                <p className="truncate text-xs text-muted-foreground">
                  Отметьте, какие данные получаем из MyTKO и какие отправляем туда
                </p>
              </div>
            </div>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <ArrowDownToLine className="h-3 w-3" aria-hidden /> Получаем из MyTKO
                </p>
                <div className="space-y-1.5">
                  {MYTKO_DIRECTION_ITEMS.filter((d) => d.dir === 'in').map((d) => (
                    <label
                      key={d.key}
                      className="flex cursor-pointer items-start gap-2 rounded-md p-1 transition-colors hover:bg-muted/50"
                    >
                      <Checkbox
                        checked={cfg.directions[d.key]}
                        onCheckedChange={() => toggleDirection(d.key)}
                        className="mt-0.5"
                        aria-label={`Получать: ${d.label}`}
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium leading-tight">{d.label}</span>
                        <span className="block text-[11px] leading-snug text-muted-foreground">{d.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <ArrowUpFromLine className="h-3 w-3" aria-hidden /> Отправляем в MyTKO
                </p>
                <div className="space-y-1.5">
                  {MYTKO_DIRECTION_ITEMS.filter((d) => d.dir === 'out').map((d) => (
                    <label
                      key={d.key}
                      className="flex cursor-pointer items-start gap-2 rounded-md p-1 transition-colors hover:bg-muted/50"
                    >
                      <Checkbox
                        checked={cfg.directions[d.key]}
                        onCheckedChange={() => toggleDirection(d.key)}
                        className="mt-0.5"
                        aria-label={`Отправлять: ${d.label}`}
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium leading-tight">{d.label}</span>
                        <span className="block text-[11px] leading-snug text-muted-foreground">{d.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* ── Секция «Коды КП»: реестр всех возможных площадок ── */}
          <section className="space-y-3 border-t pt-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Database className="h-4 w-4" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-tight">Все возможные КОДЫ КП</p>
                <p className="truncate text-xs text-muted-foreground">
                  {cfg.areasCount > 0 ? (
                    <>
                      В реестре: <b className="tabular-nums">{cfg.areasCount.toLocaleString('ru-RU')} КП</b>
                      {cfg.areasSyncedAt &&
                        ` · обновлено ${new Date(cfg.areasSyncedAt).toLocaleString('ru-RU', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`}
                    </>
                  ) : (
                    'Реестр ещё не загружен — нажмите «Загрузить все КП»'
                  )}
                </p>
              </div>
              <Switch
                checked={cfg.useAllAreas}
                onCheckedChange={(v) => {
                  setCfg((c) => ({ ...c, useAllAreas: v }));
                  save({ useAllAreas: v });
                }}
                disabled={cfg.areasCount === 0}
                aria-label="Использовать все возможные КП"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={syncAreas} disabled={busy !== null}>
                {busy === 'areas' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Database className="h-3.5 w-3.5" />
                )}
                {cfg.areasCount > 0 ? 'Обновить реестр КП' : 'Загрузить все КП из MyTKO'}
              </Button>
              <span className="text-[11px] leading-snug text-muted-foreground">
                Загружает весь справочник контейнерных площадок проекта (может занять ~минуту)
              </span>
            </div>
          </section>

          {/* ── Секция «Проверка»: подключение и отчёты ── */}
          <section className="space-y-3 border-t pt-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Zap className="h-4 w-4" aria-hidden />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">Проверка</p>
                <p className="truncate text-xs text-muted-foreground">
                  Убедитесь, что подключение работает, и посмотрите факты вывоза
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={test} disabled={busy !== null}>
                {busy === 'test' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                Проверить подключение
              </Button>
              <Button size="sm" variant="outline" onClick={loadReports} disabled={busy !== null}>
                {busy === 'reports' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Truck className="h-3.5 w-3.5" />
                )}
                Отчёты водителей
              </Button>
              <div role="status" aria-live="polite" className="min-w-0">
                {connectionName && (
                  /* IMP-28-FEB: чип подключения — tint-паттерн */
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                    <Check className="h-3 w-3" aria-hidden /> {connectionName}
                  </span>
                )}
              </div>
            </div>
            {reports && (
              <>
                <div className="max-h-64 overflow-y-auto rounded-lg border">
                  {reports.length === 0 ? (
                    <div className="p-3 text-xs text-muted-foreground">
                      Отчётов за последние 7 дней по указанным КП нет.
                    </div>
                  ) : (
                    // IMP-FE21-17: на узких экранах таблица скроллится горизонтально,
                    // а не распирает карточку (no-h-scroll на 390px)
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[480px] text-xs tabular-nums">
                        <caption className="sr-only">Отчёты по площадкам</caption>
                        <thead className="sticky top-0 bg-muted/70 text-left text-muted-foreground">
                          <tr>
                            <th className="px-2 py-1.5 font-medium">Дата вывоза</th>
                            <th className="px-2 py-1.5 font-medium">КП</th>
                            <th className="px-2 py-1.5 font-medium">Машина</th>
                            <th className="px-2 py-1.5 font-medium">Факт</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reports.slice(0, reportsLimit).map((r) => (
                            <tr key={r.id} className="border-t">
                              <td className="whitespace-nowrap px-2 py-1.5">
                                {r.removalTs
                                  ? new Date(r.removalTs).toLocaleString('ru-RU', {
                                      day: '2-digit',
                                      month: '2-digit',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })
                                  : '—'}
                              </td>
                              <td className="px-2 py-1.5">{r.lkCode ?? '—'}</td>
                              <td className="whitespace-nowrap px-2 py-1.5 font-medium">{r.vehicleNumber ?? '—'}</td>
                              <td className="whitespace-nowrap px-2 py-1.5">
                                {r.factContainersAmount ?? '—'}
                                {r.notRemoved > 0 && (
                                  <span className="ml-1 text-destructive">(-{r.notRemoved})</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
                {reports.length > reportsLimit && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => setReportsLimit(reports.length)}
                  >
                    Показать все ({reports.length})
                  </Button>
                )}
              </>
            )}
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-primary [&::-webkit-details-marker]:hidden">
                Как работает интеграция
                <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-2 rounded-lg border bg-muted/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                Введите адрес API (у вас — <b>ecovn.mytko.ru</b>), логин и пароль от приложения MyTKO — студия
                получит Bearer-токен (POST /app/api/v1/authenticate) и сохранит его; при протухании токен
                обновится автоматически. Данные читаются через GraphQL (/app/graphql): реестр КП
                (containerAreas — все возможные КОДЫ КП), отчёты водителей
                (reportsFromDriverByAreaCodesAndPeriod), заявки. Синхронизация заявок — кнопкой
                «Синхронизировать с MyTKO» в карточке заявки; полная передача REMOVAL_REQUEST идёт через
                Kafka (доступ выдаёт техподдержка mytko@groupstp.ru).
              </p>
            </details>
          </section>
            </>
          )}
        </CardContent>
      )}
    </Card>
  );
}
